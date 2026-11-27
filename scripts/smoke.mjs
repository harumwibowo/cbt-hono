// Uji end-to-end LEMBAR terhadap wrangler dev lokal.
// Jalankan: node scripts/smoke.mjs
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787'

class Client {
  constructor(name) {
    this.name = name
    this.cookies = new Map()
    this.csrf = ''
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }

  storeCookies(res) {
    const list = res.headers.getSetCookie ? res.headers.getSetCookie() : []
    for (const raw of list) {
      const [pair] = raw.split(';')
      const idx = pair.indexOf('=')
      const key = pair.slice(0, idx).trim()
      const value = pair.slice(idx + 1).trim()
      if (value === '' || /Max-Age=0/i.test(raw)) this.cookies.delete(key)
      else this.cookies.set(key, value)
    }
  }

  async req(path, options = {}) {
    const headers = { ...(options.headers || {}) }
    if (this.cookies.size) headers.cookie = this.cookieHeader()
    if (this.csrf) headers['x-csrf-token'] = this.csrf
    let body
    if (options.json !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(options.json)
    } else if (options.form !== undefined) {
      headers['content-type'] = 'application/x-www-form-urlencoded'
      const params = new URLSearchParams()
      for (const [k, v] of Object.entries(options.form)) {
        if (Array.isArray(v)) v.forEach((item) => params.append(k, item))
        else params.append(k, v)
      }
      body = params.toString()
    }
    const res = await fetch(BASE + path, {
      method: options.method || (body ? 'POST' : 'GET'),
      headers,
      body,
      redirect: 'manual',
    })
    this.storeCookies(res)
    return res
  }

  async page(path) {
    const res = await this.req(path)
    const html = await res.text()
    const match = html.match(/name="csrf-token" content="([^"]*)"/)
    if (match) this.csrf = match[1]
    return { status: res.status, html }
  }

  async login(username, password, newPassword) {
    const res = await this.req('/login', { form: { username, password } })
    if (res.status !== 303) throw new Error(`login ${username} gagal: ${res.status}`)
    await this.page('/akun/password')
    if (newPassword) {
      const changed = await this.json('/api/auth/change-password', {
        json: { current: password, next: newPassword },
      })
      if (changed.status !== 200) throw new Error(`ganti password ${username} gagal: ${changed.status}`)
    }
  }

  async json(path, options = {}) {
    const res = await this.req(path, options)
    const text = await res.text()
    let data = null
    try {
      data = JSON.parse(text)
    } catch {
      data = { raw: text.slice(0, 200) }
    }
    return { status: res.status, data }
  }
}

function assert(condition, message) {
  if (!condition) throw new Error('GAGAL: ' + message)
  console.log('ok  · ' + message)
}

function wibLocal(ms) {
  return new Date(ms + 7 * 3600e3).toISOString().slice(0, 16)
}

const run = async () => {
  const admin = new Client('admin')
  await admin.login('admin', 'admin123')
  const account = await admin.page('/akun/password')
  assert(account.status === 200, 'halaman ganti password terbuka setelah login pertama')

  const changed = await admin.json('/api/auth/change-password', {
    json: { current: 'admin123', next: 'adminbaru123' },
  })
  assert(changed.status === 200, 'password admin diganti')

  const dashboard = await admin.page('/admin')
  assert(dashboard.status === 200 && dashboard.html.includes('Ringkasan sekolah'), 'dashboard admin tampil')

  const csrfFail = await fetch(BASE + '/api/admin/classes', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: admin.cookieHeader() },
    body: JSON.stringify({ name: 'Tanpa Token' }),
  })
  assert(csrfFail.status === 403, 'request tanpa token CSRF ditolak')

  const kelas = await admin.json('/api/admin/classes', { json: { name: 'Kelas Uji' } })
  assert(kelas.status === 201, 'kelas dibuat via API')
  const mapel = await admin.json('/api/admin/subjects', { json: { name: 'Matematika Uji' } })
  assert(mapel.status === 201, 'mapel dibuat via API')

  const guru = await admin.json('/api/admin/users', {
    json: {
      username: 'guru1',
      full_name: 'Bu Rina',
      role: 'teacher',
      password: 'guru12345',
    },
  })
  assert(guru.status === 201, 'akun guru dibuat')

  const siswa = await admin.json('/api/admin/users', {
    json: {
      username: 'siswa1',
      full_name: 'Budi Santoso',
      role: 'student',
      class_id: kelas.data.id,
      password: 'siswa12345',
    },
  })
  assert(siswa.status === 201, 'akun siswa dibuat')

  const imported = await admin.json('/api/admin/users/import', {
    json: { csv: 'username,nama,kelas,password\nsiswa2,Sari Dewi,Kelas Uji,siswa12345' },
  })
  assert(imported.status === 200 && imported.data.created === 1, 'import CSV membuat satu siswa')

  const LF = String.fromCharCode(10)

  const importedTeacher = await admin.json('/api/admin/users/import', {
    json: {
      csv: ['username,nama,password', 'pakbudi,Pak Budi,pakbudi12345'].join(LF),
      role: 'teacher',
    },
  })
  assert(
    importedTeacher.status === 200 && importedTeacher.data.teachers === 1,
    'import CSV guru dengan mode guru',
  )

  const importedMixed = await admin.json('/api/admin/users/import', {
    json: {
      csv: [
        'username,nama,kelas,password,peran',
        'siswa3,Siti Aminah,Kelas Uji,siswa12345,siswa',
        'guru2,Bu Ani,,guru123456,guru',
      ].join(LF),
      role: 'auto',
    },
  })
  assert(
    importedMixed.status === 200 && importedMixed.data.students === 1 && importedMixed.data.teachers === 1,
    'import CSV campuran lewat kolom peran',
  )

  const teacherOnly = await admin.json('/api/admin/users?role=teacher')
  assert(
    teacherOnly.data.users.some((u) => u.username === 'pakbudi'),
    'hasil import guru punya peran teacher',
  )

  const formImport = await admin.req('/admin/users/import', {
    form: {
      csrf: admin.csrf,
      csv: ['username;nama;kelas;password;peran', 'guru3;Bu Sari;Kelas Uji;guru123456;guru'].join(LF),
      role: 'auto',
    },
  })
  const formLocation = decodeURIComponent(formImport.headers.get('location') || '')
  assert(
    formImport.status === 303 && formLocation.includes('akun dibuat') && !formLocation.includes('Akun tidak ditemukan'),
    'form import di halaman admin memakai rute yang benar',
  )

  const tooMany = ['username;nama;kelas;password;peran']
  for (let i = 1; i <= 21; i++) tooMany.push(`siswaB${i};Siswa B${i};Kelas Uji;siswa12345;siswa`)
  const rejectedImport = await admin.json('/api/admin/users/import', {
    json: { csv: tooMany.join(LF), role: 'student' },
  })
  assert(
    rejectedImport.status === 400 && /maksimal/.test(rejectedImport.data.message || ''),
    'import menolak lebih dari 20 baris per permintaan',
  )

  let chunkCreated = 0
  for (let chunk = 0; chunk < 2; chunk++) {
    const rows = ['username;nama;kelas;password;peran']
    for (let i = 1; i <= 6; i++) {
      const n = chunk * 6 + i
      rows.push(`siswaC${n};Siswa C${n};Kelas Uji;siswa12345;siswa`)
    }
    const res = await admin.json('/api/admin/users/import', { json: { csv: rows.join(LF), role: 'student' } })
    chunkCreated += res.data.created || 0
  }
  assert(chunkCreated === 12, 'impor bertahap dua potongan berhasil semua')

  const teacher = new Client('guru')
  await teacher.login('guru1', 'guru12345', 'guru12345b')
  const teacherHome = await teacher.page('/teacher')
  assert(teacherHome.status === 200, 'dashboard guru tampil')

  const exam = await teacher.json('/api/teacher/exams', {
    json: {
      title: 'Ulangan Uji Otomatis',
      subject_id: mapel.data.id,
      instructions: 'Kerjakan dengan teliti.',
      duration_minutes: 30,
      starts_at: wibLocal(Date.now() - 5 * 60_000),
      ends_at: wibLocal(Date.now() + 60 * 60_000),
      classes: [kelas.data.id],
      show_result: true,
      max_violations: 2,
      violation_action: 'warn',
      fullscreen_prompt: true,
    },
  })
  assert(exam.status === 201, 'ujian dibuat')
  const examId = exam.data.exam_id

  const q1 = await teacher.json(`/api/teacher/exams/${examId}/questions`, {
    json: {
      body: 'Berapa hasil 2 + 2?',
      points: 1,
      options: [
        { body: '3' },
        { body: '4', is_correct: true },
        { body: '5' },
      ],
    },
  })
  assert(q1.status === 201, 'soal pertama dibuat')

  const q2 = await teacher.json(`/api/teacher/exams/${examId}/questions`, {
    json: {
      body: 'Berapa hasil 3 × 3?',
      points: 3,
      options: [{ body: '6' }, { body: '9', is_correct: true }],
    },
  })
  assert(q2.status === 201, 'soal kedua dibuat')

  const optionExam = await teacher.json('/api/teacher/exams', {
    json: {
      title: 'Uji Opsi Adaptif',
      duration_minutes: 20,
      starts_at: wibLocal(Date.now() + 60 * 60_000),
      ends_at: wibLocal(Date.now() + 3 * 60 * 60_000),
    },
  })
  const optionExamId = optionExam.data.exam_id

  const sixOptions = await teacher.req(`/teacher/exams/${optionExamId}/questions`, {
    form: {
      csrf: teacher.csrf,
      body: 'Pilih huruf F',
      points: '1',
      opt_1: 'A',
      opt_2: 'B',
      opt_3: 'C',
      opt_4: 'D',
      opt_5: 'E',
      opt_6: 'F',
      correct: '6',
    },
  })
  assert(sixOptions.status === 303, 'form soal dengan enam opsi diterima')

  const optionDetail = await teacher.json(`/api/teacher/exams/${optionExamId}`)
  const sixQuestion = optionDetail.data.questions.find((q) => q.body === 'Pilih huruf F')
  assert(
    !!sixQuestion &&
      sixQuestion.options.length === 6 &&
      sixQuestion.options.filter((o) => o.is_correct === 1)[0].body === 'F',
    'soal tersimpan dengan enam opsi dan kunci benar',
  )

  const elevenOptions = await teacher.json(`/api/teacher/exams/${optionExamId}/questions`, {
    json: {
      body: 'Terlalu banyak opsi',
      options: Array.from({ length: 11 }, (_, i) => ({ body: 'opsi ' + i })),
    },
  })
  assert(elevenOptions.status === 400, 'lebih dari 10 opsi ditolak')

  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([
    ['soal', 'opsi_a', 'opsi_b', 'opsi_c', 'kunci', 'bobot'],
    ['Ibu kota Indonesia?', 'Jakarta', 'Bandung', 'Surabaya', 'A', '2'],
    ['2 + 3 = ...', '4', '5', '6', 'B', '1'],
    ['Soal tanpa kunci', 'satu', 'dua', 'tiga', 'Z', '1'],
  ])
  XLSX.utils.book_append_sheet(workbook, sheet, 'Soal')
  const xlsxBuffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })
  const uploadForm = new FormData()
  uploadForm.append(
    'file',
    new Blob([xlsxBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'soal.xlsx',
  )
  const importResponse = await fetch(`${BASE}/api/teacher/exams/${optionExamId}/questions/import`, {
    method: 'POST',
    headers: { cookie: teacher.cookieHeader(), 'x-csrf-token': teacher.csrf },
    body: uploadForm,
  })
  const importData = await importResponse.json()
  assert(
    importResponse.status === 200 && importData.created === 2 && importData.skipped === 1,
    'impor soal dari Excel: 2 valid, 1 baris bermasalah dilewati',
  )

  const afterImport = await teacher.json(`/api/teacher/exams/${optionExamId}`)
  const capital = afterImport.data.questions.find((q) => q.body === 'Ibu kota Indonesia?')
  assert(
    !!capital && capital.options.length === 3 && capital.points === 2,
    'hasil impor Excel tersimpan lengkap (opsi, bobot, kunci)',
  )

  const published = await teacher.json(`/api/teacher/exams/${examId}/publish`, { json: {} })
  assert(published.status === 200 && published.data.status === 'published', 'ujian dibuka')

  const editorPage = await teacher.page(`/teacher/exams/${examId}`)
  assert(editorPage.status === 200 && editorPage.html.includes('Ulangan Uji Otomatis'), 'editor ujian tampil')

  const monitorPage = await teacher.page(`/teacher/exams/${examId}/monitor`)
  assert(monitorPage.status === 200 && monitorPage.html.includes('Budi Santoso'), 'halaman monitor memuat peserta')

  // token CSRF guru dipakai untuk client siswa? Tidak — login ulang memberi token baru.
  const student = new Client('siswa')
  await student.login('siswa1', 'siswa12345', 'siswa12345b')
  const studentHome = await student.page('/student')
  assert(studentHome.status === 200 && studentHome.html.includes('Ulangan Uji Otomatis'), 'ujian tampil di dashboard siswa')

  const wrongNext = await student.req('/login', {
    form: { username: 'siswa1', password: 'siswa12345b', next: '/teacher/exams' },
  })
  assert(
    wrongNext.status === 303 && wrongNext.headers.get('location') === '/student',
    'login siswa tidak mengarahkan ke halaman guru',
  )

  const roleDenied = await student.req('/teacher')
  assert(
    roleDenied.status === 303 && (roleDenied.headers.get('location') ?? '').startsWith('/student?flash=error'),
    'siswa yang membuka halaman guru dikembalikan ke dasbor, bukan halaman kosong',
  )

  const examList = await student.json('/api/student/exams')
  assert(examList.status === 200 && examList.data.exams.length === 1, 'API daftar ujian siswa')

  const started = await student.json(`/api/student/exams/${examId}/start`, { json: {} })
  assert(started.status === 200 && started.data.questions.length === 2, 'siswa memulai ujian dan menerima soal')
  assert(
    started.data.questions.every((q) => q.options.every((o) => o.is_correct === undefined)),
    'kunci jawaban tidak dikirim ke siswa',
  )

  const attemptId = started.data.attempt_id
  const q1Options = started.data.questions.find((q) => q.id === q1.data.question_id).options
  const q2Options = started.data.questions.find((q) => q.id === q2.data.question_id).options

  const save1 = await student.json(`/api/student/attempts/${attemptId}/answers/${q1.data.question_id}`, {
    method: 'PUT',
    json: { option_id: q1Options.find((o) => o.body === '4').id, is_flagged: 0, client_version: 1 },
  })
  assert(save1.status === 200 && save1.data.applied === true, 'autosave jawaban pertama')

  const stale = await student.json(`/api/student/attempts/${attemptId}/answers/${q1.data.question_id}`, {
    method: 'PUT',
    json: { option_id: q1Options[0].id, is_flagged: 0, client_version: 0 },
  })
  assert(stale.status === 200 && stale.data.applied === false, 'versi klien lama tidak menimpa jawaban baru')

  const flagOnly = await student.json(`/api/student/attempts/${attemptId}/answers/${q1.data.question_id}`, {
    method: 'PUT',
    json: { option_id: null, is_flagged: 1, client_version: 3 },
  })
  assert(flagOnly.status === 200 && flagOnly.data.applied === true, 'menandai ragu-ragu tanpa mengirim ulang jawaban')

  await student.json(`/api/student/attempts/${attemptId}/answers/${q2.data.question_id}`, {
    method: 'PUT',
    json: { option_id: q2Options[0].id, is_flagged: 0, client_version: 2 },
  })

  const violation = await student.json(`/api/student/attempts/${attemptId}/violations`, {
    json: { type: 'tab_hidden', occurred_at: Date.now(), duration_ms: 4200 },
  })
  assert(violation.status === 200 && violation.data.violation_count === 1, 'pelanggaran pindah tab tercatat')

  const examPage = await student.page(`/exam/${attemptId}`)
  assert(examPage.status === 200 && examPage.html.includes('exam-config'), 'halaman ujian tampil dengan konfigurasi klien')

  const heartbeat = await student.json(`/api/student/attempts/${attemptId}/heartbeat`, { json: {} })
  assert(heartbeat.status === 200 && typeof heartbeat.data.remaining_ms === 'number', 'heartbeat mengembalikan sisa waktu')

  const submitted = await student.json(`/api/student/attempts/${attemptId}/submit`, { json: {} })
  assert(submitted.status === 200 && submitted.data.score === 25, 'nilai dihitung server (25 dari bobot 1/4)')

  const resultPage = await student.page(`/exam/${attemptId}/hasil`)
  assert(resultPage.status === 200 && resultPage.html.includes('25'), 'halaman hasil siswa menampilkan nilai')

  const blocked = await student.json(`/api/student/exams/${examId}/start`, { json: {} })
  assert(blocked.status === 400 && blocked.data.code === 'need_grant', 'mengulang butuh izin guru')

  const results = await teacher.json(`/api/teacher/exams/${examId}/results`)
  assert(results.status === 200 && results.data.stats.submitted === 1, 'guru melihat hasil terkumpul')

  const csv = await teacher.req(`/teacher/exams/${examId}/results?format=csv`)
  const csvText = await csv.text()
  assert(csv.status === 200 && csvText.includes('Budi Santoso'), 'ekspor CSV berisi peserta')
  assert(csvText.split(String.fromCharCode(13)).join('').split(String.fromCharCode(10))[0].includes('Nama;Username'), 'ekspor CSV memakai titik koma')

  const filteredMonitor = await teacher.json(`/api/teacher/exams/${examId}/monitor?q=Budi`)
  assert(
    filteredMonitor.status === 200 && filteredMonitor.data.rows.length === 1,
    'monitor bisa dicari berdasarkan nama',
  )

  const filteredResultsPage = await teacher.page(`/teacher/exams/${examId}/results?q=Budi`)
  assert(
    filteredResultsPage.html.includes('Budi Santoso') && !filteredResultsPage.html.includes('Sari Dewi'),
    'halaman hasil menyaring berdasarkan nama',
  )

  const xlsxExport = await teacher.req(`/teacher/exams/${examId}/results?format=xlsx`)
  const xlsxBytes = new Uint8Array(await xlsxExport.arrayBuffer())
  assert(
    xlsxExport.status === 200 &&
      String(xlsxExport.headers.get('content-type') || '').includes('spreadsheetml') &&
      xlsxBytes[0] === 0x50 &&
      xlsxBytes[1] === 0x4b,
    'ekspor hasil berformat Excel (.xlsx)',
  )

  const grant = await teacher.json(`/api/teacher/exams/${examId}/retakes`, {
    json: { student_id: siswa.data.user_id },
  })
  assert(grant.status === 200, 'guru memberi izin mengulang')

  const retryStart = await student.json(`/api/student/exams/${examId}/start`, { json: {} })
  assert(retryStart.status === 200 && retryStart.data.attempt_number === 2, 'percobaan kedua dimulai')

  const retryId = retryStart.data.attempt_id
  const retryQ1 = retryStart.data.questions.find((q) => q.id === q1.data.question_id).options
  await student.json(`/api/student/attempts/${retryId}/answers/${q1.data.question_id}`, {
    method: 'PUT',
    json: { option_id: retryQ1.find((o) => o.body === '4').id, is_flagged: 0, client_version: 1 },
  })
  const retryQ2 = retryStart.data.questions.find((q) => q.id === q2.data.question_id).options
  await student.json(`/api/student/attempts/${retryId}/answers/${q2.data.question_id}`, {
    method: 'PUT',
    json: { option_id: retryQ2.find((o) => o.body === '9').id, is_flagged: 0, client_version: 2 },
  })
  const retrySubmit = await student.json(`/api/student/attempts/${retryId}/submit`, { json: {} })
  assert(retrySubmit.data.score === 100, 'percobaan kedua mendapat nilai 100')

  const resultsAfter = await teacher.json(`/api/teacher/exams/${examId}/results`)
  const budi = resultsAfter.data.rows.find((r) => r.username === 'siswa1')
  assert(budi && budi.best_score === 100 && budi.attempts === 2, 'nilai resmi memakai nilai tertinggi')

  const attemptDetail = await teacher.page(`/teacher/attempts/${retryId}`)
  assert(attemptDetail.status === 200 && attemptDetail.html.includes('Log pelanggaran'), 'detail percobaan guru tampil')

  const violationId = (await teacher.json(`/api/teacher/attempts/${attemptId}`)).data.violations[0].id
  const dismissed = await teacher.json(`/api/teacher/violations/${violationId}`, {
    method: 'PATCH',
    json: { dismissed: true },
  })
  assert(dismissed.status === 200, 'pelanggaran dapat diabaikan guru')

  const adminPage = await admin.page('/admin/exams')
  assert(adminPage.status === 200 && adminPage.html.includes('Ulangan Uji Otomatis'), 'admin melihat semua ujian')

  const deleted = await admin.json(`/api/admin/exams/${examId}`, { method: 'DELETE' })
  assert(deleted.status === 200, 'admin menghapus ujian beserta datanya')

  const remaining = await admin.json('/api/admin/users')
  assert(remaining.status === 200 && remaining.data.users.length >= 4, 'daftar pengguna tetap utuh')

  console.log('\nSEMUA UJI LULUS')
}

run().catch((err) => {
  console.error('\n' + err.message)
  process.exit(1)
})
