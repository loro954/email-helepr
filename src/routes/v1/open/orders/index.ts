import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { createOrder, listOrders } from '#/server/services'

const createOrderSchema = z.object({
  projectId: z.number().int().positive(),
  emailSuffix: z.string().min(3).max(120).optional(),
})

export const Route = createFileRoute('/v1/open/orders/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'orders:read' })
          const status = new URL(request.url).searchParams.get('status') ?? undefined
          return jsonOk({ items: listOrders(user.id, status) })
        } catch (err) {
          return jsonError(err)
        }
      },
      POST: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'orders:write' })
          const url = new URL(request.url)
          const serviceMode = url.searchParams.get('serviceMode') === 'mail' ? 'mail' : 'code'
          const supplyParam = url.searchParams.get('supply')
          const supply = supplyParam === 'private_only' || supplyParam === 'mixed' ? supplyParam : 'public_only'
          const idempotencyKey = request.headers.get('idempotency-key')
          const body = createOrderSchema.parse(await request.json())
          const order = createOrder({
            userId: user.id,
            projectId: body.projectId,
            emailSuffix: body.emailSuffix,
            serviceMode,
            supply,
            idempotencyKey,
          })
          return jsonOk(order, 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
