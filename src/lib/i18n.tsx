import { createContext, useContext, useEffect, useState } from 'react'

export type Lang = 'en' | 'zh'

const dict = {
  en: {
    navHome: 'Home',
    navConsole: 'Console',
    navProjects: 'Projects',
    navDocs: 'API Docs',
    navFaq: 'FAQ',
    login: 'Log in',
    register: 'Sign up',
    logout: 'Sign out',
    announcements: 'Announcements',
    close: 'Close',
    heroEyebrow: 'Unified TanStack Start · Bun · SQLite Relay',
    heroTitle: 'Instant email OTP pickup over one API',
    heroSubtitle:
      'Aggregate Outlook, iCloud, custom domains, and private mail relays behind a single REST endpoint. Real-time code extraction with automatic timeout refunds.',
    heroCtaPrimary: 'Open Console',
    heroCtaProjects: 'Browse Projects',
    heroCtaDocs: 'API Reference',
    heroCaption: 'Integrate in one command against your local unified backend',
    feat1Title: 'Real-time OTP pickup',
    feat1Desc: 'Average delivery under 15s with regex extraction.',
    feat2Title: 'Auto-refund guard',
    feat2Desc: 'Unmatched orders expire and refund 100% automatically.',
    feat3Title: 'Multi-provider pool',
    feat3Desc: 'Switch Outlook, iCloud, custom domains, and Proto sources.',
    feat4Title: 'Single runtime stack',
    feat4Desc: 'TanStack Start UI, SSR, RPC, and /v1 REST API on Bun.',
    providersTitle: 'Supported mailbox sources',
    providersDesc: 'Manage public inventory and your own private mailboxes inside one workspace.',
    viewMarketplace: 'View marketplace',
    prov1Name: 'Outlook / Microsoft',
    prov1Desc: 'Bulk TXT import, OAuth2 refresh metadata, fast validation, and leased-state tracking.',
    prov2Name: 'iCloud Relay',
    prov2Desc: 'High-trust inbox routing with automatic failure tracking and per-order timeout refunds.',
    prov3Name: 'Custom Domains',
    prov3Desc: 'Bind your own subdomain to spin up unlimited disposable aliases routed to one webhook.',
    prov4Name: 'Private Mail Servers',
    prov4Desc: 'Attach custom IMAP, POP3, or inbound webhook relays for isolated private workloads.',
    quickstartTitle: 'Three-step integration',
    quickstartDesc: 'Same unified server powers the web console and programmatic Bearer API.',
    step1Badge: '01 · Allocate',
    step1Desc: 'Pass a projectId and preferred suffix. Credits are reserved atomically with idempotency protection.',
    step2Badge: '02 · Receive',
    step2Desc: 'Inbound messages are parsed immediately using project regex rules to extract 4–8 digit verification codes.',
    step3Badge: '03 · Pickup',
    step3Desc: 'Poll via REST or inspect live inside the Console. Unmatched orders refund automatically after timeout.',
    footerTagline: 'ReMail · Unified Mailbox & OTP Relay powered by TanStack Start + Bun',
  },
  zh: {
    navHome: '首页',
    navConsole: '控制台',
    navProjects: '项目广场',
    navDocs: 'API 文档',
    navFaq: '常见问题',
    login: '登录',
    register: '注册',
    logout: '退出',
    announcements: '系统公告',
    close: '关闭',
    heroEyebrow: 'TanStack Start · Bun · SQLite 一体化架构',
    heroTitle: '一个 API，轻松聚合收码',
    heroSubtitle: '统一接入 Outlook、iCloud、自定义域名邮箱与自有邮件服务器，实时提取验证码，超时自动全额退款。',
    heroCtaPrimary: '进入控制台',
    heroCtaProjects: '浏览项目',
    heroCtaDocs: '查看 API 文档',
    heroCaption: '一行命令即可接入本地一体化后端接口',
    feat1Title: '实时接码',
    feat1Desc: '平均 15 秒内提取验证码，支持正则规则。',
    feat2Title: '超时自动退款',
    feat2Desc: '未收到邮件的订单到期自动全额退回积分。',
    feat3Title: '多渠道邮箱池',
    feat3Desc: '支持 Outlook、iCloud、域名邮箱与 Proto 资源。',
    feat4Title: '一体化全栈',
    feat4Desc: '前端页面、SSR 与 /v1 开放 API 同跑在 Bun 上。',
    providersTitle: '支持的邮箱资源',
    providersDesc: '在同一工作台中统一管理公共库存与自有私有邮箱。',
    viewMarketplace: '前往项目广场',
    prov1Name: 'Outlook / 微软邮箱',
    prov1Desc: '支持 TXT 批量导入、OAuth2 元数据、快速检测与租用状态追踪。',
    prov2Name: 'iCloud 邮箱通道',
    prov2Desc: '高信誉收件路由，支持异常追踪与超时自动退款。',
    prov3Name: '自定义域名邮箱',
    prov3Desc: '绑定自有子域名即可生成无限 Catch-All 别名并推送到同一 Webhook。',
    prov4Name: '私有邮件服务器',
    prov4Desc: '接入自有 IMAP、POP3 或入站 Webhook 服务器，满足隔离业务场景。',
    quickstartTitle: '三步完成接入',
    quickstartDesc: '控制台与 Bearer API Key 共享同一套后端服务。',
    step1Badge: '01 · 下单分配',
    step1Desc: '传入 projectId 与邮箱后缀，积分原子扣减并支持幂等键。',
    step2Badge: '02 · 入站解析',
    step2Desc: '收到邮件后立即按项目正则规则提取 4–8 位验证码。',
    step3Badge: '03 · 取件收码',
    step3Desc: '通过 REST 轮询或在控制台实时查看，超时订单自动全额退款。',
    footerTagline: 'ReMail · 基于 TanStack Start + Bun 的一体化收码与邮箱聚合平台',
  },
} as const

type DictKey = keyof typeof dict.en

interface I18nValue {
  lang: Lang
  setLang: (lang: Lang) => void
  t: (key: DictKey) => string
}

const I18nContext = createContext<I18nValue>({
  lang: 'en',
  setLang: () => {},
  t: (k) => dict.en[k],
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en')

  useEffect(() => {
    const saved = localStorage.getItem('remail-lang')
    if (saved === 'en' || saved === 'zh') {
      setLangState(saved)
    }
  }, [])

  const setLang = (next: Lang) => {
    setLangState(next)
    localStorage.setItem('remail-lang', next)
  }

  return <I18nContext.Provider value={{ lang, setLang, t: (k) => dict[lang][k] }}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
