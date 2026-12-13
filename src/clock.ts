// Time used for every updatedAt / deletedAt stamp: the device clock corrected by the offset to the server's clock.
// The offset is learned from the HTTP Date header of a reply, with the round trip centred (never from a snapshot's savedAt, which can be days old).
// Pure (no browser APIs): merge.ts uses it on the server too, where the offset stays 0.
const MAX_OFFSET_MS = 7 * 24 * 3600_000
const MAX_RTT_MS = 5000
let offset = 0
const clamp = (n: number) => Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, n))
export function learnOffset(serverNowMs: number, sentAt: number, recvAt: number): void {
  if (![serverNowMs, sentAt, recvAt].every(Number.isFinite)) return // keep the last good offset
  if (recvAt < sentAt || recvAt - sentAt > MAX_RTT_MS) return
  offset = clamp(serverNowMs - (sentAt + recvAt) / 2)
}
export const offsetValue = (): number => offset
export function loadOffset(n: unknown): void { if (typeof n === 'number' && Number.isFinite(n)) offset = clamp(n) }
export const syncNow = (): number => Date.now() + offset
export const _resetOffset = (): void => { offset = 0 }
