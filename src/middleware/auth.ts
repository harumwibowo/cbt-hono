import { createMiddleware } from 'hono/factory'
import type { MiddlewareHandler } from 'hono'
import type { AppEnv, CurrentUser, Role } from '../types'
import { loadSession } from '../lib/session'
import { redirectFlash } from '../lib/http'
import { homeFor } from '../views/layout'

export function isApiRequest(url: string): boolean {
  return new URL(url).pathname.startsWith('/api/')
}

export const loadUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await loadSession(c)
  c.set('user', session?.user ?? null)
  c.set('csrf', session?.csrf ?? '')
  await next()
}

function deny(c: Parameters<MiddlewareHandler<AppEnv>>[0], status: 401 | 403, message: string) {
  if (isApiRequest(c.req.url)) {
    return c.json({ error: message }, status)
  }
  const next = encodeURIComponent(new URL(c.req.url).pathname)
  return c.redirect(`/login?next=${next}`, 303)
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get('user')
  if (!user) return deny(c, 401, 'Sesi tidak ditemukan. Silakan login.')

  if (user.must_change_password) {
    const path = new URL(c.req.url).pathname
    const allowed = ['/akun/password', '/logout', '/api/auth/change-password', '/api/auth/logout', '/api/auth/me']
    if (!allowed.includes(path)) {
      if (isApiRequest(c.req.url)) {
        return c.json({ error: 'Password harus diganti terlebih dahulu.', code: 'must_change_password' }, 403)
      }
      return c.redirect('/akun/password', 303)
    }
  }
  await next()
}

const ROLE_PREFIXES: Record<Role, string[]> = {
  admin: ['/admin', '/akun', '/api'],
  teacher: ['/teacher', '/akun', '/api'],
  student: ['/student', '/exam', '/akun', '/api'],
}

/**
 * Apakah sebuah halaman boleh dibuka oleh peran ini. Dipakai untuk menyaring
 * parameter `next` saat login agar siswa tidak dilempar ke halaman guru/admin
 * (yang dulu berakhir sebagai halaman kosong bertuliskan "Akses ditolak").
 */
export function canAccess(role: string, path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//')) return false
  if (path === '/') return true
  const prefixes = ROLE_PREFIXES[role as Role]
  if (!prefixes) return false
  const clean = path.split('?')[0].split('#')[0]
  return prefixes.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`))
}

export function requireRole(...roles: Role[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user')
    if (!user) return deny(c, 401, 'Sesi tidak ditemukan. Silakan login.')
    if (!roles.includes(user.role)) {
      if (isApiRequest(c.req.url)) return c.json({ error: 'Akses ditolak.' }, 403)
      return redirectFlash(
        c,
        homeFor(user.role),
        'error',
        'Halaman tersebut bukan bagian dari akun Anda, jadi Anda dikembalikan ke dasbor.',
      )
    }
    await next()
  }
}

export function currentUser(c: { get: (k: 'user') => CurrentUser | null }): CurrentUser {
  const user = c.get('user')
  if (!user) throw new Error('currentUser dipanggil tanpa sesi')
  return user
}
