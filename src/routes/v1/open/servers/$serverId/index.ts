import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, deleteMailServer, updateMailServer } from '#/server/services'

const patchSchema = z.object({
  pollingEnabled: z.boolean().optional(),
  useTls: z.boolean().nullable().optional(),
})

export const Route = createFileRoute('/v1/open/servers/$serverId/')({
  server: {
    handlers: {
      PATCH: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const id = Number(params.serverId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid serverId.', 400, 'INVALID_ID')
          const body = patchSchema.parse(await request.json())
          return jsonOk({ server: updateMailServer(user.id, id, body) })
        } catch (err) {
          return jsonError(err)
        }
      },
      DELETE: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'resources:write' })
          const id = Number(params.serverId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid serverId.', 400, 'INVALID_ID')
          deleteMailServer(user.id, id)
          return jsonOk({ ok: true })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
