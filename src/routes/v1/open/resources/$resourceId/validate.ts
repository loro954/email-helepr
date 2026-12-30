import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, validateResource } from '#/server/services'

export const Route = createFileRoute('/v1/open/resources/$resourceId/validate')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const id = Number(params.resourceId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid resourceId.', 400, 'INVALID_ID')
          return jsonOk(await validateResource(user.id, id))
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
