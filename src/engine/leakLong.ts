import type { Item } from '../types.ts'
import { leaksAny } from './leak.ts'

// For long lesson text: a short number ("2", "12") is in any 300 words, so only answers of 3+ digits count as leaked anywhere.
// A short number still leaks where it is stated as a result: "= 12", "is 12", "equals 12".
// Words and phrases keep the whole-word rule (and the 3+ character floor) of leak.ts.
export function leaksLong(text: string, items: Item[]): boolean {
  const short = (i: Item) => i.type === 'number' && i.answerNumber != null && String(Math.abs(i.answerNumber)).replace(/\D/g, '').length < 3
  const stated = (i: Item) => new RegExp(`(?:=|\\b(?:is|equals))\\s*${String(i.answerNumber).replace(/[.-]/g, '\\$&')}(?!\\d|\\.\\d)`).test(text)
  return leaksAny(text, items.filter((i) => !short(i))) || items.some((i) => short(i) && stated(i))
}
