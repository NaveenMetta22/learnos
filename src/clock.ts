// Time used for every updatedAt / deletedAt stamp: the device clock corrected by the offset to the server's clock (learned from each server reply's savedAt).
// Pure (no browser APIs): merge.ts uses it on the server too, where the offset stays 0.
const MAX_OFFSET_MS = 7 * 24 * 3600_000
let offset = 0
export function setOffsetFromServer(savedAtIso: unknown): void {
  const t = typeof savedAtIso === 'string' ? Date.parse(savedAtIso) : NaN
  if (!Number.isFinite(t)) return // keep the last good offset
  offset = Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, t - Date.now()))
}
export const syncNow = (): number => Date.now() + offset
export const _resetOffset = (): void => { offset = 0 }
