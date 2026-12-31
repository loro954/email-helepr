import { z } from 'zod'

export interface NormalizedInboundEmail {
  provider: 'generic' | 'resend' | 'mailgun' | 'cloudflare_mime'
  toAddress: string
  fromAddress: string
  subject: string
  bodyText: string
  bodyHtml: string | null
  orderNo: string | null
  externalMessageId: string | null
}

function normalizeMessageId(raw: string | null | undefined, prefix: string): string | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/^<+|>+$/g, '').trim()
  return trimmed ? `${prefix}:${trimmed}` : null
}

const genericSchema = z.object({
  to: z.string().email(),
  from: z.string().min(1),
  subject: z.string().default(''),
  text: z.string().default(''),
  html: z.string().nullable().optional(),
  orderNo: z.string().nullable().optional(),
  messageId: z.string().optional(),
  externalMessageId: z.string().optional(),
})

const resendSchema = z.object({
  id: z.string().optional(),
  type: z.literal('email.received').optional(),
  data: z.object({
    email_id: z.string().optional(),
    message_id: z.string().optional(),
    to: z.union([z.string().email(), z.array(z.string().email()).min(1)]),
    from: z.string().min(1),
    subject: z.string().default(''),
    text: z.string().optional(),
    html: z.string().nullable().optional(),
  }),
})

const mailgunSchema = z.object({
  recipient: z.string().email(),
  sender: z.string().min(1),
  subject: z.string().default(''),
  'body-plain': z.string().default(''),
  'body-html': z.string().nullable().optional(),
  'Message-Id': z.string().optional(),
  'message-id': z.string().optional(),
})

const rawMimeSchema = z.object({
  raw: z.string().min(1),
  to: z.string().email().optional(),
  from: z.string().min(1).optional(),
  orderNo: z.string().nullable().optional(),
  messageId: z.string().optional(),
  externalMessageId: z.string().optional(),
})

function extractEmailAddress(headerValue: string): string {
  const angleMatch = headerValue.match(/<([^<>@\s]+@[^<>@\s]+)>/)
  if (angleMatch?.[1]) return angleMatch[1].trim().toLowerCase()
  const bareMatch = headerValue.match(/[^\s,<>]+@[^\s,<>]+/)
  return bareMatch ? bareMatch[0].trim().toLowerCase() : headerValue.trim().toLowerCase()
}

function decodeTransferBody(body: string, encoding: string): string {
  const enc = encoding.trim().toLowerCase()
  if (enc === 'base64') {
    try {
      return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8')
    } catch {
      return body
    }
  }
  if (enc === 'quoted-printable') {
    const joined = body.replace(/=\r?\n/g, '')
    const bytes: number[] = []
    for (let i = 0; i < joined.length; i++) {
      if (joined[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(joined.slice(i + 1, i + 3))) {
        bytes.push(Number.parseInt(joined.slice(i + 1, i + 3), 16))
        i += 2
      } else {
        bytes.push(...Buffer.from(joined[i], 'utf8'))
      }
    }
    return Buffer.from(bytes).toString('utf8')
  }
  return body
}

function parseHeadersMap(block: string): Map<string, string> {
  const unfolded = block.replace(/\n[ \t]+/g, ' ')
  const headers = new Map<string, string>()
  for (const line of unfolded.split('\n')) {
    const colon = line.indexOf(':')
    if (colon === -1) continue
    const key = line.slice(0, colon).trim().toLowerCase()
    const val = line.slice(colon + 1).trim()
    if (!headers.has(key)) headers.set(key, val)
  }
  return headers
}

export function parseRawMimeEmail(raw: string): {
  toAddress: string
  fromAddress: string
  subject: string
  bodyText: string
  bodyHtml: string | null
  messageId: string | null
} {
  const normalized = raw.replace(/\r\n/g, '\n')
  const splitIdx = normalized.indexOf('\n\n')
  const headerBlock = splitIdx === -1 ? normalized : normalized.slice(0, splitIdx)
  const bodyBlock = splitIdx === -1 ? '' : normalized.slice(splitIdx + 2)

  const headers = parseHeadersMap(headerBlock)

  const topEncoding = headers.get('content-transfer-encoding') ?? ''
  let bodyText = decodeTransferBody(bodyBlock, topEncoding).trim()
  let bodyHtml: string | null = null

  const contentType = headers.get('content-type') ?? ''
  const boundaryMatch = contentType.match(/boundary="?([^";]+)"?/i)
  if (boundaryMatch?.[1]) {
    const boundary = `--${boundaryMatch[1]}`
    const parts = bodyBlock.split(boundary).slice(1)
    let foundPlain = ''
    for (const part of parts) {
      if (part.trimStart().startsWith('--')) break
      const pSplit = part.indexOf('\n\n')
      if (pSplit === -1) continue
      const pHeadersMap = parseHeadersMap(part.slice(0, pSplit))
      const pContentType = (pHeadersMap.get('content-type') ?? '').toLowerCase()
      const pEncoding = pHeadersMap.get('content-transfer-encoding') ?? ''
      const pBody = decodeTransferBody(part.slice(pSplit + 2), pEncoding).trim()
      if (pContentType.includes('text/plain') && !foundPlain) {
        foundPlain = pBody
      } else if (pContentType.includes('text/html') && !bodyHtml) {
        bodyHtml = pBody
      }
    }
    if (foundPlain) {
      bodyText = foundPlain
    } else if (bodyHtml) {
      bodyText = bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    }
  } else if (contentType.toLowerCase().includes('text/html')) {
    bodyHtml = decodeTransferBody(bodyBlock, topEncoding).trim()
    bodyText = bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  }

  const recipientRaw =
    headers.get('to') || headers.get('delivered-to') || headers.get('x-original-to') || ''
  const rawMessageId = headers.get('message-id')?.trim().replace(/^<+|>+$/g, '').trim() || null

  return {
    toAddress: extractEmailAddress(recipientRaw),
    fromAddress: headers.get('from') ?? '',
    subject: headers.get('subject') ?? '',
    bodyText,
    bodyHtml,
    messageId: rawMessageId,
  }
}

export function parseInboundWebhookPayload(payload: unknown): NormalizedInboundEmail {
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>

    // Resend webhook format
    if ('data' in obj && obj.data && typeof obj.data === 'object') {
      const parsed = resendSchema.parse(obj)
      const to = Array.isArray(parsed.data.to) ? parsed.data.to[0] : parsed.data.to
      return {
        provider: 'resend',
        toAddress: extractEmailAddress(to),
        fromAddress: parsed.data.from,
        subject: parsed.data.subject,
        bodyText: parsed.data.text ?? (parsed.data.html ? parsed.data.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : ''),
        bodyHtml: parsed.data.html ?? null,
        orderNo: null,
        externalMessageId: normalizeMessageId(
          parsed.data.email_id ?? parsed.data.message_id ?? parsed.id,
          'resend',
        ),
      }
    }

    // Mailgun webhook format
    if ('recipient' in obj && 'sender' in obj) {
      const parsed = mailgunSchema.parse(obj)
      return {
        provider: 'mailgun',
        toAddress: extractEmailAddress(parsed.recipient),
        fromAddress: parsed.sender,
        subject: parsed.subject,
        bodyText: parsed['body-plain'],
        bodyHtml: parsed['body-html'] ?? null,
        orderNo: null,
        externalMessageId: normalizeMessageId(
          parsed['Message-Id'] ?? parsed['message-id'],
          'mailgun',
        ),
      }
    }

    // Cloudflare Email Routing / raw RFC 5322 MIME payload
    if ('raw' in obj && typeof obj.raw === 'string') {
      const parsed = rawMimeSchema.parse(obj)
      const mime = parseRawMimeEmail(parsed.raw)
      const toAddress = parsed.to ? extractEmailAddress(parsed.to) : mime.toAddress
      const fromAddress = parsed.from ?? mime.fromAddress
      if (!toAddress || !toAddress.includes('@')) {
        throw new z.ZodError([{ code: 'custom', path: ['to'], message: 'Missing valid recipient address in raw MIME message.' }])
      }
      if (!fromAddress) {
        throw new z.ZodError([{ code: 'custom', path: ['from'], message: 'Missing sender address in raw MIME message.' }])
      }
      return {
        provider: 'cloudflare_mime',
        toAddress,
        fromAddress,
        subject: mime.subject,
        bodyText: mime.bodyText,
        bodyHtml: mime.bodyHtml,
        orderNo: parsed.orderNo ?? null,
        externalMessageId: normalizeMessageId(
          parsed.externalMessageId ?? parsed.messageId ?? mime.messageId,
          'mime',
        ),
      }
    }
  }

  // Generic ReMail payload
  const parsed = genericSchema.parse(payload)
  return {
    provider: 'generic',
    toAddress: extractEmailAddress(parsed.to),
    fromAddress: parsed.from,
    subject: parsed.subject,
    bodyText: parsed.text,
    bodyHtml: parsed.html ?? null,
    orderNo: parsed.orderNo ?? null,
    externalMessageId: normalizeMessageId(
      parsed.externalMessageId ?? parsed.messageId,
      'webhook',
    ),
  }
}

export async function readInboundRequestBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? ''
  if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    const form = await request.formData()
    const obj: Record<string, string> = {}
    for (const [k, v] of form.entries()) {
      if (typeof v === 'string') obj[k] = v
    }
    return obj
  }
  return request.json()
}
