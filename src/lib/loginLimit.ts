import { all, run } from './db'

const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES = 5

export async function loginThrottle(
  db: D1Database,
  username: string,
  ip: string | null,
): Promise<{ blocked: boolean; retryMinutes: number }> {
  const since = Date.now() - WINDOW_MS
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS fails, MIN(created_at) AS first_at
         FROM login_attempts
        WHERE success = 0 AND created_at > ?
          AND (username = ? COLLATE NOCASE OR (ip IS NOT NULL AND ip = ?))`,
    )
    .bind(since, username, ip)
    .first<{ fails: number; first_at: number | null }>()

  const fails = row?.fails ?? 0
  if (fails < MAX_FAILURES) return { blocked: false, retryMinutes: 0 }
  const first = row?.first_at ?? Date.now()
  const remaining = Math.max(1, Math.ceil((first + WINDOW_MS - Date.now()) / 60_000))
  return { blocked: true, retryMinutes: remaining }
}

export async function recordLogin(
  db: D1Database,
  username: string,
  ip: string | null,
  success: boolean,
): Promise<void> {
  await run(
    db,
    `INSERT INTO login_attempts (username, ip, success, created_at) VALUES (?, ?, ?, ?)`,
    username,
    ip,
    success ? 1 : 0,
    Date.now(),
  )
}

/** Bersihkan catatan lama supaya tabel tidak tumbuh tanpa batas. */
export async function pruneLoginAttempts(db: D1Database): Promise<void> {
  await run(db, 'DELETE FROM login_attempts WHERE created_at < ?', Date.now() - 7 * 86_400_000)
}

export async function recentFailCount(db: D1Database, username: string): Promise<number> {
  const rows = await all<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM login_attempts WHERE success = 0 AND username = ? COLLATE NOCASE AND created_at > ?`,
    username,
    Date.now() - WINDOW_MS,
  )
  return rows[0]?.c ?? 0
}
