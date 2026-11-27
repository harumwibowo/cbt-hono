import { audit, one, run } from './db'
import { newId } from './time'

export async function grantRetake(
  db: D1Database,
  examId: string,
  studentId: string,
  grantedBy: string,
): Promise<{ ok: boolean; message: string }> {
  const exam = await one<{ id: string; title: string }>(db, 'SELECT id, title FROM exams WHERE id = ?', examId)
  if (!exam) return { ok: false, message: 'Ujian tidak ditemukan.' }

  const student = await one<{ id: string; role: string; full_name: string; class_id: string | null }>(
    db,
    'SELECT id, role, full_name, class_id FROM users WHERE id = ?',
    studentId,
  )
  if (!student || student.role !== 'student') {
    return { ok: false, message: 'Siswa tidak ditemukan.' }
  }

  const assigned = student.class_id
    ? await one<{ c: number }>(
        db,
        'SELECT COUNT(*) AS c FROM exam_classes WHERE exam_id = ? AND class_id = ?',
        examId,
        student.class_id,
      )
    : null
  if (!assigned || (assigned.c ?? 0) === 0) {
    return { ok: false, message: 'Siswa ini tidak terdaftar di kelas ujian tersebut.' }
  }

  const pending = await one<{ c: number }>(
    db,
    'SELECT COUNT(*) AS c FROM retake_grants WHERE exam_id = ? AND student_id = ? AND used_attempt_id IS NULL',
    examId,
    studentId,
  )
  if ((pending?.c ?? 0) > 0) {
    return { ok: false, message: 'Izin mengulang untuk siswa ini masih aktif dan belum dipakai.' }
  }

  const id = newId('rg')
  await run(
    db,
    `INSERT INTO retake_grants (id, exam_id, student_id, granted_by, granted_at) VALUES (?, ?, ?, ?, ?)`,
    id,
    examId,
    studentId,
    grantedBy,
    Date.now(),
  )
  await audit(db, grantedBy, 'retake_grant', `exam:${examId}`, `student:${studentId} (${student.full_name})`)
  return { ok: true, message: `Izin mengulang diberikan kepada ${student.full_name}.` }
}

export async function dismissViolation(
  db: D1Database,
  violationId: number,
  actorId: string,
  dismissed: boolean,
): Promise<{ ok: boolean; message: string }> {
  const violation = await one<{ id: number; attempt_id: string }>(
    db,
    'SELECT id, attempt_id FROM violations WHERE id = ?',
    violationId,
  )
  if (!violation) return { ok: false, message: 'Pelanggaran tidak ditemukan.' }
  await run(db, 'UPDATE violations SET dismissed = ? WHERE id = ?', dismissed ? 1 : 0, violationId)
  await audit(
    db,
    actorId,
    dismissed ? 'violation_dismiss' : 'violation_restore',
    `attempt:${violation.attempt_id}`,
    `violation:${violationId}`,
  )
  return { ok: true, message: dismissed ? 'Pelanggaran diabaikan.' : 'Pelanggaran dipulihkan.' }
}

/** Siswa yang terdaftar pada kelas-kelas ujian. */
export async function participantCount(db: D1Database, examId: string): Promise<number> {
  const row = await one<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM users u
       JOIN exam_classes ec ON ec.class_id = u.class_id
      WHERE ec.exam_id = ? AND u.role = 'student' AND u.is_active = 1`,
    examId,
  )
  return row?.c ?? 0
}

export async function violationsTotal(db: D1Database, examId: string): Promise<number> {
  const row = await one<{ c: number }>(
    db,
    `SELECT COUNT(*) AS c FROM violations v
       JOIN attempts a ON a.id = v.attempt_id
      WHERE a.exam_id = ? AND v.dismissed = 0`,
    examId,
  )
  return row?.c ?? 0
}
