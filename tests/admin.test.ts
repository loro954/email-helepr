import { afterEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  adminCreateAnnouncement,
  adminCreateProject,
  adminDeleteAnnouncement,
  adminDeleteResource,
  adminGetStats,
  adminImportPublicResources,
  adminListCardKeys,
  adminListProjects,
  adminListPublicResources,
  adminListUsers,
  adminMintCardKeys,
  adminUpdateProject,
  adminUpdateResourceStatus,
  adminUpdateUser,
} from '../src/server/admin-services'
import { requireAdmin } from '../src/server/auth'
import { closeDb, getDb } from '../src/server/db'
import { createApiKey, createOrder, listAnnouncements, redeemCardKey, registerUser } from '../src/server/services'

let tempDir: string | null = null

function setupTempDb() {
  closeDb()
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remail-admin-test-'))
  process.env.DATABASE_PATH = path.join(tempDir, 'remail.sqlite')
  process.env.CREDENTIAL_ENCRYPTION_KEY = 'test-admin-encryption-key'
  process.env.SEED_DEMO = 'false'
  process.env.NODE_ENV = 'test'
  process.env.ADMIN_EMAILS = 'boss@example.com'
}

afterEach(() => {
  closeDb()
  delete process.env.ADMIN_EMAILS
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
  tempDir = null
})

describe('admin authorization and operations', () => {
  test('bootstraps admin via ADMIN_EMAILS and enforces role + scope checks', async () => {
    setupTempDb()
    const { user: admin } = await registerUser('boss@example.com', 'secret123', 'Boss')
    const { user: regular } = await registerUser('user@example.com', 'secret123', 'Member')

    expect(admin.role).toBe('admin')
    expect(regular.role).toBe('user')

    expect(() => requireAdmin(regular)).toThrow('Administrator privileges')
    expect(() => requireAdmin(admin)).not.toThrow()

    const regularKey = createApiKey(admin.id, 'Non-admin key', 'orders:write,pickup:read').apiKey
    expect(() => requireAdmin(admin, regularKey)).toThrow('admin')

    const adminKey = createApiKey(admin.id, 'Admin key', 'admin').apiKey
    expect(() => requireAdmin(admin, adminKey)).not.toThrow()
  })

  test('manages projects, public mailbox pool, card keys, announcements, and users', async () => {
    setupTempDb()
    const { user: admin } = await registerUser('boss@example.com', 'secret123', 'Boss')
    const { user: member } = await registerUser('buyer@example.com', 'secret123', 'Buyer')

    // Projects CRUD
    const created = adminCreateProject({
      slug: 'stripe',
      name: 'Stripe',
      category: 'Payments',
      description: 'Stripe dashboard OTP pickup',
      priceCents: 25,
      matchRegex: '(\\d{6})',
      supplyMode: 'public_only',
    })
    expect(created.slug).toBe('stripe')
    expect(adminListProjects().some((p) => p.slug === 'stripe')).toBe(true)

    const updatedProj = adminUpdateProject(created.id, { priceCents: 30, isActive: false })
    expect(updatedProj.priceCents).toBe(30)
    expect(updatedProj.isActive).toBe(false)
    adminUpdateProject(created.id, { isActive: true })

    // Public pool import (encrypted at rest)
    const imp = adminImportPublicResources(admin.id, 'pool1@relay.test----supersecret\npool2@relay.test----tok2', 'domain', true)
    expect(imp.imported).toBe(2)
    expect(adminListPublicResources()).toHaveLength(2)

    const dbRow = getDb().query('SELECT credential_encrypted, is_public FROM resources WHERE email = ?').get('pool1@relay.test') as {
      credential_encrypted: string
      is_public: number
    }
    expect(dbRow.is_public).toBe(1)
    expect(dbRow.credential_encrypted).toContain('v1:')
    expect(dbRow.credential_encrypted).not.toContain('supersecret')

    // Regular user order leases from the admin-managed public pool
    const order = createOrder({ userId: member.id, projectId: created.id, emailSuffix: 'relay.test', supply: 'public_only' })
    expect(['pool1@relay.test', 'pool2@relay.test']).toContain(order.deliveryEmail)

    adminUpdateResourceStatus(imp.items[1].id, 'invalid')
    adminDeleteResource(imp.items[1].id)
    expect(adminListPublicResources()).toHaveLength(1)

    // Card keys mint & redeem
    const keys = adminMintCardKeys({ count: 3, amountCents: 500, prefix: 'VIP' })
    expect(keys).toHaveLength(3)
    expect(keys[0].code.startsWith('VIP-')).toBe(true)
    const redeemed = redeemCardKey(member.id, keys[0].code)
    expect(redeemed.creditedCents).toBe(500)
    expect(adminListCardKeys().find((c) => c.code === keys[0].code)?.redeemedByEmail).toBe('buyer@example.com')

    // Announcements CRUD
    const ann = adminCreateAnnouncement({
      titleEn: 'New Pool Added',
      titleZh: '新号池上线',
      bodyEn: 'Relay mailboxes are live.',
      bodyZh: '中继邮箱已上线。',
      status: 'active',
    })
    expect(listAnnouncements().some((a) => a.id === ann.id)).toBe(true)
    adminDeleteAnnouncement(ann.id)
    expect(listAnnouncements().some((a) => a.id === ann.id)).toBe(false)

    // User balance adjustment & role toggle
    const adjusted = adminUpdateUser({ userId: member.id, adjustBalanceCents: 2000, note: 'Promo top-up', role: 'admin' })
    expect(adjusted.role).toBe('admin')
    expect(adjusted.balanceCents).toBe(member.balanceCents - 27 + 500 + 2000)
    expect(() => adminUpdateUser({ userId: member.id, adjustBalanceCents: -999_999_999 })).toThrow('negative')
    expect(adminListUsers()).toHaveLength(2)

    // Overview stats
    const stats = adminGetStats()
    expect(stats.totalUsers).toBe(2)
    expect(stats.unusedCardKeys).toBe(2)
    expect(stats.publicResourcesTotal).toBe(1)
    expect(stats.activeOrders).toBe(1)
  })
})
