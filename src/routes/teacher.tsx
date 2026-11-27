import { Hono } from 'hono'
import type { Context } from 'hono'
import type { AppEnv } from '../types'
import { all, one, run } from '../lib/db'
import { currentUser } from '../middleware/auth'
import { flashFrom, formAll, pick, pickAll, redirectFlash } from '../lib/http'
import { findExam, loadExamQuestions, type ExamRow } from '../lib/exams'
import { ensureAttemptClosed } from '../lib/grading'
import { normalizeImageInput } from '../lib/image'
import { fmtDateTime, fromLocalInput, newId, toLocalInput } from '../lib/time'
import { csvResponse, toCsv } from '../lib/csv'
import { safeExportName, xlsxResponse } from '../lib/exportExcel'
import { dismissViolation, grantRetake, participantCount, violationsTotal } from '../lib/retakes'
import {
  MAX_IMPORT_QUESTIONS,
  MAX_OPTIONS,
  buildImportedQuestions,
  readSheetRows,
} from '../lib/questionImport'
import { TeacherExamsPage, TeacherExamNewPage, type TeacherExamItem } from '../views/teacher-list'
import { ExamEditorPage } from '../views/teacher-editor'
import {
  AttemptDetailPage,
  MonitorPage,
  ResultsPage,
  type AttemptDetailAnswer,
  type MonitorRow,
  type ResultRow,
} from '../views/teacher-report'

const teacher = new Hono<AppEnv>()

/* ------------------------------ bantuan ------------------------------ */

async function ownedExam(c: Context<AppEnv>, examId: string): Promise<ExamRow | null> {
  const exam = await findExam(c.env.DB, examId)
  if (!exam) return null
  const user = currentUser(c)
  if (user.role !== 'admin' && exam.teacher_id !== user.id) return null
  return exam
}

async function subjectsOf(db: D1Database) {
  return all<{ id: string; name: string }>(db, 'SELECT id, name FROM subjects ORDER BY name')
}

async function classesOf(db: D1Database) {
  return all<{ id: string; name: string }>(db, 'SELECT id, name FROM classes ORDER BY name')
}

async function examClassList(db: D1Database, examId: string) {
  return all<{ id: string; name: string }>(
    db,
    `SELECT c.id, c.name FROM exam_classes ec JOIN classes c ON c.id = ec.class_id
      WHERE ec.exam_id = ? ORDER BY c.name`,
    examId,
  )
}

function resultExportRows(
  rows: ResultRow[],
): (string | number | null)[][] {
  return [
    ['Nama', 'Username', 'Kelas', 'Nilai resmi', 'Percobaan', 'Pelanggaran', 'Dikumpulkan'],
    ...rows.map((row) => [
      row.full_name,
      row.username,
      row.class_name ?? '',
      row.best_score === null ? '' : row.best_score,
      row.attempts,
      row.violations,
      row.submitted_at ? fmtDateTime(row.submitted_at) : '',
    ]),
  ]
}

async function examClassIds(db: D1Database, examId: string): Promise<string[]> {
  const rows = await all<{ class_id: string }>(
    db,
    'SELECT class_id FROM exam_classes WHERE exam_id = ?',
    examId,
  )
  return rows.map((r) => r.class_id)
}

async function hasStudentAnswers(db: D1Database, examId: string): Promise<boolean> {
  const row = await one<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM answers a
       JOIN attempts at ON at.id = a.attempt_id
      WHERE at.exam_id = ?`,
    examId,
  )
  return (row?.c ?? 0) > 0
}

type ExamFields = {
  title: string
  subject_id: string | null
  instructions: string | null
  duration_minutes: number
  starts_at: number
  ends_at: number
  shuffle_questions: number
  shuffle_options: number
  max_violations: number
  violation_action: 'log' | 'warn' | 'auto_submit'
  fullscreen_prompt: number
  show_result: number
  classes: string[]
}

function parseExamFields(
  data: Record<string, string[]>,
  validClassIds: Set<string>,
  existing?: ExamRow,
): { error: string } | { fields: ExamFields } {
  const title = pick(data, 'title', existing?.title ?? '')
  if (!title) return { error: 'Judul ujian wajib diisi.' }

  const duration = Number.parseInt(pick(data, 'duration_minutes', String(existing?.duration_minutes ?? 60)), 10)
  if (!Number.isFinite(duration) || duration < 1 || duration > 600) {
    return { error: 'Durasi harus antara 1 dan 600 menit.' }
  }

  const startsAt = pick(data, 'starts_at')
    ? fromLocalInput(pick(data, 'starts_at'))
    : (existing?.starts_at ?? null)
  const endsAt = pick(data, 'ends_at') ? fromLocalInput(pick(data, 'ends_at')) : (existing?.ends_at ?? null)
  if (!startsAt || !endsAt) return { error: 'Jadwal buka dan tutup wajib diisi.' }
  if (endsAt <= startsAt) return { error: 'Waktu tutup harus setelah waktu buka.' }

  const maxViolations = Number.parseInt(
    pick(data, 'max_violations', String(existing?.max_violations ?? 3)),
    10,
  )
  if (!Number.isFinite(maxViolations) || maxViolations < 0 || maxViolations > 99) {
    return { error: 'Batas pelanggaran harus antara 0 dan 99.' }
  }

  const actionRaw = pick(data, 'violation_action', existing?.violation_action ?? 'warn')
  const action: ExamFields['violation_action'] =
    actionRaw === 'log' || actionRaw === 'auto_submit' ? actionRaw : 'warn'

  const subjectRaw = pick(data, 'subject_id', existing?.subject_id ?? '')
  const subjectId = subjectRaw ? subjectRaw : null

  const classes = pickAll(data, 'classes').filter((id) => validClassIds.has(id))

  return {
    fields: {
      title,
      subject_id: subjectId,
      instructions: pick(data, 'instructions') || null,
      duration_minutes: duration,
      starts_at: startsAt,
      ends_at: endsAt,
      shuffle_questions: data['shuffle_questions'] ? 1 : 0,
      shuffle_options: data['shuffle_options'] ? 1 : 0,
      max_violations: maxViolations,
      violation_action: action,
      fullscreen_prompt: data['fullscreen_prompt'] ? 1 : 0,
      show_result: data['show_result'] ? 1 : 0,
      classes,
    },
  }
}

async function saveExamClasses(
  db: D1Database,
  examId: string,
  classIds: string[],
): Promise<D1PreparedStatement[]> {
  const statements: D1PreparedStatement[] = [
    db.prepare('DELETE FROM exam_classes WHERE exam_id = ?').bind(examId),
  ]
  for (const classId of classIds) {
    statements.push(
      db.prepare('INSERT INTO exam_classes (exam_id, class_id) VALUES (?, ?)').bind(examId, classId),
    )
  }
  return statements
}

type ParsedQuestion = {
  body: string
  image_url: string | null
  image_alt: string | null
  points: number
  options: { body: string; image_url: string | null; image_alt: string | null; is_correct: number }[]
}

function parseQuestionData(data: Record<string, string[]>): { error: string } | { question: ParsedQuestion } {
  const body = pick(data, 'body')
  if (!body) return { error: 'Teks soal wajib diisi.' }

  let imageUrl: string | null = null
  try {
    imageUrl = normalizeImageInput(pick(data, 'image_url'))
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Gambar soal tidak valid.' }
  }

  const pointsRaw = Number.parseFloat(pick(data, 'points', '1').replace(',', '.'))
  const points = Number.isFinite(pointsRaw) && pointsRaw > 0 ? pointsRaw : 1

  const correctIndex = Number.parseInt(pick(data, 'correct', ''), 10)
  let maxOption = 0
  for (const key of Object.keys(data)) {
    const match = /^opt_(\d+)$/.exec(key)
    if (match) maxOption = Math.max(maxOption, Number(match[1]))
  }

  if (maxOption > MAX_OPTIONS) return { error: `Maksimal ${MAX_OPTIONS} opsi jawaban.` }
  if (maxOption < 2) return { error: 'Isi minimal dua opsi jawaban.' }

  const options: ParsedQuestion['options'] = []
  for (let i = 1; i <= maxOption; i++) {
    const optionBody = pick(data, `opt_${i}`)
    let optionImage: string | null = null
    try {
      optionImage = normalizeImageInput(pick(data, `opt_img_${i}`))
    } catch (err) {
      return { error: err instanceof Error ? err.message : `Gambar opsi ${i} tidak valid.` }
    }
    if (!optionBody && !optionImage) continue
    options.push({
      body: optionBody || '(lihat gambar)',
      image_url: optionImage,
      image_alt: null,
      is_correct: correctIndex === i ? 1 : 0,
    })
  }

  if (options.length < 2) return { error: 'Isi minimal dua opsi jawaban.' }
  if (correctIndex < 1 || correctIndex > maxOption) {
    return { error: 'Tandai satu opsi sebagai kunci jawaban.' }
  }
  if (!options.some((o) => o.is_correct === 1)) {
    return { error: 'Opsi yang ditandai kunci jawaban tidak terisi.' }
  }

  return {
    question: {
      body,
      image_url: imageUrl,
      image_alt: pick(data, 'image_alt') || null,
      points,
      options,
    },
  }
}

function questionStatements(
  db: D1Database,
  questionId: string,
  examId: string,
  position: number,
  q: ParsedQuestion,
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO questions (id, exam_id, position, body, image_url, image_alt, points)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(questionId, examId, position, q.body, q.image_url, q.image_alt, q.points),
  ]
  q.options.forEach((option, index) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO options (id, question_id, position, body, image_url, image_alt, is_correct)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(newId('o'), questionId, index + 1, option.body, option.image_url, option.image_alt, option.is_correct),
    )
  })
  return statements
}

export type StudentFilters = { q?: string; classId?: string }

function filterClause(filters: StudentFilters): { sql: string; params: string[] } {
  let sql = ''
  const params: string[] = []
  if (filters.q) {
    sql += ' AND (u.full_name LIKE ? OR u.username LIKE ?)'
    const like = `%${filters.q}%`
    params.push(like, like)
  }
  if (filters.classId) {
    sql += ' AND u.class_id = ?'
    params.push(filters.classId)
  }
  return { sql, params }
}

async function buildMonitor(
  db: D1Database,
  examId: string,
  questionCount: number,
  filters: StudentFilters = {},
): Promise<MonitorRow[]> {
  const filter = filterClause(filters)
  const rows = await all<any>(
    db,
    `SELECT u.id AS student_id, u.full_name, u.username, c.name AS class_name,
            a.id AS attempt_id, a.attempt_number, a.submitted_at, a.last_seen_at, a.score, a.deadline_at,
            (SELECT COUNT(*) FROM answers an WHERE an.attempt_id = a.id AND an.option_id IS NOT NULL) AS answered,
            (SELECT COUNT(*) FROM violations v WHERE v.attempt_id = a.id AND v.dismissed = 0) AS violations
       FROM users u
       JOIN exam_classes ec ON ec.class_id = u.class_id AND ec.exam_id = ?
       LEFT JOIN classes c ON c.id = u.class_id
       LEFT JOIN attempts a ON a.id = (
          SELECT aa.id FROM attempts aa
           WHERE aa.exam_id = ? AND aa.student_id = u.id
           ORDER BY (aa.submitted_at IS NULL) DESC, aa.attempt_number DESC LIMIT 1
       )
      WHERE u.role = 'student' AND u.is_active = 1${filter.sql}
      ORDER BY u.full_name`,
    examId,
    examId,
    ...filter.params,
  )

  const now = Date.now()
  for (const row of rows) {
    if (row.attempt_id && !row.submitted_at && now > row.deadline_at) {
      await ensureAttemptClosed(db, row.attempt_id)
      row.submitted_at = row.submitted_at ?? Date.now()
      if (row.score === null) {
        const fresh = await one<{ score: number | null }>(
          db,
          'SELECT score FROM attempts WHERE id = ?',
          row.attempt_id,
        )
        row.score = fresh?.score ?? null
      }
    }
  }

  return rows.map((row) => ({
    student_id: row.student_id,
    full_name: row.full_name,
    username: row.username,
    class_name: row.class_name,
    attempt_id: row.attempt_id,
    attempt_number: row.attempt_number,
    status: !row.attempt_id ? 'idle' : row.submitted_at ? 'done' : 'working',
    answered: row.answered ?? 0,
    question_count: questionCount,
    violations: row.violations ?? 0,
    last_seen_at: row.last_seen_at,
    score: row.score,
  }))
}

export async function buildResults(
  db: D1Database,
  examId: string,
  filters: StudentFilters = {},
): Promise<{ rows: ResultRow[]; stats: { participants: number; submitted: number; average: number | null; highest: number | null; lowest: number | null } }> {
  const filter = filterClause(filters)
  const rows = await all<any>(
    db,
    `SELECT u.id AS student_id, u.full_name, u.username, c.name AS class_name,
            (SELECT MAX(a.score) FROM attempts a
              WHERE a.exam_id = ? AND a.student_id = u.id AND a.submitted_at IS NOT NULL) AS best_score,
            (SELECT COUNT(*) FROM attempts a
              WHERE a.exam_id = ? AND a.student_id = u.id AND a.submitted_at IS NOT NULL) AS attempts,
            (SELECT a.id FROM attempts a
              WHERE a.exam_id = ? AND a.student_id = u.id
              ORDER BY (a.submitted_at IS NULL) DESC, a.attempt_number DESC LIMIT 1) AS last_attempt_id,
            (SELECT COUNT(*) FROM violations v JOIN attempts a ON a.id = v.attempt_id
              WHERE a.exam_id = ? AND a.student_id = u.id AND v.dismissed = 0) AS violations,
            (SELECT a.submitted_at FROM attempts a
              WHERE a.exam_id = ? AND a.student_id = u.id AND a.submitted_at IS NOT NULL
              ORDER BY a.submitted_at DESC LIMIT 1) AS submitted_at,
            (SELECT COUNT(*) FROM retake_grants g
              WHERE g.exam_id = ? AND g.student_id = u.id AND g.used_attempt_id IS NULL) AS has_grant
       FROM users u
       JOIN exam_classes ec ON ec.class_id = u.class_id AND ec.exam_id = ?
       LEFT JOIN classes c ON c.id = u.class_id
      WHERE u.role = 'student' AND u.is_active = 1${filter.sql}
      ORDER BY u.full_name`,
    examId,
    examId,
    examId,
    examId,
    examId,
    examId,
    examId,
    ...filter.params,
  )

  const resultRows: ResultRow[] = rows.map((row) => ({
    student_id: row.student_id,
    full_name: row.full_name,
    username: row.username,
    class_name: row.class_name,
    best_score: row.best_score,
    attempts: row.attempts ?? 0,
    last_attempt_id: row.last_attempt_id,
    violations: row.violations ?? 0,
    submitted_at: row.submitted_at,
    has_grant: row.has_grant ?? 0,
  }))

  const scores = resultRows.map((r) => r.best_score).filter((s): s is number => s !== null)
  const stats = {
    participants: resultRows.length,
    submitted: scores.length,
    average: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null,
    highest: scores.length ? Math.max(...scores) : null,
    lowest: scores.length ? Math.min(...scores) : null,
  }
  return { rows: resultRows, stats }
}

/* ------------------------------ halaman ------------------------------ */

teacher.get('/teacher', async (c) => {
  const user = currentUser(c)
  const isAdmin = user.role === 'admin'
  const exams = await all<TeacherExamItem & { created_at: number }>(
    c.env.DB,
    `SELECT e.id, e.title, e.status, e.starts_at, e.ends_at, e.duration_minutes, e.show_result,
            s.name AS subject_name, u.full_name AS teacher_name,
            (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
            (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id) AS participant_count,
            (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id AND a.submitted_at IS NOT NULL) AS submitted_attempts,
            (SELECT COUNT(*) FROM violations v JOIN attempts a ON a.id = v.attempt_id
              WHERE a.exam_id = e.id AND v.dismissed = 0) AS violation_total,
            (SELECT GROUP_CONCAT(c.name, ', ') FROM exam_classes ec JOIN classes c ON c.id = ec.class_id
              WHERE ec.exam_id = e.id) AS class_names
       FROM exams e
       JOIN users u ON u.id = e.teacher_id
       LEFT JOIN subjects s ON s.id = e.subject_id
      ${isAdmin ? '' : 'WHERE e.teacher_id = ?'}
      ORDER BY e.created_at DESC`,
    ...(isAdmin ? [] : [user.id]),
  )
  return c.html(<TeacherExamsPage user={user} csrf={c.get('csrf')} flash={flashFrom(c)} exams={exams} />)
})

teacher.get('/teacher/exams/new', async (c) => {
  const user = currentUser(c)
  const now = Date.now()
  const defaults = {
    starts_at: toLocalInput(now + 60 * 60_000),
    ends_at: toLocalInput(now + 3 * 60 * 60_000),
  }
  return c.html(
    <TeacherExamNewPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      subjects={await subjectsOf(c.env.DB)}
      classes={await classesOf(c.env.DB)}
      defaults={defaults}
    />,
  )
})

teacher.post('/teacher/exams', async (c) => {
  const user = currentUser(c)
  const data = await formAll(c)
  const classIds = new Set((await classesOf(c.env.DB)).map((k) => k.id))
  const parsed = parseExamFields(data, classIds)
  if ('error' in parsed) return redirectFlash(c, '/teacher/exams/new', 'error', parsed.error)
  const f = parsed.fields

  const examId = newId('e')
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO exams (id, teacher_id, subject_id, title, instructions, duration_minutes, starts_at, ends_at,
         status, shuffle_questions, shuffle_options, max_violations, violation_action, fullscreen_prompt,
         show_result, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      examId,
      user.id,
      f.subject_id,
      f.title,
      f.instructions,
      f.duration_minutes,
      f.starts_at,
      f.ends_at,
      f.shuffle_questions,
      f.shuffle_options,
      f.max_violations,
      f.violation_action,
      f.fullscreen_prompt,
      f.show_result,
      Date.now(),
    ),
  ]
  statements.push(...(await saveExamClasses(c.env.DB, examId, f.classes)))
  await c.env.DB.batch(statements)

  return redirectFlash(c, `/teacher/exams/${examId}`, 'ok', 'Ujian dibuat. Tambahkan soal pilihan ganda.')
})

teacher.get('/teacher/exams/:id', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.redirect('/teacher', 303)
  const user = currentUser(c)
  const questions = await loadExamQuestions(c.env.DB, exam.id)
  const locked = await hasStudentAnswers(c.env.DB, exam.id)

  const submitted = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM attempts WHERE exam_id = ? AND submitted_at IS NOT NULL',
    exam.id,
  )

  return c.html(
    <ExamEditorPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      exam={exam}
      subjects={await subjectsOf(c.env.DB)}
      classes={await classesOf(c.env.DB)}
      examClasses={await examClassIds(c.env.DB, exam.id)}
      questions={questions}
      hasAnswers={locked}
      participantCount={await participantCount(c.env.DB, exam.id)}
      submittedCount={submitted?.c ?? 0}
      violationsTotal={await violationsTotal(c.env.DB, exam.id)}
    />,
  )
})

teacher.post('/teacher/exams/:id', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.redirect('/teacher', 303)
  const data = await formAll(c)
  const classIds = new Set((await classesOf(c.env.DB)).map((k) => k.id))
  const parsed = parseExamFields(data, classIds, exam)
  if ('error' in parsed) return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', parsed.error)
  const f = parsed.fields

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE exams SET title = ?, subject_id = ?, instructions = ?, duration_minutes = ?, starts_at = ?,
         ends_at = ?, shuffle_questions = ?, shuffle_options = ?, max_violations = ?, violation_action = ?,
         fullscreen_prompt = ?, show_result = ? WHERE id = ?`,
    ).bind(
      f.title,
      f.subject_id,
      f.instructions,
      f.duration_minutes,
      f.starts_at,
      f.ends_at,
      f.shuffle_questions,
      f.shuffle_options,
      f.max_violations,
      f.violation_action,
      f.fullscreen_prompt,
      f.show_result,
      exam.id,
    ),
  ]
  statements.push(...(await saveExamClasses(c.env.DB, exam.id, f.classes)))
  await c.env.DB.batch(statements)
  return redirectFlash(c, `/teacher/exams/${exam.id}`, 'ok', 'Pengaturan ujian disimpan.')
})

teacher.post('/teacher/exams/:id/status', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.redirect('/teacher', 303)
  const data = await formAll(c)
  const status = pick(data, 'status')
  if (status !== 'published' && status !== 'closed' && status !== 'draft') {
    return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', 'Status tidak dikenal.')
  }

  if (status === 'published') {
    const count = await one<{ c: number }>(
      c.env.DB,
      'SELECT COUNT(*) AS c FROM questions WHERE exam_id = ?',
      exam.id,
    )
    if ((count?.c ?? 0) === 0) {
      return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', 'Tambahkan minimal satu soal sebelum membuka ujian.')
    }
  }

  await run(c.env.DB, 'UPDATE exams SET status = ? WHERE id = ?', status, exam.id)
  return redirectFlash(
    c,
    `/teacher/exams/${exam.id}`,
    'ok',
    status === 'published' ? 'Ujian dibuka. Siswa di kelas peserta bisa memulai.' : 'Ujian ditutup.',
  )
})

teacher.post('/teacher/exams/:id/questions', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.redirect('/teacher', 303)
  if (await hasStudentAnswers(c.env.DB, exam.id)) {
    return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', 'Soal terkunci karena sudah ada jawaban siswa.')
  }
  const data = await formAll(c)
  const parsed = parseQuestionData(data)
  if ('error' in parsed) return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', parsed.error)

  const max = await one<{ pos: number | null }>(
    c.env.DB,
    'SELECT MAX(position) AS pos FROM questions WHERE exam_id = ?',
    exam.id,
  )
  const position = (max?.pos ?? 0) + 1
  const questionId = newId('q')
  await c.env.DB.batch(questionStatements(c.env.DB, questionId, exam.id, position, parsed.question))
  return redirectFlash(c, `/teacher/exams/${exam.id}`, 'ok', `Soal ${position} ditambahkan.`)
})

teacher.post('/teacher/questions/:questionId', async (c) => {
  const question = await one<{ id: string; exam_id: string; position: number }>(
    c.env.DB,
    'SELECT id, exam_id, position FROM questions WHERE id = ?',
    c.req.param('questionId'),
  )
  if (!question) return c.redirect('/teacher', 303)
  const exam = await ownedExam(c, question.exam_id)
  if (!exam) return c.redirect('/teacher', 303)
  if (await hasStudentAnswers(c.env.DB, exam.id)) {
    return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', 'Soal terkunci karena sudah ada jawaban siswa.')
  }
  const data = await formAll(c)
  const parsed = parseQuestionData(data)
  if ('error' in parsed) return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', parsed.error)
  const q = parsed.question

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      'UPDATE questions SET body = ?, image_url = ?, image_alt = ?, points = ? WHERE id = ?',
    ).bind(q.body, q.image_url, q.image_alt, q.points, question.id),
    c.env.DB.prepare('DELETE FROM options WHERE question_id = ?').bind(question.id),
  ]
  q.options.forEach((option, index) => {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO options (id, question_id, position, body, image_url, image_alt, is_correct)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(newId('o'), question.id, index + 1, option.body, option.image_url, option.image_alt, option.is_correct),
    )
  })
  await c.env.DB.batch(statements)
  return redirectFlash(c, `/teacher/exams/${exam.id}`, 'ok', 'Soal diperbarui.')
})

teacher.post('/teacher/questions/:questionId/delete', async (c) => {
  const question = await one<{ id: string; exam_id: string }>(
    c.env.DB,
    'SELECT id, exam_id FROM questions WHERE id = ?',
    c.req.param('questionId'),
  )
  if (!question) return c.redirect('/teacher', 303)
  const exam = await ownedExam(c, question.exam_id)
  if (!exam) return c.redirect('/teacher', 303)
  if (await hasStudentAnswers(c.env.DB, exam.id)) {
    return redirectFlash(c, `/teacher/exams/${exam.id}`, 'error', 'Soal terkunci karena sudah ada jawaban siswa.')
  }
  await run(c.env.DB, 'DELETE FROM questions WHERE id = ?', question.id)
  return redirectFlash(c, `/teacher/exams/${exam.id}`, 'ok', 'Soal dihapus.')
})

teacher.get('/teacher/exams/:id/monitor', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.redirect('/teacher', 303)
  const user = currentUser(c)
  const filters: StudentFilters = {
    q: (c.req.query('q') ?? '').trim(),
    classId: (c.req.query('class') ?? '').trim(),
  }
  const questionCount = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM questions WHERE exam_id = ?',
    exam.id,
  )
  const rows = await buildMonitor(c.env.DB, exam.id, questionCount?.c ?? 0, filters)
  return c.html(
    <MonitorPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      exam={exam}
      rows={rows}
      questionCount={questionCount?.c ?? 0}
      filters={filters}
      classes={await examClassList(c.env.DB, exam.id)}
    />,
  )
})

teacher.get('/teacher/exams/:id/results', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.redirect('/teacher', 303)
  const user = currentUser(c)
  const filters: StudentFilters = {
    q: (c.req.query('q') ?? '').trim(),
    classId: (c.req.query('class') ?? '').trim(),
  }
  const { rows, stats } = await buildResults(c.env.DB, exam.id, filters)

  const format = c.req.query('format')
  if (format === 'xlsx' || format === 'csv') {
    const exportRows = resultExportRows(rows)
    const baseName = `hasil-${safeExportName(exam.title)}`
    if (format === 'xlsx') {
      return xlsxResponse(`${baseName}.xlsx`, exportRows, 'Hasil')
    }
    return csvResponse(`${baseName}.csv`, toCsv(exportRows))
  }

  return c.html(
    <ResultsPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      exam={exam}
      rows={rows}
      stats={stats}
      filters={filters}
      classes={await examClassList(c.env.DB, exam.id)}
    />,
  )
})

teacher.get('/teacher/attempts/:attemptId', async (c) => {
  const attempt = await one<any>(
    c.env.DB,
    'SELECT * FROM attempts WHERE id = ?',
    c.req.param('attemptId'),
  )
  if (!attempt) return c.redirect('/teacher', 303)
  const exam = await ownedExam(c, attempt.exam_id)
  if (!exam) return c.redirect('/teacher', 303)
  const user = currentUser(c)

  await ensureAttemptClosed(c.env.DB, attempt.id)
  const fresh = await one<any>(c.env.DB, 'SELECT * FROM attempts WHERE id = ?', attempt.id)
  const student = await one<{ full_name: string; username: string; class_name: string | null }>(
    c.env.DB,
    `SELECT u.full_name, u.username, c.name AS class_name FROM users u
       LEFT JOIN classes c ON c.id = u.class_id WHERE u.id = ?`,
    attempt.student_id,
  )

  const answerRows = await all<any>(
    c.env.DB,
    `SELECT q.position, q.body, q.points, a.option_id, a.is_correct, a.is_flagged,
            (SELECT o.body FROM options o WHERE o.id = a.option_id) AS chosen,
            (SELECT o.body FROM options o WHERE o.question_id = q.id AND o.is_correct = 1 LIMIT 1) AS correct
       FROM questions q
       LEFT JOIN answers a ON a.question_id = q.id AND a.attempt_id = ?
      WHERE q.exam_id = ?
      ORDER BY q.position`,
    attempt.id,
    exam.id,
  )

  const answers: AttemptDetailAnswer[] = answerRows.map((row, index) => ({
    position: (row.position as number) ?? index + 1,
    body: row.body,
    points: row.points,
    chosen: row.chosen ?? null,
    correct: row.correct ?? null,
    is_correct: row.is_correct,
    is_flagged: row.is_flagged ?? 0,
  }))
  const totalPoints = answers.reduce((sum, a) => sum + a.points, 0)
  const earnedPoints = answerRows
    .filter((row) => row.is_correct === 1)
    .reduce((sum, row) => sum + row.points, 0)

  const violations = await all<any>(
    c.env.DB,
    'SELECT id, type, occurred_at, duration_ms, dismissed FROM violations WHERE attempt_id = ? ORDER BY occurred_at',
    attempt.id,
  )
  const grants = await all<any>(
    c.env.DB,
    `SELECT g.id, g.granted_at, g.used_attempt_id, u.full_name AS granted_by_name
       FROM retake_grants g JOIN users u ON u.id = g.granted_by
      WHERE g.exam_id = ? AND g.student_id = ? ORDER BY g.granted_at DESC`,
    exam.id,
    attempt.student_id,
  )
  const history = await all<{ id: string; attempt_number: number; score: number | null; submitted_at: number | null }>(
    c.env.DB,
    `SELECT id, attempt_number, score, submitted_at FROM attempts
      WHERE exam_id = ? AND student_id = ? ORDER BY attempt_number DESC`,
    exam.id,
    attempt.student_id,
  )

  return c.html(
    <AttemptDetailPage
      user={user}
      csrf={c.get('csrf')}
      flash={flashFrom(c)}
      exam={exam}
      attempt={{
        id: fresh.id,
        attempt_number: fresh.attempt_number,
        started_at: fresh.started_at,
        deadline_at: fresh.deadline_at,
        submitted_at: fresh.submitted_at,
        submit_reason: fresh.submit_reason,
        score: fresh.score,
        violation_count: fresh.violation_count,
        student_id: fresh.student_id,
      }}
      student={{
        full_name: student?.full_name ?? '—',
        username: student?.username ?? '—',
        class_name: student?.class_name ?? null,
      }}
      answers={answers}
      violations={violations}
      grants={grants}
      history={history}
      totalPoints={totalPoints}
      earnedPoints={earnedPoints}
    />,
  )
})

teacher.post('/teacher/exams/:id/retakes', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.redirect('/teacher', 303)
  const user = currentUser(c)
  const data = await formAll(c)
  const studentId = pick(data, 'student_id')
  if (!studentId) return redirectFlash(c, `/teacher/exams/${exam.id}/results`, 'error', 'Siswa tidak dipilih.')
  const result = await grantRetake(c.env.DB, exam.id, studentId, user.id)
  return redirectFlash(
    c,
    `/teacher/exams/${exam.id}/results`,
    result.ok ? 'ok' : 'error',
    result.message,
  )
})

teacher.post('/teacher/violations/:id/dismiss', async (c) => {
  const user = currentUser(c)
  const violation = await one<{ attempt_id: string; exam_id: string }>(
    c.env.DB,
    `SELECT v.attempt_id, a.exam_id FROM violations v JOIN attempts a ON a.id = v.attempt_id WHERE v.id = ?`,
    Number(c.req.param('id')),
  )
  if (!violation) return c.redirect('/teacher', 303)
  const exam = await ownedExam(c, violation.exam_id)
  if (!exam) return c.redirect('/teacher', 303)
  const result = await dismissViolation(c.env.DB, Number(c.req.param('id')), user.id, true)
  return redirectFlash(
    c,
    `/teacher/attempts/${violation.attempt_id}`,
    result.ok ? 'ok' : 'error',
    result.message,
  )
})

/* --------------------------------- API --------------------------------- */

function bodyToForm(body: Record<string, unknown>): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(body)) {
    if (value === null || value === undefined || value === false) continue
    if (Array.isArray(value)) {
      out[key] = value.map((v) => String(v))
    } else if (typeof value === 'number') {
      out[key] = [(key === 'starts_at' || key === 'ends_at') && value > 1e12 ? toLocalInput(value) : String(value)]
    } else if (value === true) {
      out[key] = ['1']
    } else {
      out[key] = [String(value)]
    }
  }
  return out
}

function parseQuestionJson(body: any): { error: string } | { question: ParsedQuestion } {
  const text = typeof body?.body === 'string' ? body.body.trim() : ''
  if (!text) return { error: 'Teks soal wajib diisi.' }

  let imageUrl: string | null = null
  try {
    imageUrl = normalizeImageInput(typeof body?.image_url === 'string' ? body.image_url : '')
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Gambar soal tidak valid.' }
  }

  const rawOptions = Array.isArray(body?.options) ? body.options : []
  const options: ParsedQuestion['options'] = []
  let correctCount = 0
  for (const raw of rawOptions) {
    const optionBody = typeof raw?.body === 'string' ? raw.body.trim() : ''
    let optionImage: string | null = null
    try {
      optionImage = normalizeImageInput(typeof raw?.image_url === 'string' ? raw.image_url : '')
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Gambar opsi tidak valid.' }
    }
    if (!optionBody && !optionImage) continue
    const isCorrect = raw?.is_correct === true ? 1 : 0
    correctCount += isCorrect
    options.push({
      body: optionBody || '(lihat gambar)',
      image_url: optionImage,
      image_alt: typeof raw?.image_alt === 'string' ? raw.image_alt : null,
      is_correct: isCorrect,
    })
  }
  if (options.length < 2) return { error: 'Isi minimal dua opsi jawaban.' }
  if (options.length > MAX_OPTIONS) return { error: `Maksimal ${MAX_OPTIONS} opsi jawaban.` }
  if (correctCount !== 1) return { error: 'Tandai tepat satu opsi sebagai kunci jawaban.' }

  const points = Number.isFinite(Number(body?.points)) && Number(body?.points) > 0 ? Number(body.points) : 1
  return {
    question: {
      body: text,
      image_url: imageUrl,
      image_alt: typeof body?.image_alt === 'string' ? body.image_alt : null,
      points,
      options,
    },
  }
}

teacher.get('/api/teacher/exams', async (c) => {
  const user = currentUser(c)
  const isAdmin = user.role === 'admin'
  const exams = await all<any>(
    c.env.DB,
    `SELECT e.*, s.name AS subject_name,
            (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
            (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id AND a.submitted_at IS NOT NULL) AS submitted_attempts
       FROM exams e LEFT JOIN subjects s ON s.id = e.subject_id
      ${isAdmin ? '' : 'WHERE e.teacher_id = ?'}
      ORDER BY e.created_at DESC`,
    ...(isAdmin ? [] : [user.id]),
  )
  return c.json({ exams })
})

teacher.post('/api/teacher/exams', async (c) => {
  const user = currentUser(c)
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const data = bodyToForm(body as Record<string, unknown>)
  const classIds = new Set((await classesOf(c.env.DB)).map((k) => k.id))
  const parsed = parseExamFields(data, classIds)
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const f = parsed.fields

  const examId = newId('e')
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO exams (id, teacher_id, subject_id, title, instructions, duration_minutes, starts_at, ends_at,
         status, shuffle_questions, shuffle_options, max_violations, violation_action, fullscreen_prompt,
         show_result, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      examId,
      user.id,
      f.subject_id,
      f.title,
      f.instructions,
      f.duration_minutes,
      f.starts_at,
      f.ends_at,
      f.shuffle_questions,
      f.shuffle_options,
      f.max_violations,
      f.violation_action,
      f.fullscreen_prompt,
      f.show_result,
      Date.now(),
    ),
  ]
  statements.push(...(await saveExamClasses(c.env.DB, examId, f.classes)))
  await c.env.DB.batch(statements)
  return c.json({ exam_id: examId }, 201)
})

teacher.get('/api/teacher/exams/:id', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  const questions = await loadExamQuestions(c.env.DB, exam.id)
  return c.json({
    exam,
    classes: await examClassIds(c.env.DB, exam.id),
    questions: questions.map((q) => ({
      id: q.id,
      position: q.position,
      body: q.body,
      image_url: q.image_url,
      image_alt: q.image_alt,
      points: q.points,
      options: q.options.map((o) => ({
        id: o.id,
        body: o.body,
        image_url: o.image_url,
        image_alt: o.image_alt,
        is_correct: o.is_correct,
      })),
    })),
  })
})

teacher.patch('/api/teacher/exams/:id', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const data = bodyToForm(body as Record<string, unknown>)
  const classIds = new Set((await classesOf(c.env.DB)).map((k) => k.id))
  const parsed = parseExamFields(data, classIds, exam)
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const f = parsed.fields
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE exams SET title = ?, subject_id = ?, instructions = ?, duration_minutes = ?, starts_at = ?,
         ends_at = ?, shuffle_questions = ?, shuffle_options = ?, max_violations = ?, violation_action = ?,
         fullscreen_prompt = ?, show_result = ? WHERE id = ?`,
    ).bind(
      f.title,
      f.subject_id,
      f.instructions,
      f.duration_minutes,
      f.starts_at,
      f.ends_at,
      f.shuffle_questions,
      f.shuffle_options,
      f.max_violations,
      f.violation_action,
      f.fullscreen_prompt,
      f.show_result,
      exam.id,
    ),
  ]
  if (body.classes !== undefined) statements.push(...(await saveExamClasses(c.env.DB, exam.id, f.classes)))
  await c.env.DB.batch(statements)
  return c.json({ ok: true })
})

teacher.delete('/api/teacher/exams/:id', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  const attempts = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM attempts WHERE exam_id = ?',
    exam.id,
  )
  if ((attempts?.c ?? 0) > 0) {
    return c.json({ error: 'Ujian sudah memiliki percobaan siswa. Hanya admin yang dapat menghapusnya.' }, 409)
  }
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM exam_classes WHERE exam_id = ?').bind(exam.id),
    c.env.DB.prepare('DELETE FROM retake_grants WHERE exam_id = ?').bind(exam.id),
    c.env.DB.prepare('DELETE FROM questions WHERE exam_id = ?').bind(exam.id),
    c.env.DB.prepare('DELETE FROM exams WHERE id = ?').bind(exam.id),
  ])
  return c.json({ ok: true })
})

for (const action of ['publish', 'close'] as const) {
  teacher.post(`/api/teacher/exams/:id/${action}`, async (c) => {
    const exam = await ownedExam(c, c.req.param('id'))
    if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
    const status = action === 'publish' ? 'published' : 'closed'
    if (status === 'published') {
      const count = await one<{ c: number }>(
        c.env.DB,
        'SELECT COUNT(*) AS c FROM questions WHERE exam_id = ?',
        exam.id,
      )
      if ((count?.c ?? 0) === 0) return c.json({ error: 'Tambahkan minimal satu soal sebelum membuka ujian.' }, 400)
    }
    await run(c.env.DB, 'UPDATE exams SET status = ? WHERE id = ?', status, exam.id)
    return c.json({ ok: true, status })
  })
}

teacher.post('/api/teacher/exams/:id/questions/import', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  if (await hasStudentAnswers(c.env.DB, exam.id)) {
    return c.json({ error: 'Soal terkunci karena sudah ada jawaban siswa.' }, 409)
  }

  let file: File | null = null
  try {
    const form = await c.req.formData()
    const uploaded = form.get('file')
    if (uploaded instanceof File) file = uploaded
  } catch {
    return c.json({ error: 'Berkas tidak terbaca. Coba unggah ulang.' }, 400)
  }
  if (!file) return c.json({ error: 'Pilih berkas Excel (.xlsx/.xls) atau CSV terlebih dahulu.' }, 400)

  const sheet = await readSheetRows(file)
  if ('error' in sheet) return c.json({ error: sheet.error }, 400)

  const parsed = buildImportedQuestions(sheet.rows)
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)

  const questions = parsed.questions.slice(0, MAX_IMPORT_QUESTIONS)
  const overflow = parsed.questions.length - questions.length

  if (!questions.length) {
    return c.json(
      {
        created: 0,
        skipped: parsed.problems.length,
        problems: parsed.problems.slice(0, 20),
        message: parsed.problems[0] ?? 'Tidak ada soal yang bisa diimpor.',
      },
      400,
    )
  }

  const max = await one<{ pos: number | null }>(
    c.env.DB,
    'SELECT MAX(position) AS pos FROM questions WHERE exam_id = ?',
    exam.id,
  )
  let position = (max?.pos ?? 0) + 1
  const statements: D1PreparedStatement[] = []

  for (const question of questions) {
    const questionId = newId('q')
    statements.push(
      c.env.DB.prepare(
        'INSERT INTO questions (id, exam_id, position, body, image_url, image_alt, points) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).bind(
        questionId,
        exam.id,
        position,
        question.body,
        question.image_url,
        question.image_alt,
        question.points,
      ),
    )
    question.options.forEach((option, index) => {
      statements.push(
        c.env.DB.prepare(
          'INSERT INTO options (id, question_id, position, body, image_url, image_alt, is_correct) VALUES (?, ?, ?, ?, NULL, NULL, ?)',
        ).bind(newId('o'), questionId, index + 1, option.body, option.is_correct),
      )
    })
    position++
  }

  await c.env.DB.batch(statements)

  const total = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM questions WHERE exam_id = ?',
    exam.id,
  )

  const skipped = parsed.problems.length + overflow
  const problems = parsed.problems.slice(0, 20)
  if (overflow > 0) {
    problems.push(
      `hanya ${MAX_IMPORT_QUESTIONS} soal pertama diimpor pada sekali unggah; unggah lagi untuk sisanya`,
    )
  }

  return c.json({
    created: questions.length,
    skipped,
    total_questions: total?.c ?? questions.length,
    problems,
    message: `${questions.length} soal diimpor${skipped ? `, ${skipped} baris dilewati` : ''}.`,
  })
})

teacher.post('/api/teacher/exams/:id/questions', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  if (await hasStudentAnswers(c.env.DB, exam.id)) {
    return c.json({ error: 'Soal terkunci karena sudah ada jawaban siswa.' }, 409)
  }
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const parsed = parseQuestionJson(body)
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)

  const max = await one<{ pos: number | null }>(
    c.env.DB,
    'SELECT MAX(position) AS pos FROM questions WHERE exam_id = ?',
    exam.id,
  )
  const position = (max?.pos ?? 0) + 1
  const questionId = newId('q')
  await c.env.DB.batch(questionStatements(c.env.DB, questionId, exam.id, position, parsed.question))
  return c.json({ question_id: questionId, position }, 201)
})

teacher.patch('/api/teacher/exams/:examId/questions/:questionId', async (c) => {
  const exam = await ownedExam(c, c.req.param('examId'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  const question = await one<{ id: string; position: number }>(
    c.env.DB,
    'SELECT id, position FROM questions WHERE id = ? AND exam_id = ?',
    c.req.param('questionId'),
    exam.id,
  )
  if (!question) return c.json({ error: 'Soal tidak ditemukan.' }, 404)
  if (await hasStudentAnswers(c.env.DB, exam.id)) {
    return c.json({ error: 'Soal terkunci karena sudah ada jawaban siswa.' }, 409)
  }
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const parsed = parseQuestionJson(body)
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const q = parsed.question
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare('UPDATE questions SET body = ?, image_url = ?, image_alt = ?, points = ? WHERE id = ?').bind(
      q.body,
      q.image_url,
      q.image_alt,
      q.points,
      question.id,
    ),
    c.env.DB.prepare('DELETE FROM options WHERE question_id = ?').bind(question.id),
  ]
  q.options.forEach((option, index) => {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO options (id, question_id, position, body, image_url, image_alt, is_correct)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).bind(newId('o'), question.id, index + 1, option.body, option.image_url, option.image_alt, option.is_correct),
    )
  })
  await c.env.DB.batch(statements)
  return c.json({ ok: true })
})

teacher.delete('/api/teacher/exams/:examId/questions/:questionId', async (c) => {
  const exam = await ownedExam(c, c.req.param('examId'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  if (await hasStudentAnswers(c.env.DB, exam.id)) {
    return c.json({ error: 'Soal terkunci karena sudah ada jawaban siswa.' }, 409)
  }
  const question = await one<{ id: string }>(
    c.env.DB,
    'SELECT id FROM questions WHERE id = ? AND exam_id = ?',
    c.req.param('questionId'),
    exam.id,
  )
  if (!question) return c.json({ error: 'Soal tidak ditemukan.' }, 404)
  await run(c.env.DB, 'DELETE FROM questions WHERE id = ?', question.id)
  return c.json({ ok: true })
})

teacher.get('/api/teacher/exams/:id/monitor', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  const filters: StudentFilters = {
    q: (c.req.query('q') ?? '').trim(),
    classId: (c.req.query('class') ?? '').trim(),
  }
  const questionCount = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM questions WHERE exam_id = ?',
    exam.id,
  )
  const rows = await buildMonitor(c.env.DB, exam.id, questionCount?.c ?? 0, filters)
  return c.json({
    exam_id: exam.id,
    question_count: questionCount?.c ?? 0,
    rows,
    filters,
    server_now: Date.now(),
  })
})

teacher.get('/api/teacher/exams/:id/results', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  const filters: StudentFilters = {
    q: (c.req.query('q') ?? '').trim(),
    classId: (c.req.query('class') ?? '').trim(),
  }
  const { rows, stats } = await buildResults(c.env.DB, exam.id, filters)

  const format = c.req.query('format')
  if (format === 'xlsx' || format === 'csv') {
    const exportRows = resultExportRows(rows)
    const baseName = 'hasil-' + safeExportName(exam.title)
    if (format === 'xlsx') return xlsxResponse(baseName + '.xlsx', exportRows, 'Hasil')
    return csvResponse(baseName + '.csv', toCsv(exportRows))
  }

  return c.json({ exam_id: exam.id, stats, rows, filters })
})

teacher.get('/api/teacher/attempts/:attemptId', async (c) => {
  const attempt = await one<any>(c.env.DB, 'SELECT * FROM attempts WHERE id = ?', c.req.param('attemptId'))
  if (!attempt) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)
  const exam = await ownedExam(c, attempt.exam_id)
  if (!exam) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)
  const violations = await all<any>(
    c.env.DB,
    'SELECT id, type, occurred_at, duration_ms, dismissed FROM violations WHERE attempt_id = ? ORDER BY occurred_at',
    attempt.id,
  )
  return c.json({ attempt, exam: { id: exam.id, title: exam.title }, violations })
})

teacher.post('/api/teacher/exams/:id/retakes', async (c) => {
  const exam = await ownedExam(c, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const studentId = typeof body.student_id === 'string' ? body.student_id : ''
  if (!studentId) return c.json({ error: 'student_id wajib diisi.' }, 400)
  const result = await grantRetake(c.env.DB, exam.id, studentId, currentUser(c).id)
  return c.json({ ok: result.ok, message: result.message }, result.ok ? 200 : 400)
})

teacher.patch('/api/teacher/violations/:id', async (c) => {
  const violationId = Number(c.req.param('id'))
  const violation = await one<{ attempt_id: string; exam_id: string }>(
    c.env.DB,
    `SELECT v.attempt_id, a.exam_id FROM violations v JOIN attempts a ON a.id = v.attempt_id WHERE v.id = ?`,
    violationId,
  )
  if (!violation) return c.json({ error: 'Pelanggaran tidak ditemukan.' }, 404)
  const exam = await ownedExam(c, violation.exam_id)
  if (!exam) return c.json({ error: 'Pelanggaran tidak ditemukan.' }, 404)
  const body = await c.req.json().catch(() => ({}) as Record<string, unknown>)
  const dismissed = body.dismissed !== false
  const result = await dismissViolation(c.env.DB, violationId, currentUser(c).id, dismissed)
  return c.json({ ok: result.ok, message: result.message })
})

export default teacher
