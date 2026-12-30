import crypto from 'node:crypto'

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex')
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('base64url')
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
