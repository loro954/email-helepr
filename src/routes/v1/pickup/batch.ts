import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { pickupMessages } from '#/server/services'

const batchPickupSchema = z.object({
  orderNos: z.array(z.string().min(3)).min(1).max(20),
})

export const Route = createFileRoute('/v1/pickup/batch')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'pickup:read' })
          const body = batchPickupSchema.parse(await request.json())
          const items = body.orderNos.map((orderNo) => {
            try {
              const res = pickupMessages(user.id, { orderNo })
              return { orderNo, ok: true, ...res }
            } catch (e) {
              return { orderNo, ok: false, error: e instanceof Error ? e.message : 'Not found' }
            }
          })
          return jsonOk({ items })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
