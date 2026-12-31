import { createFileRoute } from '@tanstack/react-router'
import { jsonError, jsonOk } from '#/server/auth'
import { constantTimeEqual } from '#/server/crypto'
import { parseInboundWebhookPayload, readInboundRequestBody } from '#/server/inbound-adapters'
import { AppError, ingestInboundEmail } from '#/server/services'

export const Route = createFileRoute('/v1/inbound/webhook')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const configuredSecret = process.env.INBOUND_WEBHOOK_SECRET
          if (configuredSecret) {
            const provided = request.headers.get('x-webhook-secret') ?? ''
            if (!provided || !constantTimeEqual(provided, configuredSecret)) {
              throw new AppError('Invalid webhook secret.', 401, 'INVALID_WEBHOOK_SECRET')
            }
          } else if (process.env.NODE_ENV === 'production') {
            throw new AppError('INBOUND_WEBHOOK_SECRET must be configured in production.', 503, 'WEBHOOK_NOT_CONFIGURED')
          }

          const rawBody = await readInboundRequestBody(request)
          const email = parseInboundWebhookPayload(rawBody)
          const svixId = request.headers.get('svix-id')?.trim() || null
          const externalMessageId = email.externalMessageId ?? (svixId ? `svix:${svixId}` : null)
          const result = ingestInboundEmail({
            toAddress: email.toAddress,
            fromAddress: email.fromAddress,
            subject: email.subject,
            bodyText: email.bodyText,
            bodyHtml: email.bodyHtml,
            orderNo: email.orderNo,
            externalMessageId,
          })
          return jsonOk({ provider: email.provider, ...result }, result.deduplicated ? 200 : 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
