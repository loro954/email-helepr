import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { createMailServer, listMailServers } from '#/server/services'

const serverSchema = z.object({
  name: z.string().min(1).max(80),
  host: z.string().min(3).max(120),
  port: z.number().int().min(1).max(65535).default(993),
  protocol: z.enum(['imap', 'pop3', 'webhook', 'inbound_smtp']).default('imap'),
  username: z.string().min(1).max(120),
  secret: z.string().max(512).optional(),
})

export const Route = createFileRoute('/v1/open/servers/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:read' })
          return jsonOk({ items: listMailServers(user.id) })
        } catch (err) {
          return jsonError(err)
        }
      },
      POST: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const body = serverSchema.parse(await request.json())
          return jsonOk({ server: createMailServer(user.id, body) }, 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
