import dns from 'node:dns/promises'
import net from 'node:net'
import tls from 'node:tls'
import { assertSafeWebhookUrl, resolveSafeMailTarget } from './network-guard'

export interface MxCheckResult {
  valid: boolean
  records: Array<{ exchange: string; priority: number }>
  error?: string
  transient?: boolean
}

export interface DomainVerifyResult {
  verified: boolean
  expectedTarget: string
  records: Array<{ exchange: string; priority: number }>
  error?: string
}

export interface ServerConnectivityResult {
  healthy: boolean
  latencyMs: number
  banner: string | null
  error?: string
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.+$/, '')
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function lookupMxRecords(domain: string, timeoutMs = 4000): Promise<MxCheckResult> {
  const cleanDomain = normalizeHost(domain)
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanDomain)) {
    return { valid: false, records: [], error: 'Invalid domain syntax.' }
  }

  try {
    const raw = await withTimeout(dns.resolveMx(cleanDomain), timeoutMs, 'DNS MX lookup')
    const records = raw
      .map((r) => ({ exchange: normalizeHost(r.exchange), priority: r.priority }))
      .sort((a, b) => a.priority - b.priority)
    return {
      valid: records.length > 0,
      records,
      error: records.length === 0 ? 'No MX records found.' : undefined,
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    const isPermanent = code === 'ENOTFOUND' || code === 'ENODATA' || code === 'ENONAME'
    return {
      valid: false,
      records: [],
      transient: !isPermanent,
      error: err instanceof Error ? err.message : 'DNS lookup failed.',
    }
  }
}

export async function verifyDomainMx(domain: string, expectedTarget: string, timeoutMs = 4000): Promise<DomainVerifyResult> {
  const target = normalizeHost(expectedTarget)
  const res = await lookupMxRecords(domain, timeoutMs)
  if (!res.valid) {
    return {
      verified: false,
      expectedTarget: target,
      records: res.records,
      error: res.error ?? 'No MX records found.',
    }
  }
  const matched = res.records.some((r) => r.exchange === target || r.exchange.endsWith(`.${target}`))
  return {
    verified: matched,
    expectedTarget: target,
    records: res.records,
    error: matched ? undefined : `MX records point to ${res.records.map((r) => r.exchange).join(', ')}, expected ${target}.`,
  }
}

export async function testMailServerConnectivity(server: {
  host: string
  port: number
  protocol: string
  useTls?: boolean | null
  timeoutMs?: number
  allowPrivateHosts?: boolean
}): Promise<ServerConnectivityResult> {
  const timeoutMs = server.timeoutMs ?? 4000
  const started = Date.now()

  if (server.protocol === 'webhook') {
    try {
      const targetUrl = await assertSafeWebhookUrl(server.host, {
        allowPrivateHosts: server.allowPrivateHosts,
      })
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        // Use redirect: 'manual' so a public URL cannot 30x-redirect into internal networks
        const res = await fetch(targetUrl.toString(), {
          method: 'HEAD',
          redirect: 'manual',
          signal: controller.signal,
        })
        return {
          healthy: res.status < 500,
          latencyMs: Date.now() - started,
          banner: `HTTP ${res.status}`,
          error: res.status >= 500 ? `Webhook endpoint returned HTTP ${res.status}.` : undefined,
        }
      } finally {
        clearTimeout(timer)
      }
    } catch (err) {
      return {
        healthy: false,
        latencyMs: Date.now() - started,
        banner: null,
        error: err instanceof Error ? err.message : 'Webhook endpoint unreachable.',
      }
    }
  }

  let target: { hostname: string; address: string; family: 4 | 6 }
  try {
    target = await resolveSafeMailTarget(server.host, {
      allowPrivateHosts: server.allowPrivateHosts,
    })
  } catch (err) {
    return {
      healthy: false,
      latencyMs: Date.now() - started,
      banner: null,
      error: err instanceof Error ? err.message : 'Mail server host rejected.',
    }
  }

  const useTls =
    typeof server.useTls === 'boolean'
      ? server.useTls
      : server.port === 993 || server.port === 995 || server.port === 465

  return new Promise<ServerConnectivityResult>((resolve) => {
    let settled = false
    let buffer = ''

    const finish = (result: ServerConnectivityResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(result)
    }

    const socket = useTls
      ? tls.connect({
          host: target.address,
          port: server.port,
          servername: net.isIP(target.hostname) ? undefined : target.hostname,
          rejectUnauthorized: true,
        })
      : net.createConnection({ host: target.address, port: server.port, family: target.family })

    const timer = setTimeout(() => {
      finish({
        healthy: false,
        latencyMs: Date.now() - started,
        banner: buffer.trim() || null,
        error: `Connection timed out after ${timeoutMs}ms.`,
      })
    }, timeoutMs)

    socket.on('error', (err: Error) => {
      finish({
        healthy: false,
        latencyMs: Date.now() - started,
        banner: null,
        error: err.message,
      })
    })

    socket.on('data', (chunk: Buffer | string) => {
      buffer += chunk.toString('utf8')
      const lineEnd = buffer.indexOf('\n')
      if (lineEnd !== -1) {
        const banner = buffer.slice(0, lineEnd).trim()
        const looksHealthy =
          server.protocol === 'imap'
            ? banner.startsWith('* OK') || banner.startsWith('* PREAUTH')
            : server.protocol === 'pop3'
              ? banner.startsWith('+OK')
              : server.protocol === 'inbound_smtp'
                ? banner.startsWith('220')
                : banner.length > 0
        finish({
          healthy: looksHealthy,
          latencyMs: Date.now() - started,
          banner,
          error: looksHealthy ? undefined : `Unexpected server banner: ${banner}`,
        })
      }
    })
  })
}
