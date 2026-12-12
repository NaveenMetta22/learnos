// Teaching methods a re-explanation can use. One list, shared by the prompts, the server's validation and the client.
export const METHODS: Record<string, string> = {
  'analogy': 'compare the idea with something familiar from everyday life',
  'worked-example-first': 'start from one fully worked example, then pull out the rule',
  'picture-first': 'describe a picture or diagram to look at before any words or rules',
  'derivation-first': 'build the idea step by step from things the learner already accepts',
  'contrast-wrong-idea': 'set the wrong idea beside the right one and show where they differ',
  'step-trace': 'follow one case through, one step at a time, saying what happens at each step',
  'simpler-case-first': 'begin with the smallest, easiest case, then grow it',
  'story': 'tell a short story in which the idea appears',
}
export const validMethod = (v: unknown): string | undefined => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(METHODS, v.trim()) ? v.trim() : undefined)
