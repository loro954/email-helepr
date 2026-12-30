import { useEffect, useState } from 'react'
import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Globe, LogOut, MailCheck, Menu, Moon, Sun, X } from 'lucide-react'
import { getAnnouncementsFn, getCurrentUserFn, logoutFn } from '#/server/functions'
import { useI18n } from '#/lib/i18n'

function formatCredits(cents: number) {
  return (cents / 100).toFixed(2)
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const { lang, setLang, t } = useI18n()
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [showNotices, setShowNotices] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  useEffect(() => {
    const saved = localStorage.getItem('remail-theme')
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
    const initial = saved === 'dark' || saved === 'light' ? saved : prefersDark ? 'dark' : 'light'
    setTheme(initial)
    document.documentElement.setAttribute('data-theme', initial)
  }, [])

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light'
    setTheme(next)
    localStorage.setItem('remail-theme', next)
    document.documentElement.setAttribute('data-theme', next)
  }

  const { data: user } = useQuery({
    queryKey: ['currentUser'],
    queryFn: () => getCurrentUserFn(),
    staleTime: 10_000,
  })

  const { data: announcements = [] } = useQuery({
    queryKey: ['announcements'],
    queryFn: () => getAnnouncementsFn(),
    staleTime: 60_000,
  })

  const handleLogout = async () => {
    await logoutFn()
    queryClient.clear()
    await router.navigate({ to: '/' })
  }

  const navItems = [
    { to: '/', label: t('navHome') },
    { to: '/console', label: t('navConsole') },
    { to: '/projects', label: t('navProjects') },
    { to: '/docs', label: t('navDocs') },
    { to: '/faq', label: t('navFaq') },
  ] as const

  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to))

  return (
    <div className="app-root">
      <header className="navbar">
        <div className="navbar-inner">
          <div className="navbar-left">
            <Link to="/" className="brand">
              <span className="brand-mark" aria-hidden="true">
                <MailCheck size={18} strokeWidth={2.2} />
              </span>
              <span>ReMail</span>
            </Link>

            <nav className="nav-links" aria-label="Main navigation">
              {navItems.map((item) => (
                <Link key={item.to} to={item.to} className={`nav-link ${isActive(item.to) ? 'active' : ''}`}>
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="navbar-right">
            <button
              id="btn-announcements"
              type="button"
              className="icon-btn"
              title={t('announcements')}
              aria-label={t('announcements')}
              onClick={() => setShowNotices(true)}
            >
              <Bell size={16} />
              {announcements.length > 0 && <span className="icon-btn-dot" />}
            </button>

            <button
              id="btn-theme-toggle"
              type="button"
              className="icon-btn"
              title="Toggle theme"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            <button
              id="btn-lang-toggle"
              type="button"
              className="lang-btn"
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
            >
              <Globe size={14} />
              {lang === 'en' ? '中文' : 'EN'}
            </button>

            {user ? (
              <div className="user-chip">
                <span className="user-email" style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
                  {user.email}
                </span>
                <span className="user-balance tabular">${formatCredits(user.balanceCents)}</span>
                <button
                  id="btn-logout"
                  type="button"
                  className="icon-btn"
                  style={{ width: 28, height: 28, border: 'none' }}
                  title={t('logout')}
                  onClick={handleLogout}
                >
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <div className="auth-pill">
                <Link to="/login" className="auth-secondary">
                  {t('login')}
                </Link>
                <Link to="/register" className="auth-primary">
                  {t('register')}
                </Link>
              </div>
            )}

            <button
              type="button"
              className="icon-btn mobile-menu-btn"
              aria-label="Menu"
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>
      </header>

      {mobileOpen && (
        <div className="mobile-drawer">
          {navItems.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`nav-link ${isActive(item.to) ? 'active' : ''}`}
              onClick={() => setMobileOpen(false)}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}

      <main className="app-main">{children}</main>

      <footer className="footer">
        <div className="footer-inner">
          <span>{t('footerTagline')}</span>
          <div style={{ display: 'flex', gap: 16 }}>
            <Link to="/projects">{t('navProjects')}</Link>
            <Link to="/docs">{t('navDocs')}</Link>
            <a href="/v1/openapi.json" target="_blank" rel="noreferrer">
              OpenAPI JSON
            </a>
            <a href="/v1/health" target="_blank" rel="noreferrer">
              Health
            </a>
          </div>
        </div>
      </footer>

      {showNotices && (
        <div className="overlay" onClick={() => setShowNotices(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t('announcements')}>
            <div className="modal-header">
              <strong style={{ fontSize: 16 }}>{t('announcements')}</strong>
              <button type="button" className="icon-btn" onClick={() => setShowNotices(false)} aria-label={t('close')}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {announcements.map((a) => (
                <div key={a.id} className="card card-pad" style={{ padding: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}>
                    <strong style={{ fontSize: 14.5 }}>{lang === 'zh' ? a.titleZh : a.titleEn}</strong>
                    <span className={`badge ${a.status === 'active' ? 'badge-accent' : 'badge-neutral'}`}>
                      {a.status === 'active' ? (lang === 'zh' ? '进行中' : 'Active') : lang === 'zh' ? '通知' : 'Notice'}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
                    {lang === 'zh' ? a.bodyZh : a.bodyEn}
                  </p>
                  <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                    {new Date(a.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowNotices(false)}>
                {t('close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
