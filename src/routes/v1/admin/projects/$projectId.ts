import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { adminUpdateProject } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'
import { AppError } from '#/server/services'

const patchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  category: z.string().min(1).max(40).optional(),
  description: z.string().min(1).max(280).optional(),
  priceCents: z.number().int().min(0).max(1_000_000).optional(),
  matchRegex: z.string().max(200).optional(),
  timeoutSec: z.number().int().min(30).max(86400).optional(),
  supplyMode: z.enum(['public_only', 'private_only', 'mixed']).optional(),
  isActive: z.boolean().optional(),
})

export const Route = createFileRoute('/v1/admin/projects/$projectId')({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const id = Number(params.projectId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid projectId.', 400, 'INVALID_ID')
          const body = patchSchema.parse(await request.json())
          return jsonOk({ project: adminUpdateProject(id, body) })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
