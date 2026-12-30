import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { adminListCardKeys, adminMintCardKeys } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'

const mintSchema = z.object({
  count: z.number().int().min(1).max(100),
  amountCents: z.number().int().min(1).max(10_000_000),
  prefix: z.string().min(1).max(8).optional(),
})

export const Route = createFileRoute('/v1/admin/cards/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          return jsonOk({ items: adminListCardKeys() })
        } catch (err) {
          return jsonError(err)
        }
      },
      POST: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const body = mintSchema.parse(await request.json())
          return jsonOk({ items: adminMintCardKeys(body) }, 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
