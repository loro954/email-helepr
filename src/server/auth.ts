import { AppError, getUserByApiKey, getUserBySessionToken } from './services'
import type { ApiKeyDTO, PublicUser } from '../shared/types'

export const SESSION_COOKIE_NAME = 'remail_session'

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null
  const parts = header.split(';')
  for (const part of parts) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const key = part.slice(0, idx).trim()
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim())
    }
  }
  return null
}

export function buildSessionCookie(token: string, maxAgeSec = 14 * 86400): string {
  const secure = process.env.NODE_ENV === 'production' && process.env.APP_ORIGIN?.startsWith('https://')
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
}

export function authenticateRequest(request: Request): { user: PublicUser; apiKey: ApiKeyDTO | null } {
  const authHeader = request.headers.get('authorization')
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const rawKey = authHeader.slice(7).trim()
    const match = getUserByApiKey(rawKey)
    if (!match) {
      throw new AppError('Invalid or revoked API key.', 401, 'INVALID_API_KEY')
    }
    return { user: match.user, apiKey: match.apiKey }
  }

  const cookieToken = parseCookie(request.headers.get('cookie'), SESSION_COOKIE_NAME)
  const user = getUserBySessionToken(cookieToken)
  if (!user) {
    throw new AppError('Authentication required. Provide a Bearer API key or sign in.', 401, 'UNAUTHORIZED')
  }
  return { user, apiKey: null }
}

export function jsonOk(data: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  })
}

export function jsonError(err: unknown): Response {
  if (err instanceof AppError) {
    return jsonOk(
      {
        error: {
          code: err.code,
          message: err.message,
        },
      },
      err.status,
    )
  }
  const message = err instanceof Error ? err.message : 'Internal server error'
  return jsonOk(
    {
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    },
    500,
  )
}
