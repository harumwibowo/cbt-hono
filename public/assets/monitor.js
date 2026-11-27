/* LEMBAR — monitor ujian: polling status peserta setiap 10 detik. */
(function () {
  'use strict'

  var table = document.getElementById('monitor-table')
  var body = document.getElementById('monitor-body')
  if (!table || !body) return

  var examId = table.getAttribute('data-exam')
  if (!examId) return

  var button = document.getElementById('monitor-refresh')
  var busy = false

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  }

  function relative(ms) {
    if (!ms) return '—'
    var diff = Date.now() - ms
    if (diff < 60000) return 'baru saja'
    if (diff < 3600000) return Math.floor(diff / 60000) + ' menit lalu'
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' jam lalu'
    return new Date(ms).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })
  }

  function rowHtml(row) {
    var tone = row.status === 'done' ? 'done' : row.status === 'working' ? 'live' : 'draft'
    var label = row.status === 'done' ? 'Selesai' : row.status === 'working' ? 'Mengerjakan' : 'Belum mulai'
    var attempt = row.attempt_number ? '<span class="cell-sub">percobaan ke-' + row.attempt_number + '</span>' : ''
    var action = row.attempt_id
      ? '<a class="btn btn-ghost btn-sm" href="/teacher/attempts/' + encodeURIComponent(row.attempt_id) + '">Detail</a>'
      : '<span class="faint">—</span>'
    return (
      '<tr data-student="' + escapeHtml(row.student_id) + '">' +
      '<td><span class="table-title">' + escapeHtml(row.full_name) + '</span>' +
      '<span class="cell-sub">' + escapeHtml(row.username) + (row.class_name ? ' · ' + escapeHtml(row.class_name) : '') + '</span></td>' +
      '<td><span class="state state-' + tone + '"><i></i>' + label + '</span>' + attempt + '</td>' +
      '<td class="num">' + row.answered + '/' + row.question_count + '</td>' +
      '<td class="num">' + (row.violations > 0 ? '<strong>' + row.violations + '</strong>' : '0') + '</td>' +
      '<td class="faint">' + (row.status === 'idle' ? '—' : relative(row.last_seen_at)) + '</td>' +
      '<td class="actions">' + action + '</td>' +
      '</tr>'
    )
  }

  function apiUrl() {
    var params = new URLSearchParams(window.location.search)
    var extra = []
    var q = params.get('q')
    var kelas = params.get('class')
    if (q) extra.push('q=' + encodeURIComponent(q))
    if (kelas) extra.push('class=' + encodeURIComponent(kelas))
    return (
      '/api/teacher/exams/' + encodeURIComponent(examId) + '/monitor' +
      (extra.length ? '?' + extra.join('&') : '')
    )
  }

  function refresh() {
    if (busy) return
    busy = true
    if (button) button.disabled = true
    fetch(apiUrl(), {
      headers: { accept: 'application/json' },
    })
      .then(function (res) {
        if (!res.ok) throw new Error('gagal')
        return res.json()
      })
      .then(function (data) {
        if (!data || !Array.isArray(data.rows)) return
        body.innerHTML = data.rows.map(rowHtml).join('')
      })
      .catch(function () {
        /* biarkan data lama tampil */
      })
      .then(function () {
        busy = false
        if (button) button.disabled = false
      })
  }

  if (button) button.addEventListener('click', refresh)

  window.setInterval(function () {
    if (document.visibilityState === 'visible') refresh()
  }, 60000)
})()
