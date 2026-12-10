# syntax=docker/dockerfile:1.7
# Multi-stage build for Folio (Next.js standalone output).

FROM node:24-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# ── Dependencies ──
FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

# ── Build (also used by `docker compose run migrate`) ──
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Build-time placeholders only; real values are injected at runtime.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build \
    BETTER_AUTH_SECRET=build-time-placeholder-secret \
    FILE_SIGNING_SECRET=build-time-placeholder-secret
RUN npm run build

# ── Runtime ──
FROM base AS runner
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 STORAGE_LOCAL_DIR=/data/storage
RUN groupadd -r folio && useradd -r -g folio folio && mkdir -p /data/storage && chown -R folio:folio /data
COPY --from=build --chown=folio:folio /app/.next/standalone ./
COPY --from=build --chown=folio:folio /app/.next/static ./.next/static
COPY --from=build --chown=folio:folio /app/public ./public
# Server-side PDF processing needs pdf.js data files and the native canvas binding.
COPY --from=build --chown=folio:folio /app/node_modules/pdfjs-dist ./node_modules/pdfjs-dist
COPY --from=build --chown=folio:folio /app/node_modules/@napi-rs ./node_modules/@napi-rs
USER folio
EXPOSE 3000
VOLUME ["/data/storage"]
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
