# Stage 1: Install dependencies & build unified TanStack Start bundle
FROM oven/bun:1.2 AS builder
WORKDIR /app

COPY package.json ./
RUN bun install

COPY . .
RUN bun run build

# Stage 2: Minimal production runtime
FROM oven/bun:1.2 AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_PATH=/data/remail.sqlite

COPY package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/server ./src/server
COPY --from=builder /app/src/shared ./src/shared

RUN mkdir -p /data && chown -R bun:bun /data /app
USER bun

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["bun", "server.ts"]
