import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'

export const Route = createFileRoute('/v1/open/apikey/profile')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          return jsonOk({ user, apiKey })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
