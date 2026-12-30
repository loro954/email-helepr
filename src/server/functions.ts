import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { z } from 'zod'
import {
  AppError,
  createApiKey,
  createDomain,
  createMailServer,
  createOrder,
  deleteResource,
  deleteSession,
  getDashboardSummary,
  getUserBySessionToken,
  importResourcesFromText,
  ingestInboundEmail,
  listAnnouncements,
  listApiKeys,
  listDomains,
  listMailServers,
  listOrders,
  listProjects,
  listResources,
  listWalletTransactions,
  loginUser,
  pickupMessages,
  redeemCardKey,
  refundOrder,
  registerUser,
  revokeApiKey,
  testMailServer,
  validateResource,
  verifyDomain,
} from './services'
import { buildClearSessionCookie, buildSessionCookie, parseCookie, SESSION_COOKIE_NAME } from './auth'
import { randomOtpCode } from './crypto'
import type { PublicUser, ResourceType } from '../shared/types'

function getSessionUserFromServerRequest(): PublicUser | null {
  const req = getRequest()
  const raw = parseCookie(req?.headers.get('cookie') ?? null, SESSION_COOKIE_NAME)
  return getUserBySessionToken(raw)
}

function requireSessionUser(): PublicUser {
  const user = getSessionUserFromServerRequest()
  if (!user) {
    throw new AppError('Please sign in to continue.', 401, 'UNAUTHORIZED')
  }
  return user
}

export const getCurrentUserFn = createServerFn({ method: 'GET' }).handler(async () => {
  return getSessionUserFromServerRequest()
})

export const getAnnouncementsFn = createServerFn({ method: 'GET' }).handler(async () => {
  return listAnnouncements()
})

export const getProjectsFn = createServerFn({ method: 'GET' })
  .validator(
    z
      .object({
        q: z.string().optional(),
        category: z.string().optional(),
      })
      .optional(),
  )
  .handler(async ({ data }) => {
    return listProjects(data?.q, data?.category)
  })

export const loginFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      email: z.string().email(),
      password: z.string().min(6),
    }),
  )
  .handler(async ({ data }) => {
    const { user, sessionToken } = await loginUser(data.email, data.password)
    setResponseHeader('Set-Cookie', buildSessionCookie(sessionToken))
    return user
  })

export const registerFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      name: z.string().min(1).max(80),
      email: z.string().email(),
      password: z.string().min(6).max(128),
    }),
  )
  .handler(async ({ data }) => {
    const { user, sessionToken } = await registerUser(data.email, data.password, data.name)
    setResponseHeader('Set-Cookie', buildSessionCookie(sessionToken))
    return user
  })

export const logoutFn = createServerFn({ method: 'POST' }).handler(async () => {
  const req = getRequest()
  const raw = parseCookie(req?.headers.get('cookie') ?? null, SESSION_COOKIE_NAME)
  if (raw) {
    deleteSession(raw)
  }
  setResponseHeader('Set-Cookie', buildClearSessionCookie())
  return { ok: true }
})

export const getDashboardSummaryFn = createServerFn({ method: 'GET' }).handler(async () => {
  const user = requireSessionUser()
  return getDashboardSummary(user.id)
})

export const getOrdersFn = createServerFn({ method: 'GET' })
  .validator(z.object({ status: z.string().optional() }).optional())
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return listOrders(user.id, data?.status)
  })

export const createOrderFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.number().int().positive(),
      emailSuffix: z.string().min(3).max(120).optional(),
      serviceMode: z.enum(['code', 'mail']).optional(),
      supply: z.enum(['public_only', 'private_only', 'mixed']).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return createOrder({
      userId: user.id,
      projectId: data.projectId,
      emailSuffix: data.emailSuffix,
      serviceMode: data.serviceMode,
      supply: data.supply,
    })
  })

export const refundOrderFn = createServerFn({ method: 'POST' })
  .validator(z.object({ orderNo: z.string().min(3) }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return refundOrder(user.id, data.orderNo)
  })

export const getOrderPickupFn = createServerFn({ method: 'GET' })
  .validator(z.object({ orderNo: z.string().min(3) }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return pickupMessages(user.id, { orderNo: data.orderNo })
  })

export const simulateInboundMailFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      orderNo: z.string().min(3),
      toAddress: z.string().email(),
      projectName: z.string().min(1),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    const owned = listOrders(user.id).find((o) => o.orderNo === data.orderNo)
    if (!owned) throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND')

    const code = randomOtpCode()
    const slug = owned.projectSlug.replace(/[^a-z0-9]/g, '') || 'service'
    return ingestInboundEmail({
      orderNo: owned.orderNo,
      toAddress: data.toAddress,
      fromAddress: `noreply@${slug}.example.com`,
      subject: `Your ${data.projectName} verification code is ${code}`,
      bodyText: `Hello,\n\nUse the one-time verification code ${code} to complete your ${data.projectName} sign-in.\n\nThis code expires in 10 minutes.\n`,
    })
  })

export const getResourcesFn = createServerFn({ method: 'GET' })
  .validator(z.object({ type: z.string().optional() }).optional())
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return listResources(user.id, data?.type)
  })

export const importResourcesFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      type: z.enum(['microsoft', 'icloud', 'domain', 'proto']),
      content: z.string().min(3).max(50000),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return importResourcesFromText(user.id, data.content, data.type as ResourceType)
  })

export const validateResourceFn = createServerFn({ method: 'POST' })
  .validator(z.object({ resourceId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return await validateResource(user.id, data.resourceId)
  })

export const deleteResourceFn = createServerFn({ method: 'POST' })
  .validator(z.object({ resourceId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    deleteResource(user.id, data.resourceId)
    return { ok: true }
  })

export const getDomainsFn = createServerFn({ method: 'GET' }).handler(async () => {
  const user = requireSessionUser()
  return listDomains(user.id)
})

export const createDomainFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      domain: z.string().min(3).max(120),
      catchAll: z.boolean().default(true),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return createDomain(user.id, data.domain, data.catchAll)
  })

export const verifyDomainFn = createServerFn({ method: 'POST' })
  .validator(z.object({ domainId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return await verifyDomain(user.id, data.domainId)
  })

export const getMailServersFn = createServerFn({ method: 'GET' }).handler(async () => {
  const user = requireSessionUser()
  return listMailServers(user.id)
})

export const createMailServerFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      name: z.string().min(1).max(80),
      host: z.string().min(3).max(120),
      port: z.number().int().min(1).max(65535).default(993),
      protocol: z.enum(['imap', 'pop3', 'webhook', 'inbound_smtp']).default('imap'),
      username: z.string().min(1).max(120),
      secret: z.string().max(512).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return createMailServer(user.id, data)
  })

export const testMailServerFn = createServerFn({ method: 'POST' })
  .validator(z.object({ serverId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return await testMailServer(user.id, data.serverId)
  })

export const getApiKeysFn = createServerFn({ method: 'GET' }).handler(async () => {
  const user = requireSessionUser()
  return listApiKeys(user.id)
})

export const createApiKeyFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      name: z.string().min(1).max(80),
      scopes: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return createApiKey(user.id, data.name, data.scopes)
  })

export const revokeApiKeyFn = createServerFn({ method: 'POST' })
  .validator(z.object({ keyId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    revokeApiKey(user.id, data.keyId)
    return { ok: true }
  })

export const getWalletFn = createServerFn({ method: 'GET' }).handler(async () => {
  const user = requireSessionUser()
  return {
    balanceCents: user.balanceCents,
    transactions: listWalletTransactions(user.id),
  }
})

export const redeemCardFn = createServerFn({ method: 'POST' })
  .validator(z.object({ code: z.string().min(3).max(64) }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return redeemCardKey(user.id, data.code)
  })
