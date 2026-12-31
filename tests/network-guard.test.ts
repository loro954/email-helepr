import { afterEach, describe, expect, test } from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { closeDb } from '../src/server/db'
import { testMailServerConnectivity } from '../src/server/mail-checks'
import {
  assertSafeWebhookUrl,
  isBlockedHostname,
  isBlockedIpAddress,
  resolveSafeMailTarget,
} from '../src/server/network-guard'
import { createMailServer, registerUser } from '../src/server/services'

let tempDir: string | null = null
const prevAllowPrivate = process.env.ALLOW_PRIVATE_MAIL_HOSTS

function setupTempDb() {
  closeDb()
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remail-ssrf-test-'))
  process.env.DATABASE_PATH = path.join(tempDir, 'remail.sqlite')
  process.env.CREDENTIAL_ENCRYPTION_KEY = 'test-ssrf-encryption-key'
  process.env.SEED_DEMO = 'false'
  process.env.NODE_ENV = 'test'
  delete process.env.ALLOW_PRIVATE_MAIL_HOSTS
}

afterEach(() => {
  closeDb()
  if (prevAllowPrivate === undefined) delete process.env.ALLOW_PRIVATE_MAIL_HOSTS
  else process.env.ALLOW_PRIVATE_MAIL_HOSTS = prevAllowPrivate
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
  tempDir = null
})

describe('network SSRF guard', () => {
  test('blocks private, loopback, metadata, CGNAT, and IPv4-mapped addresses', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.10',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '192.168.1.5',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '64:ff9b::10.0.0.1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      'ff02::1',
    ]
    for (const ip of blocked) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be blocked`).toBe(true)
    }

    const allowed = ['1.1.1.1', '8.8.8.8', '93.184.216.34', '2606:4700:4700::1111']
    for (const ip of allowed) {
      expect(isBlockedIpAddress(ip), `expected ${ip} to be allowed`).toBe(false)
    }
  })

  test('blocks internal hostname suffixes and metadata aliases', () => {
    expect(isBlockedHostname('localhost')).toBe(true)
    expect(isBlockedHostname('app.localhost')).toBe(true)
    expect(isBlockedHostname('postgres.railway.internal')).toBe(true)
    expect(isBlockedHostname('metadata.google.internal')).toBe(true)
    expect(isBlockedHostname('printer.local')).toBe(true)
    expect(isBlockedHostname('imap.gmail.com')).toBe(false)
  })

  test('rejects DNS names if any resolved address is private', async () => {
    await expect(
      resolveSafeMailTarget('dual.example.com', {
        allowPrivateHosts: false,
        resolver: async () => [
          { address: '93.184.216.34', family: 4 },
          { address: '127.0.0.1', family: 4 },
        ],
      }),
    ).rejects.toThrow('private or reserved address')

    const ok = await resolveSafeMailTarget('imap.example.com', {
      allowPrivateHosts: false,
      resolver: async () => [{ address: '93.184.216.34', family: 4 }],
    })
    expect(ok).toEqual({ hostname: 'imap.example.com', address: '93.184.216.34', family: 4 })
  })

  test('rejects unsafe webhook URLs and allows clean HTTPS URLs', async () => {
    await expect(assertSafeWebhookUrl('file:///etc/passwd', { allowPrivateHosts: false })).rejects.toThrow()
    await expect(assertSafeWebhookUrl('http://user:pass@example.com/hook', { allowPrivateHosts: false })).rejects.toThrow('credentials')
    await expect(assertSafeWebhookUrl('http://169.254.169.254/latest/meta-data', { allowPrivateHosts: false })).rejects.toThrow('private or reserved')

    const url = await assertSafeWebhookUrl('https://hooks.example.com/inbound', {
      allowPrivateHosts: false,
      resolver: async () => [{ address: '93.184.216.34', family: 4 }],
    })
    expect(url.hostname).toBe('hooks.example.com')
  })

  test('rejects internal targets in connectivity probes and createMailServer by default', async () => {
    setupTempDb()
    const probe = await testMailServerConnectivity({
      host: '127.0.0.1',
      port: 993,
      protocol: 'imap',
    })
    expect(probe.healthy).toBe(false)
    expect(probe.error).toContain('private or reserved')

    const { user } = await registerUser('ssrf@example.com', 'secret123', 'SSRF Tester')
    expect(() =>
      createMailServer(user.id, {
        name: 'Internal DB',
        host: 'postgres.railway.internal',
        port: 5432,
        protocol: 'imap',
        username: 'x',
      }),
    ).toThrow('Internal hostnames are not allowed')

    expect(() =>
      createMailServer(user.id, {
        name: 'Metadata Hook',
        host: 'http://169.254.169.254/latest/meta-data',
        port: 80,
        protocol: 'webhook',
        username: 'x',
      }),
    ).toThrow('Private or reserved IP addresses are not allowed')
  })
})
