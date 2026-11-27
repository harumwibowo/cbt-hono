/* LEMBAR — import pengguna bertahap agar tidak melewati batas resource Worker. */
(function () {
  'use strict'

  var form = document.querySelector('form[action="/admin/users/import"]')
  if (!form) return

  var textarea = form.querySelector('textarea[name="csv"]')
  var roleSelect = form.querySelector('select[name="role"]')
  var submitButton = form.querySelector('button[type="submit"]')
  var progress = document.getElementById('import-progress')
  var progressLabel = document.getElementById('import-progress-label')
  var progressFill = document.getElementById('import-progress-fill')
  var progressNote = document.getElementById('import-progress-note')
  if (!textarea || !submitButton) return

  var CHUNK_SIZE = 10
  var csrfMeta = document.querySelector('meta[name="csrf-token"]')
  var csrf = csrfMeta ? csrfMeta.getAttribute('content') : ''

  function detectDelimiter(text) {
    var firstLine = String(text).split(/\r?\n/)[0] || ''
    var semicolons = 0
    var commas = 0
    var quoted = false
    for (var i = 0; i < firstLine.length; i++) {
      var ch = firstLine[i]
      if (ch === '"') quoted = !quoted
      else if (!quoted && ch === ';') semicolons++
      else if (!quoted && ch === ',') commas++
    }
    return semicolons > commas ? ';' : ','
  }

  function parse(text, separator) {
    var rows = []
    var row = []
    var cell = ''
    var quoted = false
    var src = String(text).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')

    for (var i = 0; i < src.length; i++) {
      var ch = src[i]
      if (quoted) {
        if (ch === '"') {
          if (src[i + 1] === '"') {
            cell += '"'
            i++
          } else {
            quoted = false
          }
        } else {
          cell += ch
        }
        continue
      }
      if (ch === '"') quoted = true
      else if (ch === separator) {
        row.push(cell)
        cell = ''
      } else if (ch === '\n') {
        row.push(cell)
        rows.push(row)
        row = []
        cell = ''
      } else {
        cell += ch
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell)
      rows.push(row)
    }
    return rows.filter(function (r) {
      return r.some(function (c) {
        return String(c).trim() !== ''
      })
    })
  }

  function serialize(rows) {
    return rows
      .map(function (r) {
        return r
          .map(function (c) {
            var value = c === null || c === undefined ? '' : String(c)
            if (value.indexOf(';') >= 0 || /["\n\r]/.test(value)) {
              return '"' + value.replace(/"/g, '""') + '"'
            }
            return value
          })
          .join(';')
      })
      .join('\n')
  }

  function normalize(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
  }

  function looksLikeHeader(row) {
    var cells = (row || []).map(normalize)
    return cells.indexOf('username') >= 0 && (cells.indexOf('nama') >= 0 || cells.indexOf('nama lengkap') >= 0)
  }

  function setProgress(percent, label, note) {
    if (!progress) return
    progress.hidden = false
    if (progressLabel) progressLabel.textContent = label
    if (progressFill) progressFill.style.width = Math.max(2, Math.min(100, percent)) + '%'
    if (progressNote && note !== undefined) progressNote.textContent = note
  }

  function finish(tone, message) {
    var target = '/admin/users?flash=' + tone + ':' + encodeURIComponent(message)
    if (target.length > 1800) {
      target = '/admin/users?flash=' + tone + ':' + encodeURIComponent(message.slice(0, 900))
    }
    window.location.href = target
  }

  form.addEventListener('submit', function (event) {
    if (!textarea.value.trim()) return
    event.preventDefault()

    var separator = detectDelimiter(textarea.value)
    var rows = parse(textarea.value, separator)
    if (!rows.length) {
      setProgress(100, 'Tidak ada baris terbaca', 'Periksa isi CSV lalu coba lagi.')
      return
    }

    var header = looksLikeHeader(rows[0]) ? rows[0] : null
    var dataRows = header ? rows.slice(1) : rows
    if (!dataRows.length) {
      setProgress(100, 'Tidak ada baris data', 'CSV hanya berisi header.')
      return
    }

    var role = roleSelect ? roleSelect.value : 'student'
    var chunks = []
    for (var i = 0; i < dataRows.length; i += CHUNK_SIZE) {
      chunks.push(dataRows.slice(i, i + CHUNK_SIZE))
    }

    var totals = { created: 0, skipped: 0, students: 0, teachers: 0 }
    var problems = []
    submitButton.disabled = true
    textarea.readOnly = true
    setProgress(2, 'Menyiapkan impor…', dataRows.length + ' baris dalam ' + chunks.length + ' bagian.')

    function runChunk(index) {
      if (index >= chunks.length) {
        var parts = []
        if (totals.students > 0) parts.push(totals.students + ' siswa')
        if (totals.teachers > 0) parts.push(totals.teachers + ' guru')
        var summary =
          totals.created > 0
            ? totals.created + ' akun dibuat (' + parts.join(', ') + ')' +
              (totals.skipped ? ', ' + totals.skipped + ' baris dilewati' : '') + '.'
            : 'Tidak ada akun dibuat.'
        if (problems.length) summary += ' Catatan: ' + problems.slice(0, 3).join('; ') + '.'
        setProgress(100, 'Selesai', summary)
        finish(totals.created > 0 ? 'ok' : 'error', summary)
        return
      }

      var chunk = chunks[index]
      var payload = header ? [header].concat(chunk) : chunk
      var done = index === chunks.length - 1
      var baseCount = index * CHUNK_SIZE
      setProgress(
        Math.round((index / chunks.length) * 100),
        'Mengimpor ' + Math.min(baseCount + chunk.length, dataRows.length) + '/' + dataRows.length + ' baris…',
        'Bagian ' + (index + 1) + ' dari ' + chunks.length + '. Jangan tutup halaman ini.',
      )

      fetch('/api/admin/users/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ csv: serialize(payload), role: role }),
      })
        .then(function (response) {
          return response.text().then(function (text) {
            var data = null
            try {
              data = JSON.parse(text)
            } catch (err) {
              data = null
            }
            return { ok: response.ok, data: data }
          })
        })
        .then(function (result) {
          if (!result.ok || !result.data) {
            var reason =
              result.data && result.data.error
                ? result.data.error
                : 'Server menolak bagian ' + (index + 1) + '.'
            submitButton.disabled = false
            textarea.readOnly = false
            setProgress(
              Math.round((index / chunks.length) * 100),
              'Impor berhenti pada bagian ' + (index + 1),
              reason + ' Baris yang sudah masuk tetap tersimpan; kirim ulang untuk melanjutkan (duplikat dilewati).',
            )
            return
          }
          totals.created += result.data.created || 0
          totals.skipped += result.data.skipped || 0
          totals.students += result.data.students || 0
          totals.teachers += result.data.teachers || 0
          if (Array.isArray(result.data.problems)) problems = problems.concat(result.data.problems)
          runChunk(index + 1)
        })
        .catch(function () {
          submitButton.disabled = false
          textarea.readOnly = false
          setProgress(
            Math.round((index / chunks.length) * 100),
            'Koneksi terputus pada bagian ' + (index + 1),
            'Periksa jaringan lalu kirim ulang. Baris yang sudah masuk tidak akan dibuat ganda.',
          )
        })
    }

    runChunk(0)
  })
})()
