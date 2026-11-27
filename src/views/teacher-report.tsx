import type { CurrentUser, Flash } from '../types'
import { Layout, PageHead, Empty, State } from './layout'
import type { ExamRow } from '../lib/exams'
import { fmtDateTime, fmtDuration, relativeTime } from '../lib/time'
import { formatScore, reasonLabel } from './student'

export type MonitorRow = {
  student_id: string
  full_name: string
  username: string
  class_name: string | null
  attempt_id: string | null
  attempt_number: number | null
  status: 'idle' | 'working' | 'done'
  answered: number
  question_count: number
  violations: number
  last_seen_at: number | null
  score: number | null
}

function statusOf(row: MonitorRow): { tone: string; label: string } {
  if (row.status === 'done') return { tone: 'done', label: 'Selesai' }
  if (row.status === 'working') return { tone: 'live', label: 'Mengerjakan' }
  return { tone: 'draft', label: 'Belum mulai' }
}

export function MonitorPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  exam: ExamRow
  rows: MonitorRow[]
  questionCount: number
  filters: { q?: string; classId?: string }
  classes: { id: string; name: string }[]
}) {
  const hasFilter = Boolean(props.filters.q || props.filters.classId)
  return (
    <Layout title={`Monitor · ${props.exam.title}`} user={props.user} csrf={props.csrf} flash={props.flash} active="/teacher" wide>
      <PageHead
        title="Monitor ujian"
        lead={props.exam.title}
        meta={
          <>
            <State tone={props.exam.status === 'published' ? 'published' : 'closed'} label={props.exam.status === 'published' ? 'Dibuka' : 'Ditutup'} />
            <span>
              {fmtDateTime(props.exam.starts_at)} – {fmtDateTime(props.exam.ends_at)}
            </span>
            <span>{props.rows.length} peserta</span>
            <span>{props.questionCount} soal</span>
          </>
        }
        actions={
          <>
            <a class="btn btn-ghost" href={`/teacher/exams/${props.exam.id}/results`}>
              Lihat hasil
            </a>
            <a class="btn btn-ghost" href={`/teacher/exams/${props.exam.id}`}>
              Editor
            </a>
          </>
        }
      />

      <form method="get" action={`/teacher/exams/${props.exam.id}/monitor`} class="filter-bar">
        <input
          class="input input-sm"
          type="search"
          name="q"
          value={props.filters.q ?? ''}
          placeholder="Cari nama atau username"
          aria-label="Cari peserta"
        />
        <select class="select input-sm" name="class" aria-label="Saring kelas">
          <option value="">Semua kelas</option>
          {props.classes.map((kelas) => (
            <option value={kelas.id} selected={kelas.id === props.filters.classId}>
              {kelas.name}
            </option>
          ))}
        </select>
        <button class="btn btn-ghost btn-sm" type="submit">
          Saring
        </button>
        {hasFilter ? (
          <a class="faint" href={`/teacher/exams/${props.exam.id}/monitor`}>
            Reset
          </a>
        ) : null}
      </form>

      <div class="row-between" style="margin-bottom:14px">
        <p class="faint">
          Diperbarui otomatis setiap 60 detik. Waktu mengacu pada jam server.
          {hasFilter ? ` Menampilkan ${props.rows.length} peserta sesuai saringan.` : ''}
        </p>
        <button class="btn btn-ghost btn-sm" type="button" id="monitor-refresh">
          Segarkan sekarang
        </button>
      </div>

      <div class="table-wrap">
        <table class="table" id="monitor-table" data-exam={props.exam.id}>
          <thead>
            <tr>
              <th>Siswa</th>
              <th>Status</th>
              <th class="num">Terjawab</th>
              <th class="num">Pelanggaran</th>
              <th>Terakhir aktif</th>
              <th class="actions">Aksi</th>
            </tr>
          </thead>
          <tbody id="monitor-body">
            {props.rows.map((row) => (
              <MonitorTableRow row={row} />
            ))}
          </tbody>
        </table>
      </div>
      {props.rows.length === 0 ? <Empty title="Belum ada peserta di kelas ujian ini" /> : null}

      <script src="/assets/monitor.js" defer></script>
    </Layout>
  )
}

export function MonitorTableRow(props: { row: MonitorRow }) {
  const row = props.row
  const state = statusOf(row)
  return (
    <tr data-student={row.student_id}>
      <td>
        <span class="table-title">{row.full_name}</span>
        <span class="cell-sub">
          {row.username}
          {row.class_name ? ` · ${row.class_name}` : ''}
        </span>
      </td>
      <td>
        <State tone={state.tone} label={state.label} />
        {row.attempt_number ? <span class="cell-sub">percobaan ke-{row.attempt_number}</span> : null}
      </td>
      <td class="num">
        {row.answered}/{row.question_count}
      </td>
      <td class="num">{row.violations > 0 ? <strong>{row.violations}</strong> : 0}</td>
      <td class="faint">{row.status === 'idle' ? '—' : relativeTime(row.last_seen_at)}</td>
      <td class="actions">
        {row.attempt_id ? (
          <a class="btn btn-ghost btn-sm" href={`/teacher/attempts/${row.attempt_id}`}>
            Detail
          </a>
        ) : (
          <span class="faint">—</span>
        )}
      </td>
    </tr>
  )
}

export type ResultRow = {
  student_id: string
  full_name: string
  username: string
  class_name: string | null
  best_score: number | null
  attempts: number
  last_attempt_id: string | null
  violations: number
  submitted_at: number | null
  has_grant: number
}

export function ResultsPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  exam: ExamRow
  rows: ResultRow[]
  stats: { participants: number; submitted: number; average: number | null; highest: number | null; lowest: number | null }
  filters: { q?: string; classId?: string }
  classes: { id: string; name: string }[]
}) {
  const hasFilter = Boolean(props.filters.q || props.filters.classId)
  const exportParams = ['format=xlsx']
  if (props.filters.q) exportParams.push(`q=${encodeURIComponent(props.filters.q)}`)
  if (props.filters.classId) exportParams.push(`class=${encodeURIComponent(props.filters.classId)}`)
  const exportUrl = `/teacher/exams/${props.exam.id}/results?${exportParams.join('&')}`
  return (
    <Layout title={`Hasil · ${props.exam.title}`} user={props.user} csrf={props.csrf} flash={props.flash} active="/teacher" wide>
      <PageHead
        title="Hasil ujian"
        lead={props.exam.title}
        meta={
          <>
            <span>{props.exam.subject_name ?? 'Tanpa mapel'}</span>
            <span>{props.stats.submitted} dari {props.stats.participants} siswa mengumpulkan</span>
            <span>Nilai resmi = nilai tertinggi tiap siswa</span>
          </>
        }
        actions={
          <>
            <a class="btn btn-ghost" href={exportUrl}>
              Ekspor Excel
            </a>
            <a class="btn btn-ghost" href={`/teacher/exams/${props.exam.id}/monitor`}>
              Monitor
            </a>
            <a class="btn btn-ghost" href={`/teacher/exams/${props.exam.id}`}>
              Editor
            </a>
          </>
        }
      />

      <form method="get" action={`/teacher/exams/${props.exam.id}/results`} class="filter-bar">
        <input
          class="input input-sm"
          type="search"
          name="q"
          value={props.filters.q ?? ''}
          placeholder="Cari nama atau username"
          aria-label="Cari siswa"
        />
        <select class="select input-sm" name="class" aria-label="Saring kelas">
          <option value="">Semua kelas</option>
          {props.classes.map((kelas) => (
            <option value={kelas.id} selected={kelas.id === props.filters.classId}>
              {kelas.name}
            </option>
          ))}
        </select>
        <button class="btn btn-ghost btn-sm" type="submit">
          Saring
        </button>
        {hasFilter ? (
          <a class="faint" href={`/teacher/exams/${props.exam.id}/results`}>
            Reset
          </a>
        ) : null}
      </form>

      <div class="stat-row">
        <div class="stat">
          <div class="stat-value">{props.stats.submitted}</div>
          <div class="stat-label">Siswa mengumpulkan</div>
        </div>
        <div class="stat">
          <div class="stat-value">{props.stats.average === null ? '—' : formatScore(props.stats.average)}</div>
          <div class="stat-label">Rata-rata nilai</div>
        </div>
        <div class="stat">
          <div class="stat-value">{props.stats.highest === null ? '—' : formatScore(props.stats.highest)}</div>
          <div class="stat-label">Nilai tertinggi</div>
        </div>
        <div class="stat">
          <div class="stat-value">{props.stats.lowest === null ? '—' : formatScore(props.stats.lowest)}</div>
          <div class="stat-label">Nilai terendah</div>
        </div>
      </div>

      {props.rows.length ? (
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Siswa</th>
                <th class="num">Nilai resmi</th>
                <th class="num">Percobaan</th>
                <th class="num">Pelanggaran</th>
                <th>Dikumpulkan</th>
                <th class="actions">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {props.rows.map((row) => (
                <tr>
                  <td>
                    <span class="table-title">{row.full_name}</span>
                    <span class="cell-sub">
                      {row.username}
                      {row.class_name ? ` · ${row.class_name}` : ''}
                    </span>
                  </td>
                  <td class="num">
                    {row.best_score === null ? <span class="faint">—</span> : formatScore(row.best_score)}
                  </td>
                  <td class="num">{row.attempts}</td>
                  <td class="num">{row.violations}</td>
                  <td class="faint">{fmtDateTime(row.submitted_at)}</td>
                  <td class="actions">
                    {row.last_attempt_id ? (
                      <a class="btn btn-ghost btn-sm" href={`/teacher/attempts/${row.last_attempt_id}`}>
                        Detail
                      </a>
                    ) : null}{' '}
                    {row.has_grant ? (
                      <span class="faint">Izin aktif</span>
                    ) : (
                      <form method="post" action={`/teacher/exams/${props.exam.id}/retakes`} class="inline-form">
                        <input type="hidden" name="csrf" value={props.csrf} />
                        <input type="hidden" name="student_id" value={row.student_id} />
                        <button class="link-btn" type="submit" style="color:var(--board-2)">
                          Izinkan ulang
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="Belum ada peserta" />
      )}
    </Layout>
  )
}

export type AttemptDetailAnswer = {
  position: number
  body: string
  points: number
  chosen: string | null
  correct: string | null
  is_correct: number | null
  is_flagged: number
}

export function AttemptDetailPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  exam: ExamRow
  attempt: {
    id: string
    attempt_number: number
    started_at: number
    deadline_at: number
    submitted_at: number | null
    submit_reason: string | null
    score: number | null
    violation_count: number
    student_id: string
  }
  student: { full_name: string; username: string; class_name: string | null }
  answers: AttemptDetailAnswer[]
  violations: { id: number; type: string; occurred_at: number; duration_ms: number | null; dismissed: number }[]
  grants: { id: string; granted_at: number; used_attempt_id: string | null; granted_by_name: string }[]
  history: { id: string; attempt_number: number; score: number | null; submitted_at: number | null }[]
  totalPoints: number
  earnedPoints: number
}) {
  const activeViolations = props.violations.filter((v) => v.dismissed === 0).length
  return (
    <Layout title={`Detail percobaan · ${props.student.full_name}`} user={props.user} csrf={props.csrf} flash={props.flash} active="/teacher" wide>
      <PageHead
        title={props.student.full_name}
        lead={`${props.exam.title} · percobaan ke-${props.attempt.attempt_number}`}
        meta={
          <>
            <span>{props.student.username}</span>
            {props.student.class_name ? <span>{props.student.class_name}</span> : null}
            <span>Mulai {fmtDateTime(props.attempt.started_at)}</span>
            <span>{props.attempt.submitted_at ? `Dikumpulkan ${fmtDateTime(props.attempt.submitted_at)}` : 'Masih berjalan'}</span>
            <span>{reasonLabel(props.attempt.submit_reason)}</span>
          </>
        }
        actions={
          <>
            <a class="btn btn-ghost" href={`/teacher/exams/${props.exam.id}/results`}>
              Kembali ke hasil
            </a>
            <form method="post" action={`/teacher/exams/${props.exam.id}/retakes`} class="inline-form">
              <input type="hidden" name="csrf" value={props.csrf} />
              <input type="hidden" name="student_id" value={props.attempt.student_id} />
              <button class="btn" type="submit">
                Izinkan mengulang
              </button>
            </form>
          </>
        }
      />

      <div class="stat-row">
        <div class="stat">
          <div class="stat-value">{props.attempt.score === null ? '—' : formatScore(props.attempt.score)}</div>
          <div class="stat-label">Nilai percobaan</div>
        </div>
        <div class="stat">
          <div class="stat-value">
            {props.earnedPoints}/{props.totalPoints}
          </div>
          <div class="stat-label">Bobot benar</div>
        </div>
        <div class={activeViolations > 0 ? 'stat stat-alert' : 'stat'}>
          <div class="stat-value">{props.violations.length}</div>
          <div class="stat-label">{activeViolations} pelanggaran aktif</div>
        </div>
        <div class="stat">
          <div class="stat-value">{props.grants.length}</div>
          <div class="stat-label">Izin mengulang</div>
        </div>
      </div>

      <div class="split">
        <section>
          <div class="section-head">
            <h2 class="section-title">Jawaban</h2>
            <span class="faint">Kunci jawaban terlihat hanya untuk guru</span>
          </div>
          <div>
            {props.answers.map((answer) => (
              <div class="detail-answer">
                <span class="num">{answer.position}</span>
                <span>
                  {answer.body}
                  <span class="cell-sub">
                    Dijawab: {answer.chosen ?? 'kosong'}
                    {answer.is_flagged === 1 ? ' · ditandai ragu-ragu' : ''}
                  </span>
                </span>
                <span>
                  {answer.chosen === null ? (
                    <span class="verdict faint">Tidak dijawab</span>
                  ) : answer.is_correct === 1 ? (
                    <span class="verdict verdict-ok">Benar · {answer.points} bobot</span>
                  ) : (
                    <span class="verdict verdict-no">Salah · kunci: {answer.correct}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </section>

        <aside class="split-aside">
          <section class="panel">
            <div class="panel-head">
              <h2 class="panel-title">Log pelanggaran</h2>
              <span class="panel-note">{props.violations.length} kejadian</span>
            </div>
            {props.violations.length ? (
              <div>
                {props.violations.map((v) => (
                  <div class="violation-row">
                    <span class="type-tag">{violationLabel(v.type)}</span>
                    <span>
                      {fmtDateTime(v.occurred_at)}
                      <span class="cell-sub">
                        {v.duration_ms ? `di luar ${fmtDuration(v.duration_ms)}` : 'tanpa durasi'}
                        {v.dismissed === 1 ? ' · diabaikan' : ''}
                      </span>
                    </span>
                    {v.dismissed === 1 ? (
                      <span class="faint">—</span>
                    ) : (
                      <form method="post" action={`/teacher/violations/${v.id}/dismiss`} class="inline-form">
                        <input type="hidden" name="csrf" value={props.csrf} />
                        <button class="link-btn" type="submit" style="color:var(--board-2)">
                          Abaikan
                        </button>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p class="faint">Tidak ada pelanggaran tercatat.</p>
            )}
          </section>

          <section class="panel panel-flat">
            <div class="panel-head">
              <h2 class="panel-title">Riwayat percobaan</h2>
            </div>
            {props.history.length ? (
              <div class="stack-sm">
                {props.history.map((item) => (
                  <div class="row-between">
                    <a href={`/teacher/attempts/${item.id}`}>Percobaan {item.attempt_number}</a>
                    <span>
                      {item.score === null ? 'belum selesai' : formatScore(item.score)}
                      <span class="cell-sub">{item.submitted_at ? fmtDateTime(item.submitted_at) : '—'}</span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p class="faint">Belum ada percobaan.</p>
            )}
            {props.user.role === 'admin' ? (
              <form
                method="post"
                action={`/admin/attempts/${props.attempt.id}/delete`}
                style="margin-top:16px"
              >
                <input type="hidden" name="csrf" value={props.csrf} />
                <button class="btn btn-danger btn-sm" type="submit">
                  Hapus percobaan ini
                </button>
              </form>
            ) : null}
          </section>

          <section class="panel panel-flat">
            <div class="panel-head">
              <h2 class="panel-title">Riwayat izin</h2>
            </div>
            {props.grants.length ? (
              <div class="stack-sm">
                {props.grants.map((g) => (
                  <div class="row-between">
                    <span class="faint">{fmtDateTime(g.granted_at)}</span>
                    <span>{g.used_attempt_id ? 'sudah dipakai' : 'belum dipakai'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p class="faint">Belum ada izin mengulang.</p>
            )}
          </section>
        </aside>
      </div>
    </Layout>
  )
}

export function violationLabel(type: string): string {
  switch (type) {
    case 'tab_hidden':
      return 'pindah tab'
    case 'window_blur':
      return 'jendela lain'
    case 'page_close':
      return 'tutup/reload'
    case 'fullscreen_exit':
      return 'keluar layar penuh'
    case 'multi_session':
      return 'sesi ganda'
    case 'context_menu':
      return 'klik kanan'
    default:
      return type
  }
}
