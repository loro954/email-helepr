# Stage 1: Install full dependencies & build unified TanStack Start + server bundles
FROM oven/bun:1 AS builder
WORKDIR /app

COPY package.json ./
RUN bun install

COPY . .
RUN bun run build \
 && bun build server.ts --target=bun --outfile=server.js --external=./dist/server/server.js

# Stage 2: Install production-only dependencies
FROM oven/bun:1 AS prod-deps
WORKDIR /app

COPY package.json ./
RUN bun install --production

# Stage 3: Minimal production runtime (compiled output only, no src/ or *.ts)
FROM oven/bun:1 AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_PATH=/data/remail.sqlite

COPY --chown=bun:bun package.json ./
COPY --from=prod-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=builder --chown=bun:bun /app/dist ./dist
COPY --from=builder --chown=bun:bun /app/server.js ./server.js

RUN mkdir -p /data && chown bun:bun /data /app
USER bun

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bun", "server.js"]
