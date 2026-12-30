import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { adminDeleteResource, adminUpdateResourceStatus } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'
import { AppError } from '#/server/services'

const patchSchema = z.object({
  status: z.enum(['valid', 'pending', 'invalid', 'leased']),
  isPublic: z.boolean().optional(),
})

export const Route = createFileRoute('/v1/admin/resources/$resourceId')({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const id = Number(params.resourceId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid resourceId.', 400, 'INVALID_ID')
          const body = patchSchema.parse(await request.json())
          return jsonOk({ resource: adminUpdateResourceStatus(id, body.status, body.isPublic) })
        } catch (err) {
          return jsonError(err)
        }
      },
      DELETE: async ({ request, params }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const id = Number(params.resourceId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid resourceId.', 400, 'INVALID_ID')
          adminDeleteResource(id)
          return jsonOk({ ok: true })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
