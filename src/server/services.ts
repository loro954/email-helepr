import net from 'node:net'
import { getDb } from './db'
import {
  decryptSecret,
  encryptSecret,
  extractVerificationCode,
  generateApiKey,
  generateOrderNo,
  randomSuffix,
  randomToken,
  sha256Hex,
} from './crypto'
import { parseRawMimeEmail } from './inbound-adapters'
import {
  lookupMxRecords,
  testMailServerConnectivity,
  verifyDomainMx,
  type DomainVerifyResult,
  type MxCheckResult,
  type ServerConnectivityResult,
} from './mail-checks'
import {
  fetchImapUnseenMessages,
  fetchPop3Messages,
  type FetchedRawMessage,
  type MailPollConnectionConfig,
} from './mail-poller'
import { isBlockedHostname, isBlockedIpAddress, isPrivateMailHostsAllowed } from './network-guard'
import type {
  AnnouncementDTO,
  ApiKeyDTO,
  DashboardSummaryDTO,
  DomainDTO,
  MailMessageDTO,
  MailServerDTO,
  OrderDTO,
  OrderStatus,
  PollResultDTO,
  ProjectDTO,
  PublicUser,
  ResourceDTO,
  ResourceStatus,
  ResourceType,
  ServiceMode,
  SupplyMode,
  TransactionType,
  WalletTransactionDTO,
} from '../shared/types'

export class AppError extends Error {
  status: number
  code: string

  constructor(message: string, status = 400, code = 'BAD_REQUEST') {
    super(message)
    this.status = status
    this.code = code
  }
}

const SESSION_TTL_DAYS = 14

function mapUser(row: Record<string, unknown>): PublicUser {
  return {
    id: Number(row.id),
    email: String(row.email),
    name: String(row.name),
    role: (row.role === 'admin' ? 'admin' : 'user'),
    balanceCents: Number(row.balance_cents),
    createdAt: String(row.created_at),
  }
}

function mapOrder(row: Record<string, unknown>): OrderDTO {
  return {
    id: Number(row.id),
    orderNo: String(row.order_no),
    userId: Number(row.user_id),
    projectId: Number(row.project_id),
    projectName: String(row.project_name),
    projectSlug: String(row.project_slug),
    resourceId: row.resource_id == null ? null : Number(row.resource_id),
    serviceMode: (row.service_mode === 'mail' ? 'mail' : 'code') as ServiceMode,
    supply: String(row.supply) as SupplyMode,
    emailSuffix: String(row.email_suffix),
    deliveryEmail: String(row.delivery_email),
    priceCents: Number(row.price_cents),
    status: String(row.status) as OrderStatus,
    verificationCode: row.verification_code == null ? null : String(row.verification_code),
    expiresAt: String(row.expires_at),
    completedAt: row.completed_at == null ? null : String(row.completed_at),
    createdAt: String(row.created_at),
    messageCount: Number(row.message_count ?? 0),
  }
}

function mapMessage(row: Record<string, unknown>): MailMessageDTO {
  return {
    id: Number(row.id),
    orderId: row.order_id == null ? null : Number(row.order_id),
    resourceId: row.resource_id == null ? null : Number(row.resource_id),
    fromAddress: String(row.from_address),
    toAddress: String(row.to_address),
    subject: String(row.subject),
    bodyText: String(row.body_text),
    bodyHtml: row.body_html == null ? null : String(row.body_html),
    extractedCode: row.extracted_code == null ? null : String(row.extracted_code),
    receivedAt: String(row.received_at),
  }
}

function mapResource(row: Record<string, unknown>): ResourceDTO {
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

function mapDomain(row: Record<string, unknown>): DomainDTO {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    domain: String(row.domain),
    catchAll: Boolean(row.catch_all),
    verified: Boolean(row.verified),
    dnsTarget: String(row.dns_target),
    mailboxCount: Number(row.mailbox_count),
    lastCheckedAt: row.last_checked_at == null ? null : String(row.last_checked_at),
    lastError: row.last_error == null ? null : String(row.last_error),
    createdAt: String(row.created_at),
  }
}

function mapMailServer(row: Record<string, unknown>): MailServerDTO {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    name: String(row.name),
    host: String(row.host),
    port: Number(row.port),
    protocol: String(row.protocol),
    username: String(row.username),
    status: String(row.status),
    hasSecret: Boolean(row.secret_encrypted),
    useTls: row.use_tls == null ? null : Boolean(row.use_tls),
    pollingEnabled: row.polling_enabled == null ? true : Boolean(row.polling_enabled),
    lastCheckedAt: row.last_checked_at == null ? null : String(row.last_checked_at),
    lastPolledAt: row.last_polled_at == null ? null : String(row.last_polled_at),
    lastPollError: row.last_poll_error == null ? null : String(row.last_poll_error),
    lastPollCount: Number(row.last_poll_count ?? 0),
    createdAt: String(row.created_at),
  }
}

export function expireOverdueOrders(): number {
  const db = getDb()
  const nowIso = new Date().toISOString()
  const overdue = db
    .query(`SELECT id, user_id, order_no, price_cents, resource_id FROM orders WHERE status = 'active' AND expires_at < ?`)
    .all(nowIso) as Array<{ id: number; user_id: number; order_no: string; price_cents: number; resource_id: number | null }>

  if (overdue.length === 0) return 0

  const refundTx = db.transaction(() => {
    for (const order of overdue) {
      const updated = db
        .prepare(`UPDATE orders SET status = 'refunded' WHERE id = ? AND status = 'active'`)
        .run(order.id)
      if (updated.changes === 0) continue

      db.prepare(`UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?`).run(order.price_cents, order.user_id)
      const user = db.query(`SELECT balance_cents FROM users WHERE id = ?`).get(order.user_id) as { balance_cents: number }
      db.prepare(`
        INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
        VALUES (?, 'order_refund', ?, ?, ?, 'Automatic timeout refund')
      `).run(order.user_id, order.price_cents, user.balance_cents, order.order_no)

      if (order.resource_id != null) {
        db.prepare(`UPDATE resources SET status = 'valid' WHERE id = ? AND status = 'leased'`).run(order.resource_id)
      }
    }
  })
  refundTx()
  return overdue.length
}

// ─── Auth & Sessions ──────────────────────────────────────────────────────────

export async function registerUser(email: string, password: string, name: string): Promise<{ user: PublicUser; sessionToken: string }> {
  const db = getDb()
  const normalizedEmail = email.trim().toLowerCase()
  const exists = db.query('SELECT id FROM users WHERE email = ?').get(normalizedEmail)
  if (exists) {
    throw new AppError('An account with that email already exists.', 409, 'EMAIL_EXISTS')
  }

  const passwordHash = await Bun.password.hash(password)
  const cleanName = name.trim() || normalizedEmail.split('@')[0] || 'User'
  const adminEmails = new Set(
    (process.env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
  const role = adminEmails.has(normalizedEmail) ? 'admin' : 'user'

  const created = db
    .prepare('INSERT INTO users (email, password_hash, name, role, balance_cents) VALUES (?, ?, ?, ?, ?)')
    .run(normalizedEmail, passwordHash, cleanName, role, 10000)

  const userId = Number(created.lastInsertRowid)
  db.prepare(`
    INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
    VALUES (?, 'bonus', 10000, 10000, 'BONUS-SIGNUP', 'New account welcome bonus (100.00 credits)')
  `).run(userId)

  const sessionToken = createSession(userId)
  const userRow = db.query('SELECT id, email, name, role, balance_cents, created_at FROM users WHERE id = ?').get(userId) as Record<string, unknown>
  return { user: mapUser(userRow), sessionToken }
}

export async function loginUser(email: string, password: string): Promise<{ user: PublicUser; sessionToken: string }> {
  const db = getDb()
  const normalizedEmail = email.trim().toLowerCase()
  const row = db
    .query('SELECT id, email, password_hash, name, role, balance_cents, created_at FROM users WHERE email = ?')
    .get(normalizedEmail) as Record<string, unknown> | null

  if (!row) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS')
  }

  const valid = await Bun.password.verify(password, String(row.password_hash))
  if (!valid) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS')
  }

  const sessionToken = createSession(Number(row.id))
  return { user: mapUser(row), sessionToken }
}

export function createSession(userId: number): string {
  const db = getDb()
  const token = randomToken(32)
  const tokenHash = sha256Hex(token)
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400 * 1000).toISOString()
  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt)
  return token
}

export function deleteSession(rawToken: string): void {
  const db = getDb()
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256Hex(rawToken))
}

export function pruneExpiredSessions(nowIso = new Date().toISOString()): number {
  const db = getDb()
  const res = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso)
  return res.changes
}

export function getUserBySessionToken(rawToken: string | null | undefined): PublicUser | null {
  if (!rawToken) return null
  const db = getDb()
  const nowIso = new Date().toISOString()
  const row = db
    .query(`
      SELECT u.id, u.email, u.name, u.role, u.balance_cents, u.created_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ?
    `)
    .get(sha256Hex(rawToken), nowIso) as Record<string, unknown> | null
  return row ? mapUser(row) : null
}

export function getUserByApiKey(rawKey: string | null | undefined): { user: PublicUser; apiKey: ApiKeyDTO } | null {
  if (!rawKey) return null
  const db = getDb()
  const keyHash = sha256Hex(rawKey.trim())
  const row = db
    .query(`
      SELECT k.id as key_id, k.name as key_name, k.prefix, k.scopes, k.rate_limit_per_min, k.last_used_at, k.is_active, k.created_at as key_created_at,
             u.id, u.email, u.name, u.role, u.balance_cents, u.created_at
      FROM api_keys k
      JOIN users u ON u.id = k.user_id
      WHERE k.key_hash = ? AND k.is_active = 1
    `)
    .get(keyHash) as Record<string, unknown> | null

  if (!row) return null

  db.prepare(`UPDATE api_keys SET last_used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`).run(Number(row.key_id))

  return {
    user: mapUser(row),
    apiKey: {
      id: Number(row.key_id),
      name: String(row.key_name),
      prefix: String(row.prefix),
      scopes: String(row.scopes),
      rateLimitPerMin: Number(row.rate_limit_per_min),
      lastUsedAt: new Date().toISOString(),
      isActive: Boolean(row.is_active),
      createdAt: String(row.key_created_at),
    },
  }
}

export function getUserById(userId: number): PublicUser | null {
  const db = getDb()
  const row = db
    .query('SELECT id, email, name, role, balance_cents, created_at FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown> | null
  return row ? mapUser(row) : null
}

// ─── API Keys ─────────────────────────────────────────────────────────────────

export function listApiKeys(userId: number): ApiKeyDTO[] {
  const db = getDb()
  const rows = db
    .query('SELECT id, name, prefix, scopes, rate_limit_per_min, last_used_at, is_active, created_at FROM api_keys WHERE user_id = ? ORDER BY id DESC')
    .all(userId) as Array<Record<string, unknown>>
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    prefix: String(r.prefix),
    scopes: String(r.scopes),
    rateLimitPerMin: Number(r.rate_limit_per_min),
    lastUsedAt: r.last_used_at == null ? null : String(r.last_used_at),
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
  }))
}

export function createApiKey(userId: number, name: string, scopes?: string): { apiKey: ApiKeyDTO; rawKey: string } {
  const db = getDb()
  const { raw, prefix, hash } = generateApiKey()
  const cleanScopes = scopes?.trim() || 'orders:write,pickup:read,resources:write,wallet:read,wallet:write'
  const res = db
    .prepare('INSERT INTO api_keys (user_id, name, prefix, key_hash, scopes) VALUES (?, ?, ?, ?, ?)')
    .run(userId, name.trim() || 'API Key', prefix, hash, cleanScopes)
  const row = db
    .query('SELECT id, name, prefix, scopes, rate_limit_per_min, last_used_at, is_active, created_at FROM api_keys WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as Record<string, unknown>
  return {
    rawKey: raw,
    apiKey: {
      id: Number(row.id),
      name: String(row.name),
      prefix: String(row.prefix),
      scopes: String(row.scopes),
      rateLimitPerMin: Number(row.rate_limit_per_min),
      lastUsedAt: null,
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
    },
  }
}

export function revokeApiKey(userId: number, keyId: number): void {
  const db = getDb()
  const res = db.prepare('UPDATE api_keys SET is_active = 0 WHERE id = ? AND user_id = ?').run(keyId, userId)
  if (res.changes === 0) {
    throw new AppError('API key not found.', 404, 'NOT_FOUND')
  }
}

// ─── Projects ─────────────────────────────────────────────────────────────────

export function listProjects(query?: string, category?: string): ProjectDTO[] {
  const db = getDb()
  const rows = db.query('SELECT * FROM projects WHERE is_active = 1 ORDER BY id ASC').all() as Array<Record<string, unknown>>
  const suffixCounts = db
    .query(`SELECT suffix, COUNT(*) as cnt FROM resources WHERE status = 'valid' GROUP BY suffix`)
    .all() as Array<{ suffix: string; cnt: number }>
  const countMap = new Map(suffixCounts.map((r) => [r.suffix, Number(r.cnt)]))

  const baseSuffixes = ['outlook.com', 'icloud.com', 'mail.demo-relay.io']
  const allSuffixes = Array.from(new Set([...baseSuffixes, ...suffixCounts.map((r) => r.suffix)]))

  const totalValid = suffixCounts.reduce((acc, r) => acc + Number(r.cnt), 0)

  const q = query?.trim().toLowerCase() || ''
  const cat = category?.trim().toLowerCase() || ''

  return rows
    .filter((r) => {
      if (cat && cat !== 'all' && String(r.category).toLowerCase() !== cat) return false
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category} ${r.description}`.toLowerCase()
        return hay.includes(q)
      }
      return true
    })
    .map((r) => {
      const priceCents = Number(r.price_cents)
      return {
        id: Number(r.id),
        slug: String(r.slug),
        name: String(r.name),
        category: String(r.category),
        description: String(r.description),
        iconKey: String(r.icon_key),
        priceCents,
        avgLatencySec: Number(r.avg_latency_sec),
        successRate: Number(r.success_rate),
        matchRegex: String(r.match_regex),
        timeoutSec: Number(r.timeout_sec),
        supplyMode: String(r.supply_mode) as SupplyMode,
        isActive: Boolean(r.is_active),
        availableCount: Math.max(totalValid, 12),
        suffixes: allSuffixes.map((suffix) => ({
          suffix,
          availableCount: countMap.get(suffix) ?? 0,
          priceCents: suffix === 'icloud.com' ? priceCents + 4 : suffix === 'outlook.com' ? priceCents : Math.max(5, priceCents - 3),
        })),
      }
    })
}

export function getProjectById(projectId: number): ProjectDTO | null {
  return listProjects().find((p) => p.id === projectId) ?? null
}

// ─── Orders & Pickup ──────────────────────────────────────────────────────────

export interface CreateOrderInput {
  userId: number
  projectId: number
  emailSuffix?: string
  serviceMode?: ServiceMode
  supply?: SupplyMode
  idempotencyKey?: string | null
}

export function createOrder(input: CreateOrderInput): OrderDTO {
  expireOverdueOrders()
  const db = getDb()

  if (input.idempotencyKey) {
    const existing = db
      .query(`
        SELECT o.*, p.name as project_name, p.slug as project_slug,
               (SELECT COUNT(*) FROM messages m WHERE m.order_id = o.id) as message_count
        FROM orders o
        JOIN projects p ON p.id = o.project_id
        WHERE o.user_id = ? AND o.idempotency_key = ?
      `)
      .get(input.userId, input.idempotencyKey) as Record<string, unknown> | null
    if (existing) return mapOrder(existing)
  }

  const project = db.query('SELECT * FROM projects WHERE id = ? AND is_active = 1').get(input.projectId) as Record<string, unknown> | null
  if (!project) {
    throw new AppError('Project not found.', 404, 'PROJECT_NOT_FOUND')
  }

  const suffix = (input.emailSuffix?.trim() || 'outlook.com').toLowerCase()
  const basePrice = Number(project.price_cents)
  const priceCents = suffix === 'icloud.com' ? basePrice + 4 : suffix === 'outlook.com' ? basePrice : Math.max(5, basePrice - 3)
  const serviceMode: ServiceMode = input.serviceMode === 'mail' ? 'mail' : 'code'
  const supply: SupplyMode = input.supply === 'private_only' || input.supply === 'mixed' ? input.supply : 'public_only'
  const timeoutSec = Number(project.timeout_sec) || 600
  const expiresAt = new Date(Date.now() + timeoutSec * 1000).toISOString()

  let createdOrderNo = ''

  const tx = db.transaction(() => {
    const user = db.query('SELECT balance_cents FROM users WHERE id = ?').get(input.userId) as { balance_cents: number } | null
    if (!user) throw new AppError('User not found.', 404, 'USER_NOT_FOUND')
    if (user.balance_cents < priceCents) {
      throw new AppError('Insufficient wallet credits. Redeem a card key or add credits first.', 402, 'INSUFFICIENT_BALANCE')
    }

    // Enforce multi-tenant isolation and supply mode when selecting a mailbox
    let resource: { id: number; email: string } | null = null
    if (supply === 'private_only') {
      resource = db
        .query(`SELECT id, email FROM resources WHERE user_id = ? AND is_public = 0 AND status = 'valid' AND suffix = ? ORDER BY id ASC LIMIT 1`)
        .get(input.userId, suffix) as { id: number; email: string } | null
      if (!resource) {
        throw new AppError(
          `No valid private mailbox available for suffix "${suffix}". Import and validate a private resource first.`,
          409,
          'NO_PRIVATE_RESOURCE',
        )
      }
    } else if (supply === 'mixed') {
      resource =
        (db
          .query(`SELECT id, email FROM resources WHERE user_id = ? AND is_public = 0 AND status = 'valid' AND suffix = ? ORDER BY id ASC LIMIT 1`)
          .get(input.userId, suffix) as { id: number; email: string } | null) ??
        (db
          .query(`SELECT id, email FROM resources WHERE is_public = 1 AND status = 'valid' AND suffix = ? ORDER BY id ASC LIMIT 1`)
          .get(suffix) as { id: number; email: string } | null)
    } else {
      resource = db
        .query(`SELECT id, email FROM resources WHERE is_public = 1 AND status = 'valid' AND suffix = ? ORDER BY id ASC LIMIT 1`)
        .get(suffix) as { id: number; email: string } | null
    }

    const deliveryEmail = resource
      ? resource.email
      : `${project.slug}.${randomSuffix(6)}@${suffix}`

    const orderNo = generateOrderNo()
    createdOrderNo = orderNo

    db.prepare('UPDATE users SET balance_cents = balance_cents - ? WHERE id = ?').run(priceCents, input.userId)
    const afterUser = db.query('SELECT balance_cents FROM users WHERE id = ?').get(input.userId) as { balance_cents: number }

    if (resource) {
      db.prepare(`UPDATE resources SET status = 'leased' WHERE id = ?`).run(resource.id)
    }

    db.prepare(`
      INSERT INTO orders (order_no, user_id, project_id, resource_id, service_mode, supply, email_suffix, delivery_email, price_cents, status, idempotency_key, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(orderNo, input.userId, input.projectId, resource?.id ?? null, serviceMode, supply, suffix, deliveryEmail, priceCents, input.idempotencyKey ?? null, expiresAt)

    db.prepare(`
      INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
      VALUES (?, 'order_charge', ?, ?, ?, ?)
    `).run(input.userId, -priceCents, afterUser.balance_cents, orderNo, `Order for ${String(project.name)} (${suffix})`)
  })

  tx()

  const order = getOrderByNo(input.userId, createdOrderNo)
  if (!order) throw new AppError('Failed to create order.', 500, 'ORDER_CREATE_FAILED')
  return order
}

export function listOrders(userId: number, status?: string): OrderDTO[] {
  expireOverdueOrders()
  const db = getDb()
  const validStatuses = new Set(['active', 'completed', 'expired', 'refunded'])
  const filterStatus = status && validStatuses.has(status) ? status : null

  const rows = filterStatus
    ? (db
        .query(`
          SELECT o.*, p.name as project_name, p.slug as project_slug,
                 (SELECT COUNT(*) FROM messages m WHERE m.order_id = o.id) as message_count
          FROM orders o
          JOIN projects p ON p.id = o.project_id
          WHERE o.user_id = ? AND o.status = ?
          ORDER BY o.id DESC
          LIMIT 100
        `)
        .all(userId, filterStatus) as Array<Record<string, unknown>>)
    : (db
        .query(`
          SELECT o.*, p.name as project_name, p.slug as project_slug,
                 (SELECT COUNT(*) FROM messages m WHERE m.order_id = o.id) as message_count
          FROM orders o
          JOIN projects p ON p.id = o.project_id
          WHERE o.user_id = ?
          ORDER BY o.id DESC
          LIMIT 100
        `)
        .all(userId) as Array<Record<string, unknown>>)

  return rows.map(mapOrder)
}

export function getOrderByNo(userId: number, orderNo: string): OrderDTO | null {
  expireOverdueOrders()
  const db = getDb()
  const row = db
    .query(`
      SELECT o.*, p.name as project_name, p.slug as project_slug,
             (SELECT COUNT(*) FROM messages m WHERE m.order_id = o.id) as message_count
      FROM orders o
      JOIN projects p ON p.id = o.project_id
      WHERE o.user_id = ? AND o.order_no = ?
    `)
    .get(userId, orderNo) as Record<string, unknown> | null
  return row ? mapOrder(row) : null
}

export function refundOrder(userId: number, orderNo: string): OrderDTO {
  const db = getDb()
  const tx = db.transaction(() => {
    const order = db
      .query(`SELECT id, user_id, order_no, price_cents, status, resource_id FROM orders WHERE user_id = ? AND order_no = ?`)
      .get(userId, orderNo) as { id: number; user_id: number; order_no: string; price_cents: number; status: string; resource_id: number | null } | null

    if (!order) throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND')
    if (order.status !== 'active') {
      throw new AppError('Only active orders can be refunded.', 409, 'ORDER_NOT_REFUNDABLE')
    }

    db.prepare(`UPDATE orders SET status = 'refunded' WHERE id = ?`).run(order.id)
    db.prepare(`UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?`).run(order.price_cents, userId)
    const afterUser = db.query('SELECT balance_cents FROM users WHERE id = ?').get(userId) as { balance_cents: number }
    db.prepare(`
      INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
      VALUES (?, 'order_refund', ?, ?, ?, 'Manual order cancellation refund')
    `).run(userId, order.price_cents, afterUser.balance_cents, order.order_no)

    if (order.resource_id != null) {
      db.prepare(`UPDATE resources SET status = 'valid' WHERE id = ? AND status = 'leased'`).run(order.resource_id)
    }
  })

  tx()
  const updated = getOrderByNo(userId, orderNo)
  if (!updated) throw new AppError('Order not found after refund.', 404, 'ORDER_NOT_FOUND')
  return updated
}

export function ingestInboundEmail(params: {
  toAddress: string
  fromAddress: string
  subject: string
  bodyText: string
  bodyHtml?: string | null
  orderNo?: string | null
  externalMessageId?: string | null
}): { message: MailMessageDTO; matchedOrderNo: string | null; extractedCode: string | null; deduplicated?: boolean } {
  expireOverdueOrders()
  const db = getDb()
  const to = params.toAddress.trim().toLowerCase()
  const externalId = params.externalMessageId?.trim() || null

  if (externalId) {
    const existing = db.query('SELECT * FROM messages WHERE external_message_id = ? LIMIT 1').get(externalId) as Record<string, unknown> | null
    if (existing) {
      return {
        message: mapMessage(existing),
        matchedOrderNo: null,
        extractedCode: existing.extracted_code == null ? null : String(existing.extracted_code),
        deduplicated: true,
      }
    }
  }

  let insertedId = 0
  let matchedOrderNo: string | null = null
  let extractedCode: string | null = null

  const tx = db.transaction(() => {
    const order = params.orderNo
      ? (db
          .query(`SELECT o.id, o.order_no, o.resource_id, p.match_regex FROM orders o JOIN projects p ON p.id = o.project_id WHERE o.order_no = ? AND o.status = 'active' LIMIT 1`)
          .get(params.orderNo) as { id: number; order_no: string; resource_id: number | null; match_regex: string } | null)
      : (db
          .query(`SELECT o.id, o.order_no, o.resource_id, p.match_regex FROM orders o JOIN projects p ON p.id = o.project_id WHERE lower(o.delivery_email) = ? AND o.status = 'active' ORDER BY o.id DESC LIMIT 1`)
          .get(to) as { id: number; order_no: string; resource_id: number | null; match_regex: string } | null)

    extractedCode = extractVerificationCode(params.subject, params.bodyText, order?.match_regex)
    matchedOrderNo = order?.order_no ?? null

    const resourceRow = db.query(`SELECT id FROM resources WHERE lower(email) = ? LIMIT 1`).get(to) as { id: number } | null
    const resourceId = order?.resource_id ?? resourceRow?.id ?? null

    const inserted = db
      .prepare(`
        INSERT INTO messages (order_id, resource_id, from_address, to_address, subject, body_text, body_html, extracted_code, external_message_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        order?.id ?? null,
        resourceId,
        params.fromAddress.trim(),
        to,
        params.subject.trim(),
        params.bodyText,
        params.bodyHtml ?? null,
        extractedCode,
        externalId,
      )

    insertedId = Number(inserted.lastInsertRowid)

    if (order) {
      db.prepare(`
        UPDATE orders
        SET verification_code = COALESCE(?, verification_code),
            status = CASE WHEN ? IS NOT NULL THEN 'completed' ELSE status END,
            completed_at = CASE WHEN ? IS NOT NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE completed_at END
        WHERE id = ? AND status = 'active'
      `).run(extractedCode, extractedCode, extractedCode, order.id)

      if (extractedCode && order.resource_id != null) {
        db.prepare(`UPDATE resources SET status = 'valid' WHERE id = ? AND status = 'leased'`).run(order.resource_id)
      }
    }
  })

  tx()

  const msgRow = db.query('SELECT * FROM messages WHERE id = ?').get(insertedId) as Record<string, unknown>
  return {
    message: mapMessage(msgRow),
    matchedOrderNo,
    extractedCode,
  }
}

export function pickupMessages(userId: number, query: { orderNo?: string; email?: string }): {
  fetchState: 'matched' | 'waiting' | 'empty'
  verificationCode: string | null
  order: OrderDTO | null
  messages: MailMessageDTO[]
} {
  expireOverdueOrders()
  const db = getDb()

  let order: OrderDTO | null = null
  if (query.orderNo) {
    order = getOrderByNo(userId, query.orderNo)
    if (!order) throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND')
  } else if (query.email) {
    const email = query.email.trim().toLowerCase()
    const row = db
      .query(`
        SELECT o.*, p.name as project_name, p.slug as project_slug,
               (SELECT COUNT(*) FROM messages m WHERE m.order_id = o.id) as message_count
        FROM orders o
        JOIN projects p ON p.id = o.project_id
        WHERE o.user_id = ? AND lower(o.delivery_email) = ?
        ORDER BY o.id DESC
        LIMIT 1
      `)
      .get(userId, email) as Record<string, unknown> | null
    order = row ? mapOrder(row) : null
  }

  let rows: Array<Record<string, unknown>> = []
  if (order) {
    rows = db.query('SELECT * FROM messages WHERE order_id = ? ORDER BY id DESC LIMIT 50').all(order.id) as Array<Record<string, unknown>>
  } else if (query.email) {
    rows = db
      .query(`
        SELECT m.*
        FROM messages m
        JOIN resources r ON r.id = m.resource_id
        WHERE r.user_id = ? AND lower(m.to_address) = ?
        ORDER BY m.id DESC
        LIMIT 50
      `)
      .all(userId, query.email.trim().toLowerCase()) as Array<Record<string, unknown>>
  }

  const messages = rows.map(mapMessage)
  const verificationCode = order?.verificationCode ?? messages.find((m) => m.extractedCode)?.extractedCode ?? null
  return {
    fetchState: verificationCode ? 'matched' : order ? 'waiting' : 'empty',
    verificationCode,
    order,
    messages,
  }
}

export function getMessageDetail(userId: number, messageId: number): MailMessageDTO | null {
  const db = getDb()
  const row = db
    .query(`
      SELECT m.*
      FROM messages m
      LEFT JOIN orders o ON o.id = m.order_id
      LEFT JOIN resources r ON r.id = m.resource_id
      WHERE m.id = ? AND (o.user_id = ? OR r.user_id = ?)
    `)
    .get(messageId, userId, userId) as Record<string, unknown> | null
  return row ? mapMessage(row) : null
}

// ─── Resources, Domains & Mail Servers ────────────────────────────────────────

export function listResources(userId: number, type?: string): ResourceDTO[] {
  const db = getDb()
  const validTypes = new Set(['microsoft', 'icloud', 'domain', 'proto'])
  const rows =
    type && validTypes.has(type)
      ? (db.query('SELECT * FROM resources WHERE user_id = ? AND type = ? ORDER BY id DESC').all(userId, type) as Array<Record<string, unknown>>)
      : (db.query('SELECT * FROM resources WHERE user_id = ? ORDER BY id DESC').all(userId) as Array<Record<string, unknown>>)
  return rows.map(mapResource)
}

export function importResourcesFromText(
  userId: number,
  rawText: string,
  type: ResourceType,
  options?: { isPublic?: boolean; status?: ResourceStatus },
): {
  imported: number
  skipped: number
  items: ResourceDTO[]
} {
  const db = getDb()
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  let imported = 0
  let skipped = 0
  const items: ResourceDTO[] = []
  const isPublic = options?.isPublic ? 1 : 0
  const initialStatus: ResourceStatus = options?.status ?? 'pending'

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO resources (user_id, type, email, suffix, credential_meta, credential_encrypted, is_public, status, last_checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `)

  const tx = db.transaction(() => {
    for (const line of lines) {
      const parts = line.split(/----|:|,|\s+/).filter(Boolean)
      const email = parts[0]?.toLowerCase() ?? ''
      if (!email.includes('@') || !email.includes('.')) {
        skipped += 1
        continue
      }
      const suffix = email.split('@')[1] ?? 'outlook.com'
      const secretParts = parts.slice(1)
      const meta = secretParts.length > 0 ? `credential-fields:${secretParts.length}` : 'imported-txt'
      const encrypted = secretParts.length > 0 ? encryptSecret(secretParts.join('----')) : null
      const res = insertStmt.run(userId, type, email, suffix, meta, encrypted, isPublic, initialStatus)
      if (res.changes > 0) {
        imported += 1
        const row = db.query('SELECT * FROM resources WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<string, unknown>
        items.push(mapResource(row))
      } else {
        skipped += 1
      }
    }
  })

  tx()
  return { imported, skipped, items }
}

export async function validateResource(
  userId: number,
  resourceId: number,
  options?: { mxLookup?: (domain: string) => Promise<MxCheckResult> },
): Promise<{ resource: ResourceDTO; check: { syntaxValid: boolean; mxValid: boolean; mxRecords: Array<{ exchange: string; priority: number }>; error?: string } }> {
  const db = getDb()
  const existing = db.query('SELECT * FROM resources WHERE id = ? AND user_id = ?').get(resourceId, userId) as Record<string, unknown> | null
  if (!existing) throw new AppError('Resource not found.', 404, 'NOT_FOUND')

  const email = String(existing.email)
  const syntaxValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  const domain = email.split('@')[1] ?? ''
  const mxChecker = options?.mxLookup ?? lookupMxRecords
  const mx = syntaxValid ? await mxChecker(domain) : { valid: false, records: [], error: 'Invalid email syntax.' }

  let nextStatus: ResourceStatus
  if (existing.status === 'leased') {
    nextStatus = 'leased'
  } else if (!syntaxValid) {
    nextStatus = 'invalid'
  } else if (mx.valid) {
    nextStatus = 'valid'
  } else if (mx.transient) {
    nextStatus = 'pending'
  } else {
    nextStatus = 'invalid'
  }

  db.prepare(`UPDATE resources SET status = ?, last_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND user_id = ?`).run(
    nextStatus,
    resourceId,
    userId,
  )

  const updated = db.query('SELECT * FROM resources WHERE id = ?').get(resourceId) as Record<string, unknown>
  return {
    resource: mapResource(updated),
    check: {
      syntaxValid,
      mxValid: mx.valid,
      mxRecords: mx.records,
      error: mx.error,
    },
  }
}

export function deleteResource(userId: number, resourceId: number): void {
  const db = getDb()
  const res = db.prepare('DELETE FROM resources WHERE id = ? AND user_id = ?').run(resourceId, userId)
  if (res.changes === 0) throw new AppError('Resource not found.', 404, 'NOT_FOUND')
}

export function listDomains(userId: number): DomainDTO[] {
  const db = getDb()
  const rows = db.query('SELECT * FROM domains WHERE user_id = ? ORDER BY id DESC').all(userId) as Array<Record<string, unknown>>
  return rows.map(mapDomain)
}

export function createDomain(userId: number, domain: string, catchAll = true): DomainDTO {
  const db = getDb()
  const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) {
    throw new AppError('Enter a valid domain or subdomain (e.g. mail.example.com).', 400, 'INVALID_DOMAIN')
  }
  const existing = db.query('SELECT id FROM domains WHERE domain = ?').get(clean)
  if (existing) throw new AppError('That domain is already registered.', 409, 'DOMAIN_EXISTS')

  const target = process.env.INBOUND_MX_TARGET || 'mx.remail-local.dev'
  const res = db
    .prepare('INSERT INTO domains (user_id, domain, catch_all, verified, dns_target, mailbox_count) VALUES (?, ?, ?, 0, ?, 0)')
    .run(userId, clean, catchAll ? 1 : 0, target)

  const row = db.query('SELECT * FROM domains WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<string, unknown>
  return mapDomain(row)
}

export async function verifyDomain(
  userId: number,
  domainId: number,
  options?: { mxVerify?: (domain: string, expectedTarget: string) => Promise<DomainVerifyResult> },
): Promise<{ domain: DomainDTO; check: DomainVerifyResult }> {
  const db = getDb()
  const existing = db.query('SELECT * FROM domains WHERE id = ? AND user_id = ?').get(domainId, userId) as Record<string, unknown> | null
  if (!existing) throw new AppError('Domain not found.', 404, 'NOT_FOUND')

  const verifier = options?.mxVerify ?? verifyDomainMx
  const check = await verifier(String(existing.domain), String(existing.dns_target))

  db.prepare(`
    UPDATE domains
    SET verified = ?, last_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), last_error = ?
    WHERE id = ? AND user_id = ?
  `).run(check.verified ? 1 : 0, check.error ?? null, domainId, userId)

  const updated = db.query('SELECT * FROM domains WHERE id = ?').get(domainId) as Record<string, unknown>
  return { domain: mapDomain(updated), check }
}

export function listMailServers(userId: number): MailServerDTO[] {
  const db = getDb()
  const rows = db.query('SELECT * FROM mail_servers WHERE user_id = ? ORDER BY id DESC').all(userId) as Array<Record<string, unknown>>
  return rows.map(mapMailServer)
}

export function createMailServer(
  userId: number,
  input: {
    name: string
    host: string
    port: number
    protocol: string
    username: string
    secret?: string
    useTls?: boolean | null
    pollingEnabled?: boolean
  },
): MailServerDTO {
  const rawHost = input.host.trim()
  if (!isPrivateMailHostsAllowed()) {
    let checkHost = rawHost
    if (input.protocol === 'webhook') {
      let parsed: URL
      try {
        parsed = new URL(/^https?:\/\//i.test(rawHost) ? rawHost : `https://${rawHost}`)
      } catch {
        throw new AppError('Invalid webhook URL.', 400, 'INVALID_HOST')
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new AppError('Webhook URL must use http or https.', 400, 'INVALID_HOST')
      }
      if (parsed.username || parsed.password) {
        throw new AppError('Webhook URL must not contain embedded credentials.', 400, 'INVALID_HOST')
      }
      checkHost = parsed.hostname
    }
    const cleanHost = checkHost.replace(/^\[|\]$/g, '').toLowerCase()
    if (net.isIP(cleanHost)) {
      if (isBlockedIpAddress(cleanHost)) {
        throw new AppError(`Private or reserved IP addresses are not allowed (${cleanHost}).`, 400, 'INVALID_HOST')
      }
    } else if (isBlockedHostname(cleanHost)) {
      throw new AppError(`Internal hostnames are not allowed (${cleanHost}).`, 400, 'INVALID_HOST')
    }
  }

  const db = getDb()
  const encrypted = input.secret?.trim() ? encryptSecret(input.secret.trim()) : null
  const useTlsVal = typeof input.useTls === 'boolean' ? (input.useTls ? 1 : 0) : null
  const pollingVal = input.pollingEnabled === false ? 0 : 1
  const res = db
    .prepare(
      'INSERT INTO mail_servers (user_id, name, host, port, protocol, username, secret_encrypted, status, use_tls, polling_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(userId, input.name.trim(), rawHost, input.port, input.protocol, input.username.trim(), encrypted, 'pending', useTlsVal, pollingVal)
  const row = db.query('SELECT * FROM mail_servers WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<string, unknown>
  return mapMailServer(row)
}

export function updateMailServer(
  userId: number,
  serverId: number,
  input: { pollingEnabled?: boolean; useTls?: boolean | null },
): MailServerDTO {
  const db = getDb()
  const existing = db.query('SELECT * FROM mail_servers WHERE id = ? AND user_id = ?').get(serverId, userId) as Record<string, unknown> | null
  if (!existing) throw new AppError('Mail server not found.', 404, 'NOT_FOUND')

  const nextPolling = typeof input.pollingEnabled === 'boolean' ? (input.pollingEnabled ? 1 : 0) : Number(existing.polling_enabled ?? 1)
  const nextTls: number | null =
    input.useTls === undefined
      ? existing.use_tls == null
        ? null
        : Number(existing.use_tls)
      : input.useTls == null
        ? null
        : input.useTls
          ? 1
          : 0

  db.prepare('UPDATE mail_servers SET polling_enabled = ?, use_tls = ? WHERE id = ? AND user_id = ?').run(
    nextPolling,
    nextTls,
    serverId,
    userId,
  )
  const updated = db.query('SELECT * FROM mail_servers WHERE id = ?').get(serverId) as Record<string, unknown>
  return mapMailServer(updated)
}

export function deleteMailServer(userId: number, serverId: number): void {
  const db = getDb()
  const res = db.prepare('DELETE FROM mail_servers WHERE id = ? AND user_id = ?').run(serverId, userId)
  if (res.changes === 0) throw new AppError('Mail server not found.', 404, 'NOT_FOUND')
}

export async function testMailServer(
  userId: number,
  serverId: number,
  options?: {
    tester?: (server: { host: string; port: number; protocol: string; useTls?: boolean | null }) => Promise<ServerConnectivityResult>
  },
): Promise<{ server: MailServerDTO; check: ServerConnectivityResult }> {
  const db = getDb()
  const existing = db.query('SELECT * FROM mail_servers WHERE id = ? AND user_id = ?').get(serverId, userId) as Record<string, unknown> | null
  if (!existing) throw new AppError('Mail server not found.', 404, 'NOT_FOUND')

  const tester = options?.tester ?? testMailServerConnectivity
  const check = await tester({
    host: String(existing.host),
    port: Number(existing.port),
    protocol: String(existing.protocol),
    useTls: existing.use_tls == null ? null : Boolean(existing.use_tls),
  })

  db.prepare(`
    UPDATE mail_servers
    SET status = ?, last_checked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND user_id = ?
  `).run(check.healthy ? 'healthy' : 'unreachable', serverId, userId)

  const updated = db.query('SELECT * FROM mail_servers WHERE id = ?').get(serverId) as Record<string, unknown>
  return { server: mapMailServer(updated), check }
}

const inFlightPolls = new Set<number>()

export async function pollMailServer(
  userId: number | null,
  serverId: number,
  options?: {
    fetcher?: (protocol: 'imap' | 'pop3', config: MailPollConnectionConfig) => Promise<{ messages: FetchedRawMessage[] }>
    maxMessages?: number
  },
): Promise<{ server: MailServerDTO; result: PollResultDTO }> {
  const db = getDb()
  const existing = (
    userId == null
      ? db.query('SELECT * FROM mail_servers WHERE id = ?').get(serverId)
      : db.query('SELECT * FROM mail_servers WHERE id = ? AND user_id = ?').get(serverId, userId)
  ) as Record<string, unknown> | null
  if (!existing) throw new AppError('Mail server not found.', 404, 'NOT_FOUND')

  const protocol = String(existing.protocol).toLowerCase()
  if (protocol !== 'imap' && protocol !== 'pop3') {
    throw new AppError(`Polling is supported only for IMAP and POP3 servers (got "${protocol}").`, 400, 'UNSUPPORTED_PROTOCOL')
  }

  if (inFlightPolls.has(serverId)) {
    return {
      server: mapMailServer(existing),
      result: {
        serverId,
        protocol,
        fetchedCount: 0,
        ingestedCount: 0,
        skippedCount: 0,
        matchedOrders: [],
        error: 'Poll already in progress.',
      },
    }
  }

  const secretEnc = existing.secret_encrypted == null ? null : String(existing.secret_encrypted)
  if (!secretEnc) {
    const errMsg = 'No password or app token stored for this mail server.'
    db.prepare(`
      UPDATE mail_servers
      SET last_polled_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), last_poll_error = ?
      WHERE id = ?
    `).run(errMsg, serverId)
    const updated = db.query('SELECT * FROM mail_servers WHERE id = ?').get(serverId) as Record<string, unknown>
    return {
      server: mapMailServer(updated),
      result: { serverId, protocol, fetchedCount: 0, ingestedCount: 0, skippedCount: 0, matchedOrders: [], error: errMsg },
    }
  }

  inFlightPolls.add(serverId)
  try {
    const password = decryptSecret(secretEnc)
    const config: MailPollConnectionConfig = {
      host: String(existing.host),
      port: Number(existing.port),
      username: String(existing.username),
      password,
      useTls: existing.use_tls == null ? null : Boolean(existing.use_tls),
      maxMessages: options?.maxMessages,
    }

    const fetcher = options?.fetcher
    const fetched = fetcher
      ? await fetcher(protocol, config)
      : protocol === 'imap'
        ? await fetchImapUnseenMessages(config)
        : await fetchPop3Messages(config)

    let ingestedCount = 0
    let skippedCount = 0
    const matchedOrders: string[] = []

    for (const item of fetched.messages) {
      const parsed = parseRawMimeEmail(item.raw)
      if (!parsed.toAddress || !parsed.toAddress.includes('@')) {
        skippedCount++
        continue
      }
      const externalMessageId = `${protocol}:${serverId}:${item.externalId}`
      const ingested = ingestInboundEmail({
        toAddress: parsed.toAddress,
        fromAddress: parsed.fromAddress || 'unknown@sender.invalid',
        subject: parsed.subject,
        bodyText: parsed.bodyText,
        bodyHtml: parsed.bodyHtml,
        externalMessageId,
      })
      if (ingested.deduplicated) {
        skippedCount++
      } else {
        ingestedCount++
        if (ingested.matchedOrderNo) matchedOrders.push(ingested.matchedOrderNo)
      }
    }

    db.prepare(`
      UPDATE mail_servers
      SET status = 'healthy',
          last_polled_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          last_poll_error = NULL,
          last_poll_count = ?
      WHERE id = ?
    `).run(ingestedCount, serverId)

    const updated = db.query('SELECT * FROM mail_servers WHERE id = ?').get(serverId) as Record<string, unknown>
    return {
      server: mapMailServer(updated),
      result: {
        serverId,
        protocol,
        fetchedCount: fetched.messages.length,
        ingestedCount,
        skippedCount,
        matchedOrders,
        error: null,
      },
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Mail polling failed.'
    const status = /auth|login|password|user rejected/i.test(errMsg) ? 'auth_error' : 'unreachable'
    db.prepare(`
      UPDATE mail_servers
      SET status = ?,
          last_polled_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
          last_poll_error = ?
      WHERE id = ?
    `).run(status, errMsg, serverId)
    const updated = db.query('SELECT * FROM mail_servers WHERE id = ?').get(serverId) as Record<string, unknown>
    return {
      server: mapMailServer(updated),
      result: {
        serverId,
        protocol,
        fetchedCount: 0,
        ingestedCount: 0,
        skippedCount: 0,
        matchedOrders: [],
        error: errMsg,
      },
    }
  } finally {
    inFlightPolls.delete(serverId)
  }
}

export async function pollAllMailServers(options?: {
  fetcher?: (protocol: 'imap' | 'pop3', config: MailPollConnectionConfig) => Promise<{ messages: FetchedRawMessage[] }>
}): Promise<PollResultDTO[]> {
  const db = getDb()
  const rows = db
    .query(`
      SELECT id
      FROM mail_servers
      WHERE protocol IN ('imap', 'pop3')
        AND polling_enabled = 1
        AND secret_encrypted IS NOT NULL
    `)
    .all() as Array<{ id: number }>

  const results: PollResultDTO[] = []
  for (const row of rows) {
    try {
      const { result } = await pollMailServer(null, row.id, options)
      results.push(result)
    } catch (err) {
      console.error(`Failed polling mail server #${row.id}:`, err)
    }
  }
  return results
}

// ─── Wallet, Cards & Announcements ────────────────────────────────────────────

export function listWalletTransactions(userId: number): WalletTransactionDTO[] {
  const db = getDb()
  const rows = db
    .query('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 100')
    .all(userId) as Array<Record<string, unknown>>
  return rows.map((r) => ({
    id: Number(r.id),
    type: String(r.type) as TransactionType,
    amountCents: Number(r.amount_cents),
    balanceAfterCents: Number(r.balance_after_cents),
    referenceNo: String(r.reference_no),
    note: String(r.note),
    createdAt: String(r.created_at),
  }))
}

export function redeemCardKey(userId: number, rawCode: string): { creditedCents: number; balanceCents: number; code: string } {
  const db = getDb()
  const code = rawCode.trim().toUpperCase()
  if (!code) throw new AppError('Please enter a card key.', 400, 'INVALID_CARD')

  let result = { creditedCents: 0, balanceCents: 0, code }

  const tx = db.transaction(() => {
    const card = db.query('SELECT * FROM card_keys WHERE upper(code) = ?').get(code) as {
      id: number
      code: string
      amount_cents: number
      redeemed_by: number | null
    } | null
    if (!card) throw new AppError('Card key not found.', 404, 'CARD_NOT_FOUND')
    if (card.redeemed_by != null) throw new AppError('Card key has already been redeemed.', 409, 'CARD_ALREADY_USED')

    db.prepare(`UPDATE card_keys SET redeemed_by = ?, redeemed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`).run(userId, card.id)
    db.prepare('UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?').run(card.amount_cents, userId)
    const afterUser = db.query('SELECT balance_cents FROM users WHERE id = ?').get(userId) as { balance_cents: number }

    db.prepare(`
      INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
      VALUES (?, 'card_redeem', ?, ?, ?, ?)
    `).run(userId, card.amount_cents, afterUser.balance_cents, card.code, `Redeemed card key ${card.code}`)

    result = {
      creditedCents: card.amount_cents,
      balanceCents: afterUser.balance_cents,
      code: card.code,
    }
  })

  tx()
  return result
}

export function listAnnouncements(): AnnouncementDTO[] {
  const db = getDb()
  const rows = db.query('SELECT * FROM announcements ORDER BY created_at DESC').all() as Array<Record<string, unknown>>
  return rows.map((r) => ({
    id: Number(r.id),
    titleEn: String(r.title_en),
    titleZh: String(r.title_zh),
    bodyEn: String(r.body_en),
    bodyZh: String(r.body_zh),
    status: r.status === 'active' ? 'active' : 'notice',
    createdAt: String(r.created_at),
  }))
}

export function getDashboardSummary(userId: number): DashboardSummaryDTO {
  expireOverdueOrders()
  const db = getDb()
  const user = getUserById(userId)
  if (!user) throw new AppError('User not found.', 404, 'USER_NOT_FOUND')

  const activeOrders = (db.query(`SELECT COUNT(*) as c FROM orders WHERE user_id = ? AND status = 'active'`).get(userId) as { c: number }).c
  const completedOrders = (db.query(`SELECT COUNT(*) as c FROM orders WHERE user_id = ? AND status = 'completed'`).get(userId) as { c: number }).c
  const totalResources = (db.query(`SELECT COUNT(*) as c FROM resources WHERE user_id = ?`).get(userId) as { c: number }).c
  const validResources = (db.query(`SELECT COUNT(*) as c FROM resources WHERE user_id = ? AND status = 'valid'`).get(userId) as { c: number }).c
  const activeApiKeys = (db.query(`SELECT COUNT(*) as c FROM api_keys WHERE user_id = ? AND is_active = 1`).get(userId) as { c: number }).c
  const latencyRow = db
    .query(`
      SELECT AVG(MAX(0, (julianday(completed_at) - julianday(created_at)) * 86400.0)) as avg_sec
      FROM orders
      WHERE user_id = ? AND status = 'completed' AND completed_at IS NOT NULL
    `)
    .get(userId) as { avg_sec: number | null }

  return {
    user,
    stats: {
      balanceCents: user.balanceCents,
      activeOrders: Number(activeOrders),
      completedOrders: Number(completedOrders),
      totalResources: Number(totalResources),
      validResources: Number(validResources),
      avgLatencySec: latencyRow.avg_sec != null ? Math.round(latencyRow.avg_sec) : 0,
      activeApiKeys: Number(activeApiKeys),
    },
    recentOrders: listOrders(userId).slice(0, 8),
    announcements: listAnnouncements(),
  }
}
