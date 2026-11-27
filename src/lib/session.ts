import type { Context } from 'hono'
import type { AppEnv, CurrentUser } from '../types'
import { randomToken, sha256Hex } from './hash'

export const SESSION_COOKIE = 'lembar_session'
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000

function isSecureRequest(c: Context<AppEnv>): boolean {
  return new URL(c.req.url).protocol === 'https:'
}

function cookieValue(c: Context<AppEnv>, name: string): string | null {
  const header = c.req.header('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=')
    if (k === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

export async function createSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = randomToken(32)
  const id = await sha256Hex(token)
  const csrf = randomToken(20)
  const now = Date.now()
  const expires = now + SESSION_TTL_MS

  await c.env.DB.prepare(
    `INSERT INTO sessions (id, user_id, csrf_token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(id, userId, csrf, expires, now)
    .run()

  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ]
  if (isSecureRequest(c)) attrs.push('Secure')
  c.header('Set-Cookie', attrs.join('; '), { append: true })
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = cookieValue(c, SESSION_COOKIE)
  if (token) {
    const id = await sha256Hex(token)
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run()
  }
  const attrs = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ]
  if (isSecureRequest(c)) attrs.push('Secure')
  c.header('Set-Cookie', attrs.join('; '), { append: true })
}

export async function loadSession(
  c: Context<AppEnv>,
): Promise<{ user: CurrentUser; csrf: string } | null> {
  const token = cookieValue(c, SESSION_COOKIE)
  if (!token) return null
  const id = await sha256Hex(token)
  const now = Date.now()
  const row = await c.env.DB.prepare(
    `SELECT s.id AS sid, s.csrf_token, s.expires_at, u.id, u.username, u.full_name, u.role,
            u.class_id, u.is_active, u.must_change_password, c.name AS class_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN classes c ON c.id = u.class_id
      WHERE s.id = ?`,
  )
    .bind(id)
    .first<any>()

  if (!row) return null
  if (row.expires_at <= now || row.is_active !== 1) return null

  // Perpanjang sesi hanya pada paruh kedua masa berlakunya agar tidak menulis setiap request.
  if (row.expires_at - now < SESSION_TTL_MS / 2) {
    c.executionCtx.waitUntil(
      c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
        .bind(now + SESSION_TTL_MS, row.sid)
        .run(),
    )
  }

  return {
    csrf: row.csrf_token,
    user: {
      id: row.id,
      username: row.username,
      full_name: row.full_name,
      role: row.role,
      class_id: row.class_id,
      class_name: row.class_name,
      must_change_password: row.must_change_password,
    },
  }
}

export async function currentCsrf(c: Context<AppEnv>): Promise<string> {
  const token = cookieValue(c, SESSION_COOKIE)
  if (!token) return ''
  const row = await c.env.DB.prepare(
    `SELECT s.csrf_token FROM sessions s WHERE s.id = ?`,
  )
    .bind(await sha256Hex(token))
    .first<{ csrf_token: string }>()
  return row?.csrf_token ?? ''
}
