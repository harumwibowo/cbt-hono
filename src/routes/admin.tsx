import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv } from '../types'
import { all, audit, one, run } from '../lib/db'
import { currentUser } from '../middleware/auth'
import { flashFrom, formAll, pick, redirectFlash } from '../lib/http'
import { hashPassword } from '../lib/hash'
import { newId } from '../lib/time'
import { parseCsv } from '../lib/csv'
import {
  AdminDashboardPage,
  AdminDataPage,
  AdminExamsPage,
  AdminUserEditPage,
  AdminUsersPage,
  type AdminExamRow,
  type AdminUserRow,
} from '../views/admin'

const admin = new Hono<AppEnv>()

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,40}$/
const ROLES = ['admin', 'teacher', 'student'] as const
type Role = (typeof ROLES)[number]

function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value)
}

async function statsOf(db: D1Database) {
  const row = await one<any>(
    db,
    `SELECT
       (SELECT COUNT(*) FROM users WHERE role = 'student' AND is_active = 1) AS students,
       (SELECT COUNT(*) FROM users WHERE role = 'teacher' AND is_active = 1) AS teachers,
       (SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1) AS admins,
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM classes) AS classes,
       (SELECT COUNT(*) FROM subjects) AS subjects,
       (SELECT COUNT(*) FROM exams) AS exams,
       (SELECT COUNT(*) FROM exams WHERE status = 'published') AS publishedExams,
       (SELECT COUNT(*) FROM attempts) AS attempts,
       (SELECT COUNT(*) FROM attempts WHERE submitted_at IS NOT NULL) AS submitted,
       (SELECT COUNT(*) FROM answers) AS answers,
       (SELECT COUNT(*) FROM violations WHERE dismissed = 0) AS violations,
       (SELECT COUNT(*) FROM audit_logs) AS auditLogs`,
  )
  return {
    students: row?.students ?? 0,
    teachers: row?.teachers ?? 0,
    admins: row?.admins ?? 0,
    users: row?.users ?? 0,
    classes: row?.classes ?? 0,
    subjects: row?.subjects ?? 0,
    exams: row?.exams ?? 0,
    publishedExams: row?.publishedExams ?? 0,
    attempts: row?.attempts ?? 0,
    submitted: row?.submitted ?? 0,
    answers: row?.answers ?? 0,
    violations: row?.violations ?? 0,
    auditLogs: row?.auditLogs ?? 0,
  }
}

async function classesList(db: D1Database) {
  return all<{ id: string; name: string }>(db, 'SELECT id, name FROM classes ORDER BY name')
}

async function usersList(
  db: D1Database,
  options: { role?: string; query?: string } = {},
): Promise<AdminUserRow[]> {
  const where: string[] = []
  const params: unknown[] = []
  if (options.role && isRole(options.role)) {
    where.push('u.role = ?')
    params.push(options.role)
  }
  if (options.query) {
    where.push('(u.full_name LIKE ? OR u.username LIKE ?)')
    params.push(`%${options.query}%`, `%${options.query}%`)
  }
  return all<AdminUserRow>(
    db,
    `SELECT u.id, u.username, u.full_name, u.role, u.class_id, c.name AS class_name,
            u.is_active, u.must_change_password, u.created_at
       FROM users u LEFT JOIN classes c ON c.id = u.class_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.role, u.full_name`,
    ...params,
  )
}

async function adminExamsList(db: D1Database, query = ''): Promise<AdminExamRow[]> {
  const like = query ? `%${query}%` : null
  return all<AdminExamRow>(
    db,
    `SELECT e.id, e.title, e.status, e.starts_at, e.ends_at,
            u.full_name AS teacher_name, s.name AS subject_name,
            (SELECT GROUP_CONCAT(c.name, ', ') FROM exam_classes ec JOIN classes c ON c.id = ec.class_id
              WHERE ec.exam_id = e.id) AS class_names,
            (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
            (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id) AS attempt_count
       FROM exams e
       JOIN users u ON u.id = e.teacher_id
       LEFT JOIN subjects s ON s.id = e.subject_id
      ${like ? 'WHERE e.title LIKE ? OR u.full_name LIKE ?' : ''}
      ORDER BY e.created_at DESC`,
    ...(like ? [like, like] : []),
  )
}

async function createUser(
  db: D1Database,
  data: { username: string; full_name: string; role: string; class_id: string | null; password: string },
  mustChange = true,
): Promise<{ ok: boolean; message: string; id?: string }> {
  const username = data.username.trim()
  const fullName = data.full_name.trim()
  if (!USERNAME_RE.test(username)) {
    return { ok: false, message: 'Username 3–40 karakter, hanya huruf, angka, titik, garis bawah, atau strip.' }
  }
  if (!fullName) return { ok: false, message: 'Nama lengkap wajib diisi.' }
  if (!isRole(data.role)) return { ok: false, message: 'Peran tidak valid.' }
  if (data.password.length < 8) return { ok: false, message: 'Password minimal 8 karakter.' }

  const existing = await one<{ id: string }>(
    db,
    'SELECT id FROM users WHERE username = ? COLLATE NOCASE',
    username,
  )
  if (existing) return { ok: false, message: `Username "${username}" sudah dipakai.` }

  const classId = data.role === 'student' ? data.class_id : null
  if (data.role === 'student' && classId) {
    const cls = await one<{ id: string }>(db, 'SELECT id FROM classes WHERE id = ?', classId)
    if (!cls) return { ok: false, message: 'Kelas tidak ditemukan.' }
  }

  const id = newId('u')
  await run(
    db,
    `INSERT INTO users (id, username, full_name, password_hash, role, class_id, is_active, must_change_password, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    id,
    username,
    fullName,
    await hashPassword(data.password),
    data.role,
    classId,
    mustChange ? 1 : 0,
    Date.now(),
  )
  return { ok: true, message: `Akun ${username} dibuat.`, id }
}

/* ------------------------------ halaman ------------------------------ */

admin.get('/admin', async (c) => {
  const user = currentUser(c)
  const [stats, exams] = await Promise.all([
    statsOf(c.env.DB),
    adminExamsList(c.env.DB),
  ])
  return c.html(
    <AdminDashboardPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      stats={stats}
      exams={exams.slice(0, 8)}
    />,
  )
})

admin.get('/admin/users', async (c) => {
  const user = currentUser(c)
  const role = c.req.query('role') ?? ''
  const query = c.req.query('q') ?? ''
  const users = await usersList(c.env.DB, { role, query })
  return c.html(
    <AdminUsersPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      users={users}
      classes={await classesList(c.env.DB)}
      filterRole={role}
      query={query}
    />,
  )
})

admin.post('/admin/users', async (c) => {
  const data = await formAll(c)
  const result = await createUser(c.env.DB, {
    username: pick(data, 'username'),
    full_name: pick(data, 'full_name'),
    role: pick(data, 'role'),
    class_id: pick(data, 'class_id') || null,
    password: pick(data, 'password'),
  })
  if (result.ok) await audit(c.env.DB, currentUser(c).id, 'user_create', result.id ?? null, pick(data, 'username'))
  return redirectFlash(c, '/admin/users', result.ok ? 'ok' : 'error', result.message)
})

// Rute ini harus didaftarkan SEBELUM /admin/users/:id agar "import" tidak
// dianggap sebagai id akun.
admin.post('/admin/users/import', async (c) => {
  const data = await formAll(c)
  const summary = await importUsers(c, pick(data, 'csv'), importMode(pick(data, 'role')))
  return redirectFlash(c, '/admin/users', summary.created > 0 ? 'ok' : 'error', summary.message)
})

admin.get('/admin/users/:id', async (c) => {
  const user = currentUser(c)
  const target = await one<AdminUserRow>(
    c.env.DB,
    `SELECT u.id, u.username, u.full_name, u.role, u.class_id, c.name AS class_name,
            u.is_active, u.must_change_password, u.created_at
       FROM users u LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?`,
    c.req.param('id'),
  )
  if (!target) return c.redirect('/admin/users', 303)
  return c.html(
    <AdminUserEditPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      target={target}
      classes={await classesList(c.env.DB)}
    />,
  )
})

admin.post('/admin/users/:id', async (c) => {
  const actor = currentUser(c)
  const targetId = c.req.param('id')
  const data = await formAll(c)
  const target = await one<AdminUserRow>(c.env.DB, 'SELECT * FROM users WHERE id = ?', targetId)
  if (!target) return redirectFlash(c, '/admin/users', 'error', 'Akun tidak ditemukan.')

  const username = pick(data, 'username')
  const fullName = pick(data, 'full_name')
  const role = pick(data, 'role')
  const classId = pick(data, 'class_id') || null
  const isActive = data['is_active'] ? 1 : 0

  if (!USERNAME_RE.test(username)) {
    return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Format username tidak valid.')
  }
  if (!fullName) return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Nama lengkap wajib diisi.')
  if (!isRole(role)) return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Peran tidak valid.')

  const duplicate = await one<{ id: string }>(
    c.env.DB,
    'SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id <> ?',
    username,
    targetId,
  )
  if (duplicate) return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Username sudah dipakai akun lain.')

  if (targetId === actor.id && (role !== 'admin' || isActive !== 1)) {
    return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Kamu tidak bisa menonaktifkan akunmu sendiri.')
  }

  if (target.role === 'admin' && (role !== 'admin' || isActive !== 1)) {
    const admins = await one<{ c: number }>(
      c.env.DB,
      "SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1",
    )
    if ((admins?.c ?? 0) <= 1) {
      return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Minimal satu admin aktif harus tersedia.')
    }
  }

  await run(
    c.env.DB,
    `UPDATE users SET username = ?, full_name = ?, role = ?, class_id = ?, is_active = ? WHERE id = ?`,
    username,
    fullName,
    role,
    role === 'student' ? classId : null,
    isActive,
    targetId,
  )
  await audit(c.env.DB, actor.id, 'user_update', targetId, `role:${role} active:${isActive}`)
  return redirectFlash(c, `/admin/users/${targetId}`, 'ok', 'Data akun disimpan.')
})

admin.post('/admin/users/:id/reset', async (c) => {
  const actor = currentUser(c)
  const targetId = c.req.param('id')
  const data = await formAll(c)
  const password = pick(data, 'password')
  if (password.length < 8) {
    return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Password minimal 8 karakter.')
  }
  const target = await one<{ id: string; username: string }>(
    c.env.DB,
    'SELECT id, username FROM users WHERE id = ?',
    targetId,
  )
  if (!target) return redirectFlash(c, '/admin/users', 'error', 'Akun tidak ditemukan.')

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').bind(
      await hashPassword(password),
      targetId,
    ),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId),
  ])
  await audit(c.env.DB, actor.id, 'password_reset', targetId, target.username)
  return redirectFlash(c, `/admin/users/${targetId}`, 'ok', 'Password direset. Pengguna wajib menggantinya saat login.')
})

admin.post('/admin/users/:id/toggle', async (c) => {
  const actor = currentUser(c)
  const targetId = c.req.param('id')
  if (targetId === actor.id) {
    return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Kamu tidak bisa menonaktifkan akunmu sendiri.')
  }
  const target = await one<{ id: string; is_active: number; role: string }>(
    c.env.DB,
    'SELECT id, is_active, role FROM users WHERE id = ?',
    targetId,
  )
  if (!target) return redirectFlash(c, '/admin/users', 'error', 'Akun tidak ditemukan.')

  if (target.role === 'admin' && target.is_active === 1) {
    const admins = await one<{ c: number }>(
      c.env.DB,
      "SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1",
    )
    if ((admins?.c ?? 0) <= 1) {
      return redirectFlash(c, `/admin/users/${targetId}`, 'error', 'Minimal satu admin aktif harus tersedia.')
    }
  }

  const next = target.is_active === 1 ? 0 : 1
  await run(c.env.DB, 'UPDATE users SET is_active = ? WHERE id = ?', next, targetId)
  if (next === 0) await run(c.env.DB, 'DELETE FROM sessions WHERE user_id = ?', targetId)
  await audit(c.env.DB, actor.id, next === 1 ? 'user_activate' : 'user_deactivate', targetId, null)
  return redirectFlash(c, `/admin/users/${targetId}`, 'ok', next === 1 ? 'Akun diaktifkan.' : 'Akun dinonaktifkan.')
})

admin.get('/admin/data', async (c) => {
  const user = currentUser(c)
  const classes = await all<{ id: string; name: string; students: number; exams: number }>(
    c.env.DB,
    `SELECT k.id, k.name,
            (SELECT COUNT(*) FROM users u WHERE u.class_id = k.id AND u.role = 'student') AS students,
            (SELECT COUNT(*) FROM exam_classes ec WHERE ec.class_id = k.id) AS exams
       FROM classes k ORDER BY k.name`,
  )
  const subjects = await all<{ id: string; name: string; exams: number }>(
    c.env.DB,
    `SELECT s.id, s.name, (SELECT COUNT(*) FROM exams e WHERE e.subject_id = s.id) AS exams
       FROM subjects s ORDER BY s.name`,
  )
  return c.html(
    <AdminDataPage user={user} csrf={c.get('csrf')} flash={flashFrom(c)} classes={classes} subjects={subjects} />,
  )
})

admin.post('/admin/classes', async (c) => {
  const data = await formAll(c)
  const name = pick(data, 'name')
  if (!name) return redirectFlash(c, '/admin/data', 'error', 'Nama kelas wajib diisi.')
  const duplicate = await one<{ id: string }>(c.env.DB, 'SELECT id FROM classes WHERE name = ? COLLATE NOCASE', name)
  if (duplicate) return redirectFlash(c, '/admin/data', 'error', 'Kelas dengan nama itu sudah ada.')
  await run(c.env.DB, 'INSERT INTO classes (id, name) VALUES (?, ?)', newId('k'), name)
  await audit(c.env.DB, currentUser(c).id, 'class_create', null, name)
  return redirectFlash(c, '/admin/data', 'ok', `Kelas ${name} ditambahkan.`)
})

admin.post('/admin/classes/:id/delete', async (c) => {
  const id = c.req.param('id')
  const used = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM exam_classes WHERE class_id = ?',
    id,
  )
  if ((used?.c ?? 0) > 0) {
    return redirectFlash(c, '/admin/data', 'error', 'Kelas masih dipakai ujian, jadi tidak bisa dihapus.')
  }
  const students = await one<{ c: number }>(
    c.env.DB,
    "SELECT COUNT(*) AS c FROM users WHERE class_id = ? AND is_active = 1",
    id,
  )
  if ((students?.c ?? 0) > 0) {
    return redirectFlash(c, '/admin/data', 'error', 'Masih ada siswa aktif di kelas ini. Pindahkan mereka dulu.')
  }
  await run(c.env.DB, 'DELETE FROM classes WHERE id = ?', id)
  await audit(c.env.DB, currentUser(c).id, 'class_delete', id, null)
  return redirectFlash(c, '/admin/data', 'ok', 'Kelas dihapus.')
})

admin.post('/admin/subjects', async (c) => {
  const data = await formAll(c)
  const name = pick(data, 'name')
  if (!name) return redirectFlash(c, '/admin/data', 'error', 'Nama mapel wajib diisi.')
  const duplicate = await one<{ id: string }>(c.env.DB, 'SELECT id FROM subjects WHERE name = ? COLLATE NOCASE', name)
  if (duplicate) return redirectFlash(c, '/admin/data', 'error', 'Mapel dengan nama itu sudah ada.')
  await run(c.env.DB, 'INSERT INTO subjects (id, name) VALUES (?, ?)', newId('s'), name)
  await audit(c.env.DB, currentUser(c).id, 'subject_create', null, name)
  return redirectFlash(c, '/admin/data', 'ok', `Mapel ${name} ditambahkan.`)
})

admin.post('/admin/subjects/:id/delete', async (c) => {
  const id = c.req.param('id')
  const used = await one<{ c: number }>(c.env.DB, 'SELECT COUNT(*) AS c FROM exams WHERE subject_id = ?', id)
  if ((used?.c ?? 0) > 0) {
    return redirectFlash(c, '/admin/data', 'error', 'Mapel masih dipakai ujian, jadi tidak bisa dihapus.')
  }
  await run(c.env.DB, 'DELETE FROM subjects WHERE id = ?', id)
  await audit(c.env.DB, currentUser(c).id, 'subject_delete', id, null)
  return redirectFlash(c, '/admin/data', 'ok', 'Mapel dihapus.')
})

admin.get('/admin/exams', async (c) => {
  const user = currentUser(c)
  const query = c.req.query('q') ?? ''
  return c.html(
    <AdminExamsPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      exams={await adminExamsList(c.env.DB, query)}
      query={query}
    />,
  )
})

admin.post('/admin/exams/:id/delete', async (c) => {
  const id = c.req.param('id')
  const exam = await one<{ id: string; title: string }>(c.env.DB, 'SELECT id, title FROM exams WHERE id = ?', id)
  if (!exam) return redirectFlash(c, '/admin/exams', 'error', 'Ujian tidak ditemukan.')

  await deleteExamRows(c.env.DB, id)
  await audit(c.env.DB, currentUser(c).id, 'exam_delete', id, exam.title)
  return redirectFlash(c, '/admin/exams', 'ok', `Ujian "${exam.title}" beserta seluruh datanya dihapus.`)
})

admin.post('/admin/attempts/:id/delete', async (c) => {
  const id = c.req.param('id')
  const attempt = await one<{ id: string; exam_id: string }>(
    c.env.DB,
    'SELECT id, exam_id FROM attempts WHERE id = ?',
    id,
  )
  if (!attempt) return redirectFlash(c, '/admin/exams', 'error', 'Percobaan tidak ditemukan.')
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM answers WHERE attempt_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM violations WHERE attempt_id = ?').bind(id),
    c.env.DB.prepare('UPDATE retake_grants SET used_attempt_id = NULL WHERE used_attempt_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM attempts WHERE id = ?').bind(id),
  ])
  await audit(c.env.DB, currentUser(c).id, 'attempt_delete', id, attempt.exam_id)
  return redirectFlash(c, `/teacher/exams/${attempt.exam_id}/results`, 'ok', 'Satu percobaan dihapus.')
})

/* ------------------------------ bantuan aksi ------------------------------ */

async function deleteExamRows(db: D1Database, examId: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM answers WHERE attempt_id IN (SELECT id FROM attempts WHERE exam_id = ?)').bind(examId),
    db.prepare('DELETE FROM violations WHERE attempt_id IN (SELECT id FROM attempts WHERE exam_id = ?)').bind(examId),
    db.prepare('DELETE FROM retake_grants WHERE exam_id = ?').bind(examId),
    db.prepare('DELETE FROM attempts WHERE exam_id = ?').bind(examId),
    db.prepare('DELETE FROM options WHERE question_id IN (SELECT id FROM questions WHERE exam_id = ?)').bind(examId),
    db.prepare('DELETE FROM questions WHERE exam_id = ?').bind(examId),
    db.prepare('DELETE FROM exam_classes WHERE exam_id = ?').bind(examId),
    db.prepare('DELETE FROM exams WHERE id = ?').bind(examId),
  ])
}

type ImportMode = 'student' | 'teacher' | 'auto'

type ImportSummary = {
  created: number
  skipped: number
  students: number
  teachers: number
  problems: string[]
  message: string
}

const IMPORT_ALIASES: Record<string, string[]> = {
  username: ['username', 'user', 'username siswa', 'username guru'],
  full_name: ['nama', 'nama lengkap', 'name', 'full name'],
  kelas: ['kelas', 'class', 'rombel'],
  password: ['password', 'sandi', 'kata sandi', 'pass'],
  peran: ['peran', 'role', 'jenis', 'jenis akun'],
}

const ROLE_WORDS: Record<string, 'student' | 'teacher'> = {
  siswa: 'student',
  student: 'student',
  murid: 'student',
  guru: 'teacher',
  teacher: 'teacher',
  pengajar: 'teacher',
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
}

function importMode(value: string): ImportMode {
  return value === 'teacher' || value === 'auto' ? value : 'student'
}

const MAX_IMPORT_ROWS = 20

type ParsedImportEntry = {
  line: number
  username: string
  fullName: string
  className: string
  password: string
  role: 'student' | 'teacher'
}

async function importUsers(
  c: Context<AppEnv>,
  csv: string,
  mode: ImportMode,
): Promise<ImportSummary> {
  const db = c.env.DB
  const actor = currentUser(c).id
  const rows = parseCsv(csv)

  if (!rows.length) {
    return { created: 0, skipped: 0, students: 0, teachers: 0, problems: [], message: 'CSV kosong atau tidak terbaca.' }
  }

  const headerCells = rows[0].map(normalizeHeader)
  const index: Record<string, number> = {}
  headerCells.forEach((cell, i) => {
    for (const [field, aliases] of Object.entries(IMPORT_ALIASES)) {
      if (index[field] === undefined && aliases.includes(cell)) index[field] = i
    }
  })
  const hasHeader = index.username !== undefined && index.full_name !== undefined
  const dataRows = hasHeader ? rows.slice(1) : rows

  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      created: 0,
      skipped: dataRows.length,
      students: 0,
      teachers: 0,
      problems: [],
      message: `Sekali kirim maksimal ${MAX_IMPORT_ROWS} baris agar tidak melewati batas Worker. Halaman admin memecah CSV besar otomatis; jika JavaScript dimatikan, bagi file menjadi beberapa bagian.`,
    }
  }

  const cell = (row: string[], field: string, positional: number): string => {
    const value = hasHeader ? row[index[field]] : row[positional]
    return (value ?? '').trim()
  }

  const problems: string[] = []
  const entries: ParsedImportEntry[] = []

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i]
    const line = hasHeader ? i + 2 : i + 1
    const username = cell(row, 'username', 0)
    const fullName = cell(row, 'full_name', 1)
    const className = cell(row, 'kelas', 2)
    const password = cell(row, 'password', 3)
    const roleCell = cell(row, 'peran', 4).toLowerCase()

    if (!username || !fullName) {
      problems.push(`baris ${line}: username atau nama kosong`)
      continue
    }
    if (!USERNAME_RE.test(username)) {
      problems.push(`baris ${line}: username "${username}" tidak valid`)
      continue
    }
    if (password.length < 8) {
      problems.push(`baris ${line}: password minimal 8 karakter`)
      continue
    }

    let role: 'student' | 'teacher'
    if (mode === 'auto') {
      const mapped = roleCell ? ROLE_WORDS[roleCell] : 'student'
      if (!mapped) {
        problems.push(`baris ${line}: peran "${roleCell}" tidak dikenal (pakai siswa atau guru)`)
        continue
      }
      role = mapped
    } else {
      role = mode
    }

    entries.push({ line, username, fullName, className, password, role })
  }

  // Data yang sudah ada dimuat sekali saja, bukan per baris.
  const existingUsers = await all<{ username: string }>(db, 'SELECT username FROM users')
  const takenNames = new Set(existingUsers.map((row) => row.username.toLowerCase()))
  const classRows = await all<{ id: string; name: string }>(db, 'SELECT id, name FROM classes')
  const classMap = new Map(classRows.map((row) => [row.name.toLowerCase(), row.id]))

  // Kelas baru dibuat dalam satu batch.
  const pendingClasses: string[] = []
  for (const entry of entries) {
    if (entry.role !== 'student' || !entry.className) continue
    const key = entry.className.toLowerCase()
    if (classMap.has(key) || pendingClasses.some((name) => name.toLowerCase() === key)) continue
    pendingClasses.push(entry.className)
  }
  if (pendingClasses.length) {
    const statements: D1PreparedStatement[] = pendingClasses.map((name) => {
      const id = newId('k')
      classMap.set(name.toLowerCase(), id)
      return db.prepare('INSERT INTO classes (id, name) VALUES (?, ?)').bind(id, name)
    })
    await db.batch(statements)
  }

  const accepted: ParsedImportEntry[] = []
  for (const entry of entries) {
    const key = entry.username.toLowerCase()
    if (takenNames.has(key)) {
      problems.push(`baris ${entry.line}: username "${entry.username}" sudah dipakai`)
      continue
    }
    takenNames.add(key)
    accepted.push(entry)
  }

  let students = 0
  let teachers = 0

  if (accepted.length) {
    const hashes = await Promise.all(accepted.map((entry) => hashPassword(entry.password)))
    const now = Date.now()
    const inserts = accepted.map((entry, i) => {
      if (entry.role === 'student') students++
      else teachers++

      const classId =
        entry.role === 'student' && entry.className
          ? classMap.get(entry.className.toLowerCase()) ?? null
          : null

      return db
        .prepare(
          'INSERT INTO users (id, username, full_name, password_hash, role, class_id, is_active, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)',
        )
        .bind(newId('u'), entry.username, entry.fullName, hashes[i], entry.role, classId, now)
    })
    await db.batch(inserts)
  }

  const created = students + teachers
  const skipped = dataRows.length - created

  if (created > 0) {
    await audit(
      db,
      actor,
      'user_import',
      null,
      `created:${created} students:${students} teachers:${teachers} skipped:${skipped}`,
    )
  }

  const detail = problems.slice(0, 5).join('; ')
  const parts: string[] = []
  if (students > 0) parts.push(`${students} siswa`)
  if (teachers > 0) parts.push(`${teachers} guru`)

  return {
    created,
    skipped,
    students,
    teachers,
    problems,
    message:
      created > 0
        ? `${created} akun dibuat (${parts.join(', ')})${skipped ? `, ${skipped} baris dilewati` : ''}.${
            detail ? ` Catatan: ${detail}.` : ''
          }`
        : `Tidak ada akun dibuat. ${detail || 'Periksa format CSV.'}`,
  }
}

/* --------------------------------- API --------------------------------- */

admin.get('/api/admin/users', async (c) => {
  const users = await usersList(c.env.DB, {
    role: c.req.query('role') ?? '',
    query: c.req.query('q') ?? '',
  })
  return c.json({ users })
})

admin.post('/api/admin/users', async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const result = await createUser(c.env.DB, {
    username: typeof body.username === 'string' ? body.username : '',
    full_name: typeof body.full_name === 'string' ? body.full_name : '',
    role: typeof body.role === 'string' ? body.role : 'student',
    class_id: typeof body.class_id === 'string' ? body.class_id : null,
    password: typeof body.password === 'string' ? body.password : '',
  })
  if (!result.ok) return c.json({ error: result.message }, 400)
  await audit(c.env.DB, currentUser(c).id, 'user_create', result.id ?? null, String(body.username ?? ''))
  return c.json({ ok: true, user_id: result.id }, 201)
})

admin.patch('/api/admin/users/:id', async (c) => {
  const actor = currentUser(c)
  const targetId = c.req.param('id')
  const target = await one<any>(c.env.DB, 'SELECT * FROM users WHERE id = ?', targetId)
  if (!target) return c.json({ error: 'Akun tidak ditemukan.' }, 404)
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)

  const username = typeof body.username === 'string' ? body.username.trim() : target.username
  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : target.full_name
  const role = typeof body.role === 'string' ? body.role : target.role
  const classId = body.class_id === null ? null : typeof body.class_id === 'string' ? body.class_id : target.class_id
  const isActive = typeof body.is_active === 'boolean' ? (body.is_active ? 1 : 0) : target.is_active

  if (!USERNAME_RE.test(username)) return c.json({ error: 'Format username tidak valid.' }, 400)
  if (!isRole(role)) return c.json({ error: 'Peran tidak valid.' }, 400)
  if (targetId === actor.id && (role !== 'admin' || isActive !== 1)) {
    return c.json({ error: 'Tidak bisa menonaktifkan akun sendiri.' }, 400)
  }
  const duplicate = await one<{ id: string }>(
    c.env.DB,
    'SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id <> ?',
    username,
    targetId,
  )
  if (duplicate) return c.json({ error: 'Username sudah dipakai.' }, 409)

  await run(
    c.env.DB,
    'UPDATE users SET username = ?, full_name = ?, role = ?, class_id = ?, is_active = ? WHERE id = ?',
    username,
    fullName,
    role,
    role === 'student' ? classId : null,
    isActive,
    targetId,
  )
  if (isActive === 0) await run(c.env.DB, 'DELETE FROM sessions WHERE user_id = ?', targetId)
  await audit(c.env.DB, actor.id, 'user_update', targetId, `role:${role} active:${isActive}`)
  return c.json({ ok: true })
})

admin.delete('/api/admin/users/:id', async (c) => {
  const actor = currentUser(c)
  const targetId = c.req.param('id')
  if (targetId === actor.id) return c.json({ error: 'Tidak bisa menghapus akun sendiri.' }, 400)
  const target = await one<{ id: string; role: string }>(c.env.DB, 'SELECT id, role FROM users WHERE id = ?', targetId)
  if (!target) return c.json({ error: 'Akun tidak ditemukan.' }, 404)
  await run(c.env.DB, 'UPDATE users SET is_active = 0 WHERE id = ?', targetId)
  await run(c.env.DB, 'DELETE FROM sessions WHERE user_id = ?', targetId)
  await audit(c.env.DB, actor.id, 'user_deactivate', targetId, 'via API')
  return c.json({ ok: true, deactivated: true })
})

admin.post('/api/admin/users/:id/reset-password', async (c) => {
  const targetId = c.req.param('id')
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const password = typeof body.password === 'string' ? body.password : ''
  if (password.length < 8) return c.json({ error: 'Password minimal 8 karakter.' }, 400)
  const target = await one<{ id: string }>(c.env.DB, 'SELECT id FROM users WHERE id = ?', targetId)
  if (!target) return c.json({ error: 'Akun tidak ditemukan.' }, 404)
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').bind(
      await hashPassword(password),
      targetId,
    ),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId),
  ])
  await audit(c.env.DB, currentUser(c).id, 'password_reset', targetId, 'via API')
  return c.json({ ok: true })
})

admin.post('/api/admin/users/import', async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const summary = await importUsers(
    c,
    typeof body.csv === 'string' ? body.csv : '',
    importMode(typeof body.role === 'string' ? body.role : 'student'),
  )
  // Baris duplikat tetap dianggap permintaan valid; hanya CSV kosong / melebihi
  // batas baris yang dikembalikan sebagai 400.
  const rejected = summary.created === 0 && summary.problems.length === 0
  return c.json(summary, rejected ? 400 : 200)
})

admin.get('/api/admin/classes', async (c) => {
  const rows = await all<any>(
    c.env.DB,
    `SELECT k.id, k.name, (SELECT COUNT(*) FROM users u WHERE u.class_id = k.id) AS students,
            (SELECT COUNT(*) FROM exam_classes ec WHERE ec.class_id = k.id) AS exams
       FROM classes k ORDER BY k.name`,
  )
  return c.json({ classes: rows })
})

admin.post('/api/admin/classes', async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return c.json({ error: 'Nama kelas wajib diisi.' }, 400)
  const duplicate = await one<{ id: string }>(c.env.DB, 'SELECT id FROM classes WHERE name = ? COLLATE NOCASE', name)
  if (duplicate) return c.json({ error: 'Kelas sudah ada.' }, 409)
  const id = newId('k')
  await run(c.env.DB, 'INSERT INTO classes (id, name) VALUES (?, ?)', id, name)
  return c.json({ ok: true, id }, 201)
})

admin.patch('/api/admin/classes/:id', async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return c.json({ error: 'Nama kelas wajib diisi.' }, 400)
  await run(c.env.DB, 'UPDATE classes SET name = ? WHERE id = ?', name, c.req.param('id'))
  return c.json({ ok: true })
})

admin.delete('/api/admin/classes/:id', async (c) => {
  const id = c.req.param('id')
  const used = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM exam_classes WHERE class_id = ?',
    id,
  )
  if ((used?.c ?? 0) > 0) return c.json({ error: 'Kelas masih dipakai ujian.' }, 409)
  await run(c.env.DB, 'DELETE FROM classes WHERE id = ?', id)
  return c.json({ ok: true })
})

admin.get('/api/admin/subjects', async (c) => {
  const rows = await all<any>(
    c.env.DB,
    `SELECT s.id, s.name, (SELECT COUNT(*) FROM exams e WHERE e.subject_id = s.id) AS exams
       FROM subjects s ORDER BY s.name`,
  )
  return c.json({ subjects: rows })
})

admin.post('/api/admin/subjects', async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return c.json({ error: 'Nama mapel wajib diisi.' }, 400)
  const duplicate = await one<{ id: string }>(c.env.DB, 'SELECT id FROM subjects WHERE name = ? COLLATE NOCASE', name)
  if (duplicate) return c.json({ error: 'Mapel sudah ada.' }, 409)
  const id = newId('s')
  await run(c.env.DB, 'INSERT INTO subjects (id, name) VALUES (?, ?)', id, name)
  return c.json({ ok: true, id }, 201)
})

admin.patch('/api/admin/subjects/:id', async (c) => {
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return c.json({ error: 'Nama mapel wajib diisi.' }, 400)
  await run(c.env.DB, 'UPDATE subjects SET name = ? WHERE id = ?', name, c.req.param('id'))
  return c.json({ ok: true })
})

admin.delete('/api/admin/subjects/:id', async (c) => {
  const id = c.req.param('id')
  const used = await one<{ c: number }>(c.env.DB, 'SELECT COUNT(*) AS c FROM exams WHERE subject_id = ?', id)
  if ((used?.c ?? 0) > 0) return c.json({ error: 'Mapel masih dipakai ujian.' }, 409)
  await run(c.env.DB, 'DELETE FROM subjects WHERE id = ?', id)
  return c.json({ ok: true })
})

admin.delete('/api/admin/exams/:id', async (c) => {
  const id = c.req.param('id')
  const exam = await one<{ id: string; title: string }>(c.env.DB, 'SELECT id, title FROM exams WHERE id = ?', id)
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  await deleteExamRows(c.env.DB, id)
  await audit(c.env.DB, currentUser(c).id, 'exam_delete', id, exam.title)
  return c.json({ ok: true })
})

admin.delete('/api/admin/attempts/:id', async (c) => {
  const id = c.req.param('id')
  const attempt = await one<{ id: string; exam_id: string }>(
    c.env.DB,
    'SELECT id, exam_id FROM attempts WHERE id = ?',
    id,
  )
  if (!attempt) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM answers WHERE attempt_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM violations WHERE attempt_id = ?').bind(id),
    c.env.DB.prepare('UPDATE retake_grants SET used_attempt_id = NULL WHERE used_attempt_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM attempts WHERE id = ?').bind(id),
  ])
  await audit(c.env.DB, currentUser(c).id, 'attempt_delete', id, attempt.exam_id)
  return c.json({ ok: true })
})

export default admin
