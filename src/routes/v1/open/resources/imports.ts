import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { importResourcesFromText } from '#/server/services'

const importSchema = z.object({
  type: z.enum(['microsoft', 'icloud', 'domain', 'proto']).default('microsoft'),
  content: z.string().min(3).max(50000),
})

export const Route = createFileRoute('/v1/open/resources/imports')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const body = importSchema.parse(await request.json())
          return jsonOk(importResourcesFromText(user.id, body.content, body.type), 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
