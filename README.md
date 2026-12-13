# learnos

Type any topic. learnos builds a course for it, live, and teaches it one small step at a time. It runs on your own computer and your learning data stays on your device.

## What it does
- Builds a course for any subject, level and country, from one text box.
- Teaches in steps: notice, name, explain, quantify, model, formalise, design, frontier.
- Uses examples from your own country and real sources with links.
- Asks you to try before it tells you. Answers are checked on the server, so the tutor can't just reveal them.
- No streaks, points or posts. You move on when about 75% of your answers are right.

## Run it

You need [Node.js 24 LTS](https://nodejs.org).

**Windows (easiest):** download `get-learnos-windows.bat` from this repo and double-click it. It installs everything and opens the app.

**Any computer, with git:**

```bash
git clone https://github.com/mettanaveen/learnos.git
cd learnos
npm install
npm start
```

The app opens at <http://localhost:8787>. To update later, run `git pull` and start it again.

## Add your AI key

Open **Settings** in the app, paste a key and press "Test this key". You need one of these:

| Provider | Where to get a key |
|---|---|
| Google Gemini | [aistudio.google.com](https://aistudio.google.com) |
| OpenRouter | [openrouter.ai](https://openrouter.ai) |
| NVIDIA | [build.nvidia.com](https://build.nvidia.com) |
| Any OpenAI-compatible service | Add it as a custom provider in Settings |

Keys stay on your computer. Run `npm run doctor` any time for a plain check of your setup.

## Develop

```bash
npm test          # unit tests
npm run e2e       # browser tests
npm run build     # type check and build
```

Code is in `src/` (the app) and `server/` (API, prompts, sources). Prompts are in `server/prompts.ts`.

## Licence and bugs

MIT, see [LICENSE](LICENSE). Credits for bundled code are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Found a bug? Open an issue: <https://github.com/mettanaveen/learnos/issues>.
