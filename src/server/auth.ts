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

const RATE_WINDOW_MS = 60_000
const RATE_PRUNE_THRESHOLD = 1_000
const rateBuckets = new Map<number, number[]>()

export function resetRateLimits(): void {
  rateBuckets.clear()
}

export function pruneRateLimits(now = Date.now()): number {
  const cutoff = now - RATE_WINDOW_MS
  let pruned = 0
  for (const [keyId, timestamps] of rateBuckets.entries()) {
    const active = timestamps.filter((ts) => ts > cutoff)
    if (active.length === 0) {
      rateBuckets.delete(keyId)
      pruned += 1
    } else if (active.length !== timestamps.length) {
      rateBuckets.set(keyId, active)
    }
  }
  return pruned
}

export function hasScope(scopesCsv: string, requiredScope: string): boolean {
  const scopes = new Set(
    scopesCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  if (scopes.has('*') || scopes.has(requiredScope)) return true
  if (requiredScope.endsWith(':read')) {
    const resource = requiredScope.slice(0, -5)
    if (scopes.has(`${resource}:write`)) return true
  }
  return false
}

function enforceRateLimit(apiKey: ApiKeyDTO): void {
  const limit = Math.max(1, apiKey.rateLimitPerMin || 120)
  const now = Date.now()
  if (rateBuckets.size >= RATE_PRUNE_THRESHOLD) {
    pruneRateLimits(now)
  }
  const cutoff = now - RATE_WINDOW_MS
  const existing = (rateBuckets.get(apiKey.id) ?? []).filter((ts) => ts > cutoff)
  if (existing.length >= limit) {
    throw new AppError(`Rate limit exceeded (${limit} requests/min).`, 429, 'RATE_LIMITED')
  }
  existing.push(now)
  rateBuckets.set(apiKey.id, existing)
}

export function requireScope(apiKey: ApiKeyDTO | null, requiredScope: string): void {
  if (!apiKey) return
  if (!hasScope(apiKey.scopes, requiredScope)) {
    throw new AppError(`API key is missing required scope: ${requiredScope}.`, 403, 'INSUFFICIENT_SCOPE')
  }
}

export function requireAdmin(user: PublicUser, apiKey?: ApiKeyDTO | null): void {
  if (user.role !== 'admin') {
    throw new AppError('Administrator privileges are required.', 403, 'FORBIDDEN')
  }
  if (apiKey && !hasScope(apiKey.scopes, 'admin')) {
    throw new AppError('API key is missing required scope: admin.', 403, 'INSUFFICIENT_SCOPE')
  }
}

export function authenticateRequest(
  request: Request,
  options?: { scope?: string },
): { user: PublicUser; apiKey: ApiKeyDTO | null } {
  const authHeader = request.headers.get('authorization')
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const rawKey = authHeader.slice(7).trim()
    const match = getUserByApiKey(rawKey)
    if (!match) {
      throw new AppError('Invalid or revoked API key.', 401, 'INVALID_API_KEY')
    }
    enforceRateLimit(match.apiKey)
    if (options?.scope) {
      requireScope(match.apiKey, options.scope)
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
