import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { createDomain, listDomains } from '#/server/services'

const domainSchema = z.object({
  domain: z.string().min(3).max(120),
  catchAll: z.boolean().default(true),
})

export const Route = createFileRoute('/v1/open/domains/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:read' })
          return jsonOk({ items: listDomains(user.id) })
        } catch (err) {
          return jsonError(err)
        }
      },
      POST: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const body = domainSchema.parse(await request.json())
          return jsonOk({ domain: createDomain(user.id, body.domain, body.catchAll) }, 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
