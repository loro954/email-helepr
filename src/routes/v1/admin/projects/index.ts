import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { adminCreateProject, adminListProjects } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'

const createSchema = z.object({
  slug: z.string().min(2).max(60),
  name: z.string().min(1).max(80),
  category: z.string().min(1).max(40),
  description: z.string().min(1).max(280),
  iconKey: z.string().max(32).optional(),
  priceCents: z.number().int().min(0).max(1_000_000),
  matchRegex: z.string().max(200).optional(),
  timeoutSec: z.number().int().min(30).max(86400).optional(),
  supplyMode: z.enum(['public_only', 'private_only', 'mixed']).optional(),
  isActive: z.boolean().optional(),
})

export const Route = createFileRoute('/v1/admin/projects/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          return jsonOk({ items: adminListProjects() })
        } catch (err) {
          return jsonError(err)
        }
      },
      POST: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const body = createSchema.parse(await request.json())
          return jsonOk({ project: adminCreateProject(body) }, 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
