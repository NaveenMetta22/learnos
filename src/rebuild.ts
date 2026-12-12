import type { ConceptPack, Evidence } from './types.ts'
import type { Reteach } from './api.ts'
import type { Teach } from './engine/teachlog.ts'
import { db } from './db.ts'
import { addVersion, usedMethods } from './engine/teachlog.ts'
import { seedLesson } from './engine/teachseed.ts'

// A lesson written before the course was re-planned (or with no write time) is rewritten when next opened; dropped earlier concepts are left alone.
// A refresh that already failed for this re-plan (failedAt === rebuiltAt) is not retried: each retry would spend a paid request.
export const staleLesson = (course: { rebuiltAt?: number }, concept: { earlier?: boolean }, pack: ConceptPack, failedAt?: number) =>
  !!course.rebuiltAt && !concept.earlier && failedAt !== course.rebuiltAt && (pack.meta?.at ?? 0) < course.rebuiltAt

const failed = new Map<string, number>() // this session; the db.meta key `renewfail:<id>` survives a reload
export const renewFailedAt = async (id: string): Promise<number | undefined> => failed.get(id) ?? ((await db.meta.get(`renewfail:${id}`).catch(() => undefined))?.value as number | undefined)
export const markRenewFailed = (id: string, at: number) => { failed.set(id, at); return db.meta.put({ key: `renewfail:${id}`, value: at }).catch(() => {}) }

export interface RebuildDeps {
  id: string
  old: ConceptPack | null
  evidence: Evidence[]
  getTeach: (id: string) => Promise<Teach>
  putTeach: (id: string, t: Teach) => unknown
  drop: () => Promise<unknown>
  write: (rungs: number[], reteach: Reteach) => Promise<unknown> // fetches and stores the new lesson
  restore: (p: ConceptPack) => Promise<unknown>
  read: () => Promise<ConceptPack | undefined | null>
}

// Rebuild a lesson without losing what was taught: every explanation goes to history first, the writer is told what to avoid,
// the new explanation is added from 'rebuild', and if the rewrite fails the old lesson comes back.
export async function rebuildLesson(d: RebuildDeps): Promise<void> {
  const had = d.old?.rungs.map((r) => r.rung) ?? [0]
  let t = seedLesson(await d.getTeach(d.id), d.old?.rungs ?? [], d.old?.meta?.at ?? 0)
  await d.putTeach(d.id, t)
  const prompts = new Map((d.old?.rungs ?? []).flatMap((r) => r.items).map((i) => [i.id, i.prompt] as const))
  const wrong = d.evidence.filter((e) => e.conceptId === d.id && !e.correct).sort((a, b) => b.at - a.at).map((e) => (prompts.get(e.itemId) ?? '').slice(0, 140)).filter(Boolean).slice(0, 5)
  await d.drop()
  try { await d.write(had.length ? had : [0], { avoidMethods: usedMethods(t), beliefs: t.beliefs, wrong }) }
  catch (e) { if (d.old) await d.restore(d.old); throw e }
  for (const r of (await d.read())?.rungs ?? []) t = addVersion(t, { rung: r.rung, method: '', text: r.explanation, at: Date.now(), why: 'You rebuilt this lesson', from: 'rebuild', figures: r.figures, figure: r.figure })
  await d.putTeach(d.id, t)
}
