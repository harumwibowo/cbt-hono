import { all, one, run } from './db'
import { newId } from './time'

export type ExamRow = {
  id: string
  teacher_id: string
  subject_id: string | null
  title: string
  instructions: string | null
  duration_minutes: number
  starts_at: number
  ends_at: number
  status: 'draft' | 'published' | 'closed'
  shuffle_questions: number
  shuffle_options: number
  max_violations: number
  violation_action: 'log' | 'warn' | 'auto_submit'
  fullscreen_prompt: number
  show_result: number
  created_at: number
  subject_name?: string | null
  teacher_name?: string | null
}

export type OptionRow = {
  id: string
  question_id: string
  position: number
  body: string
  image_url: string | null
  image_alt: string | null
  is_correct?: number
}

export type QuestionRow = {
  id: string
  exam_id: string
  position: number
  body: string
  image_url: string | null
  image_alt: string | null
  points: number
  options: OptionRow[]
}

export type AttemptRow = {
  id: string
  exam_id: string
  student_id: string
  attempt_number: number
  started_at: number
  deadline_at: number
  submitted_at: number | null
  submit_reason: string | null
  question_order: string | null
  option_orders: string | null
  score: number | null
  violation_count: number
  last_seen_at: number | null
  session_id: string | null
}

export async function findExam(db: D1Database, examId: string): Promise<ExamRow | null> {
  return one<ExamRow>(
    db,
    `SELECT e.*, s.name AS subject_name, u.full_name AS teacher_name
       FROM exams e
       LEFT JOIN subjects s ON s.id = e.subject_id
       LEFT JOIN users u ON u.id = e.teacher_id
      WHERE e.id = ?`,
    examId,
  )
}

/** Soal + opsi dalam urutan posisi (dipakai editor/penilaian). */
export async function loadExamQuestions(db: D1Database, examId: string): Promise<QuestionRow[]> {
  const questions = await all<QuestionRow>(
    db,
    `SELECT id, exam_id, position, body, image_url, image_alt, points
       FROM questions WHERE exam_id = ? ORDER BY position, id`,
    examId,
  )
  if (!questions.length) return []
  const options = await all<OptionRow>(
    db,
    `SELECT o.id, o.question_id, o.position, o.body, o.image_url, o.image_alt, o.is_correct
       FROM options o
       JOIN questions q ON q.id = o.question_id
      WHERE q.exam_id = ?
      ORDER BY o.position, o.id`,
    examId,
  )
  const byQuestion = new Map<string, OptionRow[]>()
  for (const option of options) {
    const list = byQuestion.get(option.question_id) ?? []
    list.push(option)
    byQuestion.set(option.question_id, list)
  }
  for (const q of questions) q.options = byQuestion.get(q.id) ?? []
  return questions
}

/** Urutan soal & opsi yang dipakai satu percobaan (menghormati pengacakan). */
export function orderForAttempt(
  questions: QuestionRow[],
  attempt: Pick<AttemptRow, 'question_order' | 'option_orders'>,
): QuestionRow[] {
  let order: string[] = []
  try {
    order = attempt.question_order ? (JSON.parse(attempt.question_order) as string[]) : []
  } catch {
    order = []
  }
  const byId = new Map(questions.map((q) => [q.id, q]))
  const ordered: QuestionRow[] = []
  for (const id of order) {
    const q = byId.get(id)
    if (q) {
      ordered.push(q)
      byId.delete(id)
    }
  }
  for (const q of questions) if (byId.has(q.id)) ordered.push(q)

  let optionOrders: Record<string, string[]> = {}
  try {
    optionOrders = attempt.option_orders ? JSON.parse(attempt.option_orders) : {}
  } catch {
    optionOrders = {}
  }

  return ordered.map((q) => {
    const ids = optionOrders[q.id]
    if (!ids?.length) return q
    const map = new Map(q.options.map((o) => [o.id, o]))
    const opts: OptionRow[] = []
    for (const id of ids) {
      const o = map.get(id)
      if (o) {
        opts.push(o)
        map.delete(id)
      }
    }
    for (const o of q.options) if (map.has(o.id)) opts.push(o)
    return { ...q, options: opts }
  })
}

function shuffle<T>(list: T[]): T[] {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function buildOrders(
  questions: QuestionRow[],
  shuffleQuestions: boolean,
  shuffleOptions: boolean,
): { questionOrder: string; optionOrders: string } {
  const ordered = shuffleQuestions ? shuffle(questions) : questions
  const questionOrder = ordered.map((q) => q.id)
  const optionOrders: Record<string, string[]> = {}
  for (const q of questions) {
    optionOrders[q.id] = shuffleOptions ? shuffle(q.options).map((o) => o.id) : q.options.map((o) => o.id)
  }
  return { questionOrder: JSON.stringify(questionOrder), optionOrders: JSON.stringify(optionOrders) }
}

export type StartResult =
  | { ok: true; attempt: AttemptRow; created: boolean; multiSession: boolean }
  | { ok: false; code: 'not_found' | 'not_open' | 'ended' | 'need_grant' | 'not_published'; message: string }

export async function startAttempt(
  db: D1Database,
  exam: ExamRow,
  studentId: string,
  sessionId: string,
  nowMs = Date.now(),
): Promise<StartResult> {
  if (exam.status !== 'published') {
    return { ok: false, code: 'not_published', message: 'Ujian belum dibuka.' }
  }

  const active = await one<AttemptRow>(
    db,
    `SELECT * FROM attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NULL`,
    exam.id,
    studentId,
  )

  if (active) {
    let multiSession = false
    if (active.session_id && active.session_id !== sessionId) {
      multiSession = true
      await run(
        db,
        `INSERT INTO violations (attempt_id, type, occurred_at, duration_ms, user_agent)
         VALUES (?, 'multi_session', ?, NULL, NULL)`,
        active.id,
        nowMs,
      )
      await run(
        db,
        `UPDATE attempts SET violation_count = violation_count + 1 WHERE id = ?`,
        active.id,
      )
    }
    await run(
      db,
      `UPDATE attempts SET session_id = ?, last_seen_at = ? WHERE id = ?`,
      sessionId,
      nowMs,
      active.id,
    )
    return { ok: true, attempt: { ...active, session_id: sessionId, last_seen_at: nowMs }, created: false, multiSession }
  }

  if (nowMs < exam.starts_at) {
    return { ok: false, code: 'not_open', message: 'Ujian belum dimulai.' }
  }
  if (nowMs > exam.ends_at) {
    return { ok: false, code: 'ended', message: 'Jendela waktu ujian sudah berakhir.' }
  }

  const previous = await one<{ total: number; max_no: number }>(
    db,
    `SELECT COUNT(*) AS total, COALESCE(MAX(attempt_number), 0) AS max_no
       FROM attempts WHERE exam_id = ? AND student_id = ?`,
    exam.id,
    studentId,
  )

  let grantId: string | null = null
  if ((previous?.total ?? 0) > 0) {
    const grant = await one<{ id: string }>(
      db,
      `SELECT id FROM retake_grants
        WHERE exam_id = ? AND student_id = ? AND used_attempt_id IS NULL
        ORDER BY granted_at LIMIT 1`,
      exam.id,
      studentId,
    )
    if (!grant) {
      return {
        ok: false,
        code: 'need_grant',
        message: 'Kamu sudah menyelesaikan ujian ini. Minta guru membuka izin mengulang.',
      }
    }
    grantId = grant.id
  }

  const questions = await loadExamQuestions(db, exam.id)
  const { questionOrder, optionOrders } = buildOrders(
    questions,
    exam.shuffle_questions === 1,
    exam.shuffle_options === 1,
  )

  const deadline = Math.min(nowMs + exam.duration_minutes * 60_000, exam.ends_at)
  const attempt: AttemptRow = {
    id: newId('a'),
    exam_id: exam.id,
    student_id: studentId,
    attempt_number: (previous?.max_no ?? 0) + 1,
    started_at: nowMs,
    deadline_at: deadline,
    submitted_at: null,
    submit_reason: null,
    question_order: questionOrder,
    option_orders: optionOrders,
    score: null,
    violation_count: 0,
    last_seen_at: nowMs,
    session_id: sessionId,
  }

  const statements = [
    db
      .prepare(
        `INSERT INTO attempts (id, exam_id, student_id, attempt_number, started_at, deadline_at,
            question_order, option_orders, violation_count, last_seen_at, session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(
        attempt.id,
        attempt.exam_id,
        attempt.student_id,
        attempt.attempt_number,
        attempt.started_at,
        attempt.deadline_at,
        attempt.question_order,
        attempt.option_orders,
        attempt.last_seen_at,
        attempt.session_id,
      ),
  ]
  if (grantId) {
    statements.push(
      db.prepare('UPDATE retake_grants SET used_attempt_id = ? WHERE id = ?').bind(attempt.id, grantId),
    )
  }
  await db.batch(statements)

  return { ok: true, attempt, created: true, multiSession: false }
}

export async function attemptsFor(
  db: D1Database,
  examId: string,
  studentId: string,
): Promise<AttemptRow[]> {
  return all<AttemptRow>(
    db,
    `SELECT * FROM attempts WHERE exam_id = ? AND student_id = ? ORDER BY attempt_number DESC`,
    examId,
    studentId,
  )
}
