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
