import { createFileRoute } from '@tanstack/react-router'
import { adminGetStats } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'

export const Route = createFileRoute('/v1/admin/overview')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          return jsonOk({ stats: adminGetStats() })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
