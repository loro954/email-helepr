import { createFileRoute } from '@tanstack/react-router'
import { jsonError, jsonOk } from '#/server/auth'
import { AppError, getProjectById } from '#/server/services'

export const Route = createFileRoute('/v1/open/projects/$projectId')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const id = Number(params.projectId)
          if (!Number.isInteger(id) || id <= 0) {
            throw new AppError('Invalid projectId.', 400, 'INVALID_PROJECT_ID')
          }
          const project = getProjectById(id)
          if (!project) throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND')
          return jsonOk({ project })
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
