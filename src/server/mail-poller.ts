import net from 'node:net'
import tls from 'node:tls'
import { resolveSafeMailTarget } from './network-guard'

export interface MailPollConnectionConfig {
  host: string
  port: number
  username: string
  password: string
  useTls?: boolean | null
  timeoutMs?: number
  maxMessages?: number
  maxMessageBytes?: number
  allowPrivateHosts?: boolean
}

export interface FetchedRawMessage {
  externalId: string
  raw: string
}

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_MAX_MESSAGES = 20
const DEFAULT_MAX_MESSAGE_BYTES = 512 * 1024

function assertNoCrlf(value: string, field: string): string {
  if (/[\r\n]/.test(value)) {
    throw new Error(`Invalid control characters in ${field}.`)
  }
  return value
}

function escapeImapString(value: string): string {
  assertNoCrlf(value, 'IMAP credential')
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function resolveUseTls(protocol: 'imap' | 'pop3', port: number, useTls?: boolean | null): boolean {
  if (typeof useTls === 'boolean') return useTls
  return protocol === 'imap' ? port === 993 : port === 995
}

class SocketByteReader {
  private socket: net.Socket | tls.TLSSocket
  private buffer: Buffer = Buffer.alloc(0)
  private waiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = []
  private ended = false
  private error: Error | null = null
  private timeoutMs: number
  private maxBufferedBytes: number

  constructor(socket: net.Socket | tls.TLSSocket, timeoutMs: number, maxBufferedBytes: number) {
    this.socket = socket
    this.timeoutMs = timeoutMs
    this.maxBufferedBytes = maxBufferedBytes

    socket.on('data', (chunk: Buffer) => {
      if (this.buffer.length + chunk.length > this.maxBufferedBytes) {
        this.fail(new Error('Mail server response exceeded maximum allowed size.'))
        socket.destroy()
        return
      }
      this.buffer = Buffer.concat([this.buffer, chunk])
      this.flush()
    })

    socket.on('end', () => {
      this.ended = true
      this.flush()
    })

    socket.on('close', () => {
      this.ended = true
      this.flush()
    })

    socket.on('error', (err) => {
      this.fail(err)
    })
  }

  private fail(err: Error) {
    if (!this.error) this.error = err
    this.flush()
  }

  private flush() {
    const waiters = this.waiters
    this.waiters = []
    for (const w of waiters) {
      if (this.error) w.reject(this.error)
      else w.resolve()
    }
  }

  private waitForData(): Promise<void> {
    if (this.error) return Promise.reject(this.error)
    if (this.ended) return Promise.reject(new Error('Connection closed unexpectedly by mail server.'))
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w.resolve !== onResolve)
        reject(new Error(`Mail server timed out after ${this.timeoutMs}ms.`))
      }, this.timeoutMs)
      const onResolve = () => {
        clearTimeout(timer)
        resolve()
      }
      const onReject = (err: Error) => {
        clearTimeout(timer)
        reject(err)
      }
      this.waiters.push({ resolve: onResolve, reject: onReject })
    })
  }

  async readLine(): Promise<string> {
    while (true) {
      const idx = this.buffer.indexOf('\n')
      if (idx !== -1) {
        const line = this.buffer.subarray(0, idx + 1).toString('utf8').replace(/\r?\n$/, '')
        this.buffer = this.buffer.subarray(idx + 1)
        return line
      }
      await this.waitForData()
    }
  }

  async readBytes(length: number): Promise<Buffer> {
    while (this.buffer.length < length) {
      await this.waitForData()
    }
    const out = this.buffer.subarray(0, length)
    this.buffer = this.buffer.subarray(length)
    return out
  }

  write(data: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.socket.write(data, 'utf8', (err) => {
        if (err) reject(err)
        else resolve()
      })
    })
  }

  close() {
    this.socket.destroy()
  }
}

async function openSocket(
  host: string,
  port: number,
  useTls: boolean,
  timeoutMs: number,
  allowPrivateHosts?: boolean,
): Promise<net.Socket | tls.TLSSocket> {
  const target = await resolveSafeMailTarget(host, { allowPrivateHosts })
  return await new Promise((resolve, reject) => {
    let settled = false
    const onError = (err: Error) => {
      if (settled) return
      settled = true
      socket.destroy()
      reject(err)
    }
    const timer = setTimeout(() => {
      onError(new Error(`Connection to ${target.hostname}:${port} timed out after ${timeoutMs}ms.`))
    }, timeoutMs)

    const onReady = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.removeListener('error', onError)
      resolve(socket)
    }

    const socket: net.Socket | tls.TLSSocket = useTls
      ? tls.connect(
          {
            host: target.address,
            port,
            servername: net.isIP(target.hostname) ? undefined : target.hostname,
            rejectUnauthorized: true,
          },
          onReady,
        )
      : net.createConnection({ host: target.address, port, family: target.family }, onReady)

    socket.once('error', onError)
  })
}

export async function fetchImapUnseenMessages(
  config: MailPollConnectionConfig,
): Promise<{ uidValidity: string; messages: FetchedRawMessage[] }> {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxMessages = config.maxMessages ?? DEFAULT_MAX_MESSAGES
  const maxBytes = config.maxMessageBytes ?? DEFAULT_MAX_MESSAGE_BYTES
  const useTls = resolveUseTls('imap', config.port, config.useTls)

  const socket = await openSocket(config.host, config.port, useTls, timeoutMs, config.allowPrivateHosts)
  const reader = new SocketByteReader(socket, timeoutMs, maxBytes + 64 * 1024)
  let seq = 0
  const nextTag = () => `A${String(++seq).padStart(4, '0')}`

  const runCommand = async (cmd: string): Promise<{ status: string; lines: string[]; literals: string[] }> => {
    const tag = nextTag()
    await reader.write(`${tag} ${cmd}\r\n`)
    const lines: string[] = []
    const literals: string[] = []

    while (true) {
      const line = await reader.readLine()
      const litMatch = line.match(/\{(\d+)\}$/)
      if (litMatch) {
        const size = Number(litMatch[1])
        if (size > maxBytes) {
          throw new Error(`IMAP message literal (${size} bytes) exceeds limit of ${maxBytes} bytes.`)
        }
        const rawBuf = await reader.readBytes(size)
        literals.push(rawBuf.toString('utf8'))
        lines.push(line)
        // Consume the trailing line after the literal (e.g. ")" or more attributes)
        const trailer = await reader.readLine()
        lines.push(trailer)
        if (trailer.startsWith(`${tag} `)) {
          return { status: trailer.slice(tag.length + 1), lines, literals }
        }
        continue
      }

      if (line.startsWith(`${tag} `)) {
        return { status: line.slice(tag.length + 1), lines, literals }
      }
      lines.push(line)
    }
  }

  try {
    const greeting = await reader.readLine()
    if (!/^\*\s+(OK|PREAUTH)\b/i.test(greeting)) {
      throw new Error(`Unexpected IMAP greeting: ${greeting}`)
    }

    const loginRes = await runCommand(`LOGIN ${escapeImapString(config.username)} ${escapeImapString(config.password)}`)
    if (!/^OK\b/i.test(loginRes.status)) {
      throw new Error(`IMAP authentication failed: ${loginRes.status}`)
    }

    const selectRes = await runCommand('SELECT INBOX')
    if (!/^OK\b/i.test(selectRes.status)) {
      throw new Error(`IMAP SELECT INBOX failed: ${selectRes.status}`)
    }

    let uidValidity = '0'
    for (const line of selectRes.lines) {
      const m = line.match(/\[UIDVALIDITY\s+(\d+)\]/i)
      if (m?.[1]) {
        uidValidity = m[1]
        break
      }
    }

    const searchRes = await runCommand('UID SEARCH UNSEEN')
    if (!/^OK\b/i.test(searchRes.status)) {
      throw new Error(`IMAP UID SEARCH failed: ${searchRes.status}`)
    }

    const uids: string[] = []
    for (const line of searchRes.lines) {
      const m = line.match(/^\*\s+SEARCH(?:\s+(.*))?$/i)
      if (m?.[1]) {
        for (const token of m[1].trim().split(/\s+/)) {
          if (/^\d+$/.test(token)) uids.push(token)
        }
      }
    }

    const targets = uids.slice(-maxMessages)
    const messages: FetchedRawMessage[] = []
    for (const uid of targets) {
      const fetchRes = await runCommand(`UID FETCH ${uid} (BODY.PEEK[])`)
      if (!/^OK\b/i.test(fetchRes.status)) continue
      const raw = fetchRes.literals[0]
      if (!raw) continue
      messages.push({
        externalId: `${uidValidity}:${uid}`,
        raw,
      })
    }

    try {
      await runCommand('LOGOUT')
    } catch {
      // Server may close immediately on LOGOUT
    }

    return { uidValidity, messages }
  } finally {
    reader.close()
  }
}

export async function fetchPop3Messages(config: MailPollConnectionConfig): Promise<{ messages: FetchedRawMessage[] }> {
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxMessages = config.maxMessages ?? DEFAULT_MAX_MESSAGES
  const maxBytes = config.maxMessageBytes ?? DEFAULT_MAX_MESSAGE_BYTES
  const useTls = resolveUseTls('pop3', config.port, config.useTls)

  const socket = await openSocket(config.host, config.port, useTls, timeoutMs, config.allowPrivateHosts)
  const reader = new SocketByteReader(socket, timeoutMs, maxBytes + 64 * 1024)

  const readDotTerminated = async (): Promise<string[]> => {
    const out: string[] = []
    let bytes = 0
    while (true) {
      const line = await reader.readLine()
      if (line === '.') return out
      const unstuffed = line.startsWith('..') ? line.slice(1) : line
      bytes += Buffer.byteLength(unstuffed, 'utf8') + 1
      if (bytes > maxBytes) {
        throw new Error(`POP3 message exceeded limit of ${maxBytes} bytes.`)
      }
      out.push(unstuffed)
    }
  }

  try {
    const greeting = await reader.readLine()
    if (!greeting.startsWith('+OK')) {
      throw new Error(`Unexpected POP3 greeting: ${greeting}`)
    }

    await reader.write(`USER ${assertNoCrlf(config.username, 'POP3 username')}\r\n`)
    const userRes = await reader.readLine()
    if (!userRes.startsWith('+OK')) {
      throw new Error(`POP3 USER rejected: ${userRes}`)
    }

    await reader.write(`PASS ${assertNoCrlf(config.password, 'POP3 password')}\r\n`)
    const passRes = await reader.readLine()
    if (!passRes.startsWith('+OK')) {
      throw new Error(`POP3 authentication failed: ${passRes}`)
    }

    let entries: Array<{ num: number; uidl: string }> = []
    await reader.write('UIDL\r\n')
    const uidlRes = await reader.readLine()
    if (uidlRes.startsWith('+OK')) {
      const lines = await readDotTerminated()
      for (const line of lines) {
        const m = line.trim().match(/^(\d+)\s+(\S+)$/)
        if (m) entries.push({ num: Number(m[1]), uidl: m[2] })
      }
    } else {
      await reader.write('STAT\r\n')
      const statRes = await reader.readLine()
      if (!statRes.startsWith('+OK')) {
        throw new Error(`POP3 STAT failed: ${statRes}`)
      }
      const count = Number(statRes.split(/\s+/)[1] || 0)
      for (let i = 1; i <= count; i++) {
        entries.push({ num: i, uidl: `msg-${i}` })
      }
    }

    const targets = entries.slice(-maxMessages)
    const messages: FetchedRawMessage[] = []
    for (const item of targets) {
      await reader.write(`RETR ${item.num}\r\n`)
      const retrRes = await reader.readLine()
      if (!retrRes.startsWith('+OK')) continue
      const lines = await readDotTerminated()
      messages.push({
        externalId: item.uidl,
        raw: lines.join('\r\n'),
      })
    }

    try {
      await reader.write('QUIT\r\n')
    } catch {
      // Ignore close race on QUIT
    }

    return { messages }
  } finally {
    reader.close()
  }
}
