import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { adminImportPublicResources } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'
import type { ResourceType } from '#/shared/types'

const importSchema = z.object({
  type: z.enum(['microsoft', 'icloud', 'domain', 'proto']),
  content: z.string().min(3).max(100_000),
  markValid: z.boolean().optional(),
})

export const Route = createFileRoute('/v1/admin/resources/imports')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const body = importSchema.parse(await request.json())
          return jsonOk(adminImportPublicResources(user.id, body.content, body.type as ResourceType, body.markValid ?? true), 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
