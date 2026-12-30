import { createFileRoute } from '@tanstack/react-router'
import { adminListPublicResources } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'

export const Route = createFileRoute('/v1/admin/resources/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          return jsonOk({ items: adminListPublicResources() })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
