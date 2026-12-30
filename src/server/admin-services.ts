import crypto from 'node:crypto'
import { getDb } from './db'
import { AppError, importResourcesFromText } from './services'
import type {
  AdminProjectDTO,
  AdminStatsDTO,
  AnnouncementDTO,
  CardKeyDTO,
  PublicUser,
  ResourceDTO,
  ResourceStatus,
  ResourceType,
  SupplyMode,
  UserRole,
} from '../shared/types'

function mapAdminProject(r: Record<string, unknown>): AdminProjectDTO {
  return {
    id: Number(r.id),
    slug: String(r.slug),
    name: String(r.name),
    category: String(r.category),
    description: String(r.description),
    iconKey: String(r.icon_key),
    priceCents: Number(r.price_cents),
    avgLatencySec: Number(r.avg_latency_sec),
    successRate: Number(r.success_rate),
    matchRegex: String(r.match_regex),
    timeoutSec: Number(r.timeout_sec),
    supplyMode: String(r.supply_mode) as SupplyMode,
    isActive: Boolean(r.is_active),
  }
}

function mapAdminResource(row: Record<string, unknown>): ResourceDTO {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    serverId: row.server_id == null ? null : Number(row.server_id),
    type: String(row.type) as ResourceType,
    email: String(row.email),
    suffix: String(row.suffix),
    status: String(row.status) as ResourceStatus,
    isPublic: Boolean(row.is_public),
    hasCredentials: Boolean(row.credential_encrypted),
    lastCheckedAt: row.last_checked_at == null ? null : String(row.last_checked_at),
    createdAt: String(row.created_at),
  }
}

function mapCardKey(row: Record<string, unknown>): CardKeyDTO {
  return {
    id: Number(row.id),
    code: String(row.code),
    amountCents: Number(row.amount_cents),
    redeemedBy: row.redeemed_by == null ? null : Number(row.redeemed_by),
    redeemedByEmail: row.redeemed_by_email == null ? null : String(row.redeemed_by_email),
    redeemedAt: row.redeemed_at == null ? null : String(row.redeemed_at),
    createdAt: String(row.created_at),
  }
}

function mapUserRow(row: Record<string, unknown>): PublicUser {
  return {
    id: Number(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role === 'admin' ? 'admin' : 'user',
    balanceCents: Number(row.balance_cents),
    createdAt: String(row.created_at),
  }
}

function generateCardCode(prefix: string): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'RM'
  const bytes = crypto.randomBytes(6)
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const pick = (offset: number) =>
    Array.from({ length: 4 }, (_, i) => chars[bytes[(offset + i) % bytes.length] % chars.length]).join('')
  return `${cleanPrefix}-${pick(0)}-${pick(2)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
}

// ─── Overview ─────────────────────────────────────────────────────────────────

export function adminGetStats(): AdminStatsDTO {
  const db = getDb()
  const c = (sql: string) => Number((db.query(sql).get() as { c: number }).c)
  return {
    totalUsers: c('SELECT COUNT(*) as c FROM users'),
    totalOrders: c('SELECT COUNT(*) as c FROM orders'),
    activeOrders: c(`SELECT COUNT(*) as c FROM orders WHERE status = 'active'`),
    completedOrders: c(`SELECT COUNT(*) as c FROM orders WHERE status = 'completed'`),
    publicResourcesTotal: c('SELECT COUNT(*) as c FROM resources WHERE is_public = 1'),
    publicResourcesValid: c(`SELECT COUNT(*) as c FROM resources WHERE is_public = 1 AND status = 'valid'`),
    publicResourcesLeased: c(`SELECT COUNT(*) as c FROM resources WHERE is_public = 1 AND status = 'leased'`),
    unusedCardKeys: c('SELECT COUNT(*) as c FROM card_keys WHERE redeemed_by IS NULL'),
    pollableServers: c(
      `SELECT COUNT(*) as c FROM mail_servers WHERE protocol IN ('imap', 'pop3') AND polling_enabled = 1 AND secret_encrypted IS NOT NULL`,
    ),
  }
}

// ─── Projects ─────────────────────────────────────────────────────────────────

export function adminListProjects(): AdminProjectDTO[] {
  const db = getDb()
  const rows = db.query('SELECT * FROM projects ORDER BY id ASC').all() as Array<Record<string, unknown>>
  return rows.map(mapAdminProject)
}

export function adminCreateProject(input: {
  slug: string
  name: string
  category: string
  description: string
  iconKey?: string
  priceCents: number
  matchRegex?: string
  timeoutSec?: number
  supplyMode?: SupplyMode
  isActive?: boolean
}): AdminProjectDTO {
  const db = getDb()
  const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '')
  if (!slug) throw new AppError('Invalid project slug.', 400, 'INVALID_SLUG')
  if (db.query('SELECT id FROM projects WHERE slug = ?').get(slug)) {
    throw new AppError(`Project slug "${slug}" already exists.`, 409, 'PROJECT_EXISTS')
  }

  const res = db
    .prepare(`
      INSERT INTO projects (slug, name, category, description, icon_key, price_cents, match_regex, timeout_sec, supply_mode, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      slug,
      input.name.trim(),
      input.category.trim(),
      input.description.trim(),
      input.iconKey?.trim() || 'mail',
      Math.max(0, Math.round(input.priceCents)),
      input.matchRegex?.trim() || '',
      Math.max(30, Math.round(input.timeoutSec ?? 600)),
      input.supplyMode ?? 'public_only',
      input.isActive === false ? 0 : 1,
    )
  const row = db.query('SELECT * FROM projects WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<string, unknown>
  return mapAdminProject(row)
}

export function adminUpdateProject(
  projectId: number,
  input: {
    name?: string
    category?: string
    description?: string
    priceCents?: number
    matchRegex?: string
    timeoutSec?: number
    supplyMode?: SupplyMode
    isActive?: boolean
  },
): AdminProjectDTO {
  const db = getDb()
  const existing = db.query('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown> | null
  if (!existing) throw new AppError('Project not found.', 404, 'NOT_FOUND')

  db.prepare(`
    UPDATE projects
    SET name = ?,
        category = ?,
        description = ?,
        price_cents = ?,
        match_regex = ?,
        timeout_sec = ?,
        supply_mode = ?,
        is_active = ?
    WHERE id = ?
  `).run(
    input.name !== undefined ? input.name.trim() : String(existing.name),
    input.category !== undefined ? input.category.trim() : String(existing.category),
    input.description !== undefined ? input.description.trim() : String(existing.description),
    input.priceCents !== undefined ? Math.max(0, Math.round(input.priceCents)) : Number(existing.price_cents),
    input.matchRegex !== undefined ? input.matchRegex.trim() : String(existing.match_regex),
    input.timeoutSec !== undefined ? Math.max(30, Math.round(input.timeoutSec)) : Number(existing.timeout_sec),
    input.supplyMode ?? String(existing.supply_mode),
    input.isActive !== undefined ? (input.isActive ? 1 : 0) : Number(existing.is_active),
    projectId,
  )
  const updated = db.query('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown>
  return mapAdminProject(updated)
}

// ─── Public Resource Pool ─────────────────────────────────────────────────────

export function adminListPublicResources(): ResourceDTO[] {
  const db = getDb()
  const rows = db.query('SELECT * FROM resources WHERE is_public = 1 ORDER BY id DESC LIMIT 200').all() as Array<Record<string, unknown>>
  return rows.map(mapAdminResource)
}

export function adminImportPublicResources(
  adminUserId: number,
  rawText: string,
  type: ResourceType,
  markValid = true,
): { imported: number; skipped: number; items: ResourceDTO[] } {
  return importResourcesFromText(adminUserId, rawText, type, {
    isPublic: true,
    status: markValid ? 'valid' : 'pending',
  })
}

export function adminDeleteResource(resourceId: number): void {
  const db = getDb()
  const res = db.prepare('DELETE FROM resources WHERE id = ?').run(resourceId)
  if (res.changes === 0) throw new AppError('Resource not found.', 404, 'NOT_FOUND')
}

export function adminUpdateResourceStatus(resourceId: number, status: ResourceStatus, isPublic?: boolean): ResourceDTO {
  const db = getDb()
  const existing = db.query('SELECT * FROM resources WHERE id = ?').get(resourceId) as Record<string, unknown> | null
  if (!existing) throw new AppError('Resource not found.', 404, 'NOT_FOUND')
  const nextPublic = typeof isPublic === 'boolean' ? (isPublic ? 1 : 0) : Number(existing.is_public)
  db.prepare('UPDATE resources SET status = ?, is_public = ? WHERE id = ?').run(status, nextPublic, resourceId)
  const updated = db.query('SELECT * FROM resources WHERE id = ?').get(resourceId) as Record<string, unknown>
  return mapAdminResource(updated)
}

// ─── Prepaid Card Keys ────────────────────────────────────────────────────────

export function adminListCardKeys(): CardKeyDTO[] {
  const db = getDb()
  const rows = db
    .query(`
      SELECT c.*, u.email as redeemed_by_email
      FROM card_keys c
      LEFT JOIN users u ON u.id = c.redeemed_by
      ORDER BY c.id DESC
      LIMIT 200
    `)
    .all() as Array<Record<string, unknown>>
  return rows.map(mapCardKey)
}

export function adminMintCardKeys(input: { count: number; amountCents: number; prefix?: string }): CardKeyDTO[] {
  const db = getDb()
  const count = Math.min(100, Math.max(1, Math.round(input.count)))
  const amountCents = Math.max(1, Math.round(input.amountCents))
  const prefix = input.prefix ?? 'RM'

  const insertStmt = db.prepare('INSERT INTO card_keys (code, amount_cents) VALUES (?, ?)')
  const ids: number[] = []

  const tx = db.transaction(() => {
    for (let i = 0; i < count; i++) {
      let created = false
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateCardCode(prefix)
        try {
          const res = insertStmt.run(code, amountCents)
          ids.push(Number(res.lastInsertRowid))
          created = true
          break
        } catch {
          // Retry on rare random collision
        }
      }
      if (!created) throw new AppError('Failed to generate unique card key.', 500, 'KEY_GEN_FAILED')
    }
  })
  tx()

  return ids.map((id) => {
    const row = db
      .query(`SELECT c.*, NULL as redeemed_by_email FROM card_keys c WHERE c.id = ?`)
      .get(id) as Record<string, unknown>
    return mapCardKey(row)
  })
}

// ─── Announcements ────────────────────────────────────────────────────────────

export function adminCreateAnnouncement(input: {
  titleEn: string
  titleZh: string
  bodyEn: string
  bodyZh: string
  status?: 'active' | 'notice'
}): AnnouncementDTO {
  const db = getDb()
  const res = db
    .prepare('INSERT INTO announcements (title_en, title_zh, body_en, body_zh, status) VALUES (?, ?, ?, ?, ?)')
    .run(input.titleEn.trim(), input.titleZh.trim(), input.bodyEn.trim(), input.bodyZh.trim(), input.status === 'active' ? 'active' : 'notice')
  const r = db.query('SELECT * FROM announcements WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<string, unknown>
  return {
    id: Number(r.id),
    titleEn: String(r.title_en),
    titleZh: String(r.title_zh),
    bodyEn: String(r.body_en),
    bodyZh: String(r.body_zh),
    status: r.status === 'active' ? 'active' : 'notice',
    createdAt: String(r.created_at),
  }
}

export function adminDeleteAnnouncement(id: number): void {
  const db = getDb()
  const res = db.prepare('DELETE FROM announcements WHERE id = ?').run(id)
  if (res.changes === 0) throw new AppError('Announcement not found.', 404, 'NOT_FOUND')
}

// ─── Users & Credits ──────────────────────────────────────────────────────────

export function adminListUsers(): PublicUser[] {
  const db = getDb()
  const rows = db
    .query('SELECT id, email, name, role, balance_cents, created_at FROM users ORDER BY id DESC LIMIT 200')
    .all() as Array<Record<string, unknown>>
  return rows.map(mapUserRow)
}

export function adminUpdateUser(input: {
  userId: number
  role?: UserRole
  adjustBalanceCents?: number
  note?: string
}): PublicUser {
  const db = getDb()
  let updatedRow: Record<string, unknown> | null = null

  const tx = db.transaction(() => {
    const existing = db
      .query('SELECT id, email, name, role, balance_cents, created_at FROM users WHERE id = ?')
      .get(input.userId) as Record<string, unknown> | null
    if (!existing) throw new AppError('User not found.', 404, 'NOT_FOUND')

    if (input.role === 'user' || input.role === 'admin') {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(input.role, input.userId)
    }

    if (input.adjustBalanceCents && Number.isFinite(input.adjustBalanceCents) && Math.round(input.adjustBalanceCents) !== 0) {
      const delta = Math.round(input.adjustBalanceCents)
      const currentBal = Number(existing.balance_cents)
      const nextBal = currentBal + delta
      if (nextBal < 0) {
        throw new AppError('Balance adjustment would make account balance negative.', 400, 'NEGATIVE_BALANCE')
      }
      db.prepare('UPDATE users SET balance_cents = ? WHERE id = ?').run(nextBal, input.userId)
      db.prepare(`
        INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
        VALUES (?, 'recharge', ?, ?, ?, ?)
      `).run(
        input.userId,
        delta,
        nextBal,
        `ADMIN-${Date.now()}`,
        input.note?.trim() || (delta > 0 ? 'Admin credit adjustment' : 'Admin debit adjustment'),
      )
    }

    updatedRow = db
      .query('SELECT id, email, name, role, balance_cents, created_at FROM users WHERE id = ?')
      .get(input.userId) as Record<string, unknown>
  })

  tx()
  if (!updatedRow) throw new AppError('User not found.', 404, 'NOT_FOUND')
  return mapUserRow(updatedRow)
}
