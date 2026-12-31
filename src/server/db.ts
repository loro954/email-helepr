import { Database } from 'bun:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { sha256Hex } from './crypto'

function getDbPath(): string {
  return process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'remail.sqlite')
}

function shouldSeedDemo(): boolean {
  if (process.env.SEED_DEMO === 'true') return true
  if (process.env.SEED_DEMO === 'false') return false
  return process.env.NODE_ENV !== 'production'
}

declare global {
  // eslint-disable-next-line no-var
  var __remailDb: Database | undefined
}

function initSchema(db: Database) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      balance_cents INTEGER NOT NULL DEFAULT 10000,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      scopes TEXT NOT NULL DEFAULT 'orders:write,pickup:read,resources:write,wallet:read,wallet:write',
      rate_limit_per_min INTEGER NOT NULL DEFAULT 120,
      last_used_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      icon_key TEXT NOT NULL DEFAULT 'mail',
      price_cents INTEGER NOT NULL DEFAULT 12,
      avg_latency_sec INTEGER NOT NULL DEFAULT 14,
      success_rate REAL NOT NULL DEFAULT 98.4,
      match_regex TEXT NOT NULL DEFAULT '',
      timeout_sec INTEGER NOT NULL DEFAULT 600,
      supply_mode TEXT NOT NULL DEFAULT 'public_only',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS mail_servers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL DEFAULT 993,
      protocol TEXT NOT NULL DEFAULT 'imap',
      username TEXT NOT NULL,
      secret_encrypted TEXT,
      status TEXT NOT NULL DEFAULT 'healthy',
      last_checked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS domains (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      domain TEXT NOT NULL UNIQUE,
      catch_all INTEGER NOT NULL DEFAULT 1,
      verified INTEGER NOT NULL DEFAULT 0,
      dns_target TEXT NOT NULL DEFAULT 'mx.remail-local.dev',
      mailbox_count INTEGER NOT NULL DEFAULT 0,
      last_checked_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id INTEGER REFERENCES mail_servers(id) ON DELETE SET NULL,
      type TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      suffix TEXT NOT NULL,
      credential_meta TEXT NOT NULL DEFAULT '',
      credential_encrypted TEXT,
      is_public INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'valid',
      last_checked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id INTEGER NOT NULL REFERENCES projects(id),
      resource_id INTEGER REFERENCES resources(id) ON DELETE SET NULL,
      service_mode TEXT NOT NULL DEFAULT 'code',
      supply TEXT NOT NULL DEFAULT 'public_only',
      email_suffix TEXT NOT NULL,
      delivery_email TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      verification_code TEXT,
      idempotency_key TEXT,
      expires_at TEXT NOT NULL,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      UNIQUE(user_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      resource_id INTEGER REFERENCES resources(id) ON DELETE SET NULL,
      from_address TEXT NOT NULL,
      to_address TEXT NOT NULL,
      subject TEXT NOT NULL,
      body_text TEXT NOT NULL,
      body_html TEXT,
      extracted_code TEXT,
      received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      balance_after_cents INTEGER NOT NULL,
      reference_no TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS card_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      amount_cents INTEGER NOT NULL,
      redeemed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      redeemed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title_en TEXT NOT NULL,
      title_zh TEXT NOT NULL,
      body_en TEXT NOT NULL,
      body_zh TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'notice',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `)

  ensureColumn(db, 'mail_servers', 'secret_encrypted', 'TEXT')
  ensureColumn(db, 'mail_servers', 'last_checked_at', 'TEXT')
  ensureColumn(db, 'mail_servers', 'use_tls', 'INTEGER')
  ensureColumn(db, 'mail_servers', 'polling_enabled', 'INTEGER NOT NULL DEFAULT 1')
  ensureColumn(db, 'mail_servers', 'last_polled_at', 'TEXT')
  ensureColumn(db, 'mail_servers', 'last_poll_error', 'TEXT')
  ensureColumn(db, 'mail_servers', 'last_poll_count', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'domains', 'last_checked_at', 'TEXT')
  ensureColumn(db, 'domains', 'last_error', 'TEXT')
  ensureColumn(db, 'resources', 'credential_encrypted', 'TEXT')
  ensureColumn(db, 'resources', 'is_public', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'messages', 'external_message_id', 'TEXT')
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_external_id ON messages(external_message_id) WHERE external_message_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_orders_status_expires_at ON orders(status, expires_at);
    CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_delivery_email_status ON orders(lower(delivery_email), status);
    CREATE INDEX IF NOT EXISTS idx_messages_order_id ON messages(order_id);
    CREATE INDEX IF NOT EXISTS idx_messages_to_address ON messages(lower(to_address));
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user_id ON wallet_transactions(user_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `)
}

function ensureColumn(db: Database, table: string, column: string, definition: string) {
  const cols = db.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

function seedDatabase(db: Database) {
  const existingProjects = db.query('SELECT COUNT(*) as count FROM projects').get() as { count: number }
  if (existingProjects.count === 0) {
    const insertProject = db.prepare(`
      INSERT INTO projects (slug, name, category, description, icon_key, price_cents, avg_latency_sec, success_rate, match_regex, timeout_sec, supply_mode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    const projects = [
      ['openai', 'OpenAI', 'AI', 'Instant OTP pickup for ChatGPT and OpenAI Platform verification emails.', 'sparkles', 15, 11, 99.1, '(\\d{6})', 600, 'mixed'],
      ['claude', 'Claude', 'AI', 'Reliable magic-link and 6-digit login code pickup for Anthropic Claude.', 'bot', 18, 9, 98.7, '(\\d{6})', 600, 'mixed'],
      ['github', 'GitHub', 'Developer', 'Receive GitHub device verification, 2FA, and account launch codes.', 'code', 10, 12, 99.4, '(\\d{6,8})', 600, 'public_only'],
      ['google', 'Google', 'Cloud', 'Google Workspace and account recovery email verification routing.', 'globe', 22, 16, 96.8, 'G-(\\d{6})|(\\d{6})', 600, 'private_only'],
      ['discord', 'Discord', 'Social', 'Fast email verification link and token extraction for Discord workspaces.', 'message', 8, 14, 98.2, '(\\d{6})', 600, 'public_only'],
      ['x-twitter', 'X (Twitter)', 'Social', 'One-time sign-in codes and confirmation tokens for X accounts.', 'at', 12, 18, 97.5, '(\\d{6})', 600, 'public_only'],
      ['notion', 'Notion', 'Productivity', 'Temporary login passcode pickup for Notion team and sandbox accounts.', 'layers', 10, 10, 99.0, '([a-z0-9]{4,6}|\\d{6})', 600, 'mixed'],
      ['telegram', 'Telegram', 'Social', 'Login email verification code relay for Telegram Web and desktop apps.', 'send', 14, 15, 98.1, '(\\d{5,6})', 600, 'public_only'],
    ] as const

    for (const p of projects) {
      insertProject.run(...p)
    }
  }

  const existingAnnouncements = db.query('SELECT COUNT(*) as count FROM announcements').get() as { count: number }
  if (existingAnnouncements.count === 0) {
    const insertAnnouncement = db.prepare(`
      INSERT INTO announcements (title_en, title_zh, body_en, body_zh, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    insertAnnouncement.run(
      'Unified TanStack Start + Bun Environment Live',
      '统一 TanStack Start + Bun 环境已就绪',
      'Frontend UI, SSR, server functions, and the /v1/open/* REST API now run together on Bun with local SQLite persistence.',
      '前端界面、SSR、Server Functions 与 /v1/open/* 开放 API 现已统一运行在 Bun 与本地 SQLite 上。',
      'active',
      '2026-12-30T10:00:00.000Z',
    )
    insertAnnouncement.run(
      'iCloud & Custom Domain Routing Promo',
      'iCloud 与自定义域名邮箱路由优惠',
      'Connect your own subdomain via MX records to create unlimited catch-all aliases with instant webhook code extraction.',
      '通过 MX 记录绑定自有子域名，即可创建无限 Catch-All 别名并实时提取验证码。',
      'active',
      '2026-12-28T08:30:00.000Z',
    )
    insertAnnouncement.run(
      'Timeout Auto-Refund Policy',
      '超时自动全额退款机制',
      'Active orders automatically expire after 10 minutes without a matching message and refund 100% of credits back to your wallet.',
      '活跃订单若在 10 分钟内未收到验证码邮件，系统将自动结束订单并全额退回积分。',
      'notice',
      '2026-12-20T09:00:00.000Z',
    )
  }

  if (!shouldSeedDemo()) {
    return
  }

  const existingCards = db.query('SELECT COUNT(*) as count FROM card_keys').get() as { count: number }
  if (existingCards.count === 0) {
    const insertCard = db.prepare('INSERT INTO card_keys (code, amount_cents) VALUES (?, ?)')
    insertCard.run('REMAIL-WELCOME-500', 50000)
    insertCard.run('REMAIL-DEV-1000', 100000)
    insertCard.run('REMAIL-TEST-100', 10000)
  }

  const existingDemo = db.query('SELECT id FROM users WHERE email = ?').get('demo@remail.dev') as { id: number } | null
  if (!existingDemo) {
    const passwordHash = Bun.password.hashSync('demo123456')
    const userRes = db
      .prepare('INSERT INTO users (email, password_hash, name, role, balance_cents) VALUES (?, ?, ?, ?, ?)')
      .run('demo@remail.dev', passwordHash, 'Demo Developer', 'admin', 25000)
    const userId = Number(userRes.lastInsertRowid)

    db.prepare(`
      INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
      VALUES (?, 'bonus', 25000, 25000, 'BONUS-INIT', 'Welcome sandbox credits')
    `).run(userId)

    const demoApiKey = 'rm_live_demo_sandbox_key_email_helper'
    db.prepare(`
      INSERT INTO api_keys (user_id, name, prefix, key_hash, scopes, rate_limit_per_min)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      'Sandbox Demo Key',
      demoApiKey.slice(0, 16),
      sha256Hex(demoApiKey),
      'orders:write,pickup:read,resources:write,wallet:read,wallet:write',
      120,
    )

    const srvRes = db
      .prepare('INSERT INTO mail_servers (user_id, name, host, port, protocol, username, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, 'Primary IMAP Relay', 'imap.remail-local.dev', 993, 'imap', 'relay@remail-local.dev', 'healthy')
    const serverId = Number(srvRes.lastInsertRowid)

    db.prepare('INSERT INTO domains (user_id, domain, catch_all, verified, dns_target, mailbox_count) VALUES (?, ?, 1, 1, ?, 4)').run(
      userId,
      'mail.demo-relay.io',
      process.env.INBOUND_MX_TARGET || 'mx.remail-local.dev',
    )

    const insertResource = db.prepare(`
      INSERT INTO resources (user_id, server_id, type, email, suffix, credential_meta, is_public, status, last_checked_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    `)

    const resourceRows: Array<[string, string, string, string, string]> = [
      ['microsoft', 'alex.morgan.01@outlook.com', 'outlook.com', 'oauth2-refresh-configured', 'valid'],
      ['microsoft', 'jordan.lee.88@outlook.com', 'outlook.com', 'oauth2-refresh-configured', 'valid'],
      ['microsoft', 'sam.taylor.42@outlook.com', 'outlook.com', 'oauth2-refresh-configured', 'valid'],
      ['microsoft', 'casey.chen.19@outlook.com', 'outlook.com', 'oauth2-refresh-configured', 'leased'],
      ['icloud', 'river.north.7@icloud.com', 'icloud.com', 'app-specific-password', 'valid'],
      ['icloud', 'echo.harbor.3@icloud.com', 'icloud.com', 'app-specific-password', 'valid'],
      ['icloud', 'mint.cobalt.5@icloud.com', 'icloud.com', 'app-specific-password', 'pending'],
      ['domain', 'ci-bot-01@mail.demo-relay.io', 'mail.demo-relay.io', 'catch-all-alias', 'valid'],
      ['domain', 'qa-signup-02@mail.demo-relay.io', 'mail.demo-relay.io', 'catch-all-alias', 'valid'],
      ['proto', 'proto_west_01@outlook.com', 'outlook.com', 'proto-token-v2', 'valid'],
    ]

    for (const [type, email, suffix, meta, status] of resourceRows) {
      insertResource.run(userId, serverId, type, email, suffix, meta, status)
    }

    const firstProject = db.query('SELECT id FROM projects WHERE slug = ?').get('openai') as { id: number }
    const secondProject = db.query('SELECT id FROM projects WHERE slug = ?').get('github') as { id: number }
    const leasedResource = db.query('SELECT id FROM resources WHERE email = ?').get('casey.chen.19@outlook.com') as { id: number }
    const completedResource = db.query('SELECT id FROM resources WHERE email = ?').get('alex.morgan.01@outlook.com') as { id: number }

    const completedOrder = db
      .prepare(`
        INSERT INTO orders (order_no, user_id, project_id, resource_id, service_mode, supply, email_suffix, delivery_email, price_cents, status, verification_code, expires_at, completed_at)
        VALUES (?, ?, ?, ?, 'code', 'public_only', 'outlook.com', 'alex.morgan.01@outlook.com', 15, 'completed', '482913', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+10 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      `)
      .run('RM20261230A1B2', userId, firstProject.id, completedResource.id)

    db.prepare(`
      INSERT INTO messages (order_id, resource_id, from_address, to_address, subject, body_text, extracted_code)
      VALUES (?, ?, 'noreply@tm.openai.com', 'alex.morgan.01@outlook.com', 'Your OpenAI verification code is 482913', 'Use verification code 482913 to finish signing in. This code expires in 10 minutes.', '482913')
    `).run(Number(completedOrder.lastInsertRowid), completedResource.id)

    db.prepare(`
      INSERT INTO orders (order_no, user_id, project_id, resource_id, service_mode, supply, email_suffix, delivery_email, price_cents, status, expires_at)
      VALUES (?, ?, ?, ?, 'code', 'public_only', 'outlook.com', 'casey.chen.19@outlook.com', 10, 'active', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+10 minutes'))
    `).run('RM20261230C3D4', userId, secondProject.id, leasedResource.id)

    db.prepare(`
      INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
      VALUES (?, 'order_charge', -15, 24985, 'RM20261230A1B2', 'Order for OpenAI (outlook.com)')
    `).run(userId)

    db.prepare(`
      INSERT INTO wallet_transactions (user_id, type, amount_cents, balance_after_cents, reference_no, note)
      VALUES (?, 'order_charge', -10, 24975, 'RM20261230C3D4', 'Order for GitHub (outlook.com)')
    `).run(userId)

    db.prepare('UPDATE users SET balance_cents = 24975 WHERE id = ?').run(userId)
  }
}

export function getDb(): Database {
  if (!globalThis.__remailDb) {
    const dbPath = getDbPath()
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    const db = new Database(dbPath, { create: true })
    initSchema(db)
    seedDatabase(db)
    globalThis.__remailDb = db
  }
  return globalThis.__remailDb
}

export function closeDb(): void {
  if (globalThis.__remailDb) {
    globalThis.__remailDb.close()
    globalThis.__remailDb = undefined
  }
}
