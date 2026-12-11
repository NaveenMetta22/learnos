# Ship checklist (friends beta first)

Tick in order. Each step is small. Written 2026-12-11.

## Git repo (important)
Draft steps, nothing here has been run.
- The current git repository root is the PARENT folder (`the parent folder`), which also holds private PDFs and zips. Do not push from it.
- Push from a NEW repo created INSIDE the `learnos` folder:
  1. `cd learnos`
  2. Rename or remove the parent `.git` only if the founder agrees (not done).
  3. `git init -b main`
  4. `git config user.name "<name>"` and `git config user.email "<id>+<user>@users.noreply.github.com"` (the GitHub noreply address keeps the personal email out of history).
  5. `git add -A`, then review `git status`. The 94 untracked source files will be included by `git add -A` in the new repo.
  6. Key scan: `git grep -nE "(ghp_|nvapi-|AIza|sk-or-)[A-Za-z0-9_-]{12,}"`
  7. First commit.
  8. `git remote add origin https://github.com/<user>/learnos.git`
  9. `git push -u origin main`
- `CONDOM-REPORT.md` was moved outside the project on 2026-12-11 (to `Documents\learnos-private`).

## Replace OWNER before publishing
`OWNER` is a placeholder for the GitHub user or organisation. Replace it in: `get-learnos.sh`, `get-learnos-windows.bat`, `README.md`, `package.json` (repository, homepage, bugs), `SECURITY.md`, `CODE_OF_CONDUCT.md`, `PRIVACY.md`, `src/components/Legal.tsx`, `public/.well-known/security.txt` (also check its Expires date). Turn on "Private vulnerability reporting" in the repo settings.

## Open items
- [ ] App icon artwork: origin not recorded (`THIRD-PARTY-NOTICES.md`).
- [ ] Lawyer review of `THIRD-PARTY-NOTICES.md`, `PRIVACY.md`, `src/components/Legal.tsx`.

## A. Before you push 
1. [ ] **Rotate the NVIDIA key** you pasted in chat earlier. Make a new one. Enter it only in Settings.
2. [x] Key scan done on 2026-12-11: the only key-like text in tracked files is fake test keys (`server/*.test.ts`). `.env.local`, `.learnos-keys.json`, `/data/` are in `.gitignore`. Re-run the scan before every push:
   `git grep -nE "(ghp_|nvapi-|AIza|sk-or-)[A-Za-z0-9_-]{12,}"`
3. [ ] Decide: delete `CONDOM-REPORT.md` from the repo, or keep it private. It names weak spots.
4. [ ] Create the GitHub repo. Put its URL in `get-learnos.sh` and `get-learnos-windows.bat` (replace `OWNER`) and in the README (a line there says "replace OWNER").
5. [ ] First commit and push.

-  [x] Setup README written (Windows, macOS, Linux, iPad).

## B. What gets pushed
Push: `src/`, `server/`, `scripts/`, `public/`, `docs/`, `deploy/`, `.github/`, launchers, `package.json`, `package-lock.json`, README, LICENSE, SECURITY, PRIVACY.
Never push: `.env.local`, `.learnos-keys*` (also the `.bak`), `*.bak`, `data/`, `node_modules/`, `dist/`.

## Making a release ZIP
Do not include: `data/`, `.env`, `.env.local`, `.learnos-keys*` (the sealed answer keys and their `.bak` backup), any `*.bak`, `node_modules/`, `dist/`, `.git/`, `.claude/`. Include everything else (the launchers keep their text form, so read them before sharing). Easiest and safest: `git archive --format=zip -o learnos.zip HEAD`, which only holds tracked files (the ignore rules keep the secrets out). After building a ZIP, list it and check none of the names above appear.

## C. Test yourself first (30 min, as an 11th-grade student)
1. Fresh folder, Windows: double-click `start-windows.bat`. Does it open?
2. Add a key in Settings. Press "Test this key".
3. Make one course. Go through Overview, guess, explanation, questions, finish.
4. Close the window. Start again. Do you land where you stopped?
5. Write a note. Open "My book". Is the note there?
6. iPad: `npm run tablet`, open the link, pair, make one lesson.
7. Delete your data (Settings), check it is really gone.

## D. Where notes live
- Each lesson has a Notes box and a Scratchpad. Saved on this device (browser IndexedDB) and copied to `data/learnos-data.json` on the computer.
- Notes belong to the lesson, so they are inside the course. "My book" collects all notes of a course. Export from there as Markdown, LaTeX or print/PDF.
- Backup: Settings has Backup. Or copy the `data` folder.

## E. What to ask your first 5 to 10 testers
Send them: the GitHub link, "Node 24 LTS first", and your note that it is an AI draft, free, open source, their data stays on their computer.
Ask them to:
1. Install it by themselves. Tell you where they got stuck. Do not help in the first try.
2. Make a course on something they truly need now.
3. Say if any answer or number looked wrong. Use "Report a mistake".
4. Say where they felt lost or bored.
5. Say if they would open it again tomorrow, and why or why not.
Watch for: install failures, slow first lesson, wrong facts, repeated questions, confusing screens.

## F. Before a public release (later, not for friends)
- Lawyer review of privacy and terms (`PRIVACY.md`, `src/components/Legal.tsx` are drafts).
- Check the AI providers' terms allow what you do with their keys.
- Portable ZIP with bundled Node (see `docs/SHIP-PLAN.md`), so students need no install.
- Hosted site on the Cloudflare domain: follow `docs/DEPLOY.md`, `HOSTED=1`, HTTPS only, never use tablet mode on the internet.
- Google sign-in and Drive: needs your Google Cloud client ID (`docs/GOOGLE-SIGNIN.md`).
- [ ] Real-device tests: iPad Safari, an older Windows laptop, a slow connection.

## G. Known limits to tell testers
- Free models can be slow or wrong. Gemini free quota runs out daily.
- Lessons are AI drafts. Check anything important.
- Offline use works on the computer, not on the iPad over plain http.
- Phones are not supported (900 px minimum width).
