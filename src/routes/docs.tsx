import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ChevronDown, ChevronUp, ExternalLink, KeyRound, Play } from 'lucide-react'
import { OPENAPI_ENDPOINTS, type OpenApiEndpoint } from '#/shared/openapi'

export const Route = createFileRoute('/docs')({
  component: DocsPage,
})

const GROUPS: Array<{ id: OpenApiEndpoint['group']; label: string; desc: string }> = [
  { id: 'core', label: 'Core API', desc: 'API Key profile, project lookup, order allocation, and mail pickup.' },
  { id: 'resources', label: 'Resource Management', desc: 'Manage Outlook/iCloud/domain/Proto resources, TXT imports, and relays.' },
  { id: 'finance', label: 'Wallet & Billing', desc: 'Balance checks, ledger transactions, and prepaid card redemption.' },
  { id: 'inbound', label: 'Inbound Webhook', desc: 'Push incoming email payloads for automatic OTP extraction.' },
  { id: 'admin', label: 'Admin API', desc: 'Platform stats, project management, public mailbox pool, card minting, announcements, and user administration.' },
]

function DocsPage() {
  const [apiKey, setApiKey] = useState('rm_live_demo_sandbox_key_email_helper')
  const [expandedId, setExpandedId] = useState<string>('list-projects')
  const [requestBodies, setRequestBodies] = useState<Record<string, string>>({})
  const [responses, setResponses] = useState<Record<string, { status: number; body: string }>>({})
  const [runningId, setRunningId] = useState<string | null>(null)

  const handleTryIt = async (ep: OpenApiEndpoint) => {
    setRunningId(ep.id)
    try {
      const headers: Record<string, string> = {}
      if (ep.authRequired && apiKey.trim()) {
        headers['Authorization'] = `Bearer ${apiKey.trim()}`
      }

      let url = ep.path
      if (ep.method === 'GET' && ep.queryParams?.length) {
        const params = new URLSearchParams()
        for (const q of ep.queryParams) {
          if (q.required) params.set(q.name, q.example)
        }
        const qs = params.toString()
        if (qs) url += `?${qs}`
      }

      let body: string | undefined
      if (ep.method === 'POST' || ep.method === 'PATCH') {
        headers['Content-Type'] = 'application/json'
        body = requestBodies[ep.id] ?? JSON.stringify(ep.sampleBody ?? {}, null, 2)
      }

      const res = await fetch(url, { method: ep.method, headers, body })
      const text = await res.text()
      let pretty = text
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2)
      } catch {
        // leave plain text
      }
      setResponses((prev) => ({ ...prev, [ep.id]: { status: res.status, body: pretty } }))
    } catch (err) {
      setResponses((prev) => ({
        ...prev,
        [ep.id]: { status: 0, body: err instanceof Error ? err.message : 'Request failed' },
      }))
    } finally {
      setRunningId(null)
    }
  }

  return (
    <div className="container page-wrap">
      <div className="page-header">
        <div>
          <h1 className="page-title">ReMail Open API</h1>
          <p className="page-subtitle">
            Interactive OpenAPI 3.0 explorer connected directly to your live TanStack Start + Bun backend.
          </p>
        </div>
        <a href="/v1/openapi.json" target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
          OpenAPI JSON
          <ExternalLink size={14} />
        </a>
      </div>

      <div className="card card-pad" style={{ marginBottom: 28, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-end' }}>
        <label className="field" style={{ flex: 1, minWidth: 260 }}>
          <span className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <KeyRound size={14} />
            Bearer API Key (used by &ldquo;Send Request&rdquo;)
          </span>
          <input
            id="docs-api-key"
            className="input mono"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="rm_live_..."
          />
        </label>
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', paddingBottom: 9 }}>
          Demo key prefilled · create your own in Console → API Keys
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        {GROUPS.map((group) => {
          const endpoints = OPENAPI_ENDPOINTS.filter((e) => e.group === group.id)
          return (
            <section key={group.id}>
              <div style={{ marginBottom: 12 }}>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 750 }}>{group.label}</h2>
                <p style={{ margin: '2px 0 0', fontSize: 13.5, color: 'var(--text-secondary)' }}>{group.desc}</p>
              </div>

              {endpoints.map((ep) => {
                const isOpen = expandedId === ep.id
                const resp = responses[ep.id]
                return (
                  <div key={ep.id} className="endpoint-card">
                    <button
                      type="button"
                      className="endpoint-head"
                      onClick={() => setExpandedId(isOpen ? '' : ep.id)}
                    >
                      <span className={`method-badge method-${ep.method}`}>{ep.method}</span>
                      <span className="endpoint-path">{ep.path}</span>
                      <span className="endpoint-summary">{ep.summary}</span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="endpoint-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>{ep.description}</p>

                        {ep.queryParams && ep.queryParams.length > 0 && (
                          <div>
                            <div className="field-label" style={{ marginBottom: 6 }}>Query Parameters</div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {ep.queryParams.map((q) => (
                                <div key={q.name} style={{ fontSize: 13, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                  <code style={{ fontWeight: 600 }}>{q.name}</code>
                                  <span style={{ color: 'var(--text-muted)' }}>({q.type}{q.required ? ', required' : ''})</span>
                                  <span style={{ color: 'var(--text-secondary)' }}>{q.description}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {ep.sampleBody && (
                          <label className="field">
                            <span className="field-label">Request Body (JSON)</span>
                            <textarea
                              className="textarea"
                              value={requestBodies[ep.id] ?? JSON.stringify(ep.sampleBody, null, 2)}
                              onChange={(e) => setRequestBodies((prev) => ({ ...prev, [ep.id]: e.target.value }))}
                            />
                          </label>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={runningId === ep.id}
                            onClick={() => handleTryIt(ep)}
                          >
                            <Play size={13} />
                            {runningId === ep.id ? 'Sending...' : 'Send request'}
                          </button>
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {ep.authRequired ? 'Requires Bearer API key or active session' : 'Public endpoint'}
                          </span>
                        </div>

                        <div className="terminal">
                          <div className="terminal-header" style={{ padding: '8px 14px' }}>
                            <span className="mono" style={{ fontSize: 12, color: 'var(--terminal-muted)' }}>
                              {resp ? `Live Response · HTTP ${resp.status}` : 'Example Response'}
                            </span>
                          </div>
                          <pre className="terminal-body" style={{ padding: 14 }}>
                            <code>{resp ? resp.body : JSON.stringify(ep.sampleResponse, null, 2)}</code>
                          </pre>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
          )
        })}
      </div>
    </div>
  )
}
