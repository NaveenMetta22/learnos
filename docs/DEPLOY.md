# Deployment

## What exists now

- `server/main.ts`: Express server. Serves `dist/` with SPA fallback, mounts `/api/*` through `handleApi` (the same handler the Vite dev plugin uses), gzip, security headers (CSP, nosniff, no-referrer, empty Permissions-Policy, HSTS when `HSTS=1`), request log without bodies, query strings or IPs, graceful shutdown.
- Run: `npm run build` then `npm run start` (port 8787, `127.0.0.1` unless `HOST=0.0.0.0`).
- Hosted mode (`HOSTED=1` on the server, `VITE_HOSTED=1` at build): each learner's model keys stay in their browser (`localStorage` key `learnos.keys`, not yet encrypted) and travel as `x-learnos-*` headers on their own `/api` requests. The server uses them for that request only. `/api/keys` and `/api/config` return 404 and server-side `.env` keys are ignored.
- Another provider (hosted): the learner's own OpenAI-compatible endpoint arrives per request in headers `x-learnos-custom-key`, `-base`, `-model`, `-strong-model` (same per-request handling and log scrubbing as the other keys, nothing stored). The server connects out to that address, so the host needs normal outbound HTTPS; as defence in depth also block private ranges and the cloud metadata address (169.254.169.254) at the network or container level. OpenRouter and NVIDIA take `x-learnos-openrouter-strong-model` / `x-learnos-nvidia-strong-model`. Dev: `.env.local` keys `CUSTOM_BASE_URL`, `CUSTOM_API_KEY`, `CUSTOM_MODEL`, `CUSTOM_STRONG_MODEL`, `OPENROUTER_STRONG_MODEL`, `NVIDIA_STRONG_MODEL`. See `docs/PROVIDERS.md`.
- Limits (hosted): per-IP request rate (salted hash, in memory, rotated daily, `LEARNOS_IP_RATE`, default 60 a minute), per-key daily model-call cap (`LEARNOS_USER_CAP`, default 300). `GET /healthz`, `GET /api/status`, `GET /metrics` (only with `METRICS_TOKEN`, sent as header `x-metrics-token`).
- Env: `PORT`, `HOST`, `HOSTED`, `ALLOWED_ORIGINS` (comma list, required when hosted), `TRUST_PROXY`, `HSTS`, `METRICS_TOKEN`, `LEARNOS_KEYS_FILE`.
- `deploy/`: Dockerfile (node:25-slim, non-root, healthcheck), `docker-compose.yml` (app + Caddy with automatic TLS), `Caddyfile`. The Docker build has not been run yet (no Docker daemon was available when written).
- Tests: `server/hosted.test.ts` (key isolation and no-leak; `server/custom.test.ts` for the custom-provider URL validator, redirects, size cap, chain order, strong tier, caps, origin allow-list, keys endpoint disabled). Smoke-tested locally with `HOSTED=1`.

```
Browser -> Caddy (TLS) -> Express (server/main.ts) -> AI providers, Wikipedia, OpenAlex
                              '-> sealed answers file on a volume
```

## Not built yet

- Postgres. For the beta the sealed answers file sits on a Docker volume (single machine, no replication).
- Cloudflare in front, nightly backups, encryption of keys in the browser, a real login (limits are per IP hash and per key hash only), staging and CD, an external security review.
- Per-learner cooldowns: the hosted per-model "busy" cooldown is turned off, so one learner's quota error cannot slow another.

## Before launch

Review provider terms and the age rule with a lawyer (see `CONDOM-REPORT.md`), run the Docker build and a real-domain TLS test, and check the CSP in a real browser (Google sign-in, Drive backup).

## Home network sharing is not for the internet

`npm run tablet` (owner and guest codes, see the README) is for a home network only. Do not forward a port to it or put it on a public address. To serve people over the internet, run hosted mode (`HOSTED=1`, `ALLOWED_ORIGINS=https://your.domain`): every visitor brings their own key and keeps their own data in their browser, and the server must sit behind HTTPS (a reverse proxy, or a tunnel).
