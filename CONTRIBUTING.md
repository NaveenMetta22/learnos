# Contributing

Small, focused pull requests are best. Open an issue first for anything big.

## Rules

- Sign off every commit (DCO): `git commit -s`. This certifies the Developer Certificate of Origin (developercertificate.org).
- Tests are required for new logic. `npm test` must pass, and both tsconfigs must type-check.
- Plain UI: no emoji, no streaks, no points or badges, no tracking or analytics, no dark patterns. Plain English copy.
- Never put keys or secrets in the repo. Do not add a dependency for a few lines of code.
- Learner data stays on the device unless the user clearly chooses otherwise.

## Run checks

```
npm ci --ignore-scripts
npx tsc -p tsconfig.app.json --noEmit
npx tsc -p tsconfig.node.json --noEmit
npm test
```

Security issues: see `SECURITY.md`, not a public issue.
