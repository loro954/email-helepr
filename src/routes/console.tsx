import { useState } from 'react'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Copy,
  CreditCard,
  Database,
  Globe,
  Inbox,
  KeyRound,
  LayoutDashboard,
  MailPlus,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  X,
} from 'lucide-react'
import { AdminPanel } from '#/components/AdminPanel'
import {
  createApiKeyFn,
  createDomainFn,
  createMailServerFn,
  createOrderFn,
  deleteMailServerFn,
  deleteResourceFn,
  getApiKeysFn,
  getCurrentUserFn,
  getDashboardSummaryFn,
  getDomainsFn,
  getMailServersFn,
  getOrderPickupFn,
  getOrdersFn,
  getProjectsFn,
  getResourcesFn,
  getWalletFn,
  importResourcesFn,
  pollMailServerFn,
  redeemCardFn,
  refundOrderFn,
  revokeApiKeyFn,
  simulateInboundMailFn,
  testMailServerFn,
  updateMailServerFn,
  validateResourceFn,
  verifyDomainFn,
} from '#/server/functions'
import type { OrderDTO, ResourceType } from '#/shared/types'

export const Route = createFileRoute('/console')({
  beforeLoad: async () => {
    const user = await getCurrentUserFn()
    if (!user) {
      throw redirect({ to: '/login' })
    }
    return { user }
  },
  component: ConsolePage,
})

type ConsoleTab = 'overview' | 'orders' | 'resources' | 'domains' | 'apikeys' | 'wallet' | 'admin'

function fmtMoney(cents: number) {
  return `$${(cents / 100).toFixed(2)}`
}

function statusBadge(status: string) {
  if (status === 'completed' || status === 'valid' || status === 'healthy') return 'badge-success'
  if (status === 'active' || status === 'pending' || status === 'leased') return 'badge-warning'
  if (status === 'invalid' || status === 'expired' || status === 'auth_error' || status === 'unreachable') return 'badge-danger'
  return 'badge-neutral'
}

function ConsolePage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<ConsoleTab>('overview')
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Orders state
  const [orderProjectId, setOrderProjectId] = useState(1)
  const [orderSuffix, setOrderSuffix] = useState('outlook.com')
  const [activeOrderNo, setActiveOrderNo] = useState<string | null>(null)
  const [orderBusy, setOrderBusy] = useState(false)

  // Resource import modal
  const [showImport, setShowImport] = useState(false)
  const [importType, setImportType] = useState<ResourceType>('microsoft')
  const [importContent, setImportContent] = useState('sample.box01@outlook.com----demo_token\nsample.box02@outlook.com----demo_token')
  const [resourceFilter, setResourceFilter] = useState<string>('all')

  // Domain & server forms
  const [domainInput, setDomainInput] = useState('')
  const [srvName, setSrvName] = useState('')
  const [srvHost, setSrvHost] = useState('')
  const [srvPort, setSrvPort] = useState('993')
  const [srvProtocol, setSrvProtocol] = useState<'imap' | 'pop3' | 'webhook' | 'inbound_smtp'>('imap')
  const [srvUser, setSrvUser] = useState('')
  const [srvSecret, setSrvSecret] = useState('')
  const [srvTlsMode, setSrvTlsMode] = useState<'auto' | 'tls' | 'plain'>('auto')
  const [srvPolling, setSrvPolling] = useState(true)

  // API key form
  const [newKeyName, setNewKeyName] = useState('')
  const [revealedKey, setRevealedKey] = useState<string | null>(null)

  // Wallet redeem
  const [cardCode, setCardCode] = useState('')

  const notify = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text })
    setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 3500)
  }

  const copyText = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value)
    setCopiedKey(label)
    setTimeout(() => setCopiedKey((c) => (c === label ? null : c)), 1600)
  }

  const { data: summary } = useQuery({
    queryKey: ['dashboardSummary'],
    queryFn: () => getDashboardSummaryFn(),
  })

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => getProjectsFn(),
  })

  const { data: orders = [], refetch: refetchOrders } = useQuery({
    queryKey: ['orders'],
    queryFn: () => getOrdersFn(),
    refetchInterval: tab === 'orders' ? 4000 : false,
  })

  const { data: pickupDetail, refetch: refetchPickup } = useQuery({
    queryKey: ['pickup', activeOrderNo],
    queryFn: () => getOrderPickupFn({ data: { orderNo: activeOrderNo! } }),
    enabled: Boolean(activeOrderNo),
    refetchInterval: activeOrderNo ? 3000 : false,
  })

  const { data: resources = [] } = useQuery({
    queryKey: ['resources', resourceFilter],
    queryFn: () => getResourcesFn({ data: { type: resourceFilter === 'all' ? undefined : resourceFilter } }),
    enabled: tab === 'resources',
  })

  const { data: domains = [] } = useQuery({
    queryKey: ['domains'],
    queryFn: () => getDomainsFn(),
    enabled: tab === 'domains',
  })

  const { data: servers = [] } = useQuery({
    queryKey: ['mailServers'],
    queryFn: () => getMailServersFn(),
    enabled: tab === 'domains',
  })

  const { data: apiKeys = [] } = useQuery({
    queryKey: ['apiKeys'],
    queryFn: () => getApiKeysFn(),
    enabled: tab === 'apikeys',
  })

  const { data: wallet } = useQuery({
    queryKey: ['wallet'],
    queryFn: () => getWalletFn(),
    enabled: tab === 'wallet',
  })

  const refreshAllAccountData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['currentUser'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] }),
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
      queryClient.invalidateQueries({ queryKey: ['wallet'] }),
      queryClient.invalidateQueries({ queryKey: ['resources'] }),
      queryClient.invalidateQueries({ queryKey: ['apiKeys'] }),
    ])
  }

  const handleQuickOrder = async () => {
    setOrderBusy(true)
    try {
      const order = await createOrderFn({
        data: { projectId: orderProjectId, emailSuffix: orderSuffix, serviceMode: 'code', supply: 'public_only' },
      })
      await refreshAllAccountData()
      setTab('orders')
      setActiveOrderNo(order.orderNo)
      notify('success', `Allocated ${order.deliveryEmail} (${order.orderNo})`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create order')
    } finally {
      setOrderBusy(false)
    }
  }

  const handleSimulateOtp = async (order: OrderDTO) => {
    try {
      const res = await simulateInboundMailFn({
        data: { orderNo: order.orderNo, toAddress: order.deliveryEmail, projectName: order.projectName },
      })
      await refreshAllAccountData()
      if (activeOrderNo === order.orderNo) await refetchPickup()
      notify('success', `Simulated inbound email · OTP ${res.extractedCode ?? 'received'}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Simulation failed')
    }
  }

  const handleRefund = async (orderNo: string) => {
    try {
      await refundOrderFn({ data: { orderNo } })
      await refreshAllAccountData()
      notify('success', `Refunded order ${orderNo}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Refund failed')
    }
  }

  const handleImportResources = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await importResourcesFn({ data: { type: importType, content: importContent } })
      await queryClient.invalidateQueries({ queryKey: ['resources'] })
      await queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      setShowImport(false)
      notify('success', `Imported ${res.imported} mailbox(es), skipped ${res.skipped}.`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import failed')
    }
  }

  const handleCreateDomain = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const created = await createDomainFn({ data: { domain: domainInput, catchAll: true } })
      setDomainInput('')
      await queryClient.invalidateQueries({ queryKey: ['domains'] })
      notify('success', `Domain added. Point its MX record to ${created.dnsTarget}.`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add domain')
    }
  }

  const handleVerifyDomain = async (domainId: number, domainName: string) => {
    try {
      const res = await verifyDomainFn({ data: { domainId } })
      await queryClient.invalidateQueries({ queryKey: ['domains'] })
      if (res.check.verified) {
        notify('success', `MX verified for ${domainName}`)
      } else {
        notify('error', res.check.error || `MX not verified for ${domainName}`)
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Verification failed')
    }
  }

  const handleCreateServer = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await createMailServerFn({
        data: {
          name: srvName,
          host: srvHost,
          port: Number(srvPort) || 993,
          protocol: srvProtocol,
          username: srvUser,
          secret: srvSecret || undefined,
          useTls: srvTlsMode === 'auto' ? null : srvTlsMode === 'tls',
          pollingEnabled: srvPolling,
        },
      })
      setSrvName('')
      setSrvHost('')
      setSrvUser('')
      setSrvSecret('')
      setSrvTlsMode('auto')
      setSrvPolling(true)
      await queryClient.invalidateQueries({ queryKey: ['mailServers'] })
      notify('success', 'Mail server added.')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to add server')
    }
  }

  const handleTestServer = async (serverId: number, serverName: string) => {
    try {
      const res = await testMailServerFn({ data: { serverId } })
      await queryClient.invalidateQueries({ queryKey: ['mailServers'] })
      if (res.check.healthy) {
        notify('success', `${serverName} reachable (${res.check.latencyMs}ms)`)
      } else {
        notify('error', res.check.error || `${serverName} unreachable`)
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Connectivity test failed')
    }
  }

  const handlePollServer = async (serverId: number, serverName: string) => {
    try {
      const res = await pollMailServerFn({ data: { serverId } })
      await queryClient.invalidateQueries({ queryKey: ['mailServers'] })
      await refreshAllAccountData()
      if (res.result.error) {
        notify('error', `${serverName}: ${res.result.error}`)
      } else {
        notify(
          'success',
          `${serverName}: fetched ${res.result.fetchedCount}, ingested ${res.result.ingestedCount} (${res.result.skippedCount} skipped)`,
        )
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Poll failed')
    }
  }

  const handleToggleServerPolling = async (serverId: number, enabled: boolean) => {
    try {
      await updateMailServerFn({ data: { serverId, pollingEnabled: !enabled } })
      await queryClient.invalidateQueries({ queryKey: ['mailServers'] })
      notify('success', `Auto-polling ${!enabled ? 'enabled' : 'paused'}.`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update server')
    }
  }

  const handleDeleteServer = async (serverId: number) => {
    try {
      await deleteMailServerFn({ data: { serverId } })
      await queryClient.invalidateQueries({ queryKey: ['mailServers'] })
      notify('success', 'Mail server deleted.')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete server')
    }
  }

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await createApiKeyFn({ data: { name: newKeyName || 'Production Key' } })
      setRevealedKey(res.rawKey)
      setNewKeyName('')
      await queryClient.invalidateQueries({ queryKey: ['apiKeys'] })
      await queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      notify('success', 'API key created. Copy it now — it is shown only once.')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create API key')
    }
  }

  const handleRedeemCard = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await redeemCardFn({ data: { code: cardCode } })
      setCardCode('')
      await refreshAllAccountData()
      notify('success', `Redeemed ${res.code} for +${fmtMoney(res.creditedCents)}`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Redemption failed')
    }
  }

  const navTabs: Array<{ id: ConsoleTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={16} /> },
    { id: 'orders', label: 'Orders & Pickup', icon: <Inbox size={16} /> },
    { id: 'resources', label: 'Resources', icon: <Database size={16} /> },
    { id: 'domains', label: 'Domains & Servers', icon: <Globe size={16} /> },
    { id: 'apikeys', label: 'API Keys', icon: <KeyRound size={16} /> },
    { id: 'wallet', label: 'Wallet & Billing', icon: <CreditCard size={16} /> },
    ...(summary?.user.role === 'admin' ? [{ id: 'admin' as const, label: 'Admin', icon: <Shield size={16} /> }] : []),
  ]

  return (
    <div className="container page-wrap">
      <div className="page-header">
        <div>
          <h1 className="page-title">Console</h1>
          <p className="page-subtitle">
            Manage verification orders, live OTP pickup, mailbox pools, custom domains, and API keys.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            className="select"
            style={{ width: 'auto', minWidth: 136, height: 36, padding: '0 10px' }}
            value={orderProjectId}
            onChange={(e) => setOrderProjectId(Number(e.target.value))}
            aria-label="Quick order project"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({fmtMoney(p.priceCents)})
              </option>
            ))}
          </select>
          <select
            className="select"
            style={{ width: 'auto', minWidth: 140, height: 36, padding: '0 10px' }}
            value={orderSuffix}
            onChange={(e) => setOrderSuffix(e.target.value)}
            aria-label="Quick order suffix"
          >
            <option value="outlook.com">@outlook.com</option>
            <option value="icloud.com">@icloud.com</option>
            <option value="mail.demo-relay.io">@mail.demo-relay.io</option>
          </select>
          <button
            id="btn-quick-order"
            type="button"
            className="btn btn-primary btn-sm"
            style={{ height: 36 }}
            disabled={orderBusy}
            onClick={handleQuickOrder}
          >
            <MailPlus size={15} />
            {orderBusy ? 'Allocating...' : 'New order'}
          </button>
        </div>
      </div>

      {toast && (
        <div className={`alert ${toast.kind === 'success' ? 'alert-success' : 'alert-error'}`} style={{ marginBottom: 18 }}>
          {toast.text}
        </div>
      )}

      <div className="console-layout">
        <aside className="card console-nav" aria-label="Console sections">
          {navTabs.map((item) => (
            <button
              key={item.id}
              id={`tab-${item.id}`}
              type="button"
              className={`console-tab ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </aside>

        <section style={{ minWidth: 0 }}>
          {tab === 'overview' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div className="grid-4">
                <div className="card card-pad">
                  <div className="stat-label">Wallet Balance</div>
                  <div className="stat-value">{fmtMoney(summary?.stats.balanceCents ?? 0)}</div>
                </div>
                <div className="card card-pad">
                  <div className="stat-label">Active Orders</div>
                  <div className="stat-value">{summary?.stats.activeOrders ?? 0}</div>
                </div>
                <div className="card card-pad">
                  <div className="stat-label">Valid Mailboxes</div>
                  <div className="stat-value">
                    {summary?.stats.validResources ?? 0}
                    <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-muted)' }}>
                      {' '}
                      / {summary?.stats.totalResources ?? 0}
                    </span>
                  </div>
                </div>
                <div className="card card-pad">
                  <div className="stat-label">Active API Keys</div>
                  <div className="stat-value">{summary?.stats.activeApiKeys ?? 0}</div>
                </div>
              </div>

              <div className="card">
                <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>Recent Orders</strong>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab('orders')}>
                    View all
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Project</th>
                        <th>Delivery Email</th>
                        <th>OTP</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(summary?.recentOrders ?? []).map((o) => (
                        <tr key={o.id}>
                          <td className="mono" style={{ fontWeight: 600 }}>{o.orderNo}</td>
                          <td>{o.projectName}</td>
                          <td className="mono" style={{ fontSize: 12.5 }}>{o.deliveryEmail}</td>
                          <td>
                            {o.verificationCode ? (
                              <button
                                type="button"
                                className="otp-pill"
                                onClick={() => copyText(o.orderNo, o.verificationCode!)}
                              >
                                {o.verificationCode}
                                {copiedKey === o.orderNo ? <Check size={13} /> : <Copy size={13} />}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>Waiting...</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${statusBadge(o.status)}`}>{o.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'orders' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="card">
                <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <div>
                    <strong>Orders &amp; Live OTP Pickup</strong>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Auto-refreshes every 4 seconds · click Simulate OTP to test end-to-end delivery</div>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => refetchOrders()}>
                    <RefreshCw size={14} /> Refresh
                  </button>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Project</th>
                        <th>Email</th>
                        <th>Code</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((o) => (
                        <tr key={o.id}>
                          <td className="mono" style={{ fontWeight: 600, fontSize: 12, whiteSpace: 'nowrap' }}>{o.orderNo}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{o.projectName}</td>
                          <td className="mono" style={{ fontSize: 12, maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={o.deliveryEmail}>
                            {o.deliveryEmail}
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {o.verificationCode ? (
                              <button
                                type="button"
                                className="otp-pill"
                                onClick={() => copyText(o.orderNo, o.verificationCode!)}
                              >
                                {o.verificationCode}
                                {copiedKey === o.orderNo ? <Check size={13} /> : <Copy size={13} />}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>Waiting...</span>
                            )}
                          </td>
                          <td>
                            <span className={`badge ${statusBadge(o.status)}`}>{o.status}</span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ height: 28, padding: '0 9px', fontSize: 12 }}
                                onClick={() => setActiveOrderNo(o.orderNo)}
                              >
                                Inspect
                              </button>
                              {o.status === 'active' && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    style={{ height: 28, padding: '0 9px', fontSize: 12 }}
                                    onClick={() => handleSimulateOtp(o)}
                                  >
                                    <Send size={12} /> Sim OTP
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    style={{ height: 28, padding: '0 9px', fontSize: 12 }}
                                    onClick={() => handleRefund(o.orderNo)}
                                  >
                                    Refund
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {orders.length === 0 && (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>
                            No orders yet. Click &ldquo;New order&rdquo; above to allocate a mailbox.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {activeOrderNo && pickupDetail && (
                <div className="card card-pad">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                    <div>
                      <strong className="mono">{activeOrderNo}</strong>{' '}
                      <span className={`badge ${pickupDetail.fetchState === 'matched' ? 'badge-success' : 'badge-warning'}`}>
                        {pickupDetail.fetchState}
                      </span>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => setActiveOrderNo(null)}>
                      <X size={15} />
                    </button>
                  </div>
                  {pickupDetail.messages.length === 0 ? (
                    <div className="alert alert-info">
                      Waiting for inbound mail to <code className="mono">{pickupDetail.order?.deliveryEmail}</code>. Click &ldquo;Simulate OTP&rdquo; or POST to <code>/v1/inbound/webhook</code>.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {pickupDetail.messages.map((m) => (
                        <div key={m.id} className="card card-pad" style={{ padding: 14 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}>
                            <strong>{m.subject}</strong>
                            {m.extractedCode && <span className="otp-pill">{m.extractedCode}</span>}
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 8 }}>
                            From: {m.fromAddress} → {m.toAddress}
                          </div>
                          <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'var(--font-sans)', fontSize: 13.5, color: 'var(--text-secondary)' }}>
                            {m.bodyText}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'resources' && (
            <div className="card">
              <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div className="pill-group">
                  {(['all', 'microsoft', 'icloud', 'domain', 'proto'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`filter-pill ${resourceFilter === t ? 'active' : ''}`}
                      onClick={() => setResourceFilter(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowImport(true)}>
                  <Plus size={14} /> Import TXT
                </button>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Type</th>
                      <th>Suffix</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resources.map((r) => (
                      <tr key={r.id}>
                        <td className="mono" style={{ fontSize: 12.5 }}>{r.email}</td>
                        <td><span className="badge badge-neutral">{r.type}</span></td>
                        <td className="mono" style={{ fontSize: 12.5 }}>{r.suffix}</td>
                        <td><span className={`badge ${statusBadge(r.status)}`}>{r.status}</span></td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={async () => {
                                const res = await validateResourceFn({ data: { resourceId: r.id } })
                                await queryClient.invalidateQueries({ queryKey: ['resources'] })
                                await queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
                                if (res.check.mxValid) {
                                  notify('success', `Validated ${r.email} (MX OK)`)
                                } else {
                                  notify('error', `${r.email}: ${res.check.error || 'MX check failed'} (${res.resource.status})`)
                                }
                              }}
                            >
                              Validate
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={async () => {
                                await deleteResourceFn({ data: { resourceId: r.id } })
                                await queryClient.invalidateQueries({ queryKey: ['resources'] })
                                await queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
                                notify('success', `Deleted ${r.email}`)
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'domains' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div className="grid-2">
                <div className="card card-pad">
                  <strong style={{ display: 'block', marginBottom: 10 }}>Add Custom Domain</strong>
                  <form onSubmit={handleCreateDomain} style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input mono"
                      placeholder="mail.yourdomain.com"
                      value={domainInput}
                      onChange={(e) => setDomainInput(e.target.value)}
                      required
                    />
                    <button type="submit" className="btn btn-primary btn-sm" style={{ height: 40 }}>Add</button>
                  </form>
                  <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {domains.map((d) => (
                      <div key={d.id} className="card" style={{ padding: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span className="mono" style={{ fontWeight: 600 }}>{d.domain}</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span className={`badge ${d.verified ? 'badge-success' : 'badge-warning'}`}>
                              {d.verified ? 'verified' : 'pending DNS'}
                            </span>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleVerifyDomain(d.id, d.domain)}
                            >
                              Verify MX
                            </button>
                          </div>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                          MX target: <code className="mono">{d.dnsTarget}</code> · Catch-all: {d.catchAll ? 'on' : 'off'}
                        </div>
                        {d.lastError && !d.verified && (
                          <div style={{ fontSize: 11.5, color: 'var(--danger, #e11d48)', marginTop: 4 }}>
                            {d.lastError}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="card card-pad">
                  <strong style={{ display: 'block', marginBottom: 10 }}>Add Mail Server</strong>
                  <form onSubmit={handleCreateServer} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <input className="input" placeholder="Server name" value={srvName} onChange={(e) => setSrvName(e.target.value)} required />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 8 }}>
                      <input className="input mono" placeholder="imap.example.com" value={srvHost} onChange={(e) => setSrvHost(e.target.value)} required />
                      <input className="input mono" type="number" value={srvPort} onChange={(e) => setSrvPort(e.target.value)} required />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: 8 }}>
                      <select className="select" value={srvProtocol} onChange={(e) => setSrvProtocol(e.target.value as typeof srvProtocol)}>
                        <option value="imap">IMAP</option>
                        <option value="pop3">POP3</option>
                        <option value="webhook">Webhook</option>
                        <option value="inbound_smtp">Inbound SMTP</option>
                      </select>
                      <input className="input" placeholder="Username" value={srvUser} onChange={(e) => setSrvUser(e.target.value)} required />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 130px', gap: 8, alignItems: 'center' }}>
                      <input
                        className="input"
                        type="password"
                        placeholder="Password / app token (encrypted at rest)"
                        value={srvSecret}
                        onChange={(e) => setSrvSecret(e.target.value)}
                      />
                      <select className="select" value={srvTlsMode} onChange={(e) => setSrvTlsMode(e.target.value as typeof srvTlsMode)}>
                        <option value="auto">TLS: Auto</option>
                        <option value="tls">TLS: On</option>
                        <option value="plain">TLS: Off</option>
                      </select>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      <input type="checkbox" checked={srvPolling} onChange={(e) => setSrvPolling(e.target.checked)} />
                      Enable automatic IMAP/POP3 polling
                    </label>
                    <button type="submit" className="btn btn-primary btn-sm">Add mail server</button>
                  </form>
                  <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {servers.map((s) => (
                      <div key={s.id} className="card" style={{ padding: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong>{s.name}</strong>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className={`badge ${statusBadge(s.status)}`}>{s.status}</span>
                            <span className="badge badge-neutral">{s.protocol}</span>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleTestServer(s.id, s.name)}
                            >
                              Test
                            </button>
                            {(s.protocol === 'imap' || s.protocol === 'pop3') && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => handlePollServer(s.id, s.name)}
                                >
                                  Poll Now
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => handleToggleServerPolling(s.id, s.pollingEnabled)}
                                >
                                  {s.pollingEnabled ? 'Pause' : 'Resume'}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => handleDeleteServer(s.id)}
                              title="Delete mail server"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                          {s.host}:{s.port} ({s.username}){s.hasSecret ? ' · secret stored' : ' · no secret'}
                          {(s.protocol === 'imap' || s.protocol === 'pop3') ? ` · poll: ${s.pollingEnabled ? 'on' : 'paused'}` : ''}
                        </div>
                        {s.lastPolledAt && (
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                            Last polled {new Date(s.lastPolledAt).toLocaleString()} · ingested {s.lastPollCount}
                          </div>
                        )}
                        {s.lastPollError && (
                          <div style={{ fontSize: 11.5, color: 'var(--danger, #e11d48)', marginTop: 3 }}>
                            Poll error: {s.lastPollError}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'apikeys' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="card card-pad">
                <strong style={{ display: 'block', marginBottom: 10 }}>Create API Key</strong>
                <form onSubmit={handleCreateApiKey} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 220 }}
                    placeholder="Key label (e.g. CI Signup Bot)"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm" style={{ height: 40 }}>
                    <KeyRound size={14} /> Generate key
                  </button>
                </form>

                {revealedKey && (
                  <div className="alert alert-success" style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ display: 'block', marginBottom: 2 }}>Save this key now (shown once):</strong>
                      <code className="mono" style={{ fontSize: 13 }}>{revealedKey}</code>
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyText('new-key', revealedKey)}>
                      {copiedKey === 'new-key' ? <Check size={13} /> : <Copy size={13} />}
                      Copy
                    </button>
                  </div>
                )}
              </div>

              <div className="card">
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Prefix</th>
                        <th>Scopes</th>
                        <th>Rate Limit</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {apiKeys.map((k) => (
                        <tr key={k.id}>
                          <td style={{ fontWeight: 600 }}>{k.name}</td>
                          <td className="mono">{k.prefix}...</td>
                          <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{k.scopes}</td>
                          <td className="tabular">{k.rateLimitPerMin}/min</td>
                          <td>
                            <span className={`badge ${k.isActive ? 'badge-success' : 'badge-neutral'}`}>
                              {k.isActive ? 'active' : 'revoked'}
                            </span>
                          </td>
                          <td>
                            {k.isActive && (
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={async () => {
                                  await revokeApiKeyFn({ data: { keyId: k.id } })
                                  await queryClient.invalidateQueries({ queryKey: ['apiKeys'] })
                                  await queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
                                  notify('success', `Revoked ${k.name}`)
                                }}
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'wallet' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="grid-2">
                <div className="card card-pad">
                  <div className="stat-label">Available Balance</div>
                  <div className="stat-value" style={{ fontSize: 34 }}>{fmtMoney(wallet?.balanceCents ?? 0)}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 6 }}>
                    Auto-refunds credit immediately upon order cancellation or timeout.
                  </div>
                </div>
                <div className="card card-pad">
                  <strong style={{ display: 'block', marginBottom: 8 }}>Redeem Card Key</strong>
                  <form onSubmit={handleRedeemCard} style={{ display: 'flex', gap: 8 }}>
                    <input
                      id="card-key-input"
                      className="input mono"
                      placeholder="REMAIL-WELCOME-500"
                      value={cardCode}
                      onChange={(e) => setCardCode(e.target.value)}
                      required
                    />
                    <button id="btn-redeem-card" type="submit" className="btn btn-primary btn-sm" style={{ height: 40 }}>
                      Redeem
                    </button>
                  </form>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
                    Demo keys: <code>REMAIL-WELCOME-500</code>, <code>REMAIL-DEV-1000</code>, <code>REMAIL-TEST-100</code>
                  </div>
                </div>
              </div>

              <div className="card">
                <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
                  <strong>Transaction Ledger</strong>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>Reference</th>
                        <th>Note</th>
                        <th>Amount</th>
                        <th>Balance After</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(wallet?.transactions ?? []).map((tx) => (
                        <tr key={tx.id}>
                          <td><span className="badge badge-neutral">{tx.type}</span></td>
                          <td className="mono" style={{ fontSize: 12.5 }}>{tx.referenceNo}</td>
                          <td style={{ color: 'var(--text-secondary)' }}>{tx.note}</td>
                          <td className="mono tabular" style={{ color: tx.amountCents >= 0 ? 'var(--success)' : 'var(--danger)', fontWeight: 600 }}>
                            {tx.amountCents >= 0 ? '+' : ''}
                            {fmtMoney(tx.amountCents)}
                          </td>
                          <td className="mono tabular">{fmtMoney(tx.balanceAfterCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'admin' && summary?.user.role === 'admin' && (
            <AdminPanel notify={notify} />
          )}
        </section>
      </div>

      {showImport && (
        <div className="overlay" onClick={() => setShowImport(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="modal-header">
              <strong>Bulk Import Mailbox TXT</strong>
              <button type="button" className="icon-btn" onClick={() => setShowImport(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleImportResources}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <label className="field">
                  <span className="field-label">Resource type</span>
                  <select className="select" value={importType} onChange={(e) => setImportType(e.target.value as ResourceType)}>
                    <option value="microsoft">Microsoft / Outlook</option>
                    <option value="icloud">iCloud</option>
                    <option value="domain">Custom Domain Alias</option>
                    <option value="proto">Proto Mailbox</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">One entry per line (email or email----token)</span>
                  <textarea className="textarea" rows={6} value={importContent} onChange={(e) => setImportContent(e.target.value)} required />
                </label>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowImport(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm">Import mailboxes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
