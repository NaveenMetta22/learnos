# Source relevance

`src/engine/relevance.ts` scores every Wikipedia article / OpenAlex paper 0..1 against the concept; only `>= THRESHOLD` (0.75) is shown or given to the lesson writer. Weights and rules are documented at the top of that file. The UI shows `why(relevance)` under each card; when nothing passes it says "No source matched this idea closely enough, so none is shown."

## One-line change needed in `server/api.ts` (concept handler, ~line 377)

Add `findRelevantSources` to the import from `./sources.ts`, then replace
`findSources(q, 'basic').then((s) => pickTopics(s.topics, words).filter(...).slice(0, 2))`
with:

```ts
findRelevantSources(q, 'basic', { concept: { title: clip(b.concept?.title, 120), term: clip(b.concept?.term, 120), oneLine: clip(b.concept?.oneLine, 300) }, course: { courseTitle: clip(b.title, 200), subject: clip(b.intent?.subject, 80), field: clip(b.intent?.field, 80), level: clip(b.intent?.level, 60) } }).then((s) => s.topics.slice(0, 2))
```

(`pickTopics`, `subjectWords` and the title-word filter become unnecessary there; `pickTopics` stays exported.) The `/sources` endpoint needs no change: the client (SourceCards) scores the returned candidates itself.
