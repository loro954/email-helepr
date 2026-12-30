import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { listWalletTransactions } from '#/server/services'

export const Route = createFileRoute('/v1/open/wallet/transactions')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'wallet:read' })
          return jsonOk({ items: listWalletTransactions(user.id) })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
