<p align="center">
  <img src="docs/banner.svg" alt="learnos: learn anything, one small step at a time" width="100%">
</p>

<p align="center">
  <b>Type a topic. Get a course built for you. Learn it step by step, on your own computer.</b>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: AGPL-3.0" src="https://img.shields.io/badge/licence-AGPL--3.0-1b1a17"></a>
  <img alt="Node 24 LTS" src="https://img.shields.io/badge/node-24%20LTS-1b1a17">
  <img alt="No account" src="https://img.shields.io/badge/account-none-1b1a17">
  <img alt="Your data stays with you" src="https://img.shields.io/badge/data-stays%20on%20your%20device-1b1a17">
  <img alt="English only" src="https://img.shields.io/badge/language-English-1b1a17">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-a-lesson-works">How it works</a> ·
  <a href="#setup">Setup</a> ·
  <a href="#your-ai-key">AI key</a> ·
  <a href="#privacy-in-short">Privacy</a> ·
  <a href="#for-developers">Developers</a>
</p>

---

learnos is an open-source AI tutor that helps you **learn, understand and apply** any subject. It builds a short course on any topic you type, or from your own notes, a PDF or slides. It teaches in small steps (from curiosity to mastery), asks you questions, checks your answers, and uses spaced repetition to bring things back when you're about to forget them. Good for school, university, exam revision and self-study.

It uses **your own AI key**, and what you learn stays on **your machine**. It's free and open source, for laptops and desktops (and a tablet over your home Wi-Fi). It isn't built for phones.

## Quick start

You need [Node.js 24 LTS](https://nodejs.org). Then:

```bash
git clone https://github.com/NaveenMetta22/learnos.git
cd learnos
npm install
npm start
```

Your browser opens at <http://localhost:8787>. Say you're 13 or older, open **Settings**, paste an AI key (see [Your AI key](#your-ai-key)), and type something you want to learn.

On Windows you can also just double-click `start-windows.bat`.

## How a lesson works

```mermaid
flowchart LR
    A[You type a topic] --> B[A short curiosity question]
    B --> C[You make a guess]
    C --> D[Teaching built from your guess]
    D --> E[Questions on what was taught]
    E --> F{About 75% right?}
    F -- yes --> G[Next step]
    F -- not yet --> H[Review, or a fresh set of questions]
    H --> E
    G --> I[All steps done: next topic opens]
```

Every idea goes through up to eight steps, in order:

**Notice → Name → Explain → Quantify → Model → Formalise → Design → Frontier**

Only the steps that fit the idea are shown. A theory topic with no formulas skips the number steps. You move up when about 75% of your recent answers are right, with a few different right answers and at least one "why" or new-situation question. You can always skip ahead.

## Why it's different

| | |
|---|---|
| **It starts with you** | You get a curiosity question and make a guess before anything is explained. The lesson builds from your guess. |
| **Small steps, in order** | A line along the side shows how far you've got. The next topic opens when you've finished the steps. |
| **No spoilers** | Answer keys stay on the server. Your browser never sees an answer before you give yours. |
| **Examples from your world** | Tell it where you are and what you study, and it uses that. |
| **Plain words** | It assumes you're new to the subject, and explains each technical word the first time it appears. |
| **Your data stays yours** | No account, no ads, no tracking. Lessons, notes and progress live in your browser, with a copy in a folder on your computer. |
| **Nothing hidden** | Settings has a "What was sent" list of every call to an AI or search service: when, what for, how big. Never the text. |

## What's in it

- Lessons, practice questions, answer checking, and a map of what you know
- Spaced review that brings back what you're about to forget
- Notes and a scratchpad on every lesson, search across all your notes (`Ctrl K`), and "My book" for each course
- Upload notes or slides (text, PDF, PowerPoint)
- Export notes as Markdown, LaTeX or print/PDF, and share a course as a study pack
- Formulas, graphs, and number drills that check your units
- A formula playground and sliders on figures, so you can change a value and watch the result
- A course from a syllabus, a link or your own files, with a separate "Beyond your course" list
- It asks instead of guessing: which module, what level, the exam date, and which country for school courses. It also asks for your own material when a lesson finds no sources or only weak ones
- Rebuild course, Rebuild lesson and Undo
- Open sources (open textbooks and papers) with [S] cites in the lesson
- Reading suggestions from Wikipedia and OpenAlex

### Not done yet

- Google sign-in and Drive backup are built but switched off. They need a Google client ID ([docs/GOOGLE-SIGNIN.md](docs/GOOGLE-SIGNIN.md)).
- A teacher view.
- A public hosted site. Hosted mode exists ([docs/DEPLOY.md](docs/DEPLOY.md)) but has had little testing.
- The privacy text is a draft that no lawyer has read yet.

> AI lessons can be wrong. Check anything that matters.

## Setup

Node 24 LTS is recommended. Node 22.22 or newer also works, and 22.18 is the minimum. Run `npm run doctor` any time for a plain-words check of your setup.

<details>
<summary><b>Laptop or desktop (Windows, macOS, Linux)</b></summary>

1. Install Node from <https://nodejs.org>.
2. Get the code: `git clone https://github.com/NaveenMetta22/learnos.git`, or download the ZIP and unzip it.
3. On Mac or Linux after unzipping, run `chmod +x start-mac.command start-mac-linux.sh get-learnos.sh` (unzipping drops the permission to run).
4. Start it with `npm install` then `npm start`. Or double-click `start-windows.bat` (Windows) or `start-mac.command` (Mac, right-click then Open the first time), or run `./start-mac-linux.sh` (Linux).
5. Your browser opens at <http://localhost:8787>. Always use that same address, because browsers keep your data per address.

The first start builds the app, which takes a minute or so. Stop it with `Ctrl+C`. To stop the browser opening by itself: `LEARNOS_OPEN=0 npm start` (PowerShell: `$env:LEARNOS_OPEN=0; npm start`).

You might see a Windows SmartScreen warning, a Mac Gatekeeper warning, or a firewall question. That's because these are unsigned open-source scripts. They are plain text, so read them first (`start-windows.bat`, `start-mac.command`, `start-mac-linux.sh`, `scripts/start.mjs`). Only allow the firewall question on a private home network, and only if you want to use a tablet.

</details>

<details>
<summary><b>iPad or tablet</b></summary>

A tablet can't run learnos itself. It opens the app served by your computer.

1. Put the computer and the tablet on the same Wi-Fi.
2. On the computer, run `npm run tablet` instead of `npm start`.
3. It prints a link with a 6-digit code, like `http://192.168.1.20:8787/?pair=123456`. Open that link in Safari on the tablet.
4. Keep the computer awake while you use the tablet, and use one device at a time.

Over plain `http`, the tablet browser can't work offline and can't turn on passphrase protection. Turn that on from the computer. Your keys never leave the computer; the tablet only sees the last four characters. If the computer has newer progress than the tablet, the tablet asks "Newer progress was saved from another device. Load it?" and never replaces anything without your answer.

`npm run tablet` also prints a **guest** code for other people on your Wi-Fi (switch it off with `npm run tablet -- --no-guests`). Guests only see courses you chose to show, with lessons only: no answers, notes or progress. They can never reach your keys or settings. Don't put this mode on the internet. For internet use, see [docs/DEPLOY.md](docs/DEPLOY.md).

</details>

<details>
<summary><b>Where things are saved, backup and update</b></summary>

Everything stays in the project folder and none of it goes to git.

- `.env.local` has your keys.
- `.learnos-keys.json` has the sealed answer keys for your lessons.
- `data/learnos-data.json` (plus a `.bak` of the previous save) is a copy of your courses, notes, answers and progress, written a few seconds after each change. Set `LEARNOS_DATA_DIR` to move it.
- Your browser holds the working copy. If it starts empty (new browser, cleared data), the app restores from `data/`. If both exist, the browser copy wins.
- When you start again, it opens where you left off.

**Back up** by copying the `data` folder (and `.env.local` if you want your keys), or use Backup in Settings.
**Update** with `git pull`, `npm install`, `npm start`. With a ZIP, copy `data`, `.env.local` and `.learnos-keys.json` into the new folder.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **Port busy:** `PORT=8788 npm start` (PowerShell: `$env:PORT=8788; npm start`), then use the new address.
- **The app looks empty:** you opened a different address. Use the printed `http://localhost:8787`. (`127.0.0.1` redirects there; with `curl`, add `-L`.)
- **"Node too old":** install Node 24 LTS.
- **Anything else:** `npm run doctor`.

</details>

## Your AI key

You need at least one. Paste it in **Settings** and press "Test this key". Provider sites change, so read their current terms. Free tiers may let the provider read or train on what you send, and some have age limits.

| Provider | Where to get a key |
|---|---|
| Google Gemini | [aistudio.google.com](https://aistudio.google.com), "Get API key" |
| OpenRouter | [openrouter.ai](https://openrouter.ai), make a key and pick a model name |
| NVIDIA | [build.nvidia.com](https://build.nvidia.com), from a model page |
| Anything that speaks the OpenAI format | Add it as a custom provider in Settings |

For web search you can add a Tavily, Brave or Exa key (optional). More in [docs/PROVIDERS.md](docs/PROVIDERS.md).

## Privacy, in short

What you learn stays on your device. Topics, pasted material and your answers go to this app's server and on to the AI provider you picked, plus short notes from your earlier lessons unless you turn off "Link new lessons to what I already learned" in Settings. Short lookups go to Wikipedia and OpenAlex. No analytics, ads or trackers. Full details are in [PRIVACY.md](PRIVACY.md).

You must be 13 or older, and that's self-declared. Laws differ by country, so don't run it for younger children without legal advice ([docs/THREAT-MODEL.md](docs/THREAT-MODEL.md)).

## For developers

```bash
npm test                              # run the tests
npx tsc -p tsconfig.app.json --noEmit # type check the app
npx tsc -p tsconfig.node.json --noEmit# type check the server
npm run lint                          # lint
npm run e2e                           # browser tests with a fake AI (Playwright)
npm run dev                           # Vite dev server
```

- `src/` is the React app (`engine/` has scheduling and grading, `db.ts` is IndexedDB).
- `server/` has the API, prompts, sealed answers and source fetching.
- `docs/` has the threat model and deployment notes.
- Third-party licences are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [GOVERNANCE.md](GOVERNANCE.md). Security problems: [SECURITY.md](SECURITY.md).

## Licence

GNU AGPL-3.0. See [LICENSE](LICENSE).
