import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { adminUpdateUser } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'
import { AppError } from '#/server/services'

const patchSchema = z.object({
  role: z.enum(['user', 'admin']).optional(),
  adjustBalanceCents: z.number().int().min(-10_000_000).max(10_000_000).optional(),
  note: z.string().max(200).optional(),
})

export const Route = createFileRoute('/v1/admin/users/$userId')({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const id = Number(params.userId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid userId.', 400, 'INVALID_ID')
          const body = patchSchema.parse(await request.json())
          return jsonOk({ user: adminUpdateUser({ userId: id, ...body }) })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
