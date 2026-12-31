import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { authenticateRequest, hasScope, pruneRateLimits, resetRateLimits } from '../src/server/auth'
import { closeDb, getDb } from '../src/server/db'
import { createApiKey, createSession, pruneExpiredSessions, registerUser } from '../src/server/services'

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

  it('prunes expired rate-limit buckets and expired sessions while preserving active entries', async () => {
    const { user } = await registerUser('prune@example.com', 'password123', 'Prune User')
    const { rawKey } = createApiKey(user.id, 'Prune Key', 'orders:read')

    authenticateRequest(
      new Request('http://localhost:3000/v1/open/orders', {
        headers: { Authorization: `Bearer ${rawKey}` },
      }),
      { scope: 'orders:read' },
    )

    // Still inside the 60s window
    expect(pruneRateLimits(Date.now() + 10_000)).toBe(0)
    // Past the 60s window
    expect(pruneRateLimits(Date.now() + 65_000)).toBe(1)

    createSession(user.id)
    const db = getDb()
    db.prepare(`INSERT INTO sessions (id, user_id, expires_at) VALUES ('expired-hash', ?, ?)`).run(
      user.id,
      '2020-01-01T00:00:00.000Z',
    )

    expect(pruneExpiredSessions('2026-12-31T00:00:00.000Z')).toBe(1)
    const expiredRow = db.query(`SELECT id FROM sessions WHERE id = 'expired-hash'`).get()
    expect(expiredRow).toBeNull()
    const remaining = db.query('SELECT COUNT(*) as c FROM sessions WHERE user_id = ?').get(user.id) as { c: number }
    expect(remaining.c).toBe(2)

    const indexes = db
      .query(`SELECT name FROM sqlite_master WHERE type = 'index'`)
      .all()
      .map((r) => String((r as { name: string }).name))
    expect(indexes).toContain('idx_orders_status_expires_at')
    expect(indexes).toContain('idx_orders_user_id')
    expect(indexes).toContain('idx_messages_order_id')
    expect(indexes).toContain('idx_wallet_tx_user_id')
    expect(indexes).toContain('idx_sessions_expires_at')
  })
})
