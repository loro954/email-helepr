import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, testMailServer } from '#/server/services'

export const Route = createFileRoute('/v1/open/servers/$serverId/test')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const id = Number(params.serverId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid serverId.', 400, 'INVALID_ID')
          return jsonOk(await testMailServer(user.id, id))
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
