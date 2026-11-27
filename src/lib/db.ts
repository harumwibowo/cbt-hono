export async function all<T = any>(
  db: D1Database,
  sql: string,
  ...args: unknown[]
): Promise<T[]> {
  const stmt = args.length ? db.prepare(sql).bind(...args) : db.prepare(sql)
  const res = await stmt.all<T>()
  return res.results ?? []
}

export async function one<T = any>(
  db: D1Database,
  sql: string,
  ...args: unknown[]
): Promise<T | null> {
  const stmt = args.length ? db.prepare(sql).bind(...args) : db.prepare(sql)
  return (await stmt.first<T>()) ?? null
}

export async function scalar<T = any>(
  db: D1Database,
  sql: string,
  ...args: unknown[]
): Promise<T | null> {
  const row = await one<Record<string, T>>(db, sql, ...args)
  if (!row) return null
  const values = Object.values(row)
  return values.length ? values[0] : null
}

export async function run(db: D1Database, sql: string, ...args: unknown[]): Promise<D1Result> {
  const stmt = args.length ? db.prepare(sql).bind(...args) : db.prepare(sql)
  return stmt.run()
}

export async function audit(
  db: D1Database,
  actorId: string | null,
  action: string,
  target: string | null = null,
  detail: string | null = null,
): Promise<void> {
  await run(
    db,
    `INSERT INTO audit_logs (actor_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)`,
    actorId,
    action,
    target,
    detail,
    Date.now(),
  )
}
