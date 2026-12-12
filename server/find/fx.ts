// Test helper: recorded fixtures, no network.
import fs from 'node:fs'
import path from 'node:path'
import type { AdapterEnv } from './types.ts'
const dir = path.join(import.meta.dirname, '__fixtures__')
export const fixture = (name: string): string => fs.readFileSync(path.join(dir, name), 'utf8')
export const fixJson = (name: string) => JSON.parse(fixture(name))
export const NOW = Date.parse('2026-12-12T10:00:00Z')
export function envWith(file: string, extra: Partial<AdapterEnv> = {}): AdapterEnv & { urls: string[]; headers: Record<string, string>[] } {
  const urls: string[] = []
  const headers: Record<string, string>[] = []
  return {
    urls, headers, now: () => NOW,
    fetchJson: async (u, init) => { urls.push(u); headers.push(init?.headers ?? {}); return fixJson(file) },
    fetchText: async (u, init) => { urls.push(u); headers.push(init?.headers ?? {}); return fixture(file) },
    ...extra,
  }
}
