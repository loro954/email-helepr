import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, verifyDomain } from '#/server/services'

export const Route = createFileRoute('/v1/open/domains/$domainId/verify')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const id = Number(params.domainId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid domainId.', 400, 'INVALID_ID')
          return jsonOk(await verifyDomain(user.id, id))
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
