export type UserRole = 'user' | 'admin'
export type ResourceType = 'microsoft' | 'icloud' | 'domain' | 'proto'
export type ResourceStatus = 'valid' | 'pending' | 'invalid' | 'leased'
export type OrderStatus = 'active' | 'completed' | 'expired' | 'refunded'
export type ServiceMode = 'code' | 'mail'
export type SupplyMode = 'public_only' | 'private_only' | 'mixed'
export type TransactionType = 'bonus' | 'order_charge' | 'order_refund' | 'card_redeem' | 'recharge'

export interface PublicUser {
  id: number
  email: string
  name: string
  role: UserRole
  balanceCents: number
  createdAt: string
}

export interface ProjectDTO {
  id: number
  slug: string
  name: string
  category: string
  description: string
  iconKey: string
  priceCents: number
  avgLatencySec: number
  successRate: number
  matchRegex: string
  timeoutSec: number
  supplyMode: SupplyMode
  isActive: boolean
  availableCount: number
  suffixes: Array<{
    suffix: string
    availableCount: number
    priceCents: number
  }>
}

export interface OrderDTO {
  id: number
  orderNo: string
  userId: number
  projectId: number
  projectName: string
  projectSlug: string
  resourceId: number | null
  serviceMode: ServiceMode
  supply: SupplyMode
  emailSuffix: string
  deliveryEmail: string
  priceCents: number
  status: OrderStatus
  verificationCode: string | null
  expiresAt: string
  completedAt: string | null
  createdAt: string
  messageCount: number
}

export interface MailMessageDTO {
  id: number
  orderId: number | null
  resourceId: number | null
  fromAddress: string
  toAddress: string
  subject: string
  bodyText: string
  bodyHtml: string | null
  extractedCode: string | null
  receivedAt: string
}

export interface ResourceDTO {
  id: number
  userId: number
  serverId: number | null
  type: ResourceType
  email: string
  suffix: string
  status: ResourceStatus
  isPublic: boolean
  hasCredentials: boolean
  lastCheckedAt: string | null
  createdAt: string
}

export interface DomainDTO {
  id: number
  userId: number
  domain: string
  catchAll: boolean
  verified: boolean
  dnsTarget: string
  mailboxCount: number
  lastCheckedAt: string | null
  lastError: string | null
  createdAt: string
}

export interface MailServerDTO {
  id: number
  userId: number
  name: string
  host: string
  port: number
  protocol: string
  username: string
  status: string
  hasSecret: boolean
  useTls: boolean | null
  pollingEnabled: boolean
  lastCheckedAt: string | null
  lastPolledAt: string | null
  lastPollError: string | null
  lastPollCount: number
  createdAt: string
}

export interface ApiKeyDTO {
  id: number
  name: string
  prefix: string
  scopes: string
  rateLimitPerMin: number
  lastUsedAt: string | null
  isActive: boolean
  createdAt: string
}

export interface WalletTransactionDTO {
  id: number
  type: TransactionType
  amountCents: number
  balanceAfterCents: number
  referenceNo: string
  note: string
  createdAt: string
}

export interface AnnouncementDTO {
  id: number
  titleEn: string
  titleZh: string
  bodyEn: string
  bodyZh: string
  status: 'active' | 'notice'
  createdAt: string
}

export interface DashboardSummaryDTO {
  user: PublicUser
  stats: {
    balanceCents: number
    activeOrders: number
    completedOrders: number
    totalResources: number
    validResources: number
    avgLatencySec: number
    activeApiKeys: number
  }
  recentOrders: OrderDTO[]
  announcements: AnnouncementDTO[]
}

export interface PollResultDTO {
  serverId: number
  protocol: string
  fetchedCount: number
  ingestedCount: number
  skippedCount: number
  matchedOrders: string[]
  error: string | null
}

export interface CardKeyDTO {
  id: number
  code: string
  amountCents: number
  redeemedBy: number | null
  redeemedByEmail: string | null
  redeemedAt: string | null
  createdAt: string
}

export interface AdminStatsDTO {
  totalUsers: number
  totalOrders: number
  activeOrders: number
  completedOrders: number
  publicResourcesTotal: number
  publicResourcesValid: number
  publicResourcesLeased: number
  unusedCardKeys: number
  pollableServers: number
}

export interface AdminProjectDTO {
  id: number
  slug: string
  name: string
  category: string
  description: string
  iconKey: string
  priceCents: number
  avgLatencySec: number
  successRate: number
  matchRegex: string
  timeoutSec: number
  supplyMode: SupplyMode
  isActive: boolean
}
