import dns from 'node:dns/promises'
import net from 'node:net'

export interface ResolvedMailTarget {
  hostname: string
  address: string
  family: 4 | 6
}

export interface NetworkGuardOptions {
  allowPrivateHosts?: boolean
  resolver?: (hostname: string) => Promise<Array<{ address: string; family: number }>>
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa']
const BLOCKED_EXACT_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
])

export function isPrivateMailHostsAllowed(): boolean {
  return process.env.ALLOW_PRIVATE_MAIL_HOSTS === 'true'
}

function normalizeHostname(raw: string): string {
  const trimmed = raw.trim().toLowerCase()
  const unwrapped = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
  return unwrapped.replace(/\.+$/, '')
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let out = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n < 0 || n > 255) return null
    out = (out << 8) | n
  }
  return out >>> 0
}

function isBlockedIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip)
  if (n === null) return true

  // Block non-public, loopback, link-local, metadata, CGNAT, multicast, and reserved IPv4 blocks
  const ranges: Array<[number, number]> = [
    [0x00000000, 0x00ffffff], // 0.0.0.0/8 (unspecified)
    [0x0a000000, 0x0affffff], // 10.0.0.0/8 (RFC 1918)
    [0x64400000, 0x647fffff], // 100.64.0.0/10 (CGNAT / internal overlays)
    [0x7f000000, 0x7fffffff], // 127.0.0.0/8 (loopback)
    [0xa9fe0000, 0xa9feffff], // 169.254.0.0/16 (link-local & cloud metadata)
    [0xac100000, 0xac1fffff], // 172.16.0.0/12 (RFC 1918)
    [0xc0000000, 0xc00000ff], // 192.0.0.0/24 (IETF protocol assignments)
    [0xc0000200, 0xc00002ff], // 192.0.2.0/24 (TEST-NET-1)
    [0xc0a80000, 0xc0a8ffff], // 192.168.0.0/16 (RFC 1918)
    [0xc6120000, 0xc613ffff], // 198.18.0.0/15 (benchmarking)
    [0xc6336400, 0xc63364ff], // 198.51.100.0/24 (TEST-NET-2)
    [0xcb007100, 0xcb0071ff], // 203.0.113.0/24 (TEST-NET-3)
    [0xe0000000, 0xffffffff], // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  ]

  return ranges.some(([start, end]) => n >= start && n <= end)
}

function expandIpv6(ip: string): number[] | null {
  let clean = ip.toLowerCase()
  const zoneIdx = clean.indexOf('%')
  if (zoneIdx !== -1) clean = clean.slice(0, zoneIdx)

  // Convert trailing dotted IPv4 (e.g. ::ffff:127.0.0.1) to two 16-bit hextets
  const lastColon = clean.lastIndexOf(':')
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes('.')) {
    const v4 = ipv4ToInt(clean.slice(lastColon + 1))
    if (v4 === null) return null
    const hi = ((v4 >>> 16) & 0xffff).toString(16)
    const lo = (v4 & 0xffff).toString(16)
    clean = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const halves = clean.split('::')
  if (halves.length > 2) return null

  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []

  if (halves.length === 1 && left.length !== 8) return null
  if (halves.length === 2 && left.length + right.length >= 8) return null

  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right]
  if (groups.length !== 8) return null

  const out: number[] = []
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null
    out.push(parseInt(g, 16))
  }
  return out
}

function isBlockedIpv6(ip: string): boolean {
  const g = expandIpv6(ip)
  if (!g) return true

  const isZeroPrefix = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0

  // Unspecified (::) and loopback (::1)
  if (isZeroPrefix && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) {
    return true
  }

  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96)
  if (isZeroPrefix && (g[5] === 0xffff || g[5] === 0)) {
    const embedded = `${(g[6] >> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >> 8) & 0xff}.${g[7] & 0xff}`
    return isBlockedIpv4(embedded)
  }

  // NAT64 well-known prefix (64:ff9b::/96)
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    const embedded = `${(g[6] >> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >> 8) & 0xff}.${g[7] & 0xff}`
    return isBlockedIpv4(embedded)
  }

  // Unique local (fc00::/7)
  if ((g[0] & 0xfe00) === 0xfc00) return true
  // Link-local (fe80::/10)
  if ((g[0] & 0xffc0) === 0xfe80) return true
  // Multicast (ff00::/8)
  if ((g[0] & 0xff00) === 0xff00) return true
  // Documentation (2001:db8::/32)
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true

  return false
}

export function isBlockedIpAddress(ip: string): boolean {
  const family = net.isIP(ip)
  if (family === 4) return isBlockedIpv4(ip)
  if (family === 6) return isBlockedIpv6(ip)
  return true
}

export function isBlockedHostname(rawHost: string): boolean {
  const host = normalizeHostname(rawHost)
  if (!host) return true
  if (BLOCKED_EXACT_HOSTS.has(host)) return true
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true
  return false
}

export async function resolveSafeMailTarget(
  rawHost: string,
  options?: NetworkGuardOptions,
): Promise<ResolvedMailTarget> {
  const hostname = normalizeHostname(rawHost)
  if (!hostname || /[\r\n\s/\\?#@]/.test(hostname)) {
    throw new Error('Invalid mail server host.')
  }

  const allowPrivate = options?.allowPrivateHosts ?? isPrivateMailHostsAllowed()
  const ipFamily = net.isIP(hostname)

  if (ipFamily === 4 || ipFamily === 6) {
    if (!allowPrivate && isBlockedIpAddress(hostname)) {
      throw new Error(`Refusing to connect to private or reserved IP address (${hostname}).`)
    }
    return { hostname, address: hostname, family: ipFamily }
  }

  if (!allowPrivate && isBlockedHostname(hostname)) {
    throw new Error(`Refusing to connect to internal hostname (${hostname}).`)
  }

  const resolver =
    options?.resolver ?? ((host: string) => dns.lookup(host, { all: true, verbatim: true }))
  const entries = await resolver(hostname)
  if (!entries.length) {
    throw new Error(`Unable to resolve mail server host (${hostname}).`)
  }

  for (const entry of entries) {
    if (!allowPrivate && isBlockedIpAddress(entry.address)) {
      throw new Error(`Refusing to connect to ${hostname}: resolved to private or reserved address (${entry.address}).`)
    }
  }

  const first = entries[0]
  return {
    hostname,
    address: first.address,
    family: first.family === 6 ? 6 : 4,
  }
}

export async function assertSafeWebhookUrl(
  rawHostOrUrl: string,
  options?: NetworkGuardOptions,
): Promise<URL> {
  const candidate = /^https?:\/\//i.test(rawHostOrUrl.trim())
    ? rawHostOrUrl.trim()
    : `https://${rawHostOrUrl.trim()}`

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    throw new Error('Invalid webhook URL.')
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported webhook protocol (${parsed.protocol}).`)
  }
  if (parsed.username || parsed.password) {
    throw new Error('Webhook URL must not contain embedded credentials.')
  }

  await resolveSafeMailTarget(parsed.hostname, options)
  return parsed
}
