import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { createOrder } from '#/server/services'

const batchSchema = z.object({
  items: z
    .array(
      z.object({
        projectId: z.number().int().positive(),
        emailSuffix: z.string().min(3).max(120).optional(),
      }),
    )
    .min(1)
    .max(10),
})

export const Route = createFileRoute('/v1/open/orders/batch')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'orders:write' })
          const body = batchSchema.parse(await request.json())
          const results = body.items.map((item) => {
            try {
              const order = createOrder({
                userId: user.id,
                projectId: item.projectId,
                emailSuffix: item.emailSuffix,
              })
              return { ok: true, order }
            } catch (e) {
              return { ok: false, error: e instanceof Error ? e.message : 'Failed to create order' }
            }
          })
          return jsonOk({ items: results })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
