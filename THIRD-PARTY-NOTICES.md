# Third-party notices

Draft, not legal advice, to be reviewed by a lawyer before a public release. Licence ids were read from each package's `package.json` in `node_modules` on 2026-12-11. Full licence texts are in each package's folder and ship with it. This lists direct runtime dependencies only; dev tools are not shipped.

| Package | Version | Licence | Copyright line | URL |
|---|---|---|---|---|
| compression | 1.8.2 | MIT | Jonathan Ong | https://github.com/expressjs/compression |
| dexie | 4.4.7 | Apache-2.0 | see package LICENSE | https://dexie.org |
| express | 5.3.0 | MIT | TJ Holowaychuk and contributors | https://expressjs.com |
| katex | 0.19.1 | MIT | Khan Academy and other contributors | https://katex.org |
| pdfjs-dist (pdf.js) | 6.5.438 | Apache-2.0 | Mozilla and contributors | https://mozilla.github.io/pdf.js/ |
| react | 19.3.1 | MIT | Meta Platforms, Inc. and affiliates | https://react.dev |
| react-dom | 19.3.1 | MIT | Meta Platforms, Inc. and affiliates | https://react.dev |

## Bundled assets

- KaTeX CSS and fonts (`katex/dist/katex.min.css` and its font files): MIT, from the katex package above. Loaded by the build.
- pdf.js worker (`pdf.worker.min.mjs`): Apache-2.0, from pdfjs-dist above.
- `public/icon.svg`, `public/icon-192.png`, `public/icon-512.png`: made by this project (`scripts/make-icons.mjs`, a plain square with a bar). Origin of the final artwork: origin not recorded.
- No other fonts, icons or images are bundled. The app uses system fonts.

## Content from other sites (not bundled)

Wikipedia text (CC BY-SA) and Wikimedia Commons images (each with its own licence), OpenAlex and Crossref metadata are fetched at run time and shown with links to the source.
