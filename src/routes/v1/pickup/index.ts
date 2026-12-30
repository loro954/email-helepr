import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, pickupMessages } from '#/server/services'

export const Route = createFileRoute('/v1/pickup/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'pickup:read' })
          const url = new URL(request.url)
          const orderNo = url.searchParams.get('orderNo') ?? undefined
          const email = url.searchParams.get('email') ?? undefined
          if (!orderNo && !email) {
            throw new AppError('Provide either orderNo or email query parameter.', 400, 'MISSING_QUERY')
          }
          return jsonOk(pickupMessages(user.id, { orderNo, email }))
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
