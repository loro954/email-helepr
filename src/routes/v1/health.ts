import { createFileRoute } from '@tanstack/react-router'
import { jsonOk } from '#/server/auth'

export const Route = createFileRoute('/v1/health')({
  server: {
    handlers: {
      GET: async () =>
        jsonOk({
          status: 'ok',
          runtime: `bun-${typeof Bun !== 'undefined' ? Bun.version : 'node'}`,
          timestamp: new Date().toISOString(),
        }),
    },
  },
})
