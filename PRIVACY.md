# Privacy

DRAFT, needs lawyer review. Not legal advice; it is to be reviewed by a lawyer before a public release. This matches the draft in `src/components/Legal.tsx`.

## What is sent, to whom, and why

| What | To whom | Why |
|---|---|---|
| Topic text, pasted or opened material, your answers and questions, concept titles, and (only while "Link new lessons to what I already learned" in Settings is on, the default) the names and short results (formulas, definitions, assumptions) of your earlier lessons | This app's server, then the AI provider whose key you set: Google Gemini, OpenRouter, NVIDIA, or "another provider" (any web address you type in Settings, for example Anthropic, Mistral, xAI or Together). | To write lessons and questions and to check answers. Each provider's own terms apply. Free plans may let them use the text. Do not enter personal details. |
| A short search phrase made from the topic | Tavily, Brave Search or Exa, only if you add a key for one of them. | Live web search. |
| Concept names, DOIs and paper titles | Wikipedia, Wikimedia Commons, OpenAlex and Crossref (and doi.org links). | To find reading, images and citation details. |
| A search phrase made from the lesson's concept and course | The open lesson-source services: OpenStax, Wikibooks, arXiv, DOAJ, Europe PMC and Open Library. Also CORE, Springer Nature and Semantic Scholar, only if a key for them is set. | To find open textbooks and papers to base a lesson on and to show as sources. |
| Course name, code, institution and level, when you ask to link a course to its syllabus | Your own search service (Tavily, Brave Search or Exa), only if you added a key. | To list candidate course pages. Nothing is read until you tick a page. |
| Pictures | Your browser loads them from upload.wikimedia.org. | To show lesson images. |
| Pages you open in the reader | The server fetches the site you choose. | To read it. |
| Google sign-in and Drive backup | Google (accounts.google.com, www.googleapis.com). | Only if the owner of a copy sets a Google client ID. The code is built but is not configured in this copy. Your backup goes to a hidden app folder in your own Google Drive. |

Your keys are sent only to the service they belong to. Courses, notes, progress and your name are not sent anywhere, except text of a lesson or answer you submit as above, and the short notes from earlier lessons described in the table while the Settings switch is on. The "What was sent" list in Settings shows each call and what it carried. Re-planning a course sends the titles and a passed, started or new status of your earlier lessons (never your answers or notes) to your chosen AI provider, and a re-plan can take 1 to 3 model requests.

## Keys

- Local mode (the default): keys are saved in a file on the computer that runs the server. They are not sent to the browser.
- Hosted mode: keys stay in your browser and travel as request headers with your own requests. The server keeps none.

## Where data is stored

In your browser (IndexedDB) and, in local mode, copied to the `data/` folder on the computer running the server. Sealed answer keys are held by the server. Backups you export are files you keep.

## Erase

Settings, "Erase all my data" removes courses, progress, notes and your name from the browser. To remove the server copy, delete the `data/` folder. Keys saved in the key file are removed in Settings or by deleting that file.

## No accounts, analytics, ads or trackers

There are no accounts in this app. Google sign-in, if enabled, is only for the optional backup.

## Age

13 or older, self-declared. Some places treat older ages as children (for example India under 18; GDPR consent age is 13 to 16). Get legal advice before offering it to children.

## Contact

Open an issue at https://github.com/NaveenMetta22/learnos/issues. For security problems use "Report a vulnerability" on the same repository (see `SECURITY.md`).

## Source licences

Sources keep their own licences. OpenStax books carry the licence their catalogue lists (some are CC BY-NC-SA). MIT OpenCourseWare is CC BY-NC-SA. Semantic Scholar terms allow non-commercial and educational use with a link back. Wikipedia text is CC BY-SA (share-alike, with credit). These matter if the app is ever funded or sold.
