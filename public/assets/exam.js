/* LEMBAR — pengerjaan ujian: autosave, timer server, deteksi pindah tab. */
(function () {
  'use strict'

  var configEl = document.getElementById('exam-config')
  if (!configEl) return

  var cfg
  try {
    cfg = JSON.parse(configEl.textContent || '{}')
  } catch (err) {
    return
  }

  var queueKey = 'lembar.queue.' + cfg.attemptId
  var versionKey = 'lembar.version.' + cfg.attemptId

  var state = {
    answers: Object.assign({}, cfg.initialAnswers || {}),
    flags: Object.assign({}, cfg.initialFlags || {}),
    current: 0,
    version: Number(localStorage.getItem(versionKey) || 0),
    queue: {},
    saving: false,
    timerId: null,
    heartbeatId: null,
    retryTimer: null,
    retryDelay: 1200,
    clockOffset: (cfg.serverNow || Date.now()) - Date.now(),
    submitted: false,
    closing: false,
    hiddenAt: null,
    pendingHidden: false,
    fullscreenChosen: false,
    violationCount: Number(
      (document.getElementById('violation-status') || { textContent: '' }).textContent.match(/\d+/)?.[0] || 0,
    ),
  }

  var cards = Array.prototype.slice.call(document.querySelectorAll('.q-card'))
  var total = cards.length
  var timerEl = document.getElementById('timer')
  var timerInlineEl = document.getElementById('timer-inline')
  var statusEl = document.getElementById('save-status')
  var statusTextEl = statusEl ? statusEl.querySelector('span') : null
  var answeredCountEl = document.getElementById('answered-count')
  var violationStatusEl = document.getElementById('violation-status')
  var offlineBanner = document.getElementById('offline-banner')
  var gridButtons = Array.prototype.slice.call(document.querySelectorAll('.grid-btn'))
  var finishButtons = [document.getElementById('finish'), document.getElementById('finish-top')]
  var finishHint = document.getElementById('finish-hint')

  /* ---------------- penyimpanan ---------------- */

  function persist() {
    try {
      localStorage.setItem(queueKey, JSON.stringify(state.queue))
      localStorage.setItem(versionKey, String(state.version))
    } catch (err) {
      /* penyimpanan penuh — antrean tetap di memori */
    }
  }

  function loadQueue() {
    try {
      var raw = localStorage.getItem(queueKey)
      if (!raw) return
      var parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return
      Object.keys(parsed).forEach(function (qid) {
        var item = parsed[qid]
        if (!item || typeof item !== 'object') return
        if (cfg.questionIds.indexOf(qid) === -1) return
        state.queue[qid] = item
        if (item.option_id) state.answers[qid] = item.option_id
        if (item.is_flagged) state.flags[qid] = 1
        else delete state.flags[qid]
      })
    } catch (err) {
      state.queue = {}
    }
  }

  function setStatus(kind, text) {
    if (!statusEl || !statusTextEl) return
    statusEl.className = 'save-status' + (kind ? ' is-' + kind : '')
    statusTextEl.textContent = text
  }

  function queueSize() {
    return Object.keys(state.queue).length
  }

  function markChange(qid, patch) {
    if (state.submitted) return
    state.version += 1
    // Selalu kirim kondisi terbaru: mengubah tanda ragu-ragu tidak boleh
    // menghapus jawaban yang sudah tersimpan.
    state.queue[qid] = {
      option_id: 'option_id' in patch ? patch.option_id : state.answers[qid] || null,
      is_flagged: 'is_flagged' in patch ? patch.is_flagged : state.flags[qid] ? 1 : 0,
      version: state.version,
    }
    persist()
    updateGrid()
    scheduleFlush()
  }

  function scheduleFlush() {
    if (state.retryTimer) {
      clearTimeout(state.retryTimer)
      state.retryTimer = null
    }
    window.setTimeout(flush, 400)
  }

  function scheduleRetry() {
    if (state.retryTimer) return
    state.retryTimer = window.setTimeout(function () {
      state.retryTimer = null
      flush()
    }, state.retryDelay)
    state.retryDelay = Math.min(state.retryDelay * 2, 15000)
  }

  function flush() {
    if (state.saving || state.submitted) return Promise.resolve(queueSize() === 0)
    var qids = Object.keys(state.queue)
    if (!qids.length) {
      setStatus('saved', 'Tersimpan')
      return Promise.resolve(true)
    }
    if (navigator.onLine === false) {
      setStatus('offline', 'Gagal menyimpan – mencoba lagi')
      if (offlineBanner) offlineBanner.classList.add('is-on')
      scheduleRetry()
      return Promise.resolve(false)
    }

    state.saving = true
    setStatus('saving', 'Menyimpan…')

    var chain = Promise.resolve(true)
    qids.forEach(function (qid) {
      chain = chain.then(function (ok) {
        if (!ok) return false
        var item = state.queue[qid]
        if (!item) return true
        return fetch(cfg.answersUrl + encodeURIComponent(qid), {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'x-csrf-token': cfg.csrf },
          body: JSON.stringify({
            option_id: item.option_id,
            is_flagged: item.is_flagged,
            client_version: item.version,
          }),
        })
          .then(function (res) {
            if (res.status === 409) {
              return res.json().then(function (data) {
                if (data && (data.code === 'submitted' || data.code === 'deadline')) {
                  state.submitted = true
                  showTimeout()
                  window.location.href = cfg.resultUrl
                }
                return false
              })
            }
            if (!res.ok) return false
            var current = state.queue[qid]
            if (current && current.version <= item.version) {
              delete state.queue[qid]
              persist()
            }
            return true
          })
          .catch(function () {
            return false
          })
      })
    })

    return chain.then(function (ok) {
      state.saving = false
      if (ok && queueSize() === 0) {
        setStatus('saved', 'Tersimpan')
        state.retryDelay = 1200
        return true
      }
      setStatus('error', 'Gagal menyimpan – mencoba lagi')
      scheduleRetry()
      return false
    })
  }

  /* ---------------- tampilan soal ---------------- */

  function updateGrid() {
    var answered = 0
    gridButtons.forEach(function (button, index) {
      var qid = cfg.questionIds[index]
      var isAnswered = !!state.answers[qid]
      var isFlagged = !!state.flags[qid]
      if (isAnswered) answered += 1
      button.classList.toggle('is-answered', isAnswered)
      button.classList.toggle('is-flagged', isFlagged)
      button.classList.toggle('is-current', index === state.current)
    })
    if (answeredCountEl) answeredCountEl.textContent = answered + '/' + total
    updateFinishLock()
  }

  function updateFinishLock() {
    var unanswered = 0
    for (var i = 0; i < cfg.questionIds.length; i++) {
      if (!state.answers[cfg.questionIds[i]]) unanswered += 1
    }
    var locked = unanswered > 0
    finishButtons.forEach(function (button) {
      if (button) button.disabled = locked
    })
    if (finishHint) {
      finishHint.textContent = locked
        ? 'Masih ada ' + unanswered + ' soal belum dijawab. Selesaikan dulu untuk mengumpulkan.'
        : 'Semua soal sudah dijawab. Kamu bisa mengumpulkan sekarang.'
    }
  }

  function applyStateToCard(qid) {
    var card = document.querySelector('.q-card[data-qid="' + cssEscape(qid) + '"]')
    if (!card) return
    var chosen = state.answers[qid]
    var inputs = card.querySelectorAll('input[type="radio"]')
    Array.prototype.forEach.call(inputs, function (input) {
      var picked = input.value === chosen
      input.checked = picked
      var label = input.closest('.opt')
      if (label) label.classList.toggle('is-picked', picked)
    })
    var flagButton = card.querySelector('[data-flag]')
    if (flagButton) {
      flagButton.classList.toggle('is-on', !!state.flags[qid])
      flagButton.setAttribute('aria-pressed', state.flags[qid] ? 'true' : 'false')
    }
  }

  function showCard(index) {
    if (index < 0 || index >= total) return
    state.current = index
    cards.forEach(function (card, i) {
      if (i === index) card.removeAttribute('hidden')
      else card.setAttribute('hidden', '')
    })
    updateGrid()
    var sheet = document.querySelector('.sheet')
    if (sheet && window.scrollY > 80) window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function cssEscape(value) {
    return String(value).replace(/["\\]/g, '\\$&')
  }

  cards.forEach(function (card) {
    var qid = card.getAttribute('data-qid')
    var inputs = card.querySelectorAll('input[type="radio"]')
    Array.prototype.forEach.call(inputs, function (input) {
      input.addEventListener('change', function () {
        state.answers[qid] = input.value
        applyStateToCard(qid)
        markChange(qid, { option_id: input.value })
      })
    })
    var flagButton = card.querySelector('[data-flag]')
    if (flagButton) {
      flagButton.addEventListener('click', function () {
        if (state.flags[qid]) delete state.flags[qid]
        else state.flags[qid] = 1
        flagButton.classList.toggle('is-on', !!state.flags[qid])
        flagButton.setAttribute('aria-pressed', state.flags[qid] ? 'true' : 'false')
        markChange(qid, { is_flagged: state.flags[qid] ? 1 : 0 })
      })
    }
    var prev = card.querySelector('[data-prev]')
    var next = card.querySelector('[data-next]')
    if (prev) prev.addEventListener('click', function () { showCard(state.current - 1) })
    if (next) next.addEventListener('click', function () { showCard(state.current + 1) })
  })

  var navPanel = document.getElementById('answer-panel')
  var navToggle = document.getElementById('nav-toggle')
  var navToggleText = navToggle ? navToggle.querySelector('.nav-toggle-text') : null
  var NAV_KEY = 'lembar.nav.collapse'

  function setNavCollapsed(collapsed, persist) {
    if (!navPanel || !navToggle) return
    navPanel.classList.toggle('is-collapsed', collapsed)
    navToggle.setAttribute('aria-expanded', String(!collapsed))
    if (navToggleText) navToggleText.textContent = collapsed ? 'Tampilkan' : 'Sembunyikan'
    if (persist) {
      try {
        localStorage.setItem(NAV_KEY, collapsed ? '1' : '0')
      } catch (err) {}
    }
  }

  if (navToggle) {
    navToggle.addEventListener('click', function () {
      setNavCollapsed(!navPanel.classList.contains('is-collapsed'), true)
    })

    var storedCollapse = null
    try {
      storedCollapse = localStorage.getItem(NAV_KEY)
    } catch (err) {}

    if (storedCollapse === '1') {
      setNavCollapsed(true, false)
    } else if (storedCollapse === '0') {
      setNavCollapsed(false, false)
    } else if (window.matchMedia('(max-width: 980px)').matches) {
      // Default di layar sempit: daftar nomor dilipat agar soal langsung terlihat.
      setNavCollapsed(true, false)
    }
  }

  gridButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      showCard(Number(button.getAttribute('data-goto')))
      if (window.matchMedia('(max-width: 980px)').matches) setNavCollapsed(true, true)
    })
  })

  document.addEventListener('keydown', function (event) {
    if (event.target && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    var key = event.key.toUpperCase()
    var letters = ['A', 'B', 'C', 'D', 'E', 'F']
    if (letters.indexOf(key) >= 0) {
      var card = cards[state.current]
      if (!card) return
      var radios = card.querySelectorAll('input[type="radio"]')
      var target = radios[letters.indexOf(key)]
      if (target) {
        target.checked = true
        target.dispatchEvent(new Event('change', { bubbles: true }))
        event.preventDefault()
      }
    } else if (event.key === 'ArrowRight') {
      showCard(state.current + 1)
    } else if (event.key === 'ArrowLeft') {
      showCard(state.current - 1)
    }
  })

  /* ---------------- timer ---------------- */

  function now() {
    return Date.now() + state.clockOffset
  }

  function remaining() {
    return Math.max(0, cfg.deadlineAt - now())
  }

  function clockText(ms) {
    var total = Math.max(0, Math.floor(ms / 1000))
    var h = Math.floor(total / 3600)
    var m = Math.floor((total % 3600) / 60)
    var s = total % 60
    var mm = String(m).padStart(2, '0')
    var ss = String(s).padStart(2, '0')
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss
  }

  var warnedLow = false
  var expired = false

  function tick() {
    var left = remaining()
    var text = clockText(left)
    if (timerEl) {
      timerEl.textContent = text
      timerEl.classList.toggle('is-low', left < 5 * 60 * 1000)
    }
    if (timerInlineEl) {
      timerInlineEl.textContent = text
      timerInlineEl.style.color = left < 5 * 60 * 1000 ? '#e8b93f' : ''
    }
    if (left < 5 * 60 * 1000 && !warnedLow && left > 0) {
      warnedLow = true
      setStatus('error', 'Sisa waktu kurang dari 5 menit')
    }
    if (left <= 0 && !expired) {
      expired = true
      if (state.timerId) window.clearInterval(state.timerId)
      showTimeout()
      finalSubmit('timeout')
    }
  }

  /* ---------------- submit ---------------- */

  var submitModal = document.getElementById('submit-modal')
  var submitSummary = document.getElementById('submit-summary')
  var timeoutModal = document.getElementById('timeout-modal')

  function showTimeout() {
    if (timeoutModal) timeoutModal.classList.add('is-open')
  }

  function openSubmitDialog() {
    var unanswered = cfg.questionIds.filter(function (qid) { return !state.answers[qid] })
    if (unanswered.length > 0) {
      updateFinishLock()
      return
    }
    if (submitSummary) {
      submitSummary.textContent = unanswered.length
        ? 'Masih ada ' + unanswered.length + ' soal belum dijawab: nomor ' + unansweredNumbers(unanswered).join(', ') + '.'
        : 'Semua soal sudah dijawab.'
    }
    if (submitModal) submitModal.classList.add('is-open')
  }

  function unansweredNumbers(qids) {
    var numbers = qids.map(function (qid) { return cfg.questionIds.indexOf(qid) + 1 })
    numbers.sort(function (a, b) { return a - b })
    var shown = numbers.slice(0, 12).join(', ')
    return numbers.length > 12 ? [shown + ', …'] : [shown]
  }

  function finalSubmit(reason) {
    if (state.submitted) return
    setStatus('saving', 'Mengumpulkan…')
    flush().then(function (synced) {
      if (!synced && reason !== 'timeout') {
        setStatus('error', 'Masih ada jawaban belum tersimpan. Periksa koneksi lalu coba lagi.')
        if (submitModal) submitModal.classList.remove('is-open')
        return
      }
      return fetch(cfg.submitUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': cfg.csrf },
        body: JSON.stringify({ reason: reason }),
      })
        .then(function (res) { return res.json().catch(function () { return {} }) })
        .then(function () {
          state.submitted = true
          try {
            localStorage.removeItem(queueKey)
            localStorage.removeItem(versionKey)
          } catch (err) {}
          window.location.href = cfg.resultUrl
        })
        .catch(function () {
          setStatus('error', 'Gagal mengumpulkan. Coba lagi sebentar lagi.')
          if (submitModal) submitModal.classList.remove('is-open')
        })
    })
  }

  finishButtons.forEach(function (button) {
    if (button) button.addEventListener('click', openSubmitDialog)
  })
  var submitConfirm = document.getElementById('submit-confirm')
  if (submitConfirm) {
    submitConfirm.addEventListener('click', function () {
      submitConfirm.disabled = true
      finalSubmit('manual')
    })
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (button) {
    button.addEventListener('click', function () {
      var id = button.getAttribute('data-close')
      var modal = document.getElementById(id)
      if (modal) modal.classList.remove('is-open')
    })
  })

  /* ---------------- pelanggaran ---------------- */

  var violationModal = document.getElementById('violation-modal')
  var violationText = document.getElementById('violation-text')
  var violationCountText = document.getElementById('violation-count-text')
  var lastViolationSent = 0

  function updateViolationLabel() {
    if (!violationStatusEl) return
    var span = violationStatusEl.querySelector('span')
    if (!span) return
    span.textContent = state.violationCount + ' pelanggaran dari batas ' + cfg.maxViolations
    var dot = violationStatusEl.querySelector('i')
    if (dot) {
      dot.style.background = state.violationCount > 0 ? 'var(--pen)' : ''
    }
  }

  function reportViolation(type, extra) {
    if (state.submitted) return
    if (type === 'window_blur') {
      var nowMs = Date.now()
      if (nowMs - lastViolationSent < 700) return
      lastViolationSent = nowMs
    }
    var payload = Object.assign(
      { type: type, occurred_at: Date.now(), csrf: cfg.csrf },
      extra || {},
    )
    fetch(cfg.violationsUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': cfg.csrf },
      body: JSON.stringify(payload),
    })
      .then(function (res) { return res.json() })
      .then(function (data) {
        if (!data) return
        if (typeof data.violation_count === 'number') {
          state.violationCount = data.violation_count
          updateViolationLabel()
        }
        if (data.submitted) {
          state.submitted = true
          showTimeout()
          window.location.href = cfg.resultUrl
          return
        }
        if (cfg.violationAction !== 'log') {
          showViolationModal(data)
        }
      })
      .catch(function () {
        /* laporan pelanggaran bersifat best effort */
      })
  }

  function showViolationModal(data) {
    if (!violationModal) return
    if (violationText) {
      violationText.textContent =
        data.action === 'auto_submit'
          ? 'Kamu meninggalkan halaman ujian. Jika pelanggaran melewati batas, ujian akan dikumpulkan otomatis.'
          : 'Kamu meninggalkan halaman ujian. Kejadian ini dicatat dan dilaporkan ke guru.'
    }
    if (violationCountText) {
      violationCountText.innerHTML =
        'Total <strong>' + data.violation_count + '</strong> pelanggaran, batas <strong>' + data.max_violations + '</strong>.'
    }
    violationModal.classList.add('is-open')
  }

  function beaconViolation(type, durationMs) {
    var payload = JSON.stringify({
      type: type,
      occurred_at: Date.now(),
      duration_ms: durationMs || null,
      csrf: cfg.csrf,
    })
    if (navigator.sendBeacon) {
      navigator.sendBeacon(cfg.violationsUrl, new Blob([payload], { type: 'text/plain;charset=UTF-8' }))
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      state.hiddenAt = Date.now()
      state.pendingHidden = true
    } else if (state.pendingHidden) {
      var duration = state.hiddenAt ? Date.now() - state.hiddenAt : null
      state.pendingHidden = false
      state.hiddenAt = null
      if (!state.closing) reportViolation('tab_hidden', { duration_ms: duration })
    }
  })

  window.addEventListener('blur', function () {
    if (document.visibilityState === 'visible') reportViolation('window_blur')
  })

  window.addEventListener('pagehide', function () {
    if (state.closing) return
    state.closing = true
    beaconViolation('page_close', state.hiddenAt ? Date.now() - state.hiddenAt : null)
  })

  window.addEventListener('beforeunload', function (event) {
    if (queueSize() > 0 && !state.submitted) {
      event.preventDefault()
      event.returnValue = ''
      return ''
    }
    return undefined
  })

  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && state.fullscreenChosen && !state.closing) {
      state.fullscreenChosen = false
      reportViolation('fullscreen_exit')
    }
  })

  var fsModal = document.getElementById('fs-modal')
  var fsButton = document.getElementById('fs-button')
  var fsEnter = document.getElementById('fs-enter')

  function enterFullscreen() {
    var el = document.documentElement
    var request = el.requestFullscreen || el.webkitRequestFullscreen
    if (!request) return
    Promise.resolve(request.call(el)).then(function () {
      state.fullscreenChosen = true
    }).catch(function () {})
  }

  if (fsButton) {
    fsButton.addEventListener('click', function () {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function () {})
      } else {
        enterFullscreen()
      }
    })
  }
  if (fsEnter) {
    fsEnter.addEventListener('click', function () {
      if (fsModal) fsModal.classList.remove('is-open')
      enterFullscreen()
    })
  }
  if (cfg.fullscreenPrompt && !cfg.previewMode) {
    window.setTimeout(function () {
      if (fsModal && !document.fullscreenElement) fsModal.classList.add('is-open')
    }, 900)
  }

  /* pencegahan ringan */
  var sheet = document.querySelector('.sheet')
  if (sheet) {
    sheet.addEventListener('contextmenu', function (event) { event.preventDefault() })
    sheet.addEventListener('copy', function (event) { event.preventDefault() })
    sheet.addEventListener('cut', function (event) { event.preventDefault() })
    sheet.addEventListener('paste', function (event) { event.preventDefault() })
  }
  document.addEventListener('keydown', function (event) {
    if ((event.ctrlKey || event.metaKey) && (event.key === 'p' || event.key === 'P')) {
      event.preventDefault()
    }
  })

  Array.prototype.forEach.call(document.querySelectorAll('.img-retry'), function (button) {
    button.addEventListener('click', function () {
      var figure = button.closest('.q-media')
      var img = figure ? figure.querySelector('img') : null
      if (!img) return
      var src = img.getAttribute('src') || ''
      img.setAttribute('src', src.split('?')[0] + '?retry=' + Date.now())
    })
  })

  /* ---------------- heartbeat ---------------- */

  function heartbeat() {
    if (state.submitted) return
    fetch(cfg.heartbeatUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': cfg.csrf },
      body: JSON.stringify({}),
    })
      .then(function (res) { return res.json() })
      .then(function (data) {
        if (!data) return
        if (data.submitted) {
          state.submitted = true
          showTimeout()
          window.location.href = cfg.resultUrl
          return
        }
        if (typeof data.server_now === 'number') {
          state.clockOffset = data.server_now - Date.now()
        }
        if (typeof data.violation_count === 'number' && data.violation_count !== state.violationCount) {
          state.violationCount = data.violation_count
          updateViolationLabel()
        }
      })
      .catch(function () {
        state.clockOffset = state.clockOffset
      })
  }

  window.addEventListener('online', function () {
    if (offlineBanner) offlineBanner.classList.remove('is-on')
    state.retryDelay = 1200
    flush()
  })
  window.addEventListener('offline', function () {
    if (offlineBanner) offlineBanner.classList.add('is-on')
    setStatus('offline', 'Gagal menyimpan – mencoba lagi')
  })

  /* ---------------- mulai ---------------- */

  loadQueue()
  cfg.questionIds.forEach(function (qid) {
    applyStateToCard(qid)
  })
  updateGrid()
  updateViolationLabel()
  tick()
  state.timerId = window.setInterval(tick, 1000)
  state.heartbeatId = window.setInterval(heartbeat, 15000)
  heartbeat()

  if (queueSize() > 0) {
    setStatus('offline', 'Menyimpan ulang jawaban yang tertunda…')
    flush()
  } else {
    setStatus('saved', 'Siap menyimpan otomatis')
  }
})()
