import { all, run } from './db'
import { round2 } from './time'

export const DEADLINE_GRACE_MS = 5_000

type QuestionRow = { id: string; points: number; correct_option: string | null }
type AnswerRow = { question_id: string; option_id: string | null }

export function computeScore(
  questions: QuestionRow[],
  answers: AnswerRow[],
): { score: number; isCorrect: Map<string, boolean> } {
  const byQuestion = new Map(answers.map((a) => [a.question_id, a.option_id ?? null]))
  let total = 0
  let earned = 0
  const isCorrect = new Map<string, boolean>()

  for (const q of questions) {
    total += q.points
    const picked = byQuestion.get(q.id) ?? null
    const correct = picked !== null && q.correct_option !== null && picked === q.correct_option
    isCorrect.set(q.id, correct)
    if (correct) earned += q.points
  }

  const score = total > 0 ? round2((earned / total) * 100) : 0
  return { score, isCorrect }
}

/**
 * Menutup percobaan: hitung nilai, tandai jawaban benar, simpan waktu submit.
 * Idempoten — percobaan yang sudah submit tidak dihitung ulang.
 */
export async function finalizeAttempt(
  db: D1Database,
  attemptId: string,
  reason: 'manual' | 'timeout' | 'violation' | 'teacher' | 'lazy',
): Promise<{ submitted: boolean; score: number | null; justClosed: boolean }> {
  const attempt = await db
    .prepare('SELECT id, submitted_at, score FROM attempts WHERE id = ?')
    .bind(attemptId)
    .first<{ id: string; submitted_at: number | null; score: number | null }>()

  if (!attempt) return { submitted: false, score: null, justClosed: false }
  if (attempt.submitted_at) {
    return { submitted: true, score: attempt.score, justClosed: false }
  }

  const questions = await all<QuestionRow>(
    db,
    `SELECT q.id, q.points,
            (SELECT o.id FROM options o WHERE o.question_id = q.id AND o.is_correct = 1 LIMIT 1) AS correct_option
       FROM questions q
      WHERE q.exam_id = (SELECT exam_id FROM attempts WHERE id = ?)`,
    attemptId,
  )
  const answers = await all<AnswerRow>(
    db,
    `SELECT question_id, option_id FROM answers WHERE attempt_id = ?`,
    attemptId,
  )

  const { score, isCorrect } = computeScore(questions, answers)
  const nowMs = Date.now()
  const submitReason = reason === 'lazy' ? 'timeout' : reason

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE attempts SET submitted_at = ?, score = ?, submit_reason = ?, last_seen_at = ?
          WHERE id = ? AND submitted_at IS NULL`,
      )
      .bind(nowMs, score, submitReason, nowMs, attemptId),
  ]
  for (const [questionId, correct] of isCorrect) {
    statements.push(
      db
        .prepare(`UPDATE answers SET is_correct = ? WHERE attempt_id = ? AND question_id = ?`)
        .bind(correct ? 1 : 0, attemptId, questionId),
    )
  }
  await db.batch(statements)
  return { submitted: true, score, justClosed: true }
}

/** Penutupan lazy: percobaan yang melewati deadline dianggap selesai saat diakses. */
export async function ensureAttemptClosed(
  db: D1Database,
  attemptId: string,
): Promise<{ submitted: boolean; score: number | null }> {
  const attempt = await db
    .prepare('SELECT id, submitted_at, deadline_at, score FROM attempts WHERE id = ?')
    .bind(attemptId)
    .first<{ id: string; submitted_at: number | null; deadline_at: number; score: number | null }>()
  if (!attempt) return { submitted: false, score: null }
  if (attempt.submitted_at) return { submitted: true, score: attempt.score }
  if (Date.now() > attempt.deadline_at + DEADLINE_GRACE_MS) {
    const res = await finalizeAttempt(db, attemptId, 'timeout')
    return { submitted: true, score: res.score }
  }
  return { submitted: false, score: null }
}

export async function officialScore(
  db: D1Database,
  examId: string,
  studentId: string,
): Promise<number | null> {
  const row = await db
    .prepare(
      `SELECT MAX(score) AS best FROM attempts
        WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL`,
    )
    .bind(examId, studentId)
    .first<{ best: number | null }>()
  return row?.best ?? null
}

export async function markHeartbeat(db: D1Database, attemptId: string): Promise<void> {
  await run(db, 'UPDATE attempts SET last_seen_at = ? WHERE id = ?', Date.now(), attemptId)
}
