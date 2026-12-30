import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { adminCreateAnnouncement } from '#/server/admin-services'
import { authenticateRequest, jsonError, jsonOk, requireAdmin } from '#/server/auth'
import { listAnnouncements } from '#/server/services'

const createSchema = z.object({
  titleEn: z.string().min(1).max(160),
  titleZh: z.string().min(1).max(160),
  bodyEn: z.string().min(1).max(1000),
  bodyZh: z.string().min(1).max(1000),
  status: z.enum(['active', 'notice']).optional(),
})

export const Route = createFileRoute('/v1/admin/announcements/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          return jsonOk({ items: listAnnouncements() })
        } catch (err) {
          return jsonError(err)
        }
      },
      POST: async ({ request }) => {
        try {
          const { user, apiKey } = authenticateRequest(request)
          requireAdmin(user, apiKey)
          const body = createSchema.parse(await request.json())
          return jsonOk({ announcement: adminCreateAnnouncement(body) }, 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
