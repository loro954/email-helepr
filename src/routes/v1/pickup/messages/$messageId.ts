import { createFileRoute } from '@tanstack/react-router'
import { authenticateRequest, jsonError, jsonOk } from '#/server/auth'
import { AppError, getMessageDetail } from '#/server/services'

export const Route = createFileRoute('/v1/pickup/messages/$messageId')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const { user } = authenticateRequest(request, { scope: 'pickup:read' })
          const id = Number(params.messageId)
          if (!Number.isInteger(id) || id <= 0) {
            throw new AppError('Invalid messageId.', 400, 'INVALID_MESSAGE_ID')
          }
          const message = getMessageDetail(user.id, id)
          if (!message) throw new AppError('Message not found.', 404, 'MESSAGE_NOT_FOUND')
          return jsonOk({ message })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
