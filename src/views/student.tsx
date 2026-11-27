import type { CurrentUser, Flash } from '../types'
import { Layout, PageHead, Empty, State } from './layout'
import { fmtDateTime, fmtDuration } from '../lib/time'

export type StudentExamItem = {
  id: string
  title: string
  subject_name: string | null
  teacher_name: string
  starts_at: number
  ends_at: number
  duration_minutes: number
  show_result: number
  question_count: number
  attempts_done: number
  best_score: number | null
  active_attempt_id: string | null
  last_attempt_id: string | null
  has_grant: number
  can_start: boolean
  state: 'live' | 'soon' | 'done' | 'closed'
  blocked_reason: string | null
}

export function StudentDashboard(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  exams: StudentExamItem[]
}) {
  const live = props.exams.filter((e) => e.state === 'live')
  const soon = props.exams.filter((e) => e.state === 'soon')
  const done = props.exams.filter((e) => e.state === 'done' || e.state === 'closed')

  return (
    <Layout title="Ujian saya" user={props.user} csrf={props.csrf} flash={props.flash} active="/student">
      <PageHead
        title={`Selamat datang, ${firstName(props.user.full_name)}`}
        lead={
          props.user.class_name
            ? `Ujian yang ditugaskan untuk kelas ${props.user.class_name}.`
            : 'Akunmu belum punya kelas. Hubungi admin sekolah.'
        }
        meta={
          <>
            <span>{live.length} ujian bisa dikerjakan</span>
            <span>{soon.length} akan datang</span>
            <span>{done.length} sudah berakhir</span>
          </>
        }
      />

      <section class="section section-first">
        <div class="section-head">
          <h2 class="section-title">Bisa dikerjakan sekarang</h2>
          <span class="faint">Waktu dihitung oleh server</span>
        </div>
        {live.length ? (
          <div class="slip-list">
            {live.map((exam) => (
              <ExamSlip exam={exam} csrf={props.csrf} />
            ))}
          </div>
        ) : (
          <Empty title="Tidak ada ujian yang sedang berjalan">
            <p>Ujian akan muncul di sini saat guru membuka jendela waktunya.</p>
          </Empty>
        )}
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">Akan datang</h2>
        </div>
        {soon.length ? (
          <div class="slip-list">
            {soon.map((exam) => (
              <ExamSlip exam={exam} csrf={props.csrf} />
            ))}
          </div>
        ) : (
          <p class="faint">Belum ada ujian terjadwal.</p>
        )}
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">Riwayat</h2>
        </div>
        {done.length ? (
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Ujian</th>
                  <th>Jendela waktu</th>
                  <th class="num">Percobaan</th>
                  <th class="num">Nilai terbaik</th>
                  <th class="actions">Hasil</th>
                </tr>
              </thead>
              <tbody>
                {done.map((exam) => (
                  <tr>
                    <td>
                      <span class="table-title">{exam.title}</span>
                      <span class="cell-sub">
                        {exam.subject_name ?? 'Tanpa mapel'} · {exam.teacher_name}
                      </span>
                    </td>
                    <td class="faint">{fmtDateTime(exam.ends_at)}</td>
                    <td class="num">{exam.attempts_done}</td>
                    <td class="num">
                      {exam.show_result === 1 && exam.best_score !== null ? exam.best_score : '—'}
                    </td>
                    <td class="actions">
                      {exam.show_result === 1 && exam.last_attempt_id ? (
                        <a class="btn btn-ghost btn-sm" href={`/exam/${exam.last_attempt_id}/hasil`}>
                          Lihat hasil
                        </a>
                      ) : (
                        <span class="faint">Belum dibuka</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p class="faint">Belum ada ujian yang selesai.</p>
        )}
      </section>
    </Layout>
  )
}

function ExamSlip(props: { exam: StudentExamItem; csrf: string }) {
  const { exam, csrf } = props
  const cls =
    exam.state === 'live'
      ? 'slip is-live'
      : exam.state === 'soon'
        ? 'slip is-soon'
        : 'slip is-done'

  return (
    <article class={cls}>
      <div class="slip-bar" aria-hidden="true"></div>
      <div class="slip-body">
        <h3 class="slip-title">{exam.title}</h3>
        <div class="faint">
          {exam.subject_name ?? 'Tanpa mapel'} · {exam.teacher_name}
        </div>
        <div class="slip-meta">
          <span>{exam.question_count} soal</span>
          <span>{fmtDuration(exam.duration_minutes * 60_000)}</span>
          <span>
            {exam.state === 'live'
              ? `Ditutup ${fmtDateTime(exam.ends_at)}`
              : `Dibuka ${fmtDateTime(exam.starts_at)}`}
          </span>
          {exam.active_attempt_id ? (
            <State tone="live" label="Sedang dikerjakan" />
          ) : exam.attempts_done > 0 ? (
            <State tone="done" label={`${exam.attempts_done} percobaan selesai`} />
          ) : (
            <State tone="draft" label="Belum dimulai" />
          )}
          {exam.has_grant ? <State tone="late" label="Izin mengulang tersedia" /> : null}
        </div>
      </div>
      <div class="slip-foot">
        {exam.state === 'live' && exam.can_start ? (
          <form method="post" action={`/student/exams/${exam.id}/start`}>
            <input type="hidden" name="csrf" value={csrf} />
            <button class="btn" type="submit">
              {exam.active_attempt_id ? 'Lanjutkan ujian' : exam.attempts_done > 0 ? 'Mulai percobaan baru' : 'Mulai ujian'}
            </button>
          </form>
        ) : exam.state === 'soon' ? (
          <span class="faint nowrap">{fmtDateTime(exam.starts_at)}</span>
        ) : (
          <span class="faint">{exam.blocked_reason ?? 'Tidak tersedia'}</span>
        )}
      </div>
    </article>
  )
}

export function StudentResultPage(props: {
  user: CurrentUser
  csrf: string
  exam: {
    id: string
    title: string
    subject_name: string | null
    teacher_name: string
    show_result: number
  }
  attempt: {
    id: string
    attempt_number: number
    score: number | null
    submitted_at: number | null
    submit_reason: string | null
    violation_count: number
  }
  bestScore: number | null
  attemptsCount: number
  answeredCount: number
  questionCount: number
  pointsEarned: number | null
  pointsTotal: number | null
  canSeeScore: boolean
}) {
  const { attempt, exam } = props
  return (
    <Layout title="Hasil ujian" user={props.user} csrf={props.csrf} active="/student">
      <PageHead
        title={exam.title}
        lead={`${exam.subject_name ?? 'Tanpa mapel'} · ${exam.teacher_name}`}
        meta={
          <>
            <span>Percobaan ke-{attempt.attempt_number}</span>
            {attempt.submitted_at ? <span>Dikumpulkan {fmtDateTime(attempt.submitted_at)}</span> : null}
          </>
        }
        actions={
          <a class="btn btn-ghost" href="/student">
            Kembali ke daftar
          </a>
        }
      />

      {!props.canSeeScore ? (
        <div class="notice notice-info">
          Nilai untuk ujian ini belum dibuka guru. Kamu bisa menutup halaman ini.
        </div>
      ) : null}

      <div class="score-hero">
        <div class="score-value">
          {props.canSeeScore && attempt.score !== null ? (
            <>
              {formatScore(attempt.score)}
              <small>/100</small>
            </>
          ) : (
            <span class="faint">—</span>
          )}
        </div>
        <div class="score-copy">
          <div class="score-label">{props.canSeeScore ? 'Nilai percobaan ini' : 'Nilai disembunyikan'}</div>
          <div class="score-title">
            {props.canSeeScore && props.bestScore !== null
              ? `Nilai terbaikmu ${formatScore(props.bestScore)} dari ${props.attemptsCount} percobaan`
              : `Sudah mengumpulkan ${props.attemptsCount} percobaan`}
          </div>
          <p class="faint">
            {props.answeredCount} dari {props.questionCount} soal dijawab
            {props.pointsEarned !== null && props.pointsTotal !== null
              ? ` · ${props.pointsEarned} dari ${props.pointsTotal} bobot benar`
              : ''}
            .
          </p>
        </div>
      </div>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">Catatan pengerjaan</h2>
        </div>
        <div class="table-wrap">
          <table class="table">
            <tbody>
              <tr>
                <th>Alasan pengumpulan</th>
                <td>{reasonLabel(attempt.submit_reason)}</td>
              </tr>
              <tr>
                <th>Indikasi pelanggaran</th>
                <td>{attempt.violation_count} kejadian tercatat</td>
              </tr>
              <tr>
                <th>Nilai resmi</th>
                <td>
                  {props.canSeeScore && props.bestScore !== null
                    ? `${formatScore(props.bestScore)} (tertinggi dari semua percobaan)`
                    : 'Belum tersedia'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="faint" style="margin-top:14px">
          Detail jawaban benar tidak ditampilkan. Hubungi guru bila perlu pembahasan.
        </p>
      </section>
    </Layout>
  )
}

export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

export function reasonLabel(reason: string | null): string {
  switch (reason) {
    case 'manual':
      return 'Dikumpulkan sendiri oleh siswa'
    case 'timeout':
      return 'Waktu ujian habis'
    case 'violation':
      return 'Dihentikan otomatis karena pelanggaran'
    case 'teacher':
      return 'Ditutup oleh guru'
    default:
      return '—'
  }
}

export function firstName(fullName: string): string {
  return fullName.split(' ')[0] ?? fullName
}
