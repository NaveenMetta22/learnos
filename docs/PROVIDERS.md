# Model providers

Built in: Google Gemini, OpenRouter, NVIDIA. Anything else goes through "Another provider (any OpenAI-compatible)" in Settings: base web address, key, a fast model name and an optional strong model name. The request is `POST {base}/chat/completions` with `Authorization: Bearer <key>` and `{model, messages, temperature, max_tokens}`. No `response_format` is sent. If a provider answers 400 (some newer models refuse a custom temperature or `max_tokens`), the request is repeated once without `temperature` and with `max_completion_tokens`.

The strong model is used when a task asks for the strong tier (for example the first lesson of a deep rung, ideas, compare, transfer). If it fails, the fast model is tried. OpenRouter and NVIDIA take the same optional strong model; Gemini keeps its own list. Paid models charge the learner's own account with the provider; we never see the key.

## Presets (checked 2026-12-11 against the vendors' own docs)

| Preset | Address in the app | Address check | Key page check |
|---|---|---|---|
| OpenAI | https://api.openai.com/v1 | Verified (API reference examples call /v1/chat/completions) | NOT verified (page needs login; address is the usual one) |
| Moonshot / Kimi | https://api.moonshot.ai/v1 | Verified (platform.kimi.ai quick start) | Verified (platform.kimi.ai/console/api-keys). Accounts in China use api.moonshot.cn: choose "Other". |
| DeepSeek | https://api.deepseek.com | Verified (api-docs.deepseek.com) | Verified (platform.deepseek.com/api_keys) |
| Groq | https://api.groq.com/openai/v1 | Verified (console.groq.com/docs/openai) | Partly: docs give the relative path /keys; full address console.groq.com/keys inferred |
| Together AI | https://api.together.ai/v1 | Verified (docs.together.ai OpenAI compatibility) | Verified |
| Mistral | https://api.mistral.ai/v1 | Verified via search results of docs.mistral.ai (the fetched quickstart page did not state it) | Partly: docs point to console.mistral.ai (Studio) |
| xAI | https://api.x.ai/v1 | Verified (docs.x.ai, now docs.grok.com) | Verified (console.x.ai/team/default/api-keys) |
| Anthropic | https://api.anthropic.com/v1 | Verified (platform.claude.com OpenAI SDK compatibility page). Docs say it is meant for testing, not production. Its `response_format` accepts only json_schema, which we do not send; newer Claude models reject temperature below 1, which the 400-retry covers. | Verified (link on the same page) |

Model names are never prefilled: the learner copies one from the provider's model list. Preset addresses can go stale; the learner can always edit the address.

## Not verified live

No request was sent to any provider (no keys, no live model calls). Nothing here proves a given key works.

## Two model roles and the lessons switch

Each provider can hold two models. "Questions and checks model" (the fast one) does the helper work: more questions, checking answers, judging, glosses, stories. "Lessons and diagnosis model" (the strong one, optional) writes lessons, outlines, re-explanations and diagnoses. If you set only one model, it does both jobs.

The switch "Use the best model for lessons" (on by default, header `x-learnos-best-lessons`) makes the lessons model write the first version of every lesson, rung 0 included, and Saver mode never demotes it. Saver mode then only trims helper calls and extras. Turn the switch off for the older rule: the lessons model writes only deep first lessons and diagnoses. It uses more quota and is a little slower.

Gemini: the lessons model defaults to `gemini-flash-latest`. Set another (for example `gemini-pro-latest`) in Settings, or with `GEMINI_STRONG_MODEL` in `.env.local` (hosted: header `x-learnos-gemini-strong-model`, one name). It is tried first, with the usual Gemini list as fallback.

## Auto models (OpenRouter, NVIDIA)

In Settings, "Models: Auto (recommended)" saves the model value `auto`. The server then finds free models itself, so you do not type model names. "I choose" keeps the typed model names. Google Gemini is unchanged.

Free models can be slower, have daily limits, and the provider may use your text to improve its models. A paid key in the lessons model box gives better lessons.

Free-tier limits (approximate, check each provider's own page, they change):
- OpenRouter free models: about 20 requests per minute and about 50 per day until credits are bought. Spreading calls over several free models does not multiply the quota.
- NVIDIA: limits depend on the account; check build.nvidia.com.

TO VERIFY (not checked by us): Google's Gemini API terms may require users to be 18 or older and, on unpaid use, may use prompts to improve products. Check Google's current terms before letting minors use a Gemini key.

Never paste keys into chat or issues. Keys go only in Settings.

On a local copy `/api/status` returns `picked` (the models the server last chose). When hosted it hides `picked` and the model names, because they are shared between users (`server/api.ts`, status route).

## Writer / worker provider

One provider can write the lessons while another does the cheap checks. Writer calls are lessons, outlines, re-explanations and diagnoses. Worker calls are check, judge, same-question, bridge and explain-back. Set them in Settings (headers `x-learnos-writer-provider` and `x-learnos-worker-provider`, sent by `src/keys.ts`) or in `.env.local` with `LEARNOS_WRITER_PROVIDER` and `LEARNOS_WORKER_PROVIDER`. A value that is not a known provider is ignored. A guest on a tablet cannot choose which of the owner's keys is used.

## Key tiers, spend and data use

Added 2026-12-12 from the vendors' own docs. The app keeps one small file `learnos-tier.json` in the data folder (mode 600). Keys are identified there only by the first 16 hex characters of SHA-256(key); no key is stored or returned.

| Provider | How the tier is known | Source label in Settings |
|---|---|---|
| OpenRouter | The app asks `GET https://openrouter.ai/api/v1/key` when a key is added and at most once a day (8 s timeout, one try, a failure is not retried for an hour). `is_free_tier` is true when the account never bought credits. | "reported by OpenRouter" |
| Google Gemini | No API shows the tier; it is visible only in Google AI Studio (Projects, Billing). You set "Billing is on for this key's project" per key; the default is off, treated as free. If it is on and 3 or more quota 429s happen in one day, Settings says the errors look like free-tier limits, labelled as an inference, and the key is treated as free for that day. | "you said" / "observed" |
| NVIDIA | build.nvidia.com keys are trial keys: limits not published, terms say not for production use. | "trial" |
| Other (OpenAI-compatible) | Not known; same switch as Gemini. | "you said" |

OpenRouter free models (":free"): 20 requests per minute; 50 per day if you have bought fewer than 10 credits ever, 1000 per day with 10 or more. The key endpoint does not state all-time credits, so Settings shows "20/min; 50/day, or 1000/day if you've bought 10+ credits". Sources: https://openrouter.ai/docs/api-reference/limits and https://openrouter.ai/docs/api-reference/api-keys (key endpoint).

What the app does with a paid key (`tierPolicy` in `server/tier.ts`): paid keys may use the strong model automatically, run up to 4 calls at once and ask for longer output. Free or unknown keys: no automatic strong model (one you picked yourself is still used), 2 calls at once, normal output length.

Data use (shown in Settings next to each key):
- Free Gemini: Google may use what you send and receive to improve its products, and human reviewers may read it (terms effective 23 March 2026). Do not paste private material. Paid Gemini: not used to improve Google's products; kept for a limited time for abuse checks. Source: https://ai.google.dev/gemini-api/terms
- OpenRouter: depends on the model's provider; check your OpenRouter privacy settings.
- NVIDIA trial: for trying out, not for production.

Spending cap: Settings has a daily cap in US dollars (default off). Cost = tokens times the model's price per 1M tokens, from OpenRouter discovery or a small table of approximate Gemini prices in `server/models.ts` (https://ai.google.dev/pricing). Cached input tokens are counted at full price. Models without a known price count tokens only, so the cap is a guide, not a bill. At the cap, calls stop with code COST_CAP (HTTP 429). The existing daily token limit is unchanged.

## Source licences

DRAFT, needs lawyer review. These notes are not legal advice.
- OpenStax: the licence differs by book (many are CC BY, some are CC BY-NC-SA). The app reads each book's licence from OpenStax's catalogue and shows it on the source.
- MIT OpenCourseWare content is CC BY-NC-SA. The app links to it and does not copy it.
- Semantic Scholar: its terms allow non-commercial and educational use with a link back to the source.
- Wikipedia text is CC BY-SA: share-alike, with credit to the page.
- CC BY-NC-SA means non-commercial only. These terms matter if the app is ever funded or sold, so check them again then.
