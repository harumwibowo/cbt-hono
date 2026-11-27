import type { Context, MiddlewareHandler } from 'hono'
import type { AppEnv } from '../types'
import { currentCsrf } from '../lib/session'
import { ErrorPage } from '../views/auth'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Cek Origin hanya bila browser benar-benar mengirim origin yang bisa diurai.
 * Browser dalam aplikasi, proxy, atau mode privasi kadang mengirim `Origin: null`;
 * itu tidak boleh membuat login gagal.
 */
function sameOrigin(c: Context<AppEnv>): boolean {
  const origin = c.req.header('origin')
  if (!origin || origin === 'null') return true

  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    return true
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true

  const hostHeader = (c.req.header('host') ?? new URL(c.req.url).host).toLowerCase()
  const hostname = hostHeader.split(':')[0]
  return parsed.hostname.toLowerCase() === hostname
}

async function readToken(c: Context<AppEnv>): Promise<string> {
  const header = c.req.header('x-csrf-token')
  if (header) return header

  const contentType = c.req.header('content-type') ?? ''
  let raw = ''
  try {
    raw = await c.req.raw.clone().text()
  } catch {
    return ''
  }
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return new URLSearchParams(raw).get('csrf') ?? ''
  }
  if (contentType.includes('json') || contentType.includes('text/plain')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      return typeof parsed.csrf === 'string' ? parsed.csrf : ''
    } catch {
      return ''
    }
  }
  return ''
}

/** Token dari sesi lain milik pengguna yang sama tetap diterima (mis. dua tab). */
async function tokenBelongsToUser(
  c: Context<AppEnv>,
  userId: string,
  token: string,
): Promise<boolean> {
  const row = await c.env.DB.prepare(
    'SELECT 1 AS ok FROM sessions WHERE user_id = ? AND csrf_token = ? AND expires_at > ? LIMIT 1',
  )
    .bind(userId, token, Date.now())
    .first<{ ok: number }>()
  return !!row
}

export const csrfGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next()

  if (!sameOrigin(c)) {
    return csrfFailure(c, 'Alamat pengirim tidak cocok dengan situs ini.')
  }

  const path = new URL(c.req.url).pathname
  if (path === '/login' || path === '/api/auth/login') return next()

  const user = c.get('user')
  const token = await readToken(c)

  if (!user) {
    if (new URL(c.req.url).pathname.startsWith('/api/')) {
      return c.json({ error: 'Sesi berakhir. Silakan login lagi.', code: 'session_expired' }, 401)
    }
    return c.redirect(
      `/login?flash=info:${encodeURIComponent('Sesi berakhir. Silakan login lagi.')}`,
      303,
    )
  }

  const expected = c.get('csrf') || (await currentCsrf(c))
  if (token && expected && token === expected) return next()
  if (token && (await tokenBelongsToUser(c, user.id, token))) return next()

  return csrfFailure(c, 'Token keamanan pada formulir sudah tidak berlaku (biasanya karena halaman lama atau sesi baru).')
}

function csrfFailure(c: Context<AppEnv>, detail: string) {
  if (new URL(c.req.url).pathname.startsWith('/api/')) {
    return c.json(
      { error: `${detail} Muat ulang halaman lalu coba lagi.`, code: 'csrf' },
      403,
    )
  }
  const user = c.get('user')
  return c.html(
    <ErrorPage
      user={user}
      csrf={c.get('csrf')}
      status={403}
      title="Halaman kedaluwarsa"
      message={`${detail} Muat ulang halaman ini, lalu kirim formulir sekali lagi. Jika masih gagal, keluar dan login kembali.`}
    />,
    403,
  )
}

/** Header keamanan untuk semua respons. */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next()
  const h = c.res.headers
  h.set('X-Content-Type-Options', 'nosniff')
  h.set('X-Frame-Options', 'DENY')
  h.set('Referrer-Policy', 'no-referrer')
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  h.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src https: data:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "script-src 'self' 'unsafe-inline'",
      "connect-src 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
    ].join('; '),
  )
  if (!c.res.headers.has('Cache-Control')) h.set('Cache-Control', 'no-store')
}
