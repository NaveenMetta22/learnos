# Threat model

Status: first draft from code review. Covers the app as built (local dev server), plus what is planned.

## Assets

- Learner data (IndexedDB, on the device).
- Sealed answer keys (server).
- Provider API keys (`.env.local`, server).
- The owner's quota and money on the AI providers.

## Actors

Learner (13+), another site open in the same browser, a malicious pasted document or web page, an internet attacker (only once deployed), a malicious dependency.

## Data flow

```
Browser (IndexedDB: learner data)
   |  topic, pasted text, answers  (HTTP to 127.0.0.1 today)
   v
Server (Vite middleware server/api.ts)
   |-- holds: provider keys, sealed answer keys
   |-- HTTPS --> AI provider (Gemini / OpenRouter / NVIDIA / a learner-named OpenAI-compatible endpoint)
   |-- HTTPS --> Wikipedia, OpenAlex (concept lookups)
   '-- HTTPS --> sites the learner chooses to read
Browser never receives keys or answer keys.
```

Trust boundaries: browser | server | third parties.

## Top threats, ranked

1. Script injection (XSS) from AI output, pasted material or fetched pages. Impact: reads all learner data. Today: review needed; render as text where possible. Planned: strict CSP.
2. Proxy abuse: anyone who can reach the server spends the owner's quota. Today: local only (bound to 127.0.0.1), no rate limits. Planned: rate counters, per-user limits.
3. Key leakage in transit: keys are pasted in Settings and sent to the server. Fine on localhost; unsafe over plain HTTP. Planned: TLS only. Also note the dev server must not serve key or answer files (denied in `vite.config.ts`; keep it that way).
4. Prompt injection: pasted or fetched text tells the model to misbehave or give wrong answers. Mitigated: answer keys and number checks are done by code on the server, not by the model. Remaining: lessons can still be wrong or manipulated.
5. SSRF through "Another provider": the learner types the base URL the server then calls (in hosted mode, any visitor can). Impact if unchecked: reach internal services or the cloud metadata address, and send them the learner's key. Controls (`server/custom.ts`): https only (dev adds http for localhost, 127.0.0.1, [::1]); no login in the URL, no query or hash, plain path only; no IP numbers in any spelling (decimal, hex, octal, short, IPv4-mapped IPv6 are normalised by the URL parser, then refused); no single-label or .local/.internal names; port 443 only when hosted; DNS is resolved inside the connection and the checked address is the one connected to (no second lookup, so no DNS rebinding); private, loopback, link-local, metadata, CGNAT, 6to4 and Teredo ranges refused; redirects never followed; 60 s timeout; 1 MB response cap; fixed path `/chat/completions`. The key is scrubbed from logs, only the host is ever logged, and provider text is never sent to the client. Remaining: a provider can still see lesson text (that is the feature); also block private ranges at the network level in production.
6. SSRF and untrusted text through "Bring a link" (the reader, `server/agents/webreader.ts`): it now opens ANY public https site the learner names (no site list). Controls: https only; no login in the URL; port 443 only; no IP numbers in any spelling; single-label names and .local/.internal/.localhost/.test/.invalid/.lan/.home/.corp names refused; DNS is resolved inside the connection and the checked address is the one used (private, loopback, link-local, metadata, CGNAT, ULA refused); at most 3 redirects, each re-checked from scratch; robots.txt obeyed (unreadable robots = no read); 10 s total deadline; 1.5 MB cap; only text/html, text/plain, application/xhtml+xml; no cookies or learner data sent; generic User-Agent. Page text is DATA: scripts, styles, comments and hidden elements (display:none, aria-hidden, off-screen, zero-size) are stripped, and text reaches a model only inside a fenced block that the prompt says to ignore instructions in. A one-call quality judge (institutional and Wikimedia hosts skip it) hides junk until the learner clicks Open anyway. Only a 1200-character excerpt is returned; full pages are never stored. Hosted mode: per-IP rate limit. Residual: a site can still serve misleading text; the judge is advisory; a hostile site can feed text that skews the 'Explain in plain words' answer.
7. Supply chain: npm dependencies and CI actions. Mitigated: `npm ci --ignore-scripts`, lockfile, Dependabot. Planned: pin actions by SHA.

## Mitigated today vs planned

Mitigated: no keys to the browser, sealed answers, localhost-only binding, static-file deny list, no analytics, small dependency list.
Planned: production server, TLS, rate limits, CSP, Drive sync encryption (not built), an external review.
