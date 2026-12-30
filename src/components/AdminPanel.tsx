import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Plus, Trash2 } from 'lucide-react'
import {
  adminCreateAnnouncementFn,
  adminCreateProjectFn,
  adminDeleteAnnouncementFn,
  adminDeleteResourceFn,
  adminGetOverviewFn,
  adminImportPublicResourcesFn,
  adminListAnnouncementsFn,
  adminListCardKeysFn,
  adminListProjectsFn,
  adminListPublicResourcesFn,
  adminListUsersFn,
  adminMintCardKeysFn,
  adminUpdateProjectFn,
  adminUpdateResourceStatusFn,
  adminUpdateUserFn,
} from '#/server/functions'
import type { ResourceStatus, ResourceType, SupplyMode } from '#/shared/types'

type AdminSection = 'projects' | 'pool' | 'cards' | 'announcements' | 'users'

function fmtMoney(cents: number) {
  return `$${(cents / 100).toFixed(2)}`
}

export function AdminPanel({ notify }: { notify: (kind: 'success' | 'error', text: string) => void }) {
  const queryClient = useQueryClient()
  const [section, setSection] = useState<AdminSection>('projects')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Create project form
  const [pSlug, setPSlug] = useState('')
  const [pName, setPName] = useState('')
  const [pCategory, setPCategory] = useState('AI')
  const [pDesc, setPDesc] = useState('')
  const [pPriceCents, setPPriceCents] = useState('15')
  const [pRegex, setPRegex] = useState('(\\d{6})')
  const [pSupply, setPSupply] = useState<SupplyMode>('public_only')

  // Public pool import form
  const [poolType, setPoolType] = useState<ResourceType>('domain')
  const [poolContent, setPoolContent] = useState('')
  const [poolMarkValid, setPoolMarkValid] = useState(true)

  // Card mint form
  const [cardCount, setCardCount] = useState('5')
  const [cardAmount, setCardAmount] = useState('10.00')
  const [cardPrefix, setCardPrefix] = useState('RM')
  const [lastMinted, setLastMinted] = useState<string[]>([])

  // Announcement form
  const [aTitleEn, setATitleEn] = useState('')
  const [aTitleZh, setATitleZh] = useState('')
  const [aBodyEn, setABodyEn] = useState('')
  const [aBodyZh, setABodyZh] = useState('')
  const [aStatus, setAStatus] = useState<'active' | 'notice'>('active')

  // User balance adjustments
  const [creditDeltas, setCreditDeltas] = useState<Record<number, string>>({})

  const { data: stats } = useQuery({
    queryKey: ['adminOverview'],
    queryFn: () => adminGetOverviewFn(),
  })

  const { data: projects = [] } = useQuery({
    queryKey: ['adminProjects'],
    queryFn: () => adminListProjectsFn(),
    enabled: section === 'projects',
  })

  const { data: poolResources = [] } = useQuery({
    queryKey: ['adminPublicResources'],
    queryFn: () => adminListPublicResourcesFn(),
    enabled: section === 'pool',
  })

  const { data: cardKeys = [] } = useQuery({
    queryKey: ['adminCardKeys'],
    queryFn: () => adminListCardKeysFn(),
    enabled: section === 'cards',
  })

  const { data: announcements = [] } = useQuery({
    queryKey: ['adminAnnouncements'],
    queryFn: () => adminListAnnouncementsFn(),
    enabled: section === 'announcements',
  })

  const { data: users = [] } = useQuery({
    queryKey: ['adminUsers'],
    queryFn: () => adminListUsersFn(),
    enabled: section === 'users',
  })

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text)
    setCopiedId(key)
    setTimeout(() => setCopiedId((c) => (c === key ? null : c)), 1500)
  }

  const invalidateOverview = async () => {
    await queryClient.invalidateQueries({ queryKey: ['adminOverview'] })
    await queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
  }

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await adminCreateProjectFn({
        data: {
          slug: pSlug,
          name: pName,
          category: pCategory,
          description: pDesc,
          priceCents: Number(pPriceCents) || 0,
          matchRegex: pRegex,
          supplyMode: pSupply,
        },
      })
      setPSlug('')
      setPName('')
      setPDesc('')
      await queryClient.invalidateQueries({ queryKey: ['adminProjects'] })
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
      notify('success', 'Project created.')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create project')
    }
  }

  const handleToggleProject = async (projectId: number, isActive: boolean) => {
    try {
      await adminUpdateProjectFn({ data: { projectId, isActive: !isActive } })
      await queryClient.invalidateQueries({ queryKey: ['adminProjects'] })
      await queryClient.invalidateQueries({ queryKey: ['projects'] })
      notify('success', `Project ${!isActive ? 'activated' : 'disabled'}.`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed')
    }
  }

  const handleImportPool = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await adminImportPublicResourcesFn({
        data: { type: poolType, content: poolContent, markValid: poolMarkValid },
      })
      setPoolContent('')
      await queryClient.invalidateQueries({ queryKey: ['adminPublicResources'] })
      await invalidateOverview()
      notify('success', `Imported ${res.imported} public mailbox(es) (${res.skipped} skipped).`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import failed')
    }
  }

  const handlePoolStatus = async (resourceId: number, status: ResourceStatus) => {
    try {
      await adminUpdateResourceStatusFn({ data: { resourceId, status } })
      await queryClient.invalidateQueries({ queryKey: ['adminPublicResources'] })
      await invalidateOverview()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update status')
    }
  }

  const handleDeletePool = async (resourceId: number) => {
    try {
      await adminDeleteResourceFn({ data: { resourceId } })
      await queryClient.invalidateQueries({ queryKey: ['adminPublicResources'] })
      await invalidateOverview()
      notify('success', 'Resource deleted.')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete resource')
    }
  }

  const handleMintCards = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const amountCents = Math.round(Number(cardAmount) * 100)
      if (!Number.isFinite(amountCents) || amountCents <= 0) {
        notify('error', 'Enter a valid positive credit amount.')
        return
      }
      const created = await adminMintCardKeysFn({
        data: {
          count: Math.max(1, Math.min(100, Number(cardCount) || 1)),
          amountCents,
          prefix: cardPrefix || 'RM',
        },
      })
      setLastMinted(created.map((c) => c.code))
      await queryClient.invalidateQueries({ queryKey: ['adminCardKeys'] })
      await invalidateOverview()
      notify('success', `Minted ${created.length} card key(s).`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Mint failed')
    }
  }

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await adminCreateAnnouncementFn({
        data: {
          titleEn: aTitleEn,
          titleZh: aTitleZh || aTitleEn,
          bodyEn: aBodyEn,
          bodyZh: aBodyZh || aBodyEn,
          status: aStatus,
        },
      })
      setATitleEn('')
      setATitleZh('')
      setABodyEn('')
      setABodyZh('')
      await queryClient.invalidateQueries({ queryKey: ['adminAnnouncements'] })
      await invalidateOverview()
      notify('success', 'Announcement published.')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Publish failed')
    }
  }

  const handleDeleteAnnouncement = async (id: number) => {
    try {
      await adminDeleteAnnouncementFn({ data: { id } })
      await queryClient.invalidateQueries({ queryKey: ['adminAnnouncements'] })
      await invalidateOverview()
      notify('success', 'Announcement deleted.')
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleToggleRole = async (userId: number, currentRole: 'user' | 'admin') => {
    try {
      const next = currentRole === 'admin' ? 'user' : 'admin'
      await adminUpdateUserFn({ data: { userId, role: next } })
      await queryClient.invalidateQueries({ queryKey: ['adminUsers'] })
      notify('success', `Role updated to ${next}.`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Role update failed')
    }
  }

  const handleAdjustCredits = async (userId: number) => {
    const raw = creditDeltas[userId] ?? ''
    const cents = Math.round(Number(raw) * 100)
    if (!Number.isFinite(cents) || cents === 0) {
      notify('error', 'Enter a non-zero USD delta (e.g. 25 or -5).')
      return
    }
    try {
      await adminUpdateUserFn({ data: { userId, adjustBalanceCents: cents } })
      setCreditDeltas((prev) => ({ ...prev, [userId]: '' }))
      await queryClient.invalidateQueries({ queryKey: ['adminUsers'] })
      await invalidateOverview()
      notify('success', `Adjusted balance by ${fmtMoney(cents)}.`)
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Adjustment failed')
    }
  }

  const sections: Array<{ id: AdminSection; label: string }> = [
    { id: 'projects', label: 'Projects' },
    { id: 'pool', label: 'Public Pool' },
    { id: 'cards', label: 'Card Keys' },
    { id: 'announcements', label: 'Announcements' },
    { id: 'users', label: 'Users' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {stats && (
        <div className="kpi-grid">
          <div className="card kpi-card">
            <span className="kpi-label">Users</span>
            <span className="kpi-value">{stats.totalUsers}</span>
          </div>
          <div className="card kpi-card">
            <span className="kpi-label">Orders (active / done)</span>
            <span className="kpi-value">
              {stats.activeOrders} / {stats.completedOrders}
            </span>
          </div>
          <div className="card kpi-card">
            <span className="kpi-label">Public pool (valid / total)</span>
            <span className="kpi-value">
              {stats.publicResourcesValid} / {stats.publicResourcesTotal}
            </span>
          </div>
          <div className="card kpi-card">
            <span className="kpi-label">Unused card keys</span>
            <span className="kpi-value">{stats.unusedCardKeys}</span>
          </div>
          <div className="card kpi-card">
            <span className="kpi-label">Active polling servers</span>
            <span className="kpi-value">{stats.pollableServers}</span>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`btn btn-sm ${section === s.id ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSection(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      {section === 'projects' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <strong style={{ display: 'block', marginBottom: 10 }}>Create Project</strong>
            <form onSubmit={handleCreateProject} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
              <input className="input mono" placeholder="slug (e.g. stripe)" value={pSlug} onChange={(e) => setPSlug(e.target.value)} required />
              <input className="input" placeholder="Name" value={pName} onChange={(e) => setPName(e.target.value)} required />
              <input className="input" placeholder="Category" value={pCategory} onChange={(e) => setPCategory(e.target.value)} required />
              <input className="input mono" type="number" min="0" placeholder="Price (cents)" value={pPriceCents} onChange={(e) => setPPriceCents(e.target.value)} required />
              <input className="input mono" placeholder="OTP regex" value={pRegex} onChange={(e) => setPRegex(e.target.value)} />
              <select className="select" value={pSupply} onChange={(e) => setPSupply(e.target.value as SupplyMode)}>
                <option value="public_only">public_only</option>
                <option value="private_only">private_only</option>
                <option value="mixed">mixed</option>
              </select>
              <input
                className="input"
                style={{ gridColumn: '1 / -1' }}
                placeholder="Description"
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-primary btn-sm" style={{ justifySelf: 'start' }}>
                <Plus size={14} /> Add project
              </button>
            </form>
          </div>

          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Supply</th>
                  <th>Regex</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {p.slug}
                      </div>
                    </td>
                    <td>{p.category}</td>
                    <td className="mono">{fmtMoney(p.priceCents)}</td>
                    <td className="mono">{p.supplyMode}</td>
                    <td className="mono" style={{ fontSize: 11.5 }}>{p.matchRegex || 'default'}</td>
                    <td>
                      <span className={`badge ${p.isActive ? 'badge-success' : 'badge-neutral'}`}>
                        {p.isActive ? 'active' : 'disabled'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleToggleProject(p.id, p.isActive)}
                      >
                        {p.isActive ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'pool' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <strong style={{ display: 'block', marginBottom: 10 }}>Import to Public Mailbox Pool</strong>
            <form onSubmit={handleImportPool} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <select className="select" style={{ maxWidth: 180 }} value={poolType} onChange={(e) => setPoolType(e.target.value as ResourceType)}>
                  <option value="domain">domain</option>
                  <option value="microsoft">microsoft</option>
                  <option value="icloud">icloud</option>
                  <option value="proto">proto</option>
                </select>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                  <input type="checkbox" checked={poolMarkValid} onChange={(e) => setPoolMarkValid(e.target.checked)} />
                  Mark imported mailboxes as valid immediately
                </label>
              </div>
              <textarea
                className="input mono"
                rows={4}
                placeholder={'box01@yourdomain.com----password_or_token\nbox02@yourdomain.com----password_or_token'}
                value={poolContent}
                onChange={(e) => setPoolContent(e.target.value)}
                required
              />
              <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
                <Plus size={14} /> Import to public pool
              </button>
            </form>
          </div>

          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Type</th>
                  <th>Suffix</th>
                  <th>Status</th>
                  <th>Credentials</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {poolResources.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      No public pool mailboxes yet.
                    </td>
                  </tr>
                ) : (
                  poolResources.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.email}</td>
                      <td>{r.type}</td>
                      <td className="mono">{r.suffix}</td>
                      <td>
                        <span className={`badge ${r.status === 'valid' ? 'badge-success' : r.status === 'leased' ? 'badge-warning' : 'badge-danger'}`}>
                          {r.status}
                        </span>
                      </td>
                      <td>{r.hasCredentials ? 'encrypted' : 'none'}</td>
                      <td style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handlePoolStatus(r.id, r.status === 'valid' ? 'invalid' : 'valid')}
                        >
                          {r.status === 'valid' ? 'Disable' : 'Mark valid'}
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleDeletePool(r.id)}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'cards' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <strong style={{ display: 'block', marginBottom: 10 }}>Mint Prepaid Card Keys</strong>
            <form onSubmit={handleMintCards} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input className="input mono" style={{ width: 90 }} type="number" min="1" max="100" value={cardCount} onChange={(e) => setCardCount(e.target.value)} placeholder="Count" />
              <input className="input mono" style={{ width: 120 }} type="number" step="0.01" min="0.01" value={cardAmount} onChange={(e) => setCardAmount(e.target.value)} placeholder="USD amount" />
              <input className="input mono" style={{ width: 110 }} maxLength={8} value={cardPrefix} onChange={(e) => setCardPrefix(e.target.value)} placeholder="Prefix" />
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} /> Mint keys
              </button>
            </form>
            {lastMinted.length > 0 && (
              <div className="alert alert-success" style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong>Newly minted keys</strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyText('minted', lastMinted.join('\n'))}
                  >
                    {copiedId === 'minted' ? <Check size={13} /> : <Copy size={13} />} Copy all
                  </button>
                </div>
                <pre className="mono" style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap' }}>{lastMinted.join('\n')}</pre>
              </div>
            )}
          </div>

          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Redeemed by</th>
                </tr>
              </thead>
              <tbody>
                {cardKeys.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      No card keys minted yet.
                    </td>
                  </tr>
                ) : (
                  cardKeys.map((c) => (
                    <tr key={c.id}>
                      <td className="mono">{c.code}</td>
                      <td className="mono">{fmtMoney(c.amountCents)}</td>
                      <td>
                        <span className={`badge ${c.redeemedBy ? 'badge-neutral' : 'badge-success'}`}>
                          {c.redeemedBy ? 'redeemed' : 'unused'}
                        </span>
                      </td>
                      <td style={{ fontSize: 12.5 }}>{c.redeemedByEmail ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'announcements' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad">
            <strong style={{ display: 'block', marginBottom: 10 }}>Publish Announcement</strong>
            <form onSubmit={handleCreateAnnouncement} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 130px', gap: 8 }}>
                <input className="input" placeholder="Title (EN)" value={aTitleEn} onChange={(e) => setATitleEn(e.target.value)} required />
                <input className="input" placeholder="Title (ZH, optional)" value={aTitleZh} onChange={(e) => setATitleZh(e.target.value)} />
                <select className="select" value={aStatus} onChange={(e) => setAStatus(e.target.value as 'active' | 'notice')}>
                  <option value="active">active</option>
                  <option value="notice">notice</option>
                </select>
              </div>
              <textarea className="input" rows={2} placeholder="Body (EN)" value={aBodyEn} onChange={(e) => setABodyEn(e.target.value)} required />
              <textarea className="input" rows={2} placeholder="Body (ZH, optional)" value={aBodyZh} onChange={(e) => setABodyZh(e.target.value)} />
              <button type="submit" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>
                <Plus size={14} /> Publish
              </button>
            </form>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {announcements.map((a) => (
              <div key={a.id} className="card card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <strong>{a.titleEn}</strong>
                    <span className={`badge ${a.status === 'active' ? 'badge-success' : 'badge-neutral'}`}>{a.status}</span>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>{a.bodyEn}</p>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleDeleteAnnouncement(a.id)}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'users' && (
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Balance</th>
                <th>Adjust USD</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.name}</strong>
                    <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {u.email}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${u.role === 'admin' ? 'badge-warning' : 'badge-neutral'}`}>{u.role}</span>
                  </td>
                  <td className="mono">{fmtMoney(u.balanceCents)}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        className="input mono"
                        style={{ width: 90 }}
                        type="number"
                        step="0.01"
                        placeholder="+25"
                        value={creditDeltas[u.id] ?? ''}
                        onChange={(e) => setCreditDeltas((prev) => ({ ...prev, [u.id]: e.target.value }))}
                      />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleAdjustCredits(u.id)}>
                        Apply
                      </button>
                    </div>
                  </td>
                  <td>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleToggleRole(u.id, u.role)}>
                      Make {u.role === 'admin' ? 'user' : 'admin'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
