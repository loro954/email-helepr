import { OPENAPI_ENDPOINTS } from '../shared/openapi'

export { OPENAPI_ENDPOINTS }

export function buildOpenApiDocument(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const ep of OPENAPI_ENDPOINTS) {
    const cleanPath = ep.path
    if (!paths[cleanPath]) paths[cleanPath] = {}
    paths[cleanPath][ep.method.toLowerCase()] = {
      operationId: ep.id,
      tags: [ep.group],
      summary: ep.summary,
      description: ep.description,
      security: ep.authRequired ? [{ bearerAuth: [] }] : [],
      parameters: (ep.queryParams ?? []).map((p) => ({
        name: p.name,
        in: 'query',
        required: Boolean(p.required),
        description: p.description,
        schema: { type: p.type, example: p.example },
      })),
      ...(ep.sampleBody
        ? {
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  example: ep.sampleBody,
                },
              },
            },
          }
        : {}),
      responses: {
        '200': {
          description: 'Success',
          content: {
            'application/json': {
              example: ep.sampleResponse,
            },
          },
        },
      },
    }
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'ReMail Open API',
      version: '1.0.0',
      description: 'Unified mailbox aggregation, OTP code pickup, resource management, and wallet API.',
    },
    servers: [{ url: origin, description: 'Current server' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'API Key (rm_live_...)',
        },
      },
    },
    paths,
  }
}
