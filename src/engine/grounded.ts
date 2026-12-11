// A question should test what the rung's explanation taught. Cheap check: its key words (5+ letters) appear in the lesson text.
// Transfer items use a new setting on purpose, so only their `basedOn` is required. Numbers are not checked (practice numbers are new by design).
const STOP = new Set('which would should could about after again being between because during their there these those where while what when does your with from that this have into than then them they will whole each other'.split(' '))
const stem = (w: string) => w.slice(0, 5)

export function groundedShare(prompt: string, lesson: string): number {
  const words = [...new Set((prompt.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !STOP.has(w)).map(stem))]
  if (!words.length) return 1
  const have = new Set((lesson.toLowerCase().match(/[a-z]{5,}/g) ?? []).map(stem))
  return words.filter((w) => have.has(w)).length / words.length
}

// Drops items with no `basedOn`, or (core and why items) with too few words from the lesson, but only while more than `min` items remain.
export function keepGrounded<T extends { prompt?: unknown; basedOn?: unknown; kind?: unknown }>(items: T[], lesson: string, min = 3, share = 0.34): T[] {
  let out = items
  for (const it of items) {
    const bad = !(typeof it.basedOn === 'string' && it.basedOn.trim()) || (it.kind !== 'transfer' && groundedShare(String(it.prompt ?? ''), lesson) < share)
    if (bad && out.length > min) out = out.filter((x) => x !== it)
  }
  return out
}
