import { Hono } from 'hono'
import type { AppEnv } from '../types'
import { all, one, run } from '../lib/db'
import { flashFrom, formData, redirectFlash } from '../lib/http'
import {
  findExam,
  loadExamQuestions,
  orderForAttempt,
  startAttempt,
  type AttemptRow,
  type ExamRow,
} from '../lib/exams'
import { DEADLINE_GRACE_MS, ensureAttemptClosed, finalizeAttempt } from '../lib/grading'
import { fmtDateTime } from '../lib/time'
import { StudentDashboard, StudentResultPage, type StudentExamItem } from '../views/student'
import { ExamPage, type AnswerState } from '../views/exam'
import { ErrorPage } from '../views/auth'
import { currentUser } from '../middleware/auth'

const student = new Hono<AppEnv>()

type ExamListRow = {
  id: string
  title: string
  starts_at: number
  ends_at: number
  duration_minutes: number
  show_result: number
  subject_name: string | null
  teacher_name: string
  question_count: number
  attempts_done: number
  best_score: number | null
  active_attempt_id: string | null
  last_attempt_id: string | null
  has_grant: number
  assigned_to_class: number
}

async function buildStudentExams(db: D1Database, studentId: string, classId: string | null): Promise<StudentExamItem[]> {
  if (!classId) return []
  const rows = await all<ExamListRow>(
    db,
    `SELECT e.id, e.title, e.starts_at, e.ends_at, e.duration_minutes, e.show_result,
            sub.name AS subject_name, t.full_name AS teacher_name,
            (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
            (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id AND a.student_id = ?
                AND a.submitted_at IS NOT NULL) AS attempts_done,
            (SELECT MAX(a.score) FROM attempts a WHERE a.exam_id = e.id AND a.student_id = ?
                AND a.submitted_at IS NOT NULL) AS best_score,
            (SELECT a.id FROM attempts a WHERE a.exam_id = e.id AND a.student_id = ?
                AND a.submitted_at IS NULL LIMIT 1) AS active_attempt_id,
            (SELECT a.id FROM attempts a WHERE a.exam_id = e.id AND a.student_id = ?
                AND a.submitted_at IS NOT NULL ORDER BY a.attempt_number DESC LIMIT 1) AS last_attempt_id,
            (SELECT COUNT(*) FROM retake_grants g WHERE g.exam_id = e.id AND g.student_id = ?
                AND g.used_attempt_id IS NULL) AS has_grant,
            1 AS assigned_to_class
       FROM exams e
       JOIN exam_classes ec ON ec.exam_id = e.id
       JOIN users t ON t.id = e.teacher_id
       LEFT JOIN subjects sub ON sub.id = e.subject_id
      WHERE ec.class_id = ? AND e.status = 'published'
      ORDER BY e.starts_at DESC`,
    studentId,
    studentId,
    studentId,
    studentId,
    studentId,
    classId,
  )

  const now = Date.now()
  return rows.map((row) => {
    let state: StudentExamItem['state'] = 'live'
    let canStart = true
    let blockedReason: string | null = null

    if (row.active_attempt_id) {
      state = 'live'
    } else if (now < row.starts_at) {
      state = 'soon'
      canStart = false
      blockedReason = `Dibuka ${fmtDateTime(row.starts_at)}`
    } else if (now > row.ends_at) {
      state = row.attempts_done > 0 ? 'done' : 'closed'
      canStart = false
      blockedReason = 'Jendela waktu berakhir'
    } else if (row.attempts_done > 0 && row.has_grant === 0) {
      state = 'done'
      canStart = false
      blockedReason = 'Sudah selesai'
    }

    return {
      id: row.id,
      title: row.title,
      subject_name: row.subject_name,
      teacher_name: row.teacher_name,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      duration_minutes: row.duration_minutes,
      show_result: row.show_result,
      question_count: row.question_count,
      attempts_done: row.attempts_done,
      best_score: row.best_score,
      active_attempt_id: row.active_attempt_id,
      last_attempt_id: row.last_attempt_id,
      has_grant: row.has_grant,
      can_start: canStart,
      state,
      blocked_reason: blockedReason,
    }
  })
}

async function examAccessible(db: D1Database, examId: string, classId: string | null): Promise<boolean> {
  if (!classId) return false
  const row = await one<{ c: number }>(
    db,
    'SELECT COUNT(*) AS c FROM exam_classes WHERE exam_id = ? AND class_id = ?',
    examId,
    classId,
  )
  return (row?.c ?? 0) > 0
}

/* ------------------------------- halaman ------------------------------- */

student.get('/student', async (c) => {
  const user = currentUser(c)
  const exams = await buildStudentExams(c.env.DB, user.id, user.class_id)
  return c.html(
    <StudentDashboard user={user} csrf={c.get('csrf')} flash={flashFrom(c)} exams={exams} />,
  )
})

student.post('/student/exams/:id/start', async (c) => {
  const user = currentUser(c)
  const examId = c.req.param('id')
  const exam = await findExam(c.env.DB, examId)
  if (!exam) return redirectFlash(c, '/student', 'error', 'Ujian tidak ditemukan.')
  if (!(await examAccessible(c.env.DB, examId, user.class_id))) {
    return redirectFlash(c, '/student', 'error', 'Ujian ini bukan untuk kelasmu.')
  }

  const result = await startAttempt(c.env.DB, exam, user.id, c.get('csrf'))
  if (!result.ok) return redirectFlash(c, '/student', 'error', result.message)
  return c.redirect(`/exam/${result.attempt.id}`, 303)
})

student.get('/exam/:attemptId', async (c) => {
  const user = currentUser(c)
  const attemptId = c.req.param('attemptId')
  const attempt = await one<AttemptRow>(
    c.env.DB,
    'SELECT * FROM attempts WHERE id = ? AND student_id = ?',
    attemptId,
    user.id,
  )
  if (!attempt) {
    return c.html(
      <ErrorPage
        user={user}
        csrf={c.get('csrf')}
        status={404}
        title="Percobaan tidak ditemukan"
        message="Halaman ujian ini tidak tersedia untuk akunmu."
      />,
      404,
    )
  }

  const closed = await ensureAttemptClosed(c.env.DB, attempt.id)
  if (closed.submitted) return c.redirect(`/exam/${attempt.id}/hasil`, 303)

  const exam = await findExam(c.env.DB, attempt.exam_id)
  if (!exam) return c.redirect('/student', 303)

  const questions = orderForAttempt(await loadExamQuestions(c.env.DB, exam.id), attempt)
  const answerRows = await all<{ question_id: string; option_id: string | null; is_flagged: number }>(
    c.env.DB,
    'SELECT question_id, option_id, is_flagged FROM answers WHERE attempt_id = ?',
    attempt.id,
  )
  const answers: Record<string, AnswerState> = {}
  for (const row of answerRows) {
    answers[row.question_id] = { option_id: row.option_id, is_flagged: row.is_flagged }
  }

  const multiSession = !!c.req.query('multisesi')

  return c.html(
    <ExamPage
      user={user}
      csrf={c.get('csrf')}
      exam={exam}
      attempt={attempt}
      questions={questions}
      answers={answers}
      serverNow={Date.now()}
      multiSession={multiSession}
    />,
  )
})

student.get('/exam/:attemptId/hasil', async (c) => {
  const user = currentUser(c)
  const attempt = await one<AttemptRow>(
    c.env.DB,
    'SELECT * FROM attempts WHERE id = ? AND student_id = ?',
    c.req.param('attemptId'),
    user.id,
  )
  if (!attempt) return c.redirect('/student', 303)
  if (!attempt.submitted_at) {
    const closed = await ensureAttemptClosed(c.env.DB, attempt.id)
    if (!closed.submitted) return c.redirect(`/exam/${attempt.id}`, 303)
    attempt.submitted_at = Date.now()
    attempt.score = closed.score
  }

  const exam = await findExam(c.env.DB, attempt.exam_id)
  if (!exam) return c.redirect('/student', 303)

  const stats = await one<{ answered: number; total: number; earned: number; total_points: number; best: number | null; attempts: number }>(
    c.env.DB,
    `SELECT
       (SELECT COUNT(*) FROM answers WHERE attempt_id = ? AND option_id IS NOT NULL) AS answered,
       (SELECT COUNT(*) FROM questions WHERE exam_id = ?) AS total,
       (SELECT COALESCE(SUM(q.points), 0) FROM answers a JOIN questions q ON q.id = a.question_id
          WHERE a.attempt_id = ? AND a.is_correct = 1) AS earned,
       (SELECT COALESCE(SUM(points), 0) FROM questions WHERE exam_id = ?) AS total_points,
       (SELECT MAX(score) FROM attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL) AS best,
       (SELECT COUNT(*) FROM attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL) AS attempts`,
    attempt.id,
    exam.id,
    attempt.id,
    exam.id,
    exam.id,
    user.id,
    exam.id,
    user.id,
  )

  return c.html(
    <StudentResultPage
      user={user}
      csrf={c.get('csrf')}
      exam={{
        id: exam.id,
        title: exam.title,
        subject_name: exam.subject_name ?? null,
        teacher_name: exam.teacher_name ?? '',
        show_result: exam.show_result,
      }}
      attempt={{
        id: attempt.id,
        attempt_number: attempt.attempt_number,
        score: attempt.score,
        submitted_at: attempt.submitted_at,
        submit_reason: attempt.submit_reason,
        violation_count: attempt.violation_count,
      }}
      bestScore={stats?.best ?? null}
      attemptsCount={stats?.attempts ?? 0}
      answeredCount={stats?.answered ?? 0}
      questionCount={stats?.total ?? 0}
      pointsEarned={stats?.earned ?? 0}
      pointsTotal={stats?.total_points ?? 0}
      canSeeScore={exam.show_result === 1}
    />,
  )
})

/* --------------------------------- API --------------------------------- */

student.get('/api/student/exams', async (c) => {
  const user = currentUser(c)
  const exams = await buildStudentExams(c.env.DB, user.id, user.class_id)
  return c.json({ exams })
})

student.post('/api/student/exams/:id/start', async (c) => {
  const user = currentUser(c)
  const exam = await findExam(c.env.DB, c.req.param('id'))
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  if (!(await examAccessible(c.env.DB, exam.id, user.class_id))) {
    return c.json({ error: 'Ujian ini bukan untuk kelasmu.' }, 403)
  }
  const result = await startAttempt(c.env.DB, exam, user.id, c.get('csrf'))
  if (!result.ok) return c.json({ error: result.message, code: result.code }, 400)

  const questions = orderForAttempt(await loadExamQuestions(c.env.DB, exam.id), result.attempt)
  const answers = await all<{ question_id: string; option_id: string | null; is_flagged: number }>(
    c.env.DB,
    'SELECT question_id, option_id, is_flagged FROM answers WHERE attempt_id = ?',
    result.attempt.id,
  )

  return c.json({
    attempt_id: result.attempt.id,
    attempt_number: result.attempt.attempt_number,
    deadline_at: result.attempt.deadline_at,
    resumed: !result.created,
    multi_session: result.multiSession,
    questions: questions.map((q) => ({
      id: q.id,
      body: q.body,
      image_url: q.image_url,
      image_alt: q.image_alt,
      points: q.points,
      options: q.options.map((o) => ({
        id: o.id,
        body: o.body,
        image_url: o.image_url,
        image_alt: o.image_alt,
      })),
    })),
    answers,
  })
})

student.put('/api/student/attempts/:id/answers/:questionId', async (c) => {
  const user = currentUser(c)
  const attemptId = c.req.param('id')
  const questionId = c.req.param('questionId')
  const body = await c.req.json().catch(() => ({} as any))

  const attempt = await one<AttemptRow>(
    c.env.DB,
    'SELECT * FROM attempts WHERE id = ? AND student_id = ?',
    attemptId,
    user.id,
  )
  if (!attempt) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)
  if (attempt.submitted_at) return c.json({ error: 'Ujian sudah dikumpulkan.', code: 'submitted' }, 409)
  if (Date.now() > attempt.deadline_at + DEADLINE_GRACE_MS) {
    await finalizeAttempt(c.env.DB, attempt.id, 'timeout')
    return c.json({ error: 'Waktu ujian sudah habis.', code: 'deadline' }, 409)
  }

  const question = await one<{ id: string }>(
    c.env.DB,
    'SELECT id FROM questions WHERE id = ? AND exam_id = ?',
    questionId,
    attempt.exam_id,
  )
  if (!question) return c.json({ error: 'Soal bukan bagian dari ujian ini.' }, 400)

  const optionId = typeof body.option_id === 'string' && body.option_id ? body.option_id : null
  if (optionId) {
    const option = await one<{ id: string }>(
      c.env.DB,
      'SELECT id FROM options WHERE id = ? AND question_id = ?',
      optionId,
      questionId,
    )
    if (!option) return c.json({ error: 'Opsi jawaban tidak valid.' }, 400)
  }

  const clientVersion = Number.isFinite(Number(body.client_version))
    ? Math.max(0, Math.floor(Number(body.client_version)))
    : 0
  const flagged = body.is_flagged === true || body.is_flagged === 1 ? 1 : 0

  const result = await c.env.DB.prepare(
    `INSERT INTO answers (attempt_id, question_id, option_id, is_flagged, client_version, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(attempt_id, question_id) DO UPDATE SET
       option_id = COALESCE(excluded.option_id, answers.option_id),
       is_flagged = excluded.is_flagged,
       client_version = excluded.client_version,
       updated_at = excluded.updated_at
     WHERE excluded.client_version > answers.client_version`,
  )
    .bind(attempt.id, questionId, optionId, flagged, clientVersion, Date.now())
    .run()

  // `last_seen_at` sudah diperbarui oleh heartbeat; tidak perlu menulis ulang
  // di setiap autosave (menghemat satu baris tulis per jawaban).
  return c.json({ saved: true, applied: (result.meta?.changes ?? 0) > 0, server_now: Date.now() })
})

student.post('/api/student/attempts/:id/violations', async (c) => {
  const user = currentUser(c)
  const attemptId = c.req.param('id')

  let body: any = {}
  const contentType = c.req.header('content-type') ?? ''
  if (contentType.includes('application/json')) {
    body = await c.req.json().catch(() => ({}))
  } else {
    const text = await c.req.text()
    try {
      body = JSON.parse(text)
    } catch {
      body = {}
    }
  }

  const attempt = await one<AttemptRow & { violation_action: string; max_violations: number }>(
    c.env.DB,
    `SELECT a.*, e.violation_action, e.max_violations
       FROM attempts a JOIN exams e ON e.id = a.exam_id
      WHERE a.id = ? AND a.student_id = ?`,
    attemptId,
    user.id,
  )
  if (!attempt) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)
  if (attempt.submitted_at) return c.json({ submitted: true, violation_count: attempt.violation_count })

  const allowed = ['tab_hidden', 'window_blur', 'page_close', 'fullscreen_exit', 'context_menu', 'multi_session']
  const type = allowed.includes(body.type) ? body.type : 'tab_hidden'
  const occurredAt = Number.isFinite(Number(body.occurred_at)) ? Number(body.occurred_at) : Date.now()
  const duration = Number.isFinite(Number(body.duration_ms))
    ? Math.min(86_400_000, Math.max(0, Math.floor(Number(body.duration_ms))))
    : null

  await c.env.DB.batch([
    c.env.DB.prepare(
      'INSERT INTO violations (attempt_id, type, occurred_at, duration_ms, user_agent) VALUES (?, ?, ?, ?, ?)',
    ).bind(attempt.id, type, occurredAt, duration, (c.req.header('user-agent') ?? '').slice(0, 300)),
    c.env.DB.prepare(
      'UPDATE attempts SET violation_count = violation_count + 1, last_seen_at = ? WHERE id = ?',
    ).bind(Date.now(), attempt.id),
  ])

  const activeRow = await one<{ c: number }>(
    c.env.DB,
    'SELECT COUNT(*) AS c FROM violations WHERE attempt_id = ? AND dismissed = 0',
    attempt.id,
  )
  const count = activeRow?.c ?? attempt.violation_count + 1

  let submitted = false
  if (attempt.violation_action === 'auto_submit' && count > attempt.max_violations) {
    await finalizeAttempt(c.env.DB, attempt.id, 'violation')
    submitted = true
  }

  return c.json({
    violation_count: count,
    max_violations: attempt.max_violations,
    action: attempt.violation_action,
    submitted,
    server_now: Date.now(),
  })
})

student.post('/api/student/attempts/:id/heartbeat', async (c) => {
  const user = currentUser(c)
  const attempt = await one<AttemptRow>(
    c.env.DB,
    'SELECT * FROM attempts WHERE id = ? AND student_id = ?',
    c.req.param('id'),
    user.id,
  )
  if (!attempt) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)

  const now = Date.now()
  if (!attempt.submitted_at && now > attempt.deadline_at + DEADLINE_GRACE_MS) {
    await finalizeAttempt(c.env.DB, attempt.id, 'timeout')
    return c.json({ submitted: true, server_now: now })
  }

  // Hemat kuota D1: heartbeat tiap 15 detik cukup menyentuh baris attempt
  // sekali per menit. Status "terakhir terlihat" tetap akurat.
  const lastSeen = attempt.last_seen_at ?? 0
  if (now - lastSeen >= 60_000) {
    await run(c.env.DB, 'UPDATE attempts SET last_seen_at = ? WHERE id = ?', now, attempt.id)
  }
  return c.json({
    submitted: !!attempt.submitted_at,
    server_now: now,
    remaining_ms: Math.max(0, attempt.deadline_at - now),
    violation_count: attempt.violation_count,
  })
})

student.post('/api/student/attempts/:id/submit', async (c) => {
  const user = currentUser(c)
  const attempt = await one<AttemptRow>(
    c.env.DB,
    'SELECT * FROM attempts WHERE id = ? AND student_id = ?',
    c.req.param('id'),
    user.id,
  )
  if (!attempt) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)
  if (attempt.submitted_at) {
    return c.json({ submitted: true, score: attempt.score, already: true })
  }
  const reason = Date.now() > attempt.deadline_at + DEADLINE_GRACE_MS ? 'timeout' : 'manual'
  const result = await finalizeAttempt(c.env.DB, attempt.id, reason)
  return c.json({ submitted: true, score: result.score, reason, result_url: `/exam/${attempt.id}/hasil` })
})

student.get('/api/student/attempts/:id/result', async (c) => {
  const user = currentUser(c)
  const attempt = await one<AttemptRow>(
    c.env.DB,
    'SELECT * FROM attempts WHERE id = ? AND student_id = ?',
    c.req.param('id'),
    user.id,
  )
  if (!attempt) return c.json({ error: 'Percobaan tidak ditemukan.' }, 404)
  const exam = await findExam(c.env.DB, attempt.exam_id)
  if (!exam) return c.json({ error: 'Ujian tidak ditemukan.' }, 404)
  if (exam.show_result !== 1) return c.json({ error: 'Nilai belum dibuka guru.' }, 403)
  return c.json({
    attempt_id: attempt.id,
    submitted_at: attempt.submitted_at,
    score: attempt.score,
    attempt_number: attempt.attempt_number,
    violation_count: attempt.violation_count,
  })
})

export default student
