import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, getOrderByNo } from '#/server/services'

export const Route = createFileRoute('/v1/open/orders/$orderNo')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'orders:read' })
          const order = getOrderByNo(user.id, params.orderNo)
          if (!order) throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND')
          return jsonOk({ order })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
