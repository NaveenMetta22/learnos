// The pass rule: from the learner's last answers on a concept, what to suggest on the finish screen.
export const PASS_RATE = 0.75

export function suggestNext(answers: { correct: boolean }[], rate = PASS_RATE): 'next' | 'review' | 'more' {
  const last = answers.slice(-6)
  if (last.length < 3) return 'more'
  return last.filter((a) => a.correct).length / last.length >= rate ? 'next' : 'review'
}
