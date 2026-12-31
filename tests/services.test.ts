import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { closeDb, getDb } from '../src/server/db'
import { decryptSecret } from '../src/server/crypto'
import { testMailServerConnectivity } from '../src/server/mail-checks'
import {
  createDomain,
  createMailServer,
  createOrder,
  expireOverdueOrders,
  getDashboardSummary,
  importResourcesFromText,
  ingestInboundEmail,
  listResources,
  loginUser,
  pickupMessages,
  redeemCardKey,
  refundOrder,
  registerUser,
  testMailServer,
  validateResource,
  verifyDomain,
} from '../src/server/services'

let tmpDir = ''
let dbPath = ''

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remail-test-'))
  dbPath = path.join(tmpDir, 'test.sqlite')
  process.env.DATABASE_PATH = dbPath
  process.env.CREDENTIAL_ENCRYPTION_KEY = 'test-services-encryption-key'
  process.env.SEED_DEMO = 'true'
  closeDb()
  getDb()
})

afterEach(() => {
  closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true })
  delete process.env.DATABASE_PATH
})

describe('services core flows & security', () => {
  it('registers, logs in, and prevents duplicate emails', async () => {
    const { user, sessionToken } = await registerUser('Alice@Example.com', 'password123', 'Alice')
    expect(user.email).toBe('alice@example.com')
    expect(user.balanceCents).toBe(10000)
    expect(sessionToken.length).toBeGreaterThan(20)

    const login = await loginUser('alice@example.com', 'password123')
    expect(login.user.id).toBe(user.id)

    await expect(registerUser('alice@example.com', 'password123', 'Dup')).rejects.toThrow('already exists')
    await expect(loginUser('alice@example.com', 'wrongpass')).rejects.toThrow('Invalid email or password')
  })

  it('enforces multi-tenant isolation and supply mode in createOrder', async () => {
    const { user: alice } = await registerUser('alice@example.com', 'password123', 'Alice')
    const { user: bob } = await registerUser('bob@example.com', 'password123', 'Bob')

    const imported = importResourcesFromText(alice.id, 'private.alice@custom-test.io----secretpass123', 'domain')
    expect(imported.imported).toBe(1)

    const resId = imported.items[0].id
    await validateResource(alice.id, resId, {
      mxLookup: async () => ({ valid: true, records: [{ exchange: 'mx.custom-test.io', priority: 10 }] }),
    })

    // Bob cannot lease Alice's private mailbox
    expect(() =>
      createOrder({ userId: bob.id, projectId: 1, emailSuffix: 'custom-test.io', supply: 'private_only' }),
    ).toThrow('No valid private mailbox')

    // Alice can lease her own private mailbox
    const aliceOrder = createOrder({
      userId: alice.id,
      projectId: 1,
      emailSuffix: 'custom-test.io',
      supply: 'private_only',
    })
    expect(aliceOrder.deliveryEmail).toBe('private.alice@custom-test.io')
    expect(aliceOrder.resourceId).toBe(resId)

    // public_only order still allocates from public pool
    const pubOrder = createOrder({
      userId: bob.id,
      projectId: 1,
      emailSuffix: 'outlook.com',
      supply: 'public_only',
    })
    expect(pubOrder.deliveryEmail).toEndWith('@outlook.com')
  })

  it('deduplicates orders by Idempotency-Key', async () => {
    const { user } = await registerUser('idem@example.com', 'password123', 'Idem')
    const first = createOrder({ userId: user.id, projectId: 1, emailSuffix: 'outlook.com', idempotencyKey: 'key-001' })
    const second = createOrder({ userId: user.id, projectId: 1, emailSuffix: 'outlook.com', idempotencyKey: 'key-001' })
    expect(second.orderNo).toBe(first.orderNo)

    const summary = getDashboardSummary(user.id)
    expect(summary.stats.balanceCents).toBe(10000 - first.priceCents)
  })

  it('encrypts imported resource credentials and mail server secrets at rest', async () => {
    const { user } = await registerUser('sec@example.com', 'password123', 'Sec')
    const res = importResourcesFromText(user.id, 'box@example.com----my-oauth-refresh-token', 'microsoft')
    expect(res.items[0].hasCredentials).toBe(true)
    expect(JSON.stringify(res.items[0])).not.toContain('my-oauth-refresh-token')

    const rawResource = getDb()
      .query('SELECT credential_encrypted FROM resources WHERE id = ?')
      .get(res.items[0].id) as { credential_encrypted: string }
    expect(rawResource.credential_encrypted.startsWith('v1:')).toBe(true)
    expect(decryptSecret(rawResource.credential_encrypted)).toBe('my-oauth-refresh-token')

    const srv = createMailServer(user.id, {
      name: 'My IMAP',
      host: 'imap.example.com',
      port: 993,
      protocol: 'imap',
      username: 'user',
      secret: 'super-secret-imap-pass',
    })
    expect(srv.hasSecret).toBe(true)
    expect(JSON.stringify(srv)).not.toContain('super-secret-imap-pass')

    const rawSrv = getDb()
      .query('SELECT secret_encrypted FROM mail_servers WHERE id = ?')
      .get(srv.id) as { secret_encrypted: string }
    expect(decryptSecret(rawSrv.secret_encrypted)).toBe('super-secret-imap-pass')
  })

  it('handles inbound OTP extraction, ignores refunded orderNo, and updates avgLatencySec', async () => {
    const { user } = await registerUser('otp@example.com', 'password123', 'OTP')
    const order = createOrder({ userId: user.id, projectId: 1, emailSuffix: 'outlook.com' })

    const ingested = ingestInboundEmail({
      orderNo: order.orderNo,
      toAddress: order.deliveryEmail,
      fromAddress: 'noreply@openai.com',
      subject: 'Your OpenAI code is 849201',
      bodyText: 'Enter 849201 to continue.',
    })
    expect(ingested.matchedOrderNo).toBe(order.orderNo)
    expect(ingested.extractedCode).toBe('849201')

    const pickup = pickupMessages(user.id, { orderNo: order.orderNo })
    expect(pickup.fetchState).toBe('matched')
    expect(pickup.verificationCode).toBe('849201')

    // Releasing completed order returns resource to valid pool
    const refundedOrder = createOrder({ userId: user.id, projectId: 2, emailSuffix: 'outlook.com' })
    refundOrder(user.id, refundedOrder.orderNo)

    // Explicit orderNo on refunded order must NOT overwrite it
    const late = ingestInboundEmail({
      orderNo: refundedOrder.orderNo,
      toAddress: refundedOrder.deliveryEmail,
      fromAddress: 'noreply@anthropic.com',
      subject: 'Late code 111222',
      bodyText: 'Code 111222',
    })
    expect(late.matchedOrderNo).toBeNull()

    const summary = getDashboardSummary(user.id)
    expect(summary.stats.completedOrders).toBe(1)
    expect(summary.stats.avgLatencySec).toBeGreaterThanOrEqual(0)
  })

  it('auto-refunds overdue orders and prevents double card redemption', async () => {
    const { user } = await registerUser('refund@example.com', 'password123', 'Refund')
    const order = createOrder({ userId: user.id, projectId: 1, emailSuffix: 'outlook.com' })

    getDb()
      .prepare(`UPDATE orders SET expires_at = ? WHERE order_no = ?`)
      .run(new Date(Date.now() - 60_000).toISOString(), order.orderNo)

    const count = expireOverdueOrders()
    expect(count).toBe(1)
    expect(getDashboardSummary(user.id).stats.balanceCents).toBe(10000)

    const redeemed = redeemCardKey(user.id, 'REMAIL-TEST-100')
    expect(redeemed.creditedCents).toBe(10000)
    expect(() => redeemCardKey(user.id, 'REMAIL-TEST-100')).toThrow('already been redeemed')
  })

  it('verifies domains via MX check and tests mail servers against a real TCP banner', async () => {
    const { user } = await registerUser('dns@example.com', 'password123', 'DNS')
    const dom = createDomain(user.id, 'mail.example-check.org', true)
    expect(dom.verified).toBe(false)

    const verified = await verifyDomain(user.id, dom.id, {
      mxVerify: async (_domain, expectedTarget) => ({
        verified: true,
        expectedTarget,
        records: [{ exchange: expectedTarget, priority: 10 }],
      }),
    })
    expect(verified.domain.verified).toBe(true)

    // Real loopback TCP server emitting an IMAP greeting banner
    const tcpServer = net.createServer((socket) => {
      socket.write('* OK ReMail Mock IMAP ready\r\n')
      socket.end()
    })
    await new Promise<void>((resolve) => tcpServer.listen(0, '127.0.0.1', () => resolve()))
    const addr = tcpServer.address() as net.AddressInfo

    const prevAllowPrivate = process.env.ALLOW_PRIVATE_MAIL_HOSTS
    process.env.ALLOW_PRIVATE_MAIL_HOSTS = 'true'
    try {
      const srv = createMailServer(user.id, {
        name: 'Loopback IMAP',
        host: '127.0.0.1',
        port: addr.port,
        protocol: 'imap',
        username: 'tester',
        useTls: false,
      })
      let seenUseTls: boolean | null | undefined
      const tested = await testMailServer(user.id, srv.id, {
        tester: (s) => {
          seenUseTls = s.useTls
          return testMailServerConnectivity({ ...s, timeoutMs: 2000 })
        },
      })
      expect(seenUseTls).toBe(false)
      expect(tested.check.healthy).toBe(true)
      expect(tested.check.banner).toContain('* OK')
      expect(tested.server.status).toBe('healthy')
    } finally {
      if (prevAllowPrivate === undefined) delete process.env.ALLOW_PRIVATE_MAIL_HOSTS
      else process.env.ALLOW_PRIVATE_MAIL_HOSTS = prevAllowPrivate
      tcpServer.close()
    }

    const resources = listResources(user.id)
    expect(Array.isArray(resources)).toBe(true)
  })

  it('deduplicates repeated inbound webhook deliveries using externalMessageId', () => {
    const first = ingestInboundEmail({
      toAddress: 'dedup@example.com',
      fromAddress: 'auth@example.com',
      subject: 'Your OTP',
      bodyText: 'Code: 445566',
      externalMessageId: 'resend:re_dedup_1',
    })
    const second = ingestInboundEmail({
      toAddress: 'dedup@example.com',
      fromAddress: 'auth@example.com',
      subject: 'Your OTP',
      bodyText: 'Code: 445566',
      externalMessageId: 'resend:re_dedup_1',
    })

    expect(first.deduplicated).toBeUndefined()
    expect(second.deduplicated).toBe(true)
    expect(second.message.id).toBe(first.message.id)
    expect(second.extractedCode).toBe('445566')

    const countRow = getDb()
      .query('SELECT COUNT(*) as c FROM messages WHERE external_message_id = ?')
      .get('resend:re_dedup_1') as { c: number }
    expect(countRow.c).toBe(1)
  })
})
