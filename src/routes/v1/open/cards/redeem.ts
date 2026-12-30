import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { redeemCardKey } from '#/server/services'

const redeemSchema = z.object({
  code: z.string().min(3).max(64),
})

export const Route = createFileRoute('/v1/open/cards/redeem')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'wallet:write' })
          const body = redeemSchema.parse(await request.json())
          return jsonOk(redeemCardKey(user.id, body.code))
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
