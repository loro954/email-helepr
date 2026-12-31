import { afterEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { closeDb } from '../src/server/db'
import { parseRawMimeEmail } from '../src/server/inbound-adapters'
import { fetchImapUnseenMessages, fetchPop3Messages } from '../src/server/mail-poller'
import {
  createMailServer,
  createOrder,
  getOrderByNo,
  listProjects,
  pickupMessages,
  pollAllMailServers,
  pollMailServer,
  registerUser,
} from '../src/server/services'

let tempDir: string | null = null
const servers: net.Server[] = []
const prevAllowPrivate = process.env.ALLOW_PRIVATE_MAIL_HOSTS

function setupTempDb() {
  closeDb()
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remail-poll-test-'))
  process.env.DATABASE_PATH = path.join(tempDir, 'remail.sqlite')
  process.env.CREDENTIAL_ENCRYPTION_KEY = 'test-poll-encryption-key'
  process.env.SEED_DEMO = 'false'
  process.env.NODE_ENV = 'test'
  process.env.ALLOW_PRIVATE_MAIL_HOSTS = 'true'
}

afterEach(async () => {
  closeDb()
  if (prevAllowPrivate === undefined) delete process.env.ALLOW_PRIVATE_MAIL_HOSTS
  else process.env.ALLOW_PRIVATE_MAIL_HOSTS = prevAllowPrivate
  while (servers.length > 0) {
    const s = servers.pop()!
    await new Promise<void>((resolve) => s.close(() => resolve()))
  }
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
  tempDir = null
})

async function startTcpServer(onConnection: (socket: net.Socket) => void): Promise<number> {
  const srv = net.createServer(onConnection)
  servers.push(srv)
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve))
  const addr = srv.address() as net.AddressInfo
  return addr.port
}

describe('IMAP / POP3 polling', () => {
  test('fetches unseen messages over IMAP, extracts OTP, completes order, and deduplicates repeat polls', async () => {
    setupTempDb()
    const { user } = await registerUser('poll-imap@example.com', 'secret123', 'IMAP User')
    const project = listProjects().find((p) => p.slug === 'openai')!
    const order = createOrder({ userId: user.id, projectId: project.id, emailSuffix: 'outlook.com' })

    const rawMime = [
      'From: OpenAI <noreply@openai.com>',
      `Delivered-To: ${order.deliveryEmail}`,
      'Subject: Sign-in code',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Your verification code is =37=34=31=38=35=32.\r\nExpires in 10 minutes.',
    ].join('\r\n')
    const rawBytes = Buffer.byteLength(rawMime, 'utf8')

    const port = await startTcpServer((socket) => {
      socket.write('* OK Mock IMAP4rev1 ready\r\n')
      let buf = ''
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8')
        let nl = buf.indexOf('\r\n')
        while (nl !== -1) {
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 2)
          const space = line.indexOf(' ')
          const tag = line.slice(0, space)
          const cmd = line.slice(space + 1)

          if (/^LOGIN\b/i.test(cmd)) {
            if (cmd.includes('"goodpass"')) socket.write(`${tag} OK LOGIN completed\r\n`)
            else socket.write(`${tag} NO LOGIN failed\r\n`)
          } else if (/^SELECT INBOX/i.test(cmd)) {
            socket.write('* OK [UIDVALIDITY 991122] UIDs valid\r\n')
            socket.write(`${tag} OK [READ-WRITE] SELECT completed\r\n`)
          } else if (/^UID SEARCH UNSEEN/i.test(cmd)) {
            socket.write('* SEARCH 101\r\n')
            socket.write(`${tag} OK UID SEARCH completed\r\n`)
          } else if (/^UID FETCH 101/i.test(cmd)) {
            socket.write(`* 1 FETCH (UID 101 BODY[] {${rawBytes}}\r\n${rawMime})\r\n`)
            socket.write(`${tag} OK UID FETCH completed\r\n`)
          } else if (/^LOGOUT/i.test(cmd)) {
            socket.write('* BYE Logging out\r\n')
            socket.write(`${tag} OK LOGOUT completed\r\n`)
            socket.end()
          }
          nl = buf.indexOf('\r\n')
        }
      })
    })

    const server = createMailServer(user.id, {
      name: 'Local IMAP',
      host: '127.0.0.1',
      port,
      protocol: 'imap',
      username: 'relay',
      secret: 'goodpass',
      useTls: false,
      pollingEnabled: true,
    })

    const first = await pollMailServer(user.id, server.id)
    expect(first.result.error).toBeNull()
    expect(first.result.fetchedCount).toBe(1)
    expect(first.result.ingestedCount).toBe(1)
    expect(first.result.matchedOrders).toEqual([order.orderNo])
    expect(first.server.status).toBe('healthy')
    expect(first.server.lastPollCount).toBe(1)

    const updatedOrder = getOrderByNo(user.id, order.orderNo)
    expect(updatedOrder?.status).toBe('completed')
    expect(updatedOrder?.verificationCode).toBe('741852')

    const second = await pollMailServer(user.id, server.id)
    expect(second.result.ingestedCount).toBe(0)
    expect(second.result.skippedCount).toBe(1)
    expect(pickupMessages(user.id, { orderNo: order.orderNo }).messages).toHaveLength(1)

    const badServer = createMailServer(user.id, {
      name: 'Bad Auth IMAP',
      host: '127.0.0.1',
      port,
      protocol: 'imap',
      username: 'relay',
      secret: 'wrongpass',
      useTls: false,
      pollingEnabled: false,
    })
    const badRes = await pollMailServer(user.id, badServer.id)
    expect(badRes.server.status).toBe('auth_error')
    expect(badRes.result.error).toContain('authentication failed')

    // Ensure pollAllMailServers skips pollingEnabled=false server
    const allRes = await pollAllMailServers()
    expect(allRes).toHaveLength(1)
    expect(allRes[0].serverId).toBe(server.id)
  })

  test('fetches dot-stuffed POP3 messages and parses Delivered-To + quoted-printable', async () => {
    const rawEmail = [
      'From: noreply@github.com',
      'To: popbox@example.com',
      'Subject: Verify device',
      '',
      'Code: 654321',
      '..leading-dot line',
    ].join('\r\n')

    const port = await startTcpServer((socket) => {
      socket.write('+OK Mock POP3 ready\r\n')
      let buf = ''
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8')
        let nl = buf.indexOf('\r\n')
        while (nl !== -1) {
          const line = buf.slice(0, nl)
          buf = buf.slice(nl + 2)
          if (line.startsWith('USER ')) socket.write('+OK user accepted\r\n')
          else if (line.startsWith('PASS ')) socket.write('+OK logged in\r\n')
          else if (line === 'UIDL') socket.write('+OK\r\n1 uidl-abc-1\r\n.\r\n')
          else if (line === 'RETR 1') socket.write(`+OK octets\r\n${rawEmail}\r\n.\r\n`)
          else if (line === 'QUIT') {
            socket.write('+OK bye\r\n')
            socket.end()
          }
          nl = buf.indexOf('\r\n')
        }
      })
    })

    const res = await fetchPop3Messages({
      host: '127.0.0.1',
      port,
      username: 'popbox',
      password: 'pw',
      useTls: false,
      allowPrivateHosts: true,
    })

    expect(res.messages).toHaveLength(1)
    expect(res.messages[0].externalId).toBe('uidl-abc-1')
    expect(res.messages[0].raw).toContain('\r\n.leading-dot line')
    const parsed = parseRawMimeEmail(res.messages[0].raw)
    expect(parsed.toAddress).toBe('popbox@example.com')
    expect(parsed.bodyText).toContain('654321')
  })

  test('rejects CRLF injection in IMAP credentials before sending', async () => {
    const port = await startTcpServer((socket) => {
      socket.write('* OK Mock IMAP ready\r\n')
    })
    await expect(
      fetchImapUnseenMessages({
        host: '127.0.0.1',
        port,
        username: 'user\r\nLOGOUT',
        password: 'pw',
        useTls: false,
        allowPrivateHosts: true,
      }),
    ).rejects.toThrow('Invalid control characters')
  })
})
