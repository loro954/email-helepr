import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, deleteResource } from '#/server/services'

export const Route = createFileRoute('/v1/open/resources/$resourceId/')({
  server: {
    handlers: {
      DELETE: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const id = Number(params.resourceId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid resourceId.', 400, 'INVALID_ID')
          deleteResource(user.id, id)
          return jsonOk({ ok: true })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
