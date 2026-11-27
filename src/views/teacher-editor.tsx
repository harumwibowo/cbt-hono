import type { CurrentUser, Flash } from '../types'
import { Layout, PageHead, Notice, State } from './layout'
import type { ExamRow, QuestionRow } from '../lib/exams'
import { fmtDateTime, fmtDuration, toLocalInput } from '../lib/time'
import { safeImageSrc } from '../lib/image'

type OptionValues = { body: string; image_url: string; is_correct: boolean }

function OptionFields(props: { index: number; option?: OptionValues }) {
  const i = props.index
  const letter = String.fromCharCode(65 + i)
  return (
    <div class="editor-opt" data-opt-row>
      <div class="editor-opt-row">
        <span class="editor-opt-key" data-opt-letter>
          {letter}
        </span>
        <input
          class="input"
          data-opt-text
          name={`opt_${i + 1}`}
          value={props.option?.body ?? ''}
          placeholder={i < 2 ? `Teks opsi ${letter} (wajib)` : `Teks opsi ${letter} (opsional)`}
          maxlength={600}
        />
        <label class="opt-correct">
          <input
            type="radio"
            name="correct"
            data-opt-correct
            value={String(i + 1)}
            checked={props.option?.is_correct}
          />
          <span>kunci</span>
        </label>
        <button
          type="button"
          class="opt-remove"
          data-opt-remove
          aria-label={`Hapus opsi ${letter}`}
          title={`Hapus opsi ${letter}`}
        >
          ×
        </button>
      </div>
      <div class="editor-opt-row editor-opt-img">
        <span></span>
        <input
          class="input input-sm"
          data-opt-image
          name={`opt_img_${i + 1}`}
          value={props.option?.image_url ?? ''}
          placeholder="URL https atau ID Google Drive gambar opsi (opsional)"
          maxlength={2048}
        />
      </div>
    </div>
  )
}

function QuestionFields(props: { question?: QuestionRow; submitLabel: string }) {
  const q = props.question
  const optionCount = q ? Math.max(2, Math.min(10, q.options.length)) : 4
  const optionValues: OptionValues[] = Array.from({ length: optionCount }, (_, i) => {
    const option = q?.options[i]
    return {
      body: option?.body ?? '',
      image_url: option?.image_url ?? '',
      is_correct: option?.is_correct === 1,
    }
  })

  return (
    <div class="form-grid">
      <div class="field">
        <label class="label">Teks soal</label>
        <textarea class="textarea" name="body" required placeholder="Tulis pertanyaan di sini…">
          {q?.body ?? ''}
        </textarea>
      </div>
      <div class="form-grid cols-2">
        <div class="field">
          <label class="label">Gambar soal (opsional)</label>
          <input
            class="input"
            name="image_url"
            value={q?.image_url ?? ''}
            placeholder="https://… atau ID file Google Drive"
            maxlength={2048}
            data-preview-input="question"
          />
          <span class="hint">
            File Drive harus dibagikan "Siapa saja yang memiliki link". Gambar tidak diunggah ke
            aplikasi.
          </span>
        </div>
        <div class="field">
          <label class="label">Teks alternatif gambar</label>
          <input class="input" name="image_alt" value={q?.image_alt ?? ''} maxlength={200} placeholder="Contoh: segitiga siku-siku dengan sisi 3, 4, 5" />
          <span class="hint">Dibacakan pembaca layar bila gambar gagal dimuat.</span>
        </div>
      </div>
      <div class="img-preview" data-preview="question">
        {q?.image_url && safeImageSrc(q.image_url) ? (
          <img src={safeImageSrc(q.image_url)!} alt="" referrerpolicy="no-referrer" />
        ) : (
          <span class="img-preview-empty">Pratinjau gambar muncul di sini.</span>
        )}
      </div>

      <div class="field">
        <span class="label">Opsi jawaban</span>
        <span class="hint">Minimal dua opsi terisi, satu ditandai sebagai kunci.</span>
      </div>
      <div data-option-list>
        {optionValues.map((option, index) => (
          <OptionFields index={index} option={option} />
        ))}
      </div>
      <div class="row-between" style="align-items:center;gap:10px">
        <button type="button" class="btn btn-ghost btn-sm" data-add-option>
          Tambah opsi
        </button>
        <span class="hint">2–10 opsi. Tandai satu sebagai kunci jawaban.</span>
      </div>

      <div class="form-grid cols-2">
        <div class="field">
          <label class="label">Bobot nilai</label>
          <input class="input" name="points" type="number" min={0.1} max={100} step="any" value={q?.points ?? 1} />
          <span class="hint">Nilai akhir = bobot benar ÷ total bobot × 100.</span>
        </div>
        <div class="form-actions" style="align-items:flex-end">
          <button class="btn" type="submit">
            {props.submitLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ExamEditorPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  exam: ExamRow
  subjects: { id: string; name: string }[]
  classes: { id: string; name: string }[]
  examClasses: string[]
  questions: QuestionRow[]
  hasAnswers: boolean
  participantCount: number
  submittedCount: number
  violationsTotal: number
}) {
  const { exam, questions } = props
  const totalPoints = questions.reduce((sum, q) => sum + q.points, 0)
  const classNames =
    props.classes
      .filter((k) => props.examClasses.includes(k.id))
      .map((k) => k.name)
      .join(', ') || 'belum dipilih'

  const statusTone = exam.status === 'draft' ? 'draft' : exam.status === 'published' ? 'published' : 'closed'
  const statusLabel = exam.status === 'draft' ? 'Draf' : exam.status === 'published' ? 'Dibuka' : 'Ditutup'

  return (
    <Layout title={exam.title} user={props.user} csrf={props.csrf} flash={props.flash} active="/teacher" wide scripts={['/assets/editor.js']}>
      <PageHead
        title={exam.title}
        lead={exam.instructions || 'Belum ada instruksi untuk siswa.'}
        meta={
          <>
            <State tone={statusTone} label={statusLabel} />
            <span>{exam.subject_name ?? 'Tanpa mapel'}</span>
            <span>{classNames}</span>
            <span>
              {fmtDateTime(exam.starts_at)} – {fmtDateTime(exam.ends_at)}
            </span>
            <span>{exam.duration_minutes} menit</span>
            <span>{questions.length} soal · {totalPoints} bobot</span>
            <span>{props.submittedCount} siswa mengumpulkan</span>
          </>
        }
        actions={
          <>
            <a class="btn btn-ghost" href={`/teacher/exams/${exam.id}/monitor`}>
              Monitor
            </a>
            <a class="btn btn-ghost" href={`/teacher/exams/${exam.id}/results`}>
              Hasil
            </a>
            <form method="post" action={`/teacher/exams/${exam.id}/status`} class="inline-form">
              <input type="hidden" name="csrf" value={props.csrf} />
              <input type="hidden" name="status" value={exam.status === 'published' ? 'closed' : 'published'} />
              <button class="btn" type="submit">
                {exam.status === 'published' ? 'Tutup ujian' : 'Buka ujian'}
              </button>
            </form>
          </>
        }
      />

      {props.hasAnswers ? (
        <Notice tone="info">
          Ujian ini sudah memiliki jawaban siswa, jadi soal dan opsinya dikunci. Kamu masih bisa
          mengubah jadwal, pengaturan pelanggaran, dan menampilkan nilai.
        </Notice>
      ) : null}

      <div class="split">
        <div class="stack">
          <section>
            <div class="section-head">
              <h2 class="section-title">Soal</h2>
              <span class="faint">{questions.length} soal</span>
            </div>

            {questions.length ? (
              <div class="qlist">
                {questions.map((question, index) => (
                  <article class="qitem">
                    <div class="qitem-head">
                      <span class="qitem-num">Soal {index + 1}</span>
                      <div class="page-actions">
                        <span class="faint">{question.points} bobot</span>
                        {!props.hasAnswers ? (
                          <form method="post" action={`/teacher/questions/${question.id}/delete`} class="inline-form">
                            <input type="hidden" name="csrf" value={props.csrf} />
                            <button class="link-btn" type="submit" style="color:var(--pen)">
                              Hapus
                            </button>
                          </form>
                        ) : null}
                      </div>
                    </div>
                    <div class="qitem-body">
                      <p class="qitem-text">{question.body}</p>
                      {question.image_url && safeImageSrc(question.image_url) ? (
                        <div class="q-media">
                          <img src={safeImageSrc(question.image_url)!} alt={question.image_alt ?? ''} referrerpolicy="no-referrer" class="q-img" />
                        </div>
                      ) : null}
                      <div style="margin-top:14px">
                        {question.options.map((option, i) => (
                          <div class={option.is_correct === 1 ? 'opt-line is-correct' : 'opt-line'}>
                            <span class="opt-line-key">{String.fromCharCode(65 + i)}</span>
                            <span>
                              {option.body}
                              {option.image_url && safeImageSrc(option.image_url) ? (
                                <img src={safeImageSrc(option.image_url)!} alt={option.image_alt ?? ''} referrerpolicy="no-referrer" style="max-height:80px;display:block;margin-top:6px" />
                              ) : null}
                            </span>
                            <span>{option.is_correct === 1 ? <span class="opt-badge">kunci</span> : null}</span>
                          </div>
                        ))}
                      </div>

                      {!props.hasAnswers ? (
                        <details class="disclose" style="margin-top:16px">
                          <summary>Ubah soal</summary>
                          <form method="post" action={`/teacher/questions/${question.id}`} class="form-grid">
                            <input type="hidden" name="csrf" value={props.csrf} />
                            <QuestionFields question={question} submitLabel="Simpan perubahan" />
                          </form>
                        </details>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p class="faint">Belum ada soal. Tambahkan soal pertama di bawah.</p>
            )}
          </section>

          {!props.hasAnswers ? (
            <section class="panel">
              <div class="panel-head">
                <h2 class="panel-title">Tambah soal baru</h2>
                <span class="panel-note">Pilihan ganda, satu kunci</span>
              </div>
              <form method="post" action={`/teacher/exams/${exam.id}/questions`}>
                <input type="hidden" name="csrf" value={props.csrf} />
                <QuestionFields submitLabel="Tambah soal" />
              </form>
            </section>
          ) : null}

          {!props.hasAnswers ? (
            <section class="panel" id="impor-soal">
              <div class="panel-head">
                <h2 class="panel-title">Impor soal dari Excel</h2>
                <span class="panel-note">.xlsx, .xls, .csv · maksimal 60 soal sekali unggah</span>
              </div>
              <p class="hint" style="margin-bottom:14px">
                Unduh template, isi satu baris per soal, lalu unggah. Kolom: <strong>soal</strong>,{' '}
                <strong>opsi_a</strong> sampai <strong>opsi_j</strong>, <strong>kunci</strong> (A–J atau
                1–10), <strong>bobot</strong>, <strong>gambar</strong>, dan <strong>alt</strong>.
                Baris yang bermasalah dilewati dan dilaporkan.
              </p>
              <div class="form-actions" style="align-items:center;gap:10px">
                <a class="btn btn-ghost btn-sm" href="/assets/template-soal.xlsx" download="">
                  Unduh template
                </a>
                <input
                  class="input input-file"
                  type="file"
                  id="import-questions-file"
                  accept=".xlsx,.xls,.csv,text/csv"
                  aria-label="Berkas soal Excel atau CSV"
                />
                <button class="btn" type="button" id="import-questions" data-exam={exam.id}>
                  Impor soal
                </button>
              </div>
              <div class="import-progress" id="import-progress" hidden>
                <div class="import-progress-label" id="import-progress-label"></div>
                <div class="hint" id="import-progress-note"></div>
              </div>
            </section>
          ) : null}
        </div>

        <aside class="split-aside">
          <section class="panel">
            <div class="panel-head">
              <h2 class="panel-title">Pengaturan ujian</h2>
            </div>
            <form method="post" action={`/teacher/exams/${exam.id}`} class="form-grid">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="field">
                <label class="label">Judul</label>
                <input class="input" name="title" value={exam.title} required maxlength={160} />
              </div>
              <div class="field">
                <label class="label">Mata pelajaran</label>
                <select class="select" name="subject_id">
                  <option value="">Tanpa mata pelajaran</option>
                  {props.subjects.map((s) => (
                    <option value={s.id} selected={s.id === exam.subject_id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div class="form-grid cols-2">
                <div class="field">
                  <label class="label">Durasi (menit)</label>
                  <input class="input" name="duration_minutes" type="number" min={1} max={600} value={exam.duration_minutes} />
                </div>
                <div class="field">
                  <label class="label">Batas pelanggaran</label>
                  <input class="input" name="max_violations" type="number" min={0} max={99} value={exam.max_violations} />
                </div>
              </div>
              <div class="form-grid cols-2">
                <div class="field">
                  <label class="label">Dibuka</label>
                  <input class="input" name="starts_at" type="datetime-local" value={toLocalInput(exam.starts_at)} />
                </div>
                <div class="field">
                  <label class="label">Ditutup</label>
                  <input class="input" name="ends_at" type="datetime-local" value={toLocalInput(exam.ends_at)} />
                </div>
              </div>
              <div class="field">
                <label class="label">Aksi saat melewati batas</label>
                <select class="select" name="violation_action">
                  <option value="warn" selected={exam.violation_action === 'warn'}>
                    Peringatan keras
                  </option>
                  <option value="log" selected={exam.violation_action === 'log'}>
                    Hanya dicatat
                  </option>
                  <option value="auto_submit" selected={exam.violation_action === 'auto_submit'}>
                    Kumpulkan otomatis
                  </option>
                </select>
              </div>
              <div class="field">
                <label class="label">Instruksi</label>
                <textarea class="textarea" name="instructions">
                  {exam.instructions ?? ''}
                </textarea>
              </div>
              <div class="field">
                <span class="label">Kelas peserta</span>
                <div class="stack-sm">
                  {props.classes.map((k) => (
                    <label class="check">
                      <input type="checkbox" name="classes" value={k.id} checked={props.examClasses.includes(k.id)} />
                      <span>{k.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div class="stack-sm">
                <label class="check">
                  <input type="checkbox" name="shuffle_questions" value="1" checked={exam.shuffle_questions === 1} />
                  <span>Acak urutan soal</span>
                </label>
                <label class="check">
                  <input type="checkbox" name="shuffle_options" value="1" checked={exam.shuffle_options === 1} />
                  <span>Acak urutan opsi</span>
                </label>
                <label class="check">
                  <input type="checkbox" name="fullscreen_prompt" value="1" checked={exam.fullscreen_prompt === 1} />
                  <span>Tawarkan layar penuh</span>
                </label>
                <label class="check">
                  <input type="checkbox" name="show_result" value="1" checked={exam.show_result === 1} />
                  <span>Tampilkan nilai ke siswa</span>
                </label>
              </div>
              <div class="form-actions">
                <button class="btn" type="submit">
                  Simpan pengaturan
                </button>
              </div>
            </form>
          </section>

          <section class="panel panel-flat">
            <div class="panel-head">
              <h2 class="panel-title">Ringkasan</h2>
            </div>
            <div class="stack-sm">
              <div class="row-between">
                <span class="faint">Peserta terdaftar</span>
                <span>{props.participantCount}</span>
              </div>
              <div class="row-between">
                <span class="faint">Sudah mengumpulkan</span>
                <span>{props.submittedCount}</span>
              </div>
              <div class="row-between">
                <span class="faint">Pelanggaran tercatat</span>
                <span>{props.violationsTotal}</span>
              </div>
              <div class="row-between">
                <span class="faint">Total bobot</span>
                <span>{totalPoints}</span>
              </div>
            </div>
            <p class="hint" style="margin-top:14px">
              Ujian hanya terlihat siswa setelah statusnya dibuka dan jendela waktunya berjalan.
            </p>
          </section>
        </aside>
      </div>
    </Layout>
  )
}
