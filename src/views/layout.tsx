import { raw } from 'hono/html'
import type { Child } from 'hono/jsx'
import type { CurrentUser, Flash } from '../types'

export type LayoutProps = {
  title: string
  user?: CurrentUser | null
  csrf?: string
  active?: string
  flash?: Flash
  wide?: boolean
  children?: Child
  scripts?: string[]
  bodyClass?: string
  bare?: boolean
}

const NAV: Record<string, { href: string; label: string }[]> = {
  admin: [
    { href: '/admin', label: 'Ringkasan' },
    { href: '/admin/users', label: 'Pengguna' },
    { href: '/admin/data', label: 'Kelas & mapel' },
    { href: '/admin/exams', label: 'Semua ujian' },
  ],
  teacher: [{ href: '/teacher', label: 'Ujian saya' }],
  student: [{ href: '/student', label: 'Ujian saya' }],
}

export function Layout(props: LayoutProps) {
  const { title, user, csrf = '', active = '', flash, wide, children, scripts = [], bodyClass } = props
  const nav = user ? NAV[user.role] ?? [] : []

  return (
    <html lang="id">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="csrf-token" content={csrf} />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title} · LEMBAR</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&display=swap"
        />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/assets/styles.css" />
      </head>
      <body class={bodyClass}>
        {user ? (
          <header class="masthead">
            <div class="wrap masthead-inner">
              <a class="brand" href={homeFor(user.role)}>
                <span class="brand-mark">Lembar</span>
                <span class="brand-sub">ujian online sekolah</span>
              </a>
              <nav class="nav" aria-label="Navigasi utama">
                {nav.map((item) => (
                  <a class={item.href === active ? 'nav-link is-active' : 'nav-link'} href={item.href}>
                    {item.label}
                  </a>
                ))}
              </nav>
              <div class="whoami">
                <span class="whoami-name">{user.full_name}</span>
                <span class="whoami-role">{roleLabel(user.role)}</span>
                <form method="post" action="/logout" class="inline-form">
                  <input type="hidden" name="csrf" value={csrf} />
                  <button class="link-btn" type="submit">
                    Keluar
                  </button>
                </form>
              </div>
            </div>
          </header>
        ) : null}

        <main class={wide ? 'wrap wrap-wide page' : 'wrap page'}>
          {flash ? (
            <div class={`notice notice-${flash.tone}`} role="status">
              {flash.text}
            </div>
          ) : null}
          {children}
        </main>

        <footer class="site-foot">
          <div class="wrap foot-inner">
            <span>LEMBAR · ujian online sederhana</span>
            <span>{user ? `Masuk sebagai ${user.username}` : 'Sekolah'}</span>
          </div>
        </footer>

        <script src="/assets/ui.js" defer></script>
        {scripts.map((src) => (
          <script src={src} defer></script>
        ))}
      </body>
    </html>
  )
}

export function PageHead(props: {
  title: string
  lead?: Child
  actions?: Child
  meta?: Child
}) {
  return (
    <div class="page-head">
      <div class="page-head-main">
        <h1 class="display">{props.title}</h1>
        {props.lead ? <p class="lead">{props.lead}</p> : null}
        {props.meta ? <div class="page-meta">{props.meta}</div> : null}
      </div>
      {props.actions ? <div class="page-actions">{props.actions}</div> : null}
    </div>
  )
}

export function Notice(props: { tone: 'ok' | 'error' | 'info' | 'warn'; children: Child }) {
  return (
    <div class={`notice notice-${props.tone}`} role="status">
      {props.children}
    </div>
  )
}

export function Empty(props: { title: string; children?: Child }) {
  return (
    <div class="empty">
      <p class="empty-title">{props.title}</p>
      {props.children ? <div class="empty-body">{props.children}</div> : null}
    </div>
  )
}

export function State(props: { tone: string; label: string }) {
  return (
    <span class={`state state-${props.tone}`}>
      <i aria-hidden="true"></i>
      {props.label}
    </span>
  )
}

export function roleLabel(role: string): string {
  switch (role) {
    case 'admin':
      return 'Admin'
    case 'teacher':
      return 'Guru'
    case 'student':
      return 'Siswa'
    default:
      return role
  }
}

export function homeFor(role: string): string {
  switch (role) {
    case 'admin':
      return '/admin'
    case 'teacher':
      return '/teacher'
    default:
      return '/student'
  }
}

export const inlineScriptJson = (id: string, data: unknown) =>
  raw(
    `<script type="application/json" id="${id}">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
  )
