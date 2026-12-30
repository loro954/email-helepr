import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { jsonError, jsonOk } from '#/server/auth'
import { AppError, ingestInboundEmail } from '#/server/services'

const inboundSchema = z.object({
  to: z.string().email(),
  from: z.string().min(1),
  subject: z.string().default(''),
  text: z.string().default(''),
  html: z.string().nullable().optional(),
  orderNo: z.string().nullable().optional(),
})

export const Route = createFileRoute('/v1/inbound/webhook')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const configuredSecret = process.env.INBOUND_WEBHOOK_SECRET
          if (configuredSecret) {
            const provided = request.headers.get('x-webhook-secret')
            if (provided !== configuredSecret) {
              throw new AppError('Invalid webhook secret.', 401, 'INVALID_WEBHOOK_SECRET')
            }
          }
          const body = inboundSchema.parse(await request.json())
          const result = ingestInboundEmail({
            toAddress: body.to,
            fromAddress: body.from,
            subject: body.subject,
            bodyText: body.text,
            bodyHtml: body.html,
            orderNo: body.orderNo,
          })
          return jsonOk(result, 201)
        } catch (err) {
          return jsonError(err)
        }
      },
    },
  },
})
