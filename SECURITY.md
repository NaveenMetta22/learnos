# Security policy

## Reporting

Use "Report a vulnerability" (private vulnerability reporting) on https://github.com/NaveenMetta22/learnos/security/advisories/new. Replace OWNER before publishing. Please do not open a public issue. Include steps to reproduce and what you think the impact is.

We aim to reply within 7 days. We ask for 90 days from your report before public disclosure, or until a fix ships, whichever is first. Credit is given if you want it.

## In scope

- The code in this repository (client and `server/`).
- Leaking sealed answer keys, API keys or learner data.
- Script injection (XSS) via lessons, reading excerpts or imports.
- Abuse of the server's model proxy.

## Not in scope

- Anything in the planned production setup that is not built yet.
- Findings that need a malicious local user or an already compromised machine.
- The Vite dev server exposed to the internet: it is for local use only.
- Third-party services (AI providers, Wikipedia, OpenAlex).
- Denial of service by sheer volume, social engineering, missing headers with no demonstrated impact.
- Self-declared age gate being bypassable.

There is no bug bounty.
