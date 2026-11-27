import { Hono } from 'hono'
import type { AppEnv } from '../types'
import { LoginPage, AccountPage } from '../views/auth'
import { homeFor } from '../views/layout'
import { canAccess } from '../middleware/auth'
import { one, run } from '../lib/db'
import { hashPassword, verifyPassword } from '../lib/hash'
import { createSession, destroySession } from '../lib/session'
import { clientIp, field, flashFrom, formData, redirectFlash } from '../lib/http'
import { loginThrottle, pruneLoginAttempts, recordLogin } from '../lib/loginLimit'

const auth = new Hono<AppEnv>()

type LoginUserRow = {
  id: string
  username: string
  full_name: string
  password_hash: string
  role: 'admin' | 'teacher' | 'student'
  is_active: number
  must_change_password: number
}

function safeNext(next: string | undefined): string | null {
  if (!next) return null
  if (!next.startsWith('/') || next.startsWith('//')) return null
  return next
}

async function attemptLogin(
  c: any,
  username: string,
  password: string,
): Promise<{ ok: boolean; user?: LoginUserRow; error?: string; status: number }> {
  const ip = clientIp(c)
  const throttle = await loginThrottle(c.env.DB, username, ip)
  if (throttle.blocked) {
    return {
      ok: false,
      status: 429,
      error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${throttle.retryMinutes} menit.`,
    }
  }

  const user = await one<LoginUserRow>(
    c.env.DB,
    `SELECT id, username, full_name, password_hash, role, is_active, must_change_password
       FROM users WHERE username = ? COLLATE NOCASE`,
    username,
  )

  const valid = user ? await verifyPassword(password, user.password_hash) : false
  if (!user || !valid) {
    await recordLogin(c.env.DB, username, ip, false)
    return { ok: false, status: 401, error: 'Username atau password salah.' }
  }
  if (user.is_active !== 1) {
    await recordLogin(c.env.DB, username, ip, false)
    return { ok: false, status: 403, error: 'Akun ini dinonaktifkan. Hubungi admin sekolah.' }
  }

  await recordLogin(c.env.DB, username, ip, true)
  c.executionCtx.waitUntil(pruneLoginAttempts(c.env.DB))
  return { ok: true, user, status: 200 }
}

auth.get('/login', async (c) => {
  const user = c.get('user')
  if (user) return c.redirect(homeFor(user.role))
  return c.html(<LoginPage next={c.req.query('next')} flash={flashFrom(c)} />)
})

auth.post('/login', async (c) => {
  const data = await formData(c)
  const username = field(data, 'username')
  const password = typeof data.password === 'string' ? data.password : ''
  const next = safeNext(field(data, 'next'))

  if (!username || !password) {
    return c.html(<LoginPage error="Username dan password wajib diisi." username={username} />, 400)
  }

  const result = await attemptLogin(c, username, password)
  if (!result.ok || !result.user) {
    return c.html(
      <LoginPage error={result.error ?? 'Login gagal.'} username={username} next={next ?? ''} />,
      result.status as 401,
    )
  }

  await createSession(c, result.user.id)
  if (result.user.must_change_password === 1) return c.redirect('/akun/password', 303)
  // `next` hanya dipakai bila memang halaman untuk peran ini.
  const target = next && canAccess(result.user.role, next) ? next : homeFor(result.user.role)
  return c.redirect(target, 303)
})

auth.post('/logout', async (c) => {
  await destroySession(c)
  return c.redirect('/login', 303)
})

auth.get('/akun/password', async (c) => {
  const user = c.get('user')
  if (!user) return c.redirect('/login', 303)
  return c.html(<AccountPage user={user} csrf={c.get('csrf')} flash={flashFrom(c)} />)
})

auth.post('/akun/password', async (c) => {
  const user = c.get('user')
  if (!user) return c.redirect('/login', 303)
  const data = await formData(c)
  const current = typeof data.current === 'string' ? data.current : ''
  const next = typeof data.next === 'string' ? data.next : ''
  const confirm = typeof data.confirm === 'string' ? data.confirm : ''

  if (next.length < 8) {
    return redirectFlash(c, '/akun/password', 'error', 'Password baru minimal 8 karakter.')
  }
  if (next !== confirm) {
    return redirectFlash(c, '/akun/password', 'error', 'Konfirmasi password tidak sama.')
  }

  const row = await one<{ password_hash: string }>(
    c.env.DB,
    'SELECT password_hash FROM users WHERE id = ?',
    user.id,
  )
  if (!row || !(await verifyPassword(current, row.password_hash))) {
    return redirectFlash(c, '/akun/password', 'error', 'Password sekarang salah.')
  }
  if (current === next) {
    return redirectFlash(c, '/akun/password', 'error', 'Password baru harus berbeda dari yang lama.')
  }

  await run(
    c.env.DB,
    'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
    await hashPassword(next),
    user.id,
  )
  await run(
    c.env.DB,
    'INSERT INTO audit_logs (actor_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)',
    user.id,
    'password_change',
    user.id,
    null,
    Date.now(),
  )
  return redirectFlash(c, homeFor(user.role), 'ok', 'Password berhasil diganti.')
})

/* ---------------- API ---------------- */

auth.get('/api/auth/me', (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Belum login.' }, 401)
  return c.json({ user })
})

auth.post('/api/auth/login', async (c) => {
  const body = await c.req.json().catch(() => ({} as Record<string, string>))
  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (!username || !password) return c.json({ error: 'Username dan password wajib diisi.' }, 400)

  const result = await attemptLogin(c, username, password)
  if (!result.ok || !result.user) return c.json({ error: result.error }, result.status as 401)

  await createSession(c, result.user.id)
  return c.json({
    user: {
      id: result.user.id,
      username: result.user.username,
      full_name: result.user.full_name,
      role: result.user.role,
      must_change_password: result.user.must_change_password,
    },
  })
})

auth.post('/api/auth/logout', async (c) => {
  await destroySession(c)
  return c.json({ ok: true })
})

auth.post('/api/auth/change-password', async (c) => {
  const user = c.get('user')
  if (!user) return c.json({ error: 'Belum login.' }, 401)
  const body = await c.req.json().catch(() => ({} as Record<string, string>))
  const current = typeof body.current === 'string' ? body.current : ''
  const next = typeof body.next === 'string' ? body.next : ''
  if (next.length < 8) return c.json({ error: 'Password baru minimal 8 karakter.' }, 400)

  const row = await one<{ password_hash: string }>(
    c.env.DB,
    'SELECT password_hash FROM users WHERE id = ?',
    user.id,
  )
  if (!row || !(await verifyPassword(current, row.password_hash))) {
    return c.json({ error: 'Password sekarang salah.' }, 400)
  }
  await run(
    c.env.DB,
    'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
    await hashPassword(next),
    user.id,
  )
  return c.json({ ok: true })
})

export default auth
