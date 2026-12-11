# Build from the repo root: docker build -f deploy/Dockerfile .  (docker-compose.yml does this)
# Node 25 runs .ts files directly (type stripping), so there is no server build step.
FROM node:25-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
# VITE_HOSTED=1: learners keep their own model keys in the browser; the server never stores them.
ARG VITE_HOSTED=1
ARG VITE_GOOGLE_CLIENT_ID=
ENV VITE_HOSTED=$VITE_HOSTED VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
RUN npx vite build

FROM node:25-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:25-slim
WORKDIR /app
ENV NODE_ENV=production HOSTED=1 HOST=0.0.0.0 PORT=8787 LEARNOS_KEYS_FILE=/data/learnos-keys.json
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
COPY src ./src
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/main.ts"]
