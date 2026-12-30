import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { ChevronDown, ChevronUp } from 'lucide-react'

export const Route = createFileRoute('/faq')({
  component: FaqPage,
})

const FAQS = [
  {
    q: 'How does the unified TanStack Start + Bun stack work?',
    a: 'All frontend routes, SSR rendering, internal RPC server functions, and public /v1/open/* REST endpoints live in one repository and compile into a single Bun server bundle powered by Bun.serve and bun:sqlite.',
  },
  {
    q: 'Why are no lockfiles committed to Git?',
    a: 'All package lockfiles (bun.lock, bun.lockb, package-lock.json, yarn.lock, pnpm-lock.yaml) are explicitly listed in .gitignore so the repository stays lockfile-free per project convention.',
  },
  {
    q: 'What happens when an order never receives a verification code?',
    a: 'Every active order has a 10-minute expiration window. Overdue active orders are automatically marked refunded, any leased mailbox is released back to valid inventory, and 100% of credits are returned to the wallet ledger.',
  },
  {
    q: 'How do I test OTP pickup locally without an external IMAP server?',
    a: 'Open the Console Orders tab and click "Simulate OTP" on any active order, or POST a JSON payload directly to /v1/inbound/webhook with { to, from, subject, text }. The code extractor parses the OTP immediately and completes the order.',
  },
  {
    q: 'What format does bulk mailbox TXT import support?',
    a: 'Paste one mailbox per line. ReMail accepts plain email addresses or delimiter-separated records such as email----password, email:refresh_token, or email,token.',
  },
  {
    q: 'How do I authenticate against the Open API?',
    a: 'Create an API key inside Console → API Keys and send it in the Authorization: Bearer rm_live_... header. You can test endpoints interactively right on the API Docs page.',
  },
  {
    q: 'What are the seeded sandbox demo credentials and card keys?',
    a: 'Sign in with demo@remail.dev / demo123456. Demo card keys you can redeem in Wallet include REMAIL-WELCOME-500, REMAIL-DEV-1000, and REMAIL-TEST-100.',
  },
]

function FaqPage() {
  const [openIdx, setOpenIdx] = useState<number>(0)

  return (
    <div className="container page-wrap" style={{ maxWidth: 820 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Frequently Asked Questions</h1>
          <p className="page-subtitle">Architecture notes, refund guarantees, inbound webhook setup, and sandbox testing.</p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {FAQS.map((item, idx) => {
          const isOpen = openIdx === idx
          return (
            <div key={item.q} className="endpoint-card" style={{ marginBottom: 0 }}>
              <button
                type="button"
                className="endpoint-head"
                onClick={() => setOpenIdx(isOpen ? -1 : idx)}
                aria-expanded={isOpen}
              >
                <span style={{ fontWeight: 650, fontSize: 15 }}>{item.q}</span>
                <span style={{ marginLeft: 'auto', color: 'var(--text-muted)' }}>
                  {isOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
                </span>
              </button>
              {isOpen && (
                <div className="endpoint-body">
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.65 }}>{item.a}</p>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
