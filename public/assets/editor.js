/* LEMBAR — editor soal: pratinjau gambar dari URL atau ID Google Drive. */
(function () {
  'use strict'

  function driveId(value) {
    if (/^[A-Za-z0-9_-]{10,}$/.test(value)) return value
    if (!/drive\.google\.com|docs\.google\.com/.test(value)) return null
    var patterns = [/\/file\/d\/([A-Za-z0-9_-]{10,})/, /[?&]id=([A-Za-z0-9_-]{10,})/, /\/d\/([A-Za-z0-9_-]{10,})/]
    for (var i = 0; i < patterns.length; i++) {
      var match = value.match(patterns[i])
      if (match) return match[1]
    }
    return null
  }

  function previewUrl(value) {
    value = (value || '').trim()
    if (!value) return null
    var id = driveId(value)
    if (id) return 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000'
    if (/^https:\/\//i.test(value)) return value
    return null
  }

  var input = document.querySelector('[data-preview-input="question"]')
  var preview = document.querySelector('[data-preview="question"]')
  if (!input || !preview) return

  function render() {
    var url = previewUrl(input.value)
    if (!url) {
      preview.innerHTML = '<span class="img-preview-empty">Pratinjau gambar muncul di sini.</span>'
      return
    }
    preview.innerHTML = ''
    var img = document.createElement('img')
    img.src = url
    img.alt = 'Pratinjau gambar soal'
    img.referrerPolicy = 'no-referrer'
    img.addEventListener('error', function () {
      preview.innerHTML =
        '<span class="img-preview-empty">Gambar gagal dimuat. Pastikan URL https dan file Drive dibagikan untuk siapa saja yang memiliki link.</span>'
    })
    preview.appendChild(img)
  }

  var timer = null
  input.addEventListener('input', function () {
    if (timer) clearTimeout(timer)
    timer = setTimeout(render, 350)
  })
  render()
})()

;/* LEMBAR — opsi jawaban adaptif + impor soal dari Excel/CSV. */
(function () {
  'use strict'

  var LETTERS = 'ABCDEFGHIJ'
  var MAX_OPTIONS = 10

  function setupOptions(container) {
    var list = container.querySelector('[data-option-list]')
    var addButton = container.querySelector('[data-add-option]')
    if (!list || !addButton) return

    function rows() {
      return Array.prototype.slice.call(list.querySelectorAll('[data-opt-row]'))
    }

    function renumber() {
      var items = rows()
      items.forEach(function (row, i) {
        var letter = LETTERS.charAt(i)
        var number = i + 1
        var letterEl = row.querySelector('[data-opt-letter]')
        var textEl = row.querySelector('[data-opt-text]')
        var imageEl = row.querySelector('[data-opt-image]')
        var radio = row.querySelector('[data-opt-correct]')
        var remove = row.querySelector('[data-opt-remove]')
        if (letterEl) letterEl.textContent = letter
        if (textEl) {
          textEl.name = 'opt_' + number
          textEl.placeholder = i < 2 ? 'Teks opsi ' + letter + ' (wajib)' : 'Teks opsi ' + letter + ' (opsional)'
        }
        if (imageEl) imageEl.name = 'opt_img_' + number
        if (radio) radio.value = String(number)
        if (remove) {
          remove.disabled = items.length <= 2
          remove.setAttribute('aria-label', 'Hapus opsi ' + letter)
          remove.setAttribute('title', 'Hapus opsi ' + letter)
        }
      })
      addButton.disabled = items.length >= MAX_OPTIONS
      addButton.textContent = items.length >= MAX_OPTIONS ? 'Maksimal 10 opsi' : 'Tambah opsi'
    }

    function clearRow(row) {
      Array.prototype.forEach.call(row.querySelectorAll('input'), function (input) {
        if (input.type === 'radio') {
          input.checked = false
          input.removeAttribute('checked')
        } else if (input.type === 'file') {
          input.value = ''
        } else {
          input.value = ''
        }
      })
    }

    addButton.addEventListener('click', function () {
      var items = rows()
      if (items.length >= MAX_OPTIONS) return
      var clone = items[items.length - 1].cloneNode(true)
      clearRow(clone)
      list.appendChild(clone)
      renumber()
      var inputs = clone.querySelectorAll('[data-opt-text]')
      if (inputs[0]) inputs[0].focus()
    })

    list.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('[data-opt-remove]') : null
      if (!button) return
      if (rows().length <= 2) return
      var row = button.closest('[data-opt-row]')
      if (row) row.remove()
      renumber()
    })

    renumber()
  }

  Array.prototype.forEach.call(document.querySelectorAll('form'), setupOptions)

  var importButton = document.getElementById('import-questions')
  if (!importButton) return

  var fileInput = document.getElementById('import-questions-file')
  var progress = document.getElementById('import-progress')
  var label = document.getElementById('import-progress-label')
  var note = document.getElementById('import-progress-note')
  var csrfMeta = document.querySelector('meta[name="csrf-token"]')
  var csrf = csrfMeta ? csrfMeta.getAttribute('content') : ''

  function show(title, detail) {
    if (progress) progress.hidden = false
    if (label) label.textContent = title
    if (note) note.textContent = detail || ''
  }

  importButton.addEventListener('click', function () {
    var file = fileInput && fileInput.files ? fileInput.files[0] : null
    if (!file) {
      show('Belum ada berkas', 'Pilih file .xlsx, .xls, atau .csv lalu tekan Impor soal.')
      return
    }

    var examId = importButton.getAttribute('data-exam')
    var body = new FormData()
    body.append('file', file)

    importButton.disabled = true
    show('Mengimpor ' + file.name + '…', 'Jangan tutup halaman ini.')

    fetch('/api/teacher/exams/' + encodeURIComponent(examId) + '/questions/import', {
      method: 'POST',
      headers: { 'x-csrf-token': csrf },
      body: body,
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
        var data = result.data || {}
        var problems = Array.isArray(data.problems) ? data.problems.slice(0, 3).join('; ') : ''

        if (!result.ok) {
          importButton.disabled = false
          show(
            'Impor gagal',
            (data.error || data.message || 'Berkas tidak bisa diproses.') +
              (problems ? ' Catatan: ' + problems + '.' : ''),
          )
          return
        }

        show('Berhasil', data.message || 'Soal diimpor.')
        window.location.href =
          '/teacher/exams/' +
          encodeURIComponent(examId) +
          '?flash=ok:' +
          encodeURIComponent((data.message || 'Soal diimpor.') + (problems ? ' ' + problems : ''))
      })
      .catch(function () {
        importButton.disabled = false
        show('Koneksi gagal', 'Periksa jaringan lalu coba unggah lagi.')
      })
  })
})()
