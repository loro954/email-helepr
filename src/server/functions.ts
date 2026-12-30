import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { z } from 'zod'
import {
  AppError,
  createApiKey,
  createDomain,
  createMailServer,
  createOrder,
  deleteMailServer,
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
  pollMailServer,
  redeemCardKey,
  refundOrder,
  registerUser,
  revokeApiKey,
  testMailServer,
  updateMailServer,
  validateResource,
  verifyDomain,
} from './services'
import {
  adminCreateAnnouncement,
  adminCreateProject,
  adminDeleteAnnouncement,
  adminDeleteResource,
  adminGetStats,
  adminImportPublicResources,
  adminListCardKeys,
  adminListProjects,
  adminListPublicResources,
  adminListUsers,
  adminMintCardKeys,
  adminUpdateProject,
  adminUpdateResourceStatus,
  adminUpdateUser,
} from './admin-services'
import { buildClearSessionCookie, buildSessionCookie, parseCookie, requireAdmin, SESSION_COOKIE_NAME } from './auth'
import { randomOtpCode } from './crypto'
import type { PublicUser, ResourceType } from '../shared/types'

function getSessionUserFromServerRequest(): PublicUser | null {
  const req = getRequest()
  const raw = parseCookie(req?.headers.get('cookie') ?? null, SESSION_COOKIE_NAME)
  return getUserBySessionToken(raw)
}

function requireSessionUser(): PublicUser {
  const user = getSessionUserFromServerRequest()
  if (!user) throw new AppError('Authentication required.', 401, 'UNAUTHORIZED')
  return user
}

function requireAdminUser(): PublicUser {
  const user = requireSessionUser()
  requireAdmin(user)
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
      useTls: z.boolean().nullable().optional(),
      pollingEnabled: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return createMailServer(user.id, data)
  })

export const updateMailServerFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      serverId: z.number().int().positive(),
      pollingEnabled: z.boolean().optional(),
      useTls: z.boolean().nullable().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return updateMailServer(user.id, data.serverId, {
      pollingEnabled: data.pollingEnabled,
      useTls: data.useTls,
    })
  })

export const deleteMailServerFn = createServerFn({ method: 'POST' })
  .validator(z.object({ serverId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    deleteMailServer(user.id, data.serverId)
    return { ok: true }
  })

export const testMailServerFn = createServerFn({ method: 'POST' })
  .validator(z.object({ serverId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return await testMailServer(user.id, data.serverId)
  })

export const pollMailServerFn = createServerFn({ method: 'POST' })
  .validator(z.object({ serverId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    const user = requireSessionUser()
    return await pollMailServer(user.id, data.serverId)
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

// ─── Admin Server Functions ───────────────────────────────────────────────────

export const adminGetOverviewFn = createServerFn({ method: 'GET' }).handler(async () => {
  requireAdminUser()
  return adminGetStats()
})

export const adminListProjectsFn = createServerFn({ method: 'GET' }).handler(async () => {
  requireAdminUser()
  return adminListProjects()
})

export const adminCreateProjectFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      slug: z.string().min(2).max(60),
      name: z.string().min(1).max(80),
      category: z.string().min(1).max(40),
      description: z.string().min(1).max(280),
      iconKey: z.string().max(32).optional(),
      priceCents: z.number().int().min(0).max(1_000_000),
      matchRegex: z.string().max(200).optional(),
      timeoutSec: z.number().int().min(30).max(86400).optional(),
      supplyMode: z.enum(['public_only', 'private_only', 'mixed']).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    requireAdminUser()
    return adminCreateProject(data)
  })

export const adminUpdateProjectFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      projectId: z.number().int().positive(),
      name: z.string().min(1).max(80).optional(),
      category: z.string().min(1).max(40).optional(),
      description: z.string().min(1).max(280).optional(),
      priceCents: z.number().int().min(0).max(1_000_000).optional(),
      matchRegex: z.string().max(200).optional(),
      timeoutSec: z.number().int().min(30).max(86400).optional(),
      supplyMode: z.enum(['public_only', 'private_only', 'mixed']).optional(),
      isActive: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    requireAdminUser()
    const { projectId, ...rest } = data
    return adminUpdateProject(projectId, rest)
  })

export const adminListPublicResourcesFn = createServerFn({ method: 'GET' }).handler(async () => {
  requireAdminUser()
  return adminListPublicResources()
})

export const adminImportPublicResourcesFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      type: z.enum(['microsoft', 'icloud', 'domain', 'proto']),
      content: z.string().min(3).max(100_000),
      markValid: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const admin = requireAdminUser()
    return adminImportPublicResources(admin.id, data.content, data.type as ResourceType, data.markValid ?? true)
  })

export const adminUpdateResourceStatusFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      resourceId: z.number().int().positive(),
      status: z.enum(['valid', 'pending', 'invalid', 'leased']),
      isPublic: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    requireAdminUser()
    return adminUpdateResourceStatus(data.resourceId, data.status, data.isPublic)
  })

export const adminDeleteResourceFn = createServerFn({ method: 'POST' })
  .validator(z.object({ resourceId: z.number().int().positive() }))
  .handler(async ({ data }) => {
    requireAdminUser()
    adminDeleteResource(data.resourceId)
    return { ok: true }
  })

export const adminListCardKeysFn = createServerFn({ method: 'GET' }).handler(async () => {
  requireAdminUser()
  return adminListCardKeys()
})

export const adminMintCardKeysFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      count: z.number().int().min(1).max(100),
      amountCents: z.number().int().min(1).max(10_000_000),
      prefix: z.string().min(1).max(8).optional(),
    }),
  )
  .handler(async ({ data }) => {
    requireAdminUser()
    return adminMintCardKeys(data)
  })

export const adminListAnnouncementsFn = createServerFn({ method: 'GET' }).handler(async () => {
  requireAdminUser()
  return listAnnouncements()
})

export const adminCreateAnnouncementFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      titleEn: z.string().min(1).max(160),
      titleZh: z.string().min(1).max(160),
      bodyEn: z.string().min(1).max(1000),
      bodyZh: z.string().min(1).max(1000),
      status: z.enum(['active', 'notice']).optional(),
    }),
  )
  .handler(async ({ data }) => {
    requireAdminUser()
    return adminCreateAnnouncement(data)
  })

export const adminDeleteAnnouncementFn = createServerFn({ method: 'POST' })
  .validator(z.object({ id: z.number().int().positive() }))
  .handler(async ({ data }) => {
    requireAdminUser()
    adminDeleteAnnouncement(data.id)
    return { ok: true }
  })

export const adminListUsersFn = createServerFn({ method: 'GET' }).handler(async () => {
  requireAdminUser()
  return adminListUsers()
})

export const adminUpdateUserFn = createServerFn({ method: 'POST' })
  .validator(
    z.object({
      userId: z.number().int().positive(),
      role: z.enum(['user', 'admin']).optional(),
      adjustBalanceCents: z.number().int().min(-10_000_000).max(10_000_000).optional(),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data }) => {
    requireAdminUser()
    return adminUpdateUser(data)
  })
