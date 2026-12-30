import { useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  ArrowRight,
  Check,
  Copy,
  Globe,
  Layers,
  Mail,
  RefreshCw,
  Server,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { useI18n } from '#/lib/i18n'

export const Route = createFileRoute('/')({
  component: HomePage,
})

const CODE_SNIPPETS = {
  curl: `$ curl -X POST /v1/open/orders?serviceMode=code&supply=public_only \\
  -H "Authorization: Bearer rm_live_demo_sandbox_key_email_helper" \\
  -H "Idempotency-Key: req_01j9x8k2" \\
  -H "Content-Type: application/json" \\
  -d '{"projectId":1,"emailSuffix":"outlook.com"}'

# Response (201 Created)
{
  "orderNo": "RM20261230A1B2",
  "status": "active",
  "deliveryEmail": "alex.morgan.01@outlook.com",
  "priceCents": 15,
  "expiresAt": "2026-12-30T14:20:00.000Z"
}`,
  fetch: `const res = await fetch('/v1/open/orders?serviceMode=code', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer rm_live_demo_sandbox_key_email_helper',
    'Idempotency-Key': crypto.randomUUID(),
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    projectId: 1,
    emailSuffix: 'outlook.com',
  }),
})

const order = await res.json()
const pickup = await fetch(\`/v1/pickup?orderNo=\${order.orderNo}\`, {
  headers: { 'Authorization': 'Bearer rm_live_...' },
}).then((r) => r.json())`,
  bun: `// Poll OTP until matched inside Bun
const headers = { Authorization: 'Bearer rm_live_...' }
const base = 'http://localhost:3000'

while (true) {
  const res = await fetch(\`\${base}/v1/pickup?orderNo=RM20261230A1B2\`, { headers })
  const data = await res.json()
  if (data.verificationCode) {
    console.log('OTP Code:', data.verificationCode)
    break
  }
  await Bun.sleep(2500)
}`,
} as const

function HomePage() {
  const { t } = useI18n()
  const [tab, setTab] = useState<'curl' | 'fetch' | 'bun'>('curl')
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(CODE_SNIPPETS[tab])
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div>
      <section className="hero-section">
        <div className="container">
          <div className="hero-grid">
            <div>
              <div className="hero-eyebrow">{t('heroEyebrow')}</div>
              <h1 className="hero-title">{t('heroTitle')}</h1>
              <p className="hero-subtitle">{t('heroSubtitle')}</p>

              <div className="hero-actions">
                <Link to="/console" className="btn btn-primary" id="hero-cta-console">
                  {t('heroCtaPrimary')}
                  <ArrowRight size={16} />
                </Link>
                <Link to="/projects" className="btn btn-secondary" id="hero-cta-projects">
                  {t('heroCtaProjects')}
                </Link>
                <Link to="/docs" className="btn btn-ghost" id="hero-cta-docs">
                  {t('heroCtaDocs')}
                </Link>
              </div>

              <div className="hero-features">
                <div className="hero-feature">
                  <span className="hero-feature-icon">
                    <Zap size={15} />
                  </span>
                  <div>
                    <strong>{t('feat1Title')}</strong>
                    <span>{t('feat1Desc')}</span>
                  </div>
                </div>
                <div className="hero-feature">
                  <span className="hero-feature-icon">
                    <RefreshCw size={15} />
                  </span>
                  <div>
                    <strong>{t('feat2Title')}</strong>
                    <span>{t('feat2Desc')}</span>
                  </div>
                </div>
                <div className="hero-feature">
                  <span className="hero-feature-icon">
                    <Layers size={15} />
                  </span>
                  <div>
                    <strong>{t('feat3Title')}</strong>
                    <span>{t('feat3Desc')}</span>
                  </div>
                </div>
                <div className="hero-feature">
                  <span className="hero-feature-icon">
                    <ShieldCheck size={15} />
                  </span>
                  <div>
                    <strong>{t('feat4Title')}</strong>
                    <span>{t('feat4Desc')}</span>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="terminal">
                <div className="terminal-header">
                  <div className="terminal-dots">
                    <span className="terminal-dot red" />
                    <span className="terminal-dot amber" />
                    <span className="terminal-dot green" />
                  </div>

                  <div className="terminal-tabs" role="tablist" aria-label="API example language">
                    {(['curl', 'fetch', 'bun'] as const).map((key) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        className={`terminal-tab ${tab === key ? 'active' : ''}`}
                        onClick={() => setTab(key)}
                      >
                        {key}
                      </button>
                    ))}
                  </div>

                  <button type="button" className="terminal-copy" onClick={handleCopy}>
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="terminal-body">
                  <code>{CODE_SNIPPETS[tab]}</code>
                </pre>
              </div>
              <div className="terminal-caption">{t('heroCaption')}</div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-header">
            <div>
              <h2 className="section-title">{t('providersTitle')}</h2>
              <p className="section-desc">{t('providersDesc')}</p>
            </div>
            <Link to="/projects" className="btn btn-secondary btn-sm">
              {t('viewMarketplace')}
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="grid-4">
            {[
              {
                icon: <Mail size={18} />,
                name: t('prov1Name'),
                meta: 'outlook.com',
                desc: t('prov1Desc'),
              },
              {
                icon: <ShieldCheck size={18} />,
                name: t('prov2Name'),
                meta: 'icloud.com',
                desc: t('prov2Desc'),
              },
              {
                icon: <Globe size={18} />,
                name: t('prov3Name'),
                meta: 'Catch-All MX',
                desc: t('prov3Desc'),
              },
              {
                icon: <Server size={18} />,
                name: t('prov4Name'),
                meta: 'IMAP / SMTP / Proto',
                desc: t('prov4Desc'),
              },
            ].map((item) => (
              <div key={item.meta} className="card card-pad">
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 9,
                    background: 'var(--accent-soft)',
                    color: 'var(--accent-soft-text)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 14,
                  }}
                >
                  {item.icon}
                </div>
                <div style={{ fontWeight: 700, fontSize: 15.5, marginBottom: 4 }}>{item.name}</div>
                <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                  {item.meta}
                </div>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 12 }}>
        <div className="container">
          <div className="card card-pad" style={{ padding: 28 }}>
            <div className="section-header" style={{ marginBottom: 22 }}>
              <div>
                <h2 className="section-title">{t('quickstartTitle')}</h2>
                <p className="section-desc">{t('quickstartDesc')}</p>
              </div>
            </div>
            <div className="grid-3">
              <div>
                <span className="badge badge-accent" style={{ marginBottom: 10 }}>{t('step1Badge')}</span>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>POST /v1/open/orders</div>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
                  {t('step1Desc')}
                </p>
              </div>
              <div>
                <span className="badge badge-accent" style={{ marginBottom: 10 }}>{t('step2Badge')}</span>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>POST /v1/inbound/webhook</div>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
                  {t('step2Desc')}
                </p>
              </div>
              <div>
                <span className="badge badge-accent" style={{ marginBottom: 10 }}>{t('step3Badge')}</span>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>GET /v1/pickup?orderNo=...</div>
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
                  {t('step3Desc')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
