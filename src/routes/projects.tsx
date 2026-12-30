import { useMemo, useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2, Clock, Mail, Search, X } from 'lucide-react'
import { createOrderFn, getCurrentUserFn, getProjectsFn } from '#/server/functions'
import type { ProjectDTO } from '#/shared/types'

export const Route = createFileRoute('/projects')({
  component: ProjectsPage,
})

const CATEGORIES = ['All', 'AI', 'Developer', 'Cloud', 'Social', 'Productivity']

function formatPrice(cents: number) {
  return `$${(cents / 100).toFixed(2)}`
}

function ProjectsPage() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('All')
  const [selectedProject, setSelectedProject] = useState<ProjectDTO | null>(null)
  const [selectedSuffix, setSelectedSuffix] = useState('outlook.com')
  const [creating, setCreating] = useState(false)
  const [orderError, setOrderError] = useState<string | null>(null)

  const { data: user } = useQuery({
    queryKey: ['currentUser'],
    queryFn: () => getCurrentUserFn(),
  })

  const { data: projects = [], isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: () => getProjectsFn(),
  })

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return projects.filter((p) => {
      if (category !== 'All' && p.category !== category) return false
      if (!q) return true
      return `${p.name} ${p.slug} ${p.description} ${p.category}`.toLowerCase().includes(q)
    })
  }, [projects, search, category])

  const openOrderModal = (project: ProjectDTO) => {
    if (!user) {
      router.navigate({ to: '/login' })
      return
    }
    setOrderError(null)
    setSelectedProject(project)
    setSelectedSuffix(project.suffixes[0]?.suffix ?? 'outlook.com')
  }

  const handleConfirmOrder = async () => {
    if (!selectedProject) return
    setOrderError(null)
    setCreating(true)
    try {
      await createOrderFn({
        data: {
          projectId: selectedProject.id,
          emailSuffix: selectedSuffix,
          serviceMode: 'code',
          supply: 'public_only',
        },
      })
      await queryClient.invalidateQueries({ queryKey: ['currentUser'] })
      await queryClient.invalidateQueries({ queryKey: ['orders'] })
      await queryClient.invalidateQueries({ queryKey: ['dashboardSummary'] })
      setSelectedProject(null)
      await router.navigate({ to: '/console' })
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Order creation failed.')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="container page-wrap">
      <div className="page-header">
        <div>
          <h1 className="page-title">Project Marketplace</h1>
          <p className="page-subtitle">
            Browse supported verification services, compare email suffixes, and allocate a mailbox in one click.
          </p>
        </div>
      </div>

      <div className="filter-bar">
        <div className="pill-group" role="tablist" aria-label="Project categories">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`filter-pill ${category === cat ? 'active' : ''}`}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <div style={{ position: 'relative', width: '100%', maxWidth: 280 }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            id="projects-search"
            type="search"
            className="input"
            style={{ paddingLeft: 34 }}
            placeholder="Search projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="card card-pad" style={{ color: 'var(--text-muted)' }}>
          Loading project inventory...
        </div>
      ) : filtered.length === 0 ? (
        <div className="card card-pad" style={{ color: 'var(--text-muted)' }}>
          No projects match your current filter.
        </div>
      ) : (
        <div className="grid-3">
          {filtered.map((project) => (
            <div key={project.id} className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 9,
                      background: 'var(--accent-soft)',
                      color: 'var(--accent-soft-text)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Mail size={17} />
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>{project.name}</div>
                    <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      projectId: {project.id}
                    </div>
                  </div>
                </div>
                <span className="badge badge-neutral">{project.category}</span>
              </div>

              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', flex: 1 }}>
                {project.description}
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12.5, color: 'var(--text-muted)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={13} /> ~{project.avgLatencySec}s
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--success)' }}>
                  <CheckCircle2 size={13} /> {project.successRate}%
                </span>
                <span className="tabular">{project.availableCount} online</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                <div>
                  <span className="tabular" style={{ fontSize: 18, fontWeight: 800 }}>
                    {formatPrice(project.priceCents)}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 4 }}>/ code</span>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => openOrderModal(project)}
                >
                  Create order
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedProject && (
        <div className="overlay" onClick={() => setSelectedProject(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="modal-header">
              <div>
                <strong style={{ fontSize: 16 }}>New Order · {selectedProject.name}</strong>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>10-minute auto-refund guarantee</div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setSelectedProject(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {orderError && <div className="alert alert-error">{orderError}</div>}

              <div className="field">
                <span className="field-label">Choose email suffix</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {selectedProject.suffixes.map((s) => (
                    <label
                      key={s.suffix}
                      className="card"
                      style={{
                        padding: '10px 14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                        borderColor: selectedSuffix === s.suffix ? 'var(--accent)' : 'var(--border)',
                        background: selectedSuffix === s.suffix ? 'var(--accent-soft)' : 'var(--surface)',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <input
                          type="radio"
                          name="suffix"
                          checked={selectedSuffix === s.suffix}
                          onChange={() => setSelectedSuffix(s.suffix)}
                        />
                        <span className="mono" style={{ fontWeight: 600, fontSize: 13.5 }}>
                          @{s.suffix}
                        </span>
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{s.availableCount} valid</span>
                        <strong className="tabular">{formatPrice(s.priceCents)}</strong>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedProject(null)}>
                Cancel
              </button>
              <button
                id="btn-confirm-order"
                type="button"
                className="btn btn-primary btn-sm"
                disabled={creating}
                onClick={handleConfirmOrder}
              >
                {creating ? 'Allocating...' : 'Confirm & allocate mailbox'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
