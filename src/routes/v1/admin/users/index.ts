import { createFileRoute } from '@tanstack/react-router'
import { adminListUsers } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'

export const Route = createFileRoute('/v1/admin/users/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          return jsonOk({ items: adminListUsers() })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
