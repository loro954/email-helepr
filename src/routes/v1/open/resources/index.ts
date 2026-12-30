import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { listResources } from '#/server/services'

export const Route = createFileRoute('/v1/open/resources/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:read' })
          const type = new URL(request.url).searchParams.get('type') ?? undefined
          return jsonOk({ items: listResources(user.id, type) })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
