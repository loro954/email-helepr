import crypto from 'node:crypto'

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex')
}

export function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest()
  const hashB = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

function getEncryptionKey(): Buffer {
  const secret = process.env.CREDENTIAL_ENCRYPTION_KEY || process.env.SESSION_SECRET
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('CREDENTIAL_ENCRYPTION_KEY or SESSION_SECRET must be set in production to encrypt credentials.')
    }
    return crypto.createHash('sha256').update('remail-local-dev-key-change-in-production').digest()
  }
  return crypto.createHash('sha256').update(secret).digest()
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(':')
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted secret format.')
  }
  const [, ivHex, tagHex, ctHex] = parts
  const key = getEncryptionKey()
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'))
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'))
  const decrypted = Buffer.concat([decipher.update(Buffer.from(ctHex, 'hex')), decipher.final()])
  return decrypted.toString('utf8')
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url')
}

export function randomSuffix(length = 6): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length]
  }
  return out
}

export function randomOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000))
}

export function generateApiKey(): { raw: string; prefix: string; hash: string } {
  const random = crypto.randomBytes(24).toString('base64url')
  const raw = `rm_live_${random}`
  const prefix = raw.slice(0, 16)
  const hash = sha256Hex(raw)
  return { raw, prefix, hash }
}

export function generateOrderNo(): string {
  const now = new Date()
  const y = now.getUTCFullYear()
  const m = String(now.getUTCMonth() + 1).padStart(2, '0')
  const d = String(now.getUTCDate()).padStart(2, '0')
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `RM${y}${m}${d}${rand}`
}

export function extractVerificationCode(subject: string, bodyText: string, customRegex?: string): string | null {
  const combined = `${subject}\n${bodyText}`

  if (customRegex) {
    try {
      const re = new RegExp(customRegex, 'i')
      const m = combined.match(re)
      if (m) return m[1] ?? m[0]
    } catch {
      // Fall through to standard OTP extractors if regex is invalid
    }
  }

  const patterns = [
    /(?:verification|verify|security|login|sign[- ]?in|one[- ]?time|otp|code|pin|验证码|校验码|动态码)[^\dA-Z]{0,24}(\d{3}[-\s]\d{3}|\d{4,8})/i,
    /\b(\d{3}-\d{3})\b/,
    /\b(\d{6})\b/,
    /\b(\d{4,8})\b/,
  ]

  for (const re of patterns) {
    const m = combined.match(re)
    if (m?.[1]) {
      return m[1].replace(/\s+/g, '')
    }
  }

  return null
}

export function formatCredits(cents: number): string {
  return (cents / 100).toFixed(2)
}
