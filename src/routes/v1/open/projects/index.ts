import { createFileRoute } from '@tanstack/react-router'
import { jsonError, jsonOk } from '#/server/auth'
import { listProjects } from '#/server/services'

export const Route = createFileRoute('/v1/open/projects/')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url)
          const q = url.searchParams.get('q') ?? undefined
          const category = url.searchParams.get('category') ?? undefined
          return jsonOk({ items: listProjects(q, category) })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
