// Ambil tangkapan layar untuk review desain. Jalankan setelah `wrangler dev` hidup.
import { spawn } from 'node:child_process'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787'
const OUT = 'review-shots'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PROFILE = path.resolve('.chrome-shot-profile')

class Client {
  constructor() {
    this.cookies = new Map()
    this.csrf = ''
  }
  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }
  store(res) {
    const list = res.headers.getSetCookie ? res.headers.getSetCookie() : []
    for (const raw of list) {
      const [pair] = raw.split(';')
      const idx = pair.indexOf('=')
      const key = pair.slice(0, idx).trim()
      const value = pair.slice(idx + 1).trim()
      if (!value) this.cookies.delete(key)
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
      body = new URLSearchParams(options.form).toString()
    }
    const res = await fetch(BASE + path, { method: options.method || (body ? 'POST' : 'GET'), headers, body, redirect: 'manual' })
    this.store(res)
    return res
  }
  async page(path) {
    const res = await this.req(path)
    const html = await res.text()
    const m = html.match(/name="csrf-token" content="([^"]*)"/)
    if (m) this.csrf = m[1]
    return { status: res.status, html }
  }
  async login(username, password) {
    const res = await this.req('/login', { form: { username, password } })
    if (res.status !== 303) throw new Error('login gagal ' + username + ': ' + res.status)
    return this.page('/akun/password')
  }
  async json(path, options = {}) {
    const res = await this.req(path, options)
    const text = await res.text()
    let data
    try { data = JSON.parse(text) } catch { data = { raw: text.slice(0, 300) } }
    return { status: res.status, data }
  }
}

const wib = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 16)

class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = [] }
  static async open(url) {
    const ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true })
      ws.addEventListener('error', reject, { once: true })
    })
    const cdp = new Cdp(ws)
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id && cdp.pending.has(msg.id)) {
        const { resolve, reject } = cdp.pending.get(msg.id)
        cdp.pending.delete(msg.id)
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
      } else if (msg.method) {
        cdp.events.push(msg)
      }
    })
    return cdp
  }
  send(method, params = {}) {
    const id = ++this.id
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout ' + method)) } }, 20000)
    })
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const main = async () => {
  await mkdir(OUT, { recursive: true })

  // ---------- siapkan data demo ----------
  const admin = new Client()
  await admin.login('admin', 'adminbaru123')
  const classes = await admin.json('/api/admin/classes')
  let classId = classes.data.classes.find((c) => c.name === 'Kelas Uji')?.id
  if (!classId) {
    const created = await admin.json('/api/admin/classes', { json: { name: 'Kelas Uji' } })
    classId = created.data.id
  }
  const subjects = await admin.json('/api/admin/subjects')
  let subjectId = subjects.data.subjects.find((s) => s.name === 'Matematika')?.id
  if (!subjectId) {
    const created = await admin.json('/api/admin/subjects', { json: { name: 'Matematika' } })
    subjectId = created.data.id
  }

  const teacher = new Client()
  await teacher.login('guru1', 'guru12345b')

  const teacherExams = await teacher.json('/api/teacher/exams')
  if (!teacherExams.data.exams.length) {
    const exam = await teacher.json('/api/teacher/exams', {
      json: {
        title: 'Ulangan Harian: Pecahan dan Desimal',
        subject_id: subjectId,
        instructions: 'Baca setiap soal dengan teliti. Jawaban tersimpan otomatis; jangan menutup tab sebelum menekan Selesai.',
        duration_minutes: 45,
        starts_at: wib(Date.now() - 10 * 60_000),
        ends_at: wib(Date.now() + 3 * 3600_000),
        classes: [classId],
        show_result: true,
        shuffle_questions: true,
        shuffle_options: true,
        max_violations: 3,
        violation_action: 'warn',
      },
    })
    const examId = exam.data.exam_id
    const samples = [
      ['Hasil dari 3/4 + 1/8 adalah …', ['7/8', '4/12', '3/12', '5/8'], 0],
      ['Bentuk desimal dari 5/8 adalah …', ['0,625', '0,58', '6,25', '0,85'], 0],
      ['Manakah bilangan terbesar?', ['0,7', '3/5', '0,68', '2/3'], 0],
      ['Nilai 0,45 jika ditulis sebagai pecahan paling sederhana adalah …', ['9/20', '45/100', '4/5', '9/10'], 0],
      ['Hasil 2,5 × 0,4 adalah …', ['1,0', '0,1', '10', '0,01'], 0],
    ]
    for (const [body, options, correct] of samples) {
      await teacher.json(`/api/teacher/exams/${examId}/questions`, {
        json: {
          body,
          points: 1,
          options: options.map((text, index) => ({ body: text, is_correct: index === correct })),
        },
      })
    }
    await teacher.json(`/api/teacher/exams/${examId}/publish`, { json: {} })

    const draft = await teacher.json('/api/teacher/exams', {
      json: {
        title: 'Latihan Bangun Ruang',
        subject_id: subjectId,
        instructions: 'Latihan mandiri sebelum ulangan.',
        duration_minutes: 30,
        starts_at: wib(Date.now() + 24 * 3600_000),
        ends_at: wib(Date.now() + 26 * 3600_000),
        classes: [classId],
      },
    })
    await teacher.json(`/api/teacher/exams/${draft.data.exam_id}/questions`, {
      json: {
        body: 'Volume kubus dengan sisi 4 cm adalah …',
        points: 1,
        options: [{ body: '16 cm³' }, { body: '64 cm³', is_correct: true }, { body: '48 cm³' }],
      },
    })
    await teacher.json(`/api/teacher/exams/${draft.data.exam_id}/publish`, { json: {} })
  }

  const exams = (await teacher.json('/api/teacher/exams')).data.exams
  const mainExam = exams.find((e) => e.title.startsWith('Ulangan Harian'))

  // siswa mengerjakan sebagian
  const student = new Client()
  await student.login('siswa1', 'siswa12345b')
  await student.page('/student')
  const list = await student.json('/api/student/exams')
  const studentExam = list.data.exams.find((e) => e.id === mainExam.id)
  let attemptId = studentExam?.active_attempt_id
  if (!attemptId) {
    let start = await student.json(`/api/student/exams/${mainExam.id}/start`, { json: {} })
    if (start.status !== 200) {
      const students = (await admin.json('/api/admin/users?role=student')).data.users
      const siswa1User = students.find((u) => u.username === 'siswa1')
      if (siswa1User) {
        await admin.json(`/api/teacher/exams/${mainExam.id}/retakes`, {
          json: { student_id: siswa1User.id },
        })
      }
      start = await student.json(`/api/student/exams/${mainExam.id}/start`, { json: {} })
    }
    if (start.status !== 200) throw new Error('gagal memulai ujian: ' + JSON.stringify(start.data))
    attemptId = start.data.attempt_id
    const questions = start.data.questions
    for (let i = 0; i < Math.min(3, questions.length); i++) {
      await student.json(`/api/student/attempts/${attemptId}/answers/${questions[i].id}`, {
        method: 'PUT',
        json: { option_id: questions[i].options[0].id, is_flagged: i === 2 ? 1 : 0, client_version: i + 1 },
      })
    }
  }

  // ---------- chrome ----------
  await rm(PROFILE, { recursive: true, force: true }).catch(() => {})
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--remote-debugging-port=9223',
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    'about:blank',
  ], { stdio: 'ignore' })

  let target
  for (let i = 0; i < 40; i++) {
    await sleep(500)
    try {
      const res = await fetch('http://127.0.0.1:9223/json/list')
      const pages = await res.json()
      target = pages.find((p) => p.type === 'page')
      if (target?.webSocketDebuggerUrl) break
    } catch {}
  }
  if (!target) throw new Error('chrome tidak siap')

  const cdp = await Cdp.open(target.webSocketDebuggerUrl)
  await cdp.send('Page.enable')
  await cdp.send('Network.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  const setSession = async (client, role) => {
    await cdp.send('Network.clearBrowserCookies')
    const cookie = client.cookies.get('lembar_session')
    await cdp.send('Network.setCookie', { name: 'lembar_session', value: cookie, url: BASE, httpOnly: true, sameSite: 'Lax' })
  }

  const shot = async (name, path, opts = {}) => {
    const width = opts.width || 1440
    const height = opts.height || 1000
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 })
    await cdp.send('Page.navigate', { url: BASE + path })
    await sleep(opts.wait || 1800)
    const result = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    await writeFile(`${OUT}/${name}.png`, Buffer.from(result.data, 'base64'))
    console.log('shot', name)
  }

  // login (anonim)
  await cdp.send('Network.clearBrowserCookies')
  await shot('01-login', '/login', { wait: 2200 })

  await setSession(admin)
  await shot('02-admin-dashboard', '/admin')
  await shot('03-admin-users', '/admin/users')
  await shot('04-admin-data', '/admin/data')

  await setSession(teacher)
  await shot('05-teacher-exams', '/teacher')
  await shot('06-teacher-editor', `/teacher/exams/${mainExam.id}`, { height: 1200 })
  await shot('07-teacher-monitor', `/teacher/exams/${mainExam.id}/monitor`)
  await shot('08-teacher-results', `/teacher/exams/${mainExam.id}/results`)

  await setSession(student)
  await shot('09-student-dashboard', '/student')
  await shot('10-exam-desktop', `/exam/${attemptId}`, { wait: 2400 })
  await shot('11-exam-mobile', `/exam/${attemptId}`, { width: 420, height: 900, wait: 2000 })

  // selesaikan untuk halaman hasil
  await student.json(`/api/student/attempts/${attemptId}/submit`, { json: {} })
  await shot('12-student-result', `/exam/${attemptId}/hasil`)

  chrome.kill()
  console.log('selesai')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
