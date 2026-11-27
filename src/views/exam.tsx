import { raw } from 'hono/html'
import type { CurrentUser } from '../types'
import type { AttemptRow, ExamRow, QuestionRow } from '../lib/exams'
import { safeImageSrc } from '../lib/image'
import { fmtDateTime, fmtDuration } from '../lib/time'

export type AnswerState = { option_id: string | null; is_flagged: number }

function IconPrev() {
  return (
    <svg class="btn-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M14.5 5.5 8 12l6.5 6.5" />
    </svg>
  )
}

function IconNext() {
  return (
    <svg class="btn-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9.5 5.5 16 12l-6.5 6.5" />
    </svg>
  )
}

function IconFlag() {
  return (
    <svg class="btn-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M5.5 21V4" />
      <path d="M5.5 4.5h11l-1.7 3.8 1.7 3.7h-11" />
    </svg>
  )
}

function QuestionCard(props: {
  question: QuestionRow
  index: number
  total: number
  answer: AnswerState | undefined
}) {
  const { question, index, total } = props
  const image = safeImageSrc(question.image_url)
  return (
    <article class="q-card" data-qid={question.id} data-index={index} hidden={index > 0}>
      <div class="q-head">
        <div class="q-num">
          {index + 1}
          <span>dari {total}</span>
        </div>
        <div>
          <div class="q-body">{question.body}</div>
          {image ? (
            <figure class="q-media">
              <img
                src={image}
                alt={question.image_alt ?? 'Gambar soal'}
                loading="lazy"
                referrerpolicy="no-referrer"
                class="q-img"
              />
              <figcaption class="q-media-cap">
                <button type="button" class="link-btn img-retry" style="color:inherit">
                  Gambar tidak muncul? Muat ulang
                </button>
              </figcaption>
            </figure>
          ) : null}
        </div>
      </div>

      <div class="options" role="radiogroup" aria-label={`Opsi jawaban soal ${index + 1}`}>
        {question.options.map((option, i) => {
          const optionImage = safeImageSrc(option.image_url)
          const letter = String.fromCharCode(65 + i)
          const checked = props.answer?.option_id === option.id
          return (
            <label class={checked ? 'opt is-picked' : 'opt'} data-option={option.id}>
              <input
                type="radio"
                name={`q-${question.id}`}
                value={option.id}
                checked={checked}
                data-qid={question.id}
              />
              <span class="opt-key" aria-hidden="true">
                {letter}
              </span>
              <span class="opt-text">
                {option.body}
                {optionImage ? (
                  <img
                    src={optionImage}
                    alt={option.image_alt ?? `Gambar opsi ${letter}`}
                    loading="lazy"
                    referrerpolicy="no-referrer"
                    class="opt-img"
                  />
                ) : null}
              </span>
            </label>
          )
        })}
      </div>

      <div class="q-actions">
        <button
          type="button"
          class="flag-btn"
          data-flag={question.id}
          aria-label="Tandai ragu-ragu"
          aria-pressed="false"
          title="Tandai ragu-ragu"
        >
          <IconFlag />
          <span class="btn-text">Ragu-ragu</span>
        </button>
        <div class="q-nav">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-prev
            disabled={index === 0}
            aria-label="Soal sebelumnya"
            title="Soal sebelumnya"
          >
            <IconPrev />
            <span class="btn-text">Sebelumnya</span>
          </button>
          <button
            type="button"
            class="btn btn-sm"
            data-next
            disabled={index === total - 1}
            aria-label="Soal berikutnya"
            title="Soal berikutnya"
          >
            <span class="btn-text">Berikutnya</span>
            <IconNext />
          </button>
        </div>
      </div>
    </article>
  )
}

export function ExamPage(props: {
  user: CurrentUser
  csrf: string
  exam: ExamRow
  attempt: AttemptRow
  questions: QuestionRow[]
  answers: Record<string, AnswerState>
  serverNow: number
  multiSession: boolean
}) {
  const { exam, attempt, questions, answers, serverNow } = props
  const answeredCount = Object.values(answers).filter((a) => a.option_id).length
  const unansweredCount = Math.max(0, questions.length - answeredCount)
  const canFinish = unansweredCount === 0
  const questionIds = questions.map((q) => q.id)
  const initialAnswers: Record<string, string> = {}
  const initialFlags: Record<string, number> = {}
  for (const [qid, state] of Object.entries(answers)) {
    if (state.option_id) initialAnswers[qid] = state.option_id
    if (state.is_flagged === 1) initialFlags[qid] = 1
  }

  const config = {
    attemptId: attempt.id,
    csrf: props.csrf,
    serverNow,
    deadlineAt: attempt.deadline_at,
    maxViolations: exam.max_violations,
    violationAction: exam.violation_action,
    fullscreenPrompt: exam.fullscreen_prompt === 1,
    questionIds,
    initialAnswers,
    initialFlags,
    answersUrl: `/api/student/attempts/${attempt.id}/answers/`,
    violationsUrl: `/api/student/attempts/${attempt.id}/violations`,
    heartbeatUrl: `/api/student/attempts/${attempt.id}/heartbeat`,
    submitUrl: `/api/student/attempts/${attempt.id}/submit`,
    resultUrl: `/exam/${attempt.id}/hasil`,
    durationMinutes: exam.duration_minutes,
  }

  return (
    <html lang="id">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="csrf-token" content={props.csrf} />
        <meta name="robots" content="noindex, nofollow" />
        <title>{exam.title} · LEMBAR</title>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&display=swap"
        />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/assets/styles.css" />
      </head>
      <body>
        <div class="offline-banner" id="offline-banner">
          Koneksi terputus. Jawaban ditahan di perangkat ini dan akan dikirim ulang otomatis.
        </div>

        <header class="exam-top">
          <div class="wrap wrap-wide exam-top-inner">
            <div class="exam-id">
              <span class="exam-id-title">{exam.title}</span>
              <span class="exam-id-sub">
                {exam.subject_name ?? 'Tanpa mapel'} · {fmtDuration(exam.duration_minutes * 60_000)} ·
                percobaan ke-{attempt.attempt_number}
              </span>
            </div>
            <div class="exam-top-tools">
              <span class="exam-timer-inline" id="timer-inline">
                --:--
              </span>
              <button class="btn btn-chalk btn-sm" type="button" id="fs-button">
                Layar penuh
              </button>
              <button class="btn btn-chalk btn-sm" type="button" id="finish-top" disabled={!canFinish}>
                Selesai
              </button>
            </div>
          </div>
        </header>

        <div class="wrap wrap-wide exam-layout">
          <section class="sheet">
            {props.multiSession ? (
              <div class="notice notice-error">
                Ujian ini baru saja dibuka dari sesi atau perangkat lain. Kejadian itu dicatat
                sebagai indikasi pelanggaran.
              </div>
            ) : null}
            {attempt.violation_count > 0 ? (
              <div class="notice notice-warn">
                {attempt.violation_count} indikasi pelanggaran tercatat pada percobaan ini (batas{' '}
                {exam.max_violations}).
              </div>
            ) : null}

            {questions.length ? (
              questions.map((question, index) => (
                <QuestionCard
                  question={question}
                  index={index}
                  total={questions.length}
                  answer={answers[question.id]}
                />
              ))
            ) : (
              <p class="faint">Ujian ini belum memiliki soal. Hubungi gurumu.</p>
            )}
          </section>

          <aside class="rail">
            <div class="rail-box rail-box-board">
              <div class="timer-label">Sisa waktu</div>
              <div class="timer-value" id="timer">
                --:--
              </div>
              <div class="timer-note">Ditutup {fmtDateTime(attempt.deadline_at)}</div>
            </div>

            <div class="rail-box rail-nav" id="answer-panel">
              <div class="rail-title">
                <span>Nomor soal</span>
                <span class="rail-title-right">
                  <span id="answered-count">
                    {answeredCount}/{questions.length}
                  </span>
                  <button
                    type="button"
                    class="nav-toggle"
                    id="nav-toggle"
                    aria-expanded="true"
                    aria-controls="answer-grid-wrap"
                  >
                    <span class="nav-toggle-text">Sembunyikan</span>
                    <span class="nav-toggle-icon" aria-hidden="true">
                      ▾
                    </span>
                  </button>
                </span>
              </div>
              <div id="answer-grid-wrap">
                <div class="answer-grid" id="answer-grid">
                  {questions.map((question, index) => (
                    <button
                      type="button"
                      class="grid-btn"
                      data-goto={index}
                      aria-label={`Soal ${index + 1}`}
                    >
                      {index + 1}
                    </button>
                  ))}
                </div>
                <div class="grid-legend">
                  <span>
                    <i class="legend-dot legend-answered"></i>Terjawab
                  </span>
                  <span>
                    <i class="legend-dot legend-flagged"></i>Ragu-ragu
                  </span>
                </div>
              </div>
            </div>

            <div class="rail-box rail-finish">
              <div class="save-status" id="save-status" aria-live="polite">
                <i></i>
                <span>Belum ada perubahan</span>
              </div>
              <div class="save-status" id="violation-status">
                <i></i>
                <span>
                  {attempt.violation_count} pelanggaran dari batas {exam.max_violations}
                </span>
              </div>
              <p class="hint finish-hint" id="finish-hint">
                {unansweredCount > 0
                  ? `Masih ada ${unansweredCount} soal belum dijawab.`
                  : 'Semua soal sudah dijawab.'}
              </p>
              <button
                class="btn btn-finish"
                type="button"
                id="finish"
                disabled={!canFinish}
                title={canFinish ? 'Kumpulkan jawaban' : 'Selesaikan semua soal dulu'}
              >
                Selesai ujian
              </button>
              <p class="hint" style="margin-top:10px">
                Jawaban tersimpan otomatis. Kamu bisa menutup halaman lalu melanjutkan selama waktu
                masih ada.
              </p>
            </div>
          </aside>
        </div>

        {/* modal konfirmasi selesai */}
        <div class="modal" id="submit-modal" role="dialog" aria-modal="true" aria-labelledby="submit-title">
          <div class="modal-card">
            <h2 class="modal-title" id="submit-title">
              Selesai mengerjakan?
            </h2>
            <div class="modal-body">
              <p id="submit-summary">Semua soal sudah dijawab.</p>
              <p style="margin-top:10px">
                Setelah dikumpulkan, jawaban tidak dapat diubah lagi.
              </p>
            </div>
            <div class="modal-actions">
              <button class="btn btn-ghost" type="button" data-close="submit-modal">
                Periksa lagi
              </button>
              <button class="btn" type="button" id="submit-confirm">
                Kumpulkan sekarang
              </button>
            </div>
          </div>
        </div>

        {/* modal peringatan pelanggaran */}
        <div class="modal" id="violation-modal" role="dialog" aria-modal="true" aria-labelledby="violation-title">
          <div class="modal-card">
            <h2 class="modal-title" id="violation-title">
              Peringatan
            </h2>
            <div class="modal-body">
              <p id="violation-text">
                Kamu meninggalkan halaman ujian. Kejadian ini dicatat dan dilaporkan ke guru.
              </p>
              <p style="margin-top:10px" id="violation-count-text"></p>
            </div>
            <div class="modal-actions">
              <button class="btn" type="button" data-close="violation-modal">
                Saya mengerti
              </button>
            </div>
          </div>
        </div>

        {/* modal layar penuh */}
        <div class="modal" id="fs-modal" role="dialog" aria-modal="true" aria-labelledby="fs-title">
          <div class="modal-card">
            <h2 class="modal-title" id="fs-title">
              Layar penuh disarankan
            </h2>
            <div class="modal-body">
              <p>
                Mode layar penuh membantu kamu fokus dan mengurangi risiko pindah tab tanpa sengaja.
                Mode ini tidak wajib, dan menolaknya tidak dihitung sebagai pelanggaran.
              </p>
            </div>
            <div class="modal-actions">
              <button class="btn btn-ghost" type="button" data-close="fs-modal">
                Nanti saja
              </button>
              <button class="btn" type="button" id="fs-enter">
                Masuk layar penuh
              </button>
            </div>
          </div>
        </div>

        <div class="modal" id="timeout-modal" role="dialog" aria-modal="true">
          <div class="modal-card">
            <h2 class="modal-title">Waktu habis</h2>
            <div class="modal-body">
              <p>Waktu ujian telah berakhir. Jawabanmu sedang dikumpulkan…</p>
            </div>
          </div>
        </div>

        <div id="exam-config-holder">
          {raw(
            `<script type="application/json" id="exam-config">${JSON.stringify(config).replace(
              /</g,
              '\\u003c',
            )}</script>`,
          )}
        </div>
        <script src="/assets/exam.js" defer></script>
      </body>
    </html>
  )
}
