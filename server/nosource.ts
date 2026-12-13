import type { WireAsk } from './triggers.ts'

import { NO_SOURCE_ASK_ID, NO_SOURCE_LINK, NO_SOURCE_FILE, NO_SOURCE_SKIP } from '../src/engine/nosourceAsk.ts'
export { NO_SOURCE_ASK_ID, NO_SOURCE_LINK, NO_SOURCE_FILE, NO_SOURCE_SKIP }

// Weak: sources were found, but none scores at least WEAK_BELOW; the learner's own file is never weak.
export const WEAK_BELOW = 0.85
export function weakSources(sources: { score: number; provider?: string }[]): boolean {
  return sources.length > 0 && !sources.some((s) => s.provider === 'your files' || s.score >= WEAK_BELOW)
}

// A lesson found no open source, or only weak ones (and the learner gave none): ask, never block.
export function noSourceAsk(conceptId?: string, weak = false): WireAsk {
  return {
    id: NO_SOURCE_ASK_ID,
    ask: weak
      ? 'I only found weak sources for this topic. Do you have a textbook, page or notes for it?'
      : "I couldn't find an open source for this topic. Do you have a textbook, page or notes for it?",
    why: 'With your own material, the next lessons can lean on it instead of general knowledge.',
    options: [NO_SOURCE_LINK, NO_SOURCE_FILE, NO_SOURCE_SKIP],
    freeText: false, step: 'lesson', source: 'code', blocking: false,
    ...(conceptId ? { conceptId } : {}),
  }
}
