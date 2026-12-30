import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { formatCredits } from '#/server/crypto'

export const Route = createFileRoute('/v1/open/wallet/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'wallet:read' })
          return jsonOk({
            balanceCents: user.balanceCents,
            balanceFormatted: formatCredits(user.balanceCents),
          })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
