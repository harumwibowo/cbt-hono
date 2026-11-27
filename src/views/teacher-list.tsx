import type { CurrentUser, Flash } from '../types'
import { Layout, PageHead, Empty, State } from './layout'
import { fmtDateTime, fmtDuration } from '../lib/time'

export type TeacherExamItem = {
  id: string
  title: string
  subject_name: string | null
  status: 'draft' | 'published' | 'closed'
  starts_at: number
  ends_at: number
  duration_minutes: number
  question_count: number
  participant_count: number
  submitted_attempts: number
  violation_total: number
  show_result: number
  class_names: string | null
  teacher_name: string
}

export function TeacherExamsPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  exams: TeacherExamItem[]
}) {
  const drafts = props.exams.filter((e) => e.status === 'draft')
  const active = props.exams.filter((e) => e.status !== 'draft')

  return (
    <Layout title="Ujian saya" user={props.user} csrf={props.csrf} flash={props.flash} active="/teacher">
      <PageHead
        title="Ujian saya"
        lead="Susun soal, tetapkan jendela waktu, lalu pantau pengerjaan siswa dari satu tempat."
        meta={
          <>
            <span>{props.exams.length} ujian</span>
            <span>{props.exams.reduce((n, e) => n + e.question_count, 0)} soal tersimpan</span>
          </>
        }
        actions={
          <a class="btn" href="/teacher/exams/new">
            Buat ujian baru
          </a>
        }
      />

      <section class="section section-first">
        <div class="section-head">
          <h2 class="section-title">Draf</h2>
          <span class="faint">Soal masih bisa diubah bebas</span>
        </div>
        {drafts.length ? (
          <ExamTable exams={drafts} csrf={props.csrf} />
        ) : (
          <Empty title="Belum ada draf">
            <p>Buat ujian baru, lalu tambahkan soal pilihan ganda di editor.</p>
          </Empty>
        )}
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">Dibuka dan ditutup</h2>
        </div>
        {active.length ? (
          <ExamTable exams={active} csrf={props.csrf} />
        ) : (
          <p class="faint">Belum ada ujian yang dibuka.</p>
        )}
      </section>
    </Layout>
  )
}

function ExamTable(props: { exams: TeacherExamItem[]; csrf: string }) {
  return (
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>Ujian</th>
            <th>Status</th>
            <th>Jendela waktu</th>
            <th class="num">Soal</th>
            <th class="num">Peserta</th>
            <th class="num">Pelanggaran</th>
            <th class="actions">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {props.exams.map((exam) => (
            <tr>
              <td>
                <a class="table-title" href={`/teacher/exams/${exam.id}`}>
                  {exam.title}
                </a>
                <span class="cell-sub">
                  {exam.subject_name ?? 'Tanpa mapel'} · {exam.class_names ?? 'kelas belum dipilih'}
                </span>
              </td>
              <td>
                <State
                  tone={exam.status === 'draft' ? 'draft' : exam.status === 'published' ? 'published' : 'closed'}
                  label={exam.status === 'draft' ? 'Draf' : exam.status === 'published' ? 'Dibuka' : 'Ditutup'}
                />
              </td>
              <td class="faint nowrap">
                {fmtDateTime(exam.starts_at)}
                <span class="cell-sub">{fmtDuration(exam.duration_minutes * 60_000)}</span>
              </td>
              <td class="num">{exam.question_count}</td>
              <td class="num">{exam.submitted_attempts}</td>
              <td class="num">{exam.violation_total}</td>
              <td class="actions">
                <a class="btn btn-ghost btn-sm" href={`/teacher/exams/${exam.id}`}>
                  Editor
                </a>{' '}
                <a class="btn btn-ghost btn-sm" href={`/teacher/exams/${exam.id}/monitor`}>
                  Monitor
                </a>{' '}
                <a class="btn btn-ghost btn-sm" href={`/teacher/exams/${exam.id}/results`}>
                  Hasil
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TeacherExamNewPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  subjects: { id: string; name: string }[]
  classes: { id: string; name: string }[]
  defaults: { starts_at: string; ends_at: string }
}) {
  return (
    <Layout title="Ujian baru" user={props.user} csrf={props.csrf} flash={props.flash} active="/teacher">
      <PageHead
        title="Buat ujian"
        lead="Isi pengaturan dasar. Setelah tersimpan, kamu bisa menambahkan soal pilihan ganda."
        actions={
          <a class="btn btn-ghost" href="/teacher">
            Kembali
          </a>
        }
      />

      <form method="post" action="/teacher/exams" class="stack">
        <input type="hidden" name="csrf" value={props.csrf} />
        <section class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Informasi ujian</h2>
            <span class="panel-note">Bahasa Indonesia · pilihan ganda</span>
          </div>
          <div class="form-grid cols-2">
            <div class="field span-2">
              <label class="label" for="title">
                Judul ujian
              </label>
              <input class="input" id="title" name="title" required maxlength={160} placeholder="Ulangan harian: pecahan dan desimal" />
            </div>
            <div class="field">
              <label class="label" for="subject_id">
                Mata pelajaran
              </label>
              <select class="select" id="subject_id" name="subject_id">
                <option value="">Tanpa mata pelajaran</option>
                {props.subjects.map((s) => (
                  <option value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div class="field">
              <label class="label" for="duration_minutes">
                Durasi (menit)
              </label>
              <input class="input" id="duration_minutes" name="duration_minutes" type="number" min={1} max={600} value={60} required />
            </div>
            <div class="field">
              <label class="label" for="starts_at">
                Dibuka
              </label>
              <input class="input" id="starts_at" name="starts_at" type="datetime-local" value={props.defaults.starts_at} required />
            </div>
            <div class="field">
              <label class="label" for="ends_at">
                Ditutup
              </label>
              <input class="input" id="ends_at" name="ends_at" type="datetime-local" value={props.defaults.ends_at} required />
            </div>
            <div class="field span-2">
              <label class="label" for="instructions">
                Instruksi untuk siswa
              </label>
              <textarea class="textarea" id="instructions" name="instructions" placeholder="Baca setiap soal dengan teliti. Jawaban tersimpan otomatis." />
            </div>
            <div class="field span-2">
              <span class="label">Kelas peserta</span>
              {props.classes.length ? (
                <div class="form-grid cols-3">
                  {props.classes.map((k) => (
                    <label class="check">
                      <input type="checkbox" name="classes" value={k.id} />
                      <span>{k.name}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <span class="hint hint-warn">
                  Belum ada kelas. Minta admin menambahkan kelas dan siswa terlebih dahulu.
                </span>
              )}
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Aturan pengerjaan</h2>
          </div>
          <div class="form-grid cols-2">
            <label class="check">
              <input type="checkbox" name="shuffle_questions" value="1" />
              <span>
                Acak urutan soal per siswa
                <span class="hint">Setiap siswa mendapat urutan berbeda.</span>
              </span>
            </label>
            <label class="check">
              <input type="checkbox" name="shuffle_options" value="1" />
              <span>
                Acak urutan opsi jawaban
                <span class="hint">Kunci jawaban tetap dinilai di server.</span>
              </span>
            </label>
            <label class="check">
              <input type="checkbox" name="fullscreen_prompt" value="1" checked />
              <span>
                Tawarkan mode layar penuh
                <span class="hint">Opsional bagi siswa, bukan kewajiban.</span>
              </span>
            </label>
            <label class="check">
              <input type="checkbox" name="show_result" value="1" />
              <span>
                Tampilkan nilai ke siswa setelah selesai
              </span>
            </label>
            <div class="field">
              <label class="label" for="max_violations">
                Batas maksimal pelanggaran
              </label>
              <input class="input" id="max_violations" name="max_violations" type="number" min={0} max={99} value={3} />
              <span class="hint">Hitung perpindahan tab, jendela, keluar layar penuh, dan sesi ganda.</span>
            </div>
            <div class="field">
              <label class="label" for="violation_action">
                Aksi saat melewati batas
              </label>
              <select class="select" id="violation_action" name="violation_action">
                <option value="warn">Peringatan keras (tanpa menghentikan)</option>
                <option value="log">Hanya dicatat</option>
                <option value="auto_submit">Kumpulkan otomatis</option>
              </select>
            </div>
          </div>
        </section>

        <div class="form-actions">
          <button class="btn" type="submit">
            Simpan draf ujian
          </button>
          <a class="btn btn-ghost" href="/teacher">
            Batal
          </a>
        </div>
      </form>
    </Layout>
  )
}
