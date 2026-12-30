import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { authenticateRequest, hasScope, resetRateLimits } from '../src/server/auth'
import { closeDb, getDb } from '../src/server/db'
import { createApiKey, registerUser } from '../src/server/services'

let tmpDir = ''

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remail-auth-'))
  process.env.DATABASE_PATH = path.join(tmpDir, 'test.sqlite')
  process.env.SEED_DEMO = 'true'
  resetRateLimits()
  closeDb()
  getDb()
})

afterEach(() => {
  resetRateLimits()
  closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true })
  delete process.env.DATABASE_PATH
  delete process.env.SEED_DEMO
})

describe('auth scopes, rate limiting, and demo seeding', () => {
  it('supports exact scopes, wildcard, and write-implies-read', () => {
    expect(hasScope('orders:write', 'orders:write')).toBe(true)
    expect(hasScope('orders:write', 'orders:read')).toBe(true)
    expect(hasScope('orders:read', 'orders:write')).toBe(false)
    expect(hasScope('pickup:read', 'wallet:write')).toBe(false)
    expect(hasScope('*', 'anything:write')).toBe(true)
  })

  it('rejects missing API key scopes with 403 and enforces rate limits with 429', async () => {
    const { user } = await registerUser('scoped@example.com', 'password123', 'Scoped')
    const { apiKey, rawKey } = createApiKey(user.id, 'Read-only Orders', 'orders:read')

    getDb().prepare('UPDATE api_keys SET rate_limit_per_min = 2 WHERE id = ?').run(apiKey.id)

    const makeReq = () =>
      new Request('http://localhost:3000/v1/open/orders', {
        headers: { Authorization: `Bearer ${rawKey}` },
      })

    // First call allowed for orders:read
    const ok = authenticateRequest(makeReq(), { scope: 'orders:read' })
    expect(ok.user.id).toBe(user.id)

    // Missing scope rejected
    expect(() => authenticateRequest(makeReq(), { scope: 'orders:write' })).toThrow('missing required scope')

    // Third call within window hits rate limit (429)
    expect(() => authenticateRequest(makeReq(), { scope: 'orders:read' })).toThrow('Rate limit exceeded')
  })

  it('does not seed demo user/keys/cards when NODE_ENV=production and SEED_DEMO is unset', () => {
    const prevEnv = process.env.NODE_ENV
    try {
      closeDb()
      process.env.DATABASE_PATH = path.join(tmpDir, 'prod.sqlite')
      process.env.NODE_ENV = 'production'
      delete process.env.SEED_DEMO

      const db = getDb()
      const demoUser = db.query('SELECT id FROM users WHERE email = ?').get('demo@remail.dev')
      const cards = db.query('SELECT COUNT(*) as c FROM card_keys').get() as { c: number }
      const projects = db.query('SELECT COUNT(*) as c FROM projects').get() as { c: number }

      expect(demoUser).toBeNull()
      expect(cards.c).toBe(0)
      expect(projects.c).toBeGreaterThan(0)
    } finally {
      process.env.NODE_ENV = prevEnv
    }
  })
})
