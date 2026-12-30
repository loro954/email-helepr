import { createFileRoute } from '@tanstack/react-router'
import { jsonOk } from '#/server/auth'
import { buildOpenApiDocument } from '#/server/openapi'

export const Route = createFileRoute('/v1/openapi.json')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const origin = new URL(request.url).origin
        return jsonOk(buildOpenApiDocument(origin))
      },
    },
  },
})
