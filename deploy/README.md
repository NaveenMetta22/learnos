# deploy/

Docker Compose: the app (Express, `server/main.ts`) behind Caddy with automatic TLS. Not yet run on a real domain; see `../docs/DEPLOY.md` for what is verified.

1. Create `deploy/.env` (never committed): `DOMAIN=learn.example.com`, optionally `METRICS_TOKEN`, `LEARNOS_USER_CAP` (default 300 model calls per key per day), `VITE_GOOGLE_CLIENT_ID`.
2. Point the domain's DNS at the server, open ports 80 and 443.
3. `docker compose up -d --build` from `deploy/`.

Beta limits, on purpose: there is no Postgres yet. The sealed answer file (`learnos-keys.json`) lives on the `data` volume, so it survives restarts but is a single file on one machine. Back that volume up if you care about lessons already handed out. Learners' model keys are never stored on the server: the browser sends them with each request.
