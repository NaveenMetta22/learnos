# Privacy

Draft, not legal advice, to be reviewed by a lawyer before a public release. This matches the draft in `src/components/Legal.tsx`.

## What is sent, to whom, and why

| What | To whom | Why |
|---|---|---|
| Topic text, pasted or opened material, your answers and questions, concept titles | This app's server, then the AI provider whose key you set: Google Gemini, OpenRouter, NVIDIA, or "another provider" (any web address you type in Settings, for example Anthropic, Mistral, xAI or Together). | To write lessons and questions and to check answers. Each provider's own terms apply. Free plans may let them use the text. Do not enter personal details. |
| A short search phrase made from the topic | Tavily, Brave Search or Exa, only if you add a key for one of them. | Live web search. |
| Concept names, DOIs and paper titles | Wikipedia, Wikimedia Commons, OpenAlex and Crossref (and doi.org links). | To find reading, images and citation details. |
| Pictures | Your browser loads them from upload.wikimedia.org. | To show lesson images. |
| Pages you open in the reader | The server fetches the site you choose. | To read it. |
| Google sign-in and Drive backup | Google (accounts.google.com, www.googleapis.com). | Only if the owner of a copy sets a Google client ID. The code is built but is not configured in this copy. Your backup goes to a hidden app folder in your own Google Drive. |

Your keys are sent only to the service they belong to. Courses, notes, progress and your name are not sent anywhere, except text of a lesson or answer you submit as above. The "What was sent" list in Settings shows each call and what it carried.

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
