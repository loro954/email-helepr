import { createFileRoute } from '@tanstack/react-router'
import { adminDeleteAnnouncement } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'
import { AppError } from '#/server/services'

export const Route = createFileRoute('/v1/admin/announcements/$announcementId')({
  server: {
    handlers: {
      DELETE: async ({ request, params }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const id = Number(params.announcementId)
          if (!Number.isInteger(id) || id <= 0) throw new AppError('Invalid announcementId.', 400, 'INVALID_ID')
          adminDeleteAnnouncement(id)
          return jsonOk({ ok: true })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
