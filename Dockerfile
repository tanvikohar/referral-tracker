# syntax=docker/dockerfile:1
# Built from the repo root, because the image holds both server/ and web/.

# ---- Stage 1: compile TypeScript (needs dev dependencies like tsc) ----
FROM node:24-alpine AS build
WORKDIR /app

# Copy only the dependency manifests first. Docker caches each step, so
# `npm ci` reruns only when dependencies change, not on every code edit.
COPY server/package.json server/package-lock.json ./
RUN npm ci

COPY server/tsconfig.json server/tsconfig.build.json ./
COPY server/src ./src
RUN npm run build

# ---- Stage 2: build the React app into plain HTML, CSS and JavaScript ----
FROM node:24-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/index.html web/vite.config.ts web/tsconfig.json ./
COPY web/src ./src
RUN npm run build

# ---- Stage 3: the image that actually runs ----
# Starts fresh: no TypeScript compiler, no test tools, no source files.
# Smaller image, and less code an attacker could use.
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
# The migration runner reads these at startup (see CMD).
COPY server/migrations ./migrations
# Express serves this folder, so the page and the API share one address.
COPY --from=web /web/dist ./web
ENV WEB_DIR=/app/web

# Don't run as root: if the app is ever compromised, the attacker gets an
# unprivileged user inside the container, not root.
USER node

# Documentation only: the app listens on $PORT (Render sets 10000; default 3000).
EXPOSE 3000

# Docker (and docker compose --wait) uses this to know the app is ready.
# /health also checks the database, so "healthy" means it can serve requests.
HEALTHCHECK --interval=5s --timeout=3s --start-period=5s --retries=5 \
  CMD node -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# 1. Apply any new migrations. It's a no-op when the schema is up to date,
#    and an advisory lock makes simultaneous starts safe. If it fails, the
#    server never starts, so new code never runs against an old schema.
# 2. `exec` replaces the shell with node, so node becomes the main process
#    and receives SIGTERM from `docker stop` or a Render deploy directly,
#    and server.ts shuts down gracefully. (`npm start` would sit in between
#    and not pass the signal on reliably.)
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/server.js"]
