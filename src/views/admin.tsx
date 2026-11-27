import type { CurrentUser, Flash } from '../types'
import { Layout, PageHead, Empty, State, Notice } from './layout'
import { fmtDateTime } from '../lib/time'
import { roleLabel } from './layout'

type AdminStats = {
  users: number
  teachers: number
  students: number
  admins: number
  classes: number
  subjects: number
  exams: number
  publishedExams: number
  attempts: number
  submitted: number
  answers: number
  violations: number
  auditLogs: number
}

export type AdminExamRow = {
  id: string
  title: string
  status: 'draft' | 'published' | 'closed'
  teacher_name: string
  subject_name: string | null
  class_names: string | null
  starts_at: number
  ends_at: number
  question_count: number
  attempt_count: number
}

export function AdminDashboardPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  stats: AdminStats
  exams: AdminExamRow[]
}) {
  const s = props.stats
  return (
    <Layout title="Ringkasan admin" user={props.user} csrf={props.csrf} flash={props.flash} active="/admin">
      <PageHead
        title="Ringkasan sekolah"
        lead="Data master, akun, dan seluruh ujian. Hapus data lama secara manual agar database tetap ringan."
        meta={
          <>
            <span>{s.users} akun</span>
            <span>{s.exams} ujian</span>
            <span>{s.submitted} percobaan terkumpul</span>
          </>
        }
        actions={
          <>
            <a class="btn btn-ghost" href="/admin/users">
              Kelola pengguna
            </a>
            <a class="btn" href="/admin/data">
              Data master
            </a>
          </>
        }
      />

      <div class="stat-row">
        <div class="stat">
          <div class="stat-value">{s.students}</div>
          <div class="stat-label">Siswa aktif terdaftar</div>
        </div>
        <div class="stat">
          <div class="stat-value">{s.teachers}</div>
          <div class="stat-label">Guru</div>
        </div>
        <div class="stat">
          <div class="stat-value">{s.classes}</div>
          <div class="stat-label">Kelas · {s.subjects} mapel</div>
        </div>
        <div class="stat">
          <div class="stat-value">{s.publishedExams}</div>
          <div class="stat-label">Ujian dibuka dari {s.exams}</div>
        </div>
      </div>

      <div class="split">
        <div class="stack">
          <section>
            <div class="section-head">
              <h2 class="section-title">Ujian terbaru</h2>
              <a class="faint" href="/admin/exams">
                Semua ujian
              </a>
            </div>
            {props.exams.length ? (
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Ujian</th>
                      <th>Status</th>
                      <th class="num">Soal</th>
                      <th class="num">Percobaan</th>
                      <th>Dibuka</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.exams.map((exam) => (
                      <tr>
                        <td>
                          <a class="table-title" href={`/admin/exams?q=${encodeURIComponent(exam.title)}`}>
                            {exam.title}
                          </a>
                          <span class="cell-sub">
                            {exam.teacher_name} · {exam.class_names ?? 'tanpa kelas'}
                          </span>
                        </td>
                        <td>
                          <State
                            tone={exam.status === 'draft' ? 'draft' : exam.status === 'published' ? 'published' : 'closed'}
                            label={exam.status === 'draft' ? 'Draf' : exam.status === 'published' ? 'Dibuka' : 'Ditutup'}
                          />
                        </td>
                        <td class="num">{exam.question_count}</td>
                        <td class="num">{exam.attempt_count}</td>
                        <td class="faint">{fmtDateTime(exam.starts_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="Belum ada ujian">
                <p>Guru membuat ujian dari dasbornya masing-masing.</p>
              </Empty>
            )}
          </section>

          <section>
            <div class="section-head">
              <h2 class="section-title">Isi database</h2>
              <span class="faint">D1 · tanpa penghapusan otomatis</span>
            </div>
            <div class="table-wrap">
              <table class="table">
                <tbody>
                  <tr>
                    <th>Percobaan ujian</th>
                    <td class="num">{s.attempts}</td>
                    <td class="faint">{s.submitted} sudah dikumpulkan</td>
                  </tr>
                  <tr>
                    <th>Jawaban tersimpan</th>
                    <td class="num">{s.answers}</td>
                    <td class="faint">satu baris per soal per percobaan</td>
                  </tr>
                  <tr>
                    <th>Catatan pelanggaran</th>
                    <td class="num">{s.violations}</td>
                    <td class="faint">log teknis browser</td>
                  </tr>
                  <tr>
                    <th>Audit log</th>
                    <td class="num">{s.auditLogs}</td>
                    <td class="faint">hapus data, izin ulang, reset password</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="hint" style="margin-top:12px">
              Ekspor hasil ujian ke Excel sebelum menghapus. Penghapusan ujian juga menghapus soal,
              jawaban, dan log pelanggarannya.
            </p>
          </section>
        </div>

        <aside class="split-aside">
          <section class="panel">
            <div class="panel-head">
              <h2 class="panel-title">Alur singkat</h2>
            </div>
            <div class="stack-sm">
              <div>
                <div class="faint">Langkah 1</div>
                <div>Tambahkan kelas dan mata pelajaran.</div>
              </div>
              <div>
                <div class="faint">Langkah 2</div>
                <div>Buat akun guru dan siswa. Import CSV mempercepat pembuatan akun siswa maupun guru.</div>
              </div>
              <div>
                <div class="faint">Langkah 3</div>
                <div>Guru menyusun soal, membuka ujian, lalu memantau hasil.</div>
              </div>
            </div>
            <div class="form-actions" style="margin-top:16px">
              <a class="btn btn-ghost btn-sm" href="/admin/users#import">
                Import pengguna
              </a>
            </div>
          </section>

          <section class="panel panel-flat">
            <div class="panel-head">
              <h2 class="panel-title">Keamanan akun</h2>
            </div>
            <p class="faint">
              Password disimpan sebagai hash PBKDF2. Akun admin awal wajib mengganti password saat
              login pertama. Pengguna nonaktif tetap menyimpan riwayat ujiannya.
            </p>
          </section>
        </aside>
      </div>
    </Layout>
  )
}

export type AdminUserRow = {
  id: string
  username: string
  full_name: string
  role: 'admin' | 'teacher' | 'student'
  class_id: string | null
  class_name: string | null
  is_active: number
  must_change_password: number
  created_at: number
}

export function AdminUsersPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  users: AdminUserRow[]
  classes: { id: string; name: string }[]
  filterRole: string
  query: string
  importSummary?: string | null
}) {
  return (
    <Layout
      title="Pengguna"
      user={props.user}
      csrf={props.csrf}
      flash={props.flash}
      active="/admin/users"
      wide
      scripts={['/assets/import.js']}
    >
      <PageHead
        title="Pengguna"
        lead="Kelola akun guru, siswa, dan admin. Username unik dan tidak membedakan huruf besar-kecil."
        meta={
          <>
            <span>{props.users.length} akun ditampilkan</span>
            <span>Nonaktifkan akun agar tidak bisa login tanpa menghapus riwayat</span>
          </>
        }
      />

      <div class="split">
        <div class="stack">
          <section>
            <div class="section-head">
              <h2 class="section-title">Daftar akun</h2>
              <form method="get" action="/admin/users" class="page-actions">
                <input class="input input-sm" type="search" name="q" value={props.query} placeholder="Cari nama atau username" />
                <select class="select input-sm" name="role">
                  <option value="">Semua peran</option>
                  <option value="student" selected={props.filterRole === 'student'}>
                    Siswa
                  </option>
                  <option value="teacher" selected={props.filterRole === 'teacher'}>
                    Guru
                  </option>
                  <option value="admin" selected={props.filterRole === 'admin'}>
                    Admin
                  </option>
                </select>
                <button class="btn btn-ghost btn-sm" type="submit">
                  Saring
                </button>
              </form>
            </div>

            {props.users.length ? (
              <div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Nama</th>
                      <th>Peran</th>
                      <th>Kelas</th>
                      <th>Status</th>
                      <th class="actions">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.users.map((row) => (
                      <tr>
                        <td>
                          <a class="table-title" href={`/admin/users/${row.id}`}>
                            {row.full_name}
                          </a>
                          <span class="cell-sub">{row.username}</span>
                        </td>
                        <td>{roleLabel(row.role)}</td>
                        <td class="faint">{row.class_name ?? '—'}</td>
                        <td>
                          {row.is_active === 1 ? (
                            <State tone="published" label="Aktif" />
                          ) : (
                            <State tone="closed" label="Nonaktif" />
                          )}
                          {row.must_change_password === 1 ? (
                            <span class="cell-sub">perlu ganti password</span>
                          ) : null}
                        </td>
                        <td class="actions">
                          <a class="btn btn-ghost btn-sm" href={`/admin/users/${row.id}`}>
                            Kelola
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p class="faint">Tidak ada akun yang cocok dengan pencarian.</p>
            )}
          </section>

          <section class="panel" id="import">
            <div class="panel-head">
              <h2 class="panel-title">Import pengguna dari CSV</h2>
              <span class="panel-note">siswa dan guru</span>
            </div>
            {props.importSummary ? <Notice tone="info">{props.importSummary}</Notice> : null}
            <form method="post" action="/admin/users/import" class="form-grid">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="field">
                <label class="label" for="import_role">Jenis akun</label>
                <select class="select" id="import_role" name="role">
                  <option value="student">Siswa (kolom kelas dipakai)</option>
                  <option value="teacher">Guru (kolom kelas diabaikan)</option>
                  <option value="auto">Ikuti kolom "peran" di CSV</option>
                </select>
              </div>
              <div class="field">
                <label class="label" for="csv">Isi CSV</label>
                <textarea
                  class="textarea"
                  id="csv"
                  name="csv"
                  rows={7}
                  placeholder={'username;nama;kelas;password;peran\nbudi;Budi Santoso;VII A;budi12345;siswa\nrina;Bu Rina;;rina12345;guru'}
                ></textarea>
                <span class="hint">
                  Pemisah kolom titik koma (;) atau koma. Baris pertama boleh header. Kolom peran opsional (siswa/guru); tanpa kolom peran,
                  semua baris mengikuti pilihan "Jenis akun". Kelas otomatis dibuat bila belum ada.
                  Password awal wajib diganti saat login pertama.
                </span>
                <span class="hint">
                  CSV besar diproses bertahap otomatis. Biarkan halaman ini terbuka sampai muncul
                  ringkasan hasil.
                </span>
              </div>
              <div class="form-actions">
                <button class="btn" type="submit">
                  Import sekarang
                </button>
              </div>
            </form>
            <div class="import-progress" id="import-progress" hidden>
              <div class="import-progress-label" id="import-progress-label"></div>
              <div class="progress-track">
                <div class="progress-fill" id="import-progress-fill"></div>
              </div>
              <div class="hint" id="import-progress-note"></div>
            </div>
          </section>
        </div>

        <aside class="split-aside">
          <section class="panel">
            <div class="panel-head">
              <h2 class="panel-title">Akun baru</h2>
            </div>
            <form method="post" action="/admin/users" class="form-grid">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="field">
                <label class="label" for="username">Username</label>
                <input class="input" id="username" name="username" required maxlength={40} autocomplete="off" />
              </div>
              <div class="field">
                <label class="label" for="full_name">Nama lengkap</label>
                <input class="input" id="full_name" name="full_name" required maxlength={120} />
              </div>
              <div class="field">
                <label class="label" for="role">Peran</label>
                <select class="select" id="role" name="role">
                  <option value="student">Siswa</option>
                  <option value="teacher">Guru</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div class="field">
                <label class="label" for="class_id">Kelas (siswa)</label>
                <select class="select" id="class_id" name="class_id">
                  <option value="">—</option>
                  {props.classes.map((k) => (
                    <option value={k.id}>{k.name}</option>
                  ))}
                </select>
              </div>
              <div class="field">
                <label class="label" for="password">Password awal</label>
                <input class="input" id="password" name="password" type="password" required minlength={8} autocomplete="new-password" />
                <span class="hint">Minimal 8 karakter. User wajib mengganti saat login pertama.</span>
              </div>
              <div class="form-actions">
                <button class="btn" type="submit">
                  Buat akun
                </button>
              </div>
            </form>
          </section>
        </aside>
      </div>
    </Layout>
  )
}

export function AdminUserEditPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  target: AdminUserRow
  classes: { id: string; name: string }[]
}) {
  const t = props.target
  return (
    <Layout title={`Akun · ${t.full_name}`} user={props.user} csrf={props.csrf} flash={props.flash} active="/admin/users">
      <PageHead
        title={t.full_name}
        lead={`@${t.username} · ${roleLabel(t.role)}`}
        meta={
          <>
            <span>Dibuat {fmtDateTime(t.created_at)}</span>
            <span>{t.is_active === 1 ? 'Aktif' : 'Nonaktif'}</span>
          </>
        }
        actions={
          <a class="btn btn-ghost" href="/admin/users">
            Kembali
          </a>
        }
      />

      <div class="split">
        <section class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Data akun</h2>
          </div>
          <form method="post" action={`/admin/users/${t.id}`} class="form-grid">
            <input type="hidden" name="csrf" value={props.csrf} />
            <div class="field">
              <label class="label" for="full_name">Nama lengkap</label>
              <input class="input" id="full_name" name="full_name" value={t.full_name} required maxlength={120} />
            </div>
            <div class="field">
              <label class="label" for="username">Username</label>
              <input class="input" id="username" name="username" value={t.username} required maxlength={40} />
            </div>
            <div class="form-grid cols-2">
              <div class="field">
                <label class="label" for="role">Peran</label>
                <select class="select" id="role" name="role">
                  <option value="student" selected={t.role === 'student'}>
                    Siswa
                  </option>
                  <option value="teacher" selected={t.role === 'teacher'}>
                    Guru
                  </option>
                  <option value="admin" selected={t.role === 'admin'}>
                    Admin
                  </option>
                </select>
              </div>
              <div class="field">
                <label class="label" for="class_id">Kelas</label>
                <select class="select" id="class_id" name="class_id">
                  <option value="">—</option>
                  {props.classes.map((k) => (
                    <option value={k.id} selected={k.id === t.class_id}>
                      {k.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label class="check">
              <input type="checkbox" name="is_active" value="1" checked={t.is_active === 1} />
              <span>
                Akun aktif
                <span class="hint">Akun nonaktif tidak bisa login, tetapi riwayat ujiannya tersimpan.</span>
              </span>
            </label>
            <div class="form-actions">
              <button class="btn" type="submit">
                Simpan perubahan
              </button>
            </div>
          </form>
        </section>

        <aside class="split-aside">
          <section class="panel">
            <div class="panel-head">
              <h2 class="panel-title">Reset password</h2>
            </div>
            <form method="post" action={`/admin/users/${t.id}/reset`} class="form-grid">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="field">
                <label class="label" for="password">Password baru</label>
                <input class="input" id="password" name="password" type="password" required minlength={8} autocomplete="new-password" />
                <span class="hint">Sampaikan password ini langsung ke pengguna. Mereka wajib menggantinya.</span>
              </div>
              <div class="form-actions">
                <button class="btn btn-danger" type="submit">
                  Reset password
                </button>
              </div>
            </form>
          </section>

          <section class="panel panel-flat">
            <div class="panel-head">
              <h2 class="panel-title">Status akun</h2>
            </div>
            <form method="post" action={`/admin/users/${t.id}/toggle`}>
              <input type="hidden" name="csrf" value={props.csrf} />
              <button class="btn btn-ghost btn-block" type="submit">
                {t.is_active === 1 ? 'Nonaktifkan akun' : 'Aktifkan akun'}
              </button>
            </form>
            <p class="hint" style="margin-top:10px">
              Penghapusan akun tidak tersedia agar riwayat ujian tidak hilang. Gunakan nonaktif.
            </p>
          </section>
        </aside>
      </div>
    </Layout>
  )
}

export function AdminDataPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  classes: { id: string; name: string; students: number; exams: number }[]
  subjects: { id: string; name: string; exams: number }[]
}) {
  return (
    <Layout title="Kelas & mapel" user={props.user} csrf={props.csrf} flash={props.flash} active="/admin/data">
      <PageHead
        title="Kelas dan mata pelajaran"
        lead="Data master yang dipakai saat membuat akun siswa dan menyusun ujian."
      />

      <div class="split">
        <div class="stack">
          <section>
            <div class="section-head">
              <h2 class="section-title">Kelas</h2>
              <span class="faint">{props.classes.length} kelas</span>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Kelas</th>
                    <th class="num">Siswa</th>
                    <th class="num">Ujian</th>
                    <th class="actions">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {props.classes.map((k) => (
                    <tr>
                      <td class="table-title">{k.name}</td>
                      <td class="num">{k.students}</td>
                      <td class="num">{k.exams}</td>
                      <td class="actions">
                        <form method="post" action={`/admin/classes/${k.id}/delete`} class="inline-form">
                          <input type="hidden" name="csrf" value={props.csrf} />
                          <button class="link-btn" type="submit" style="color:var(--pen)">
                            Hapus
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {props.classes.length === 0 ? <Empty title="Belum ada kelas" /> : null}
          </section>

          <section>
            <div class="section-head">
              <h2 class="section-title">Mata pelajaran</h2>
              <span class="faint">{props.subjects.length} mapel</span>
            </div>
            <div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Mata pelajaran</th>
                    <th class="num">Ujian</th>
                    <th class="actions">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {props.subjects.map((s) => (
                    <tr>
                      <td class="table-title">{s.name}</td>
                      <td class="num">{s.exams}</td>
                      <td class="actions">
                        <form method="post" action={`/admin/subjects/${s.id}/delete`} class="inline-form">
                          <input type="hidden" name="csrf" value={props.csrf} />
                          <button class="link-btn" type="submit" style="color:var(--pen)">
                            Hapus
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {props.subjects.length === 0 ? <Empty title="Belum ada mata pelajaran" /> : null}
          </section>
        </div>

        <aside class="split-aside">
          <section class="panel">
            <div class="panel-head">
              <h2 class="panel-title">Tambah kelas</h2>
            </div>
            <form method="post" action="/admin/classes" class="form-grid">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="field">
                <label class="label" for="class_name">Nama kelas</label>
                <input class="input" id="class_name" name="name" required maxlength={60} placeholder="VII A" />
              </div>
              <div class="form-actions">
                <button class="btn" type="submit">
                  Simpan kelas
                </button>
              </div>
            </form>
          </section>

          <section class="panel">
            <div class="panel-head">
              <h2 class="panel-title">Tambah mata pelajaran</h2>
            </div>
            <form method="post" action="/admin/subjects" class="form-grid">
              <input type="hidden" name="csrf" value={props.csrf} />
              <div class="field">
                <label class="label" for="subject_name">Nama mapel</label>
                <input class="input" id="subject_name" name="name" required maxlength={60} placeholder="Matematika" />
              </div>
              <div class="form-actions">
                <button class="btn" type="submit">
                  Simpan mapel
                </button>
              </div>
            </form>
          </section>

          <section class="panel panel-flat">
            <div class="panel-head">
              <h2 class="panel-title">Catatan</h2>
            </div>
            <p class="faint">
              Kelas yang masih dipakai ujian tidak dapat dihapus. Mapel yang dipakai ujian juga
              demikian, agar data historis tetap utuh.
            </p>
          </section>
        </aside>
      </div>
    </Layout>
  )
}

export function AdminExamsPage(props: {
  user: CurrentUser
  csrf: string
  flash?: Flash
  exams: AdminExamRow[]
  query: string
}) {
  return (
    <Layout title="Semua ujian" user={props.user} csrf={props.csrf} flash={props.flash} active="/admin/exams" wide>
      <PageHead
        title="Semua ujian"
        lead="Admin dapat menghapus ujian beserta soal, percobaan, jawaban, dan log pelanggarannya."
        meta={<span>{props.exams.length} ujian</span>}
      />

      <form method="get" action="/admin/exams" class="page-actions" style="margin-bottom:18px">
        <input class="input input-sm" type="search" name="q" value={props.query} placeholder="Cari judul atau guru" />
        <button class="btn btn-ghost btn-sm" type="submit">
          Cari
        </button>
      </form>

      {props.exams.length ? (
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Ujian</th>
                <th>Status</th>
                <th>Jadwal</th>
                <th class="num">Soal</th>
                <th class="num">Percobaan</th>
                <th class="actions">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {props.exams.map((exam) => (
                <tr>
                  <td>
                    <span class="table-title">{exam.title}</span>
                    <span class="cell-sub">
                      {exam.teacher_name} · {exam.class_names ?? 'tanpa kelas'} · {exam.subject_name ?? 'tanpa mapel'}
                    </span>
                  </td>
                  <td>
                    <State
                      tone={exam.status === 'draft' ? 'draft' : exam.status === 'published' ? 'published' : 'closed'}
                      label={exam.status === 'draft' ? 'Draf' : exam.status === 'published' ? 'Dibuka' : 'Ditutup'}
                    />
                  </td>
                  <td class="faint nowrap">{fmtDateTime(exam.starts_at)}</td>
                  <td class="num">{exam.question_count}</td>
                  <td class="num">{exam.attempt_count}</td>
                  <td class="actions">
                    <a class="btn btn-ghost btn-sm" href={`/teacher/exams/${exam.id}/results`}>
                      Hasil
                    </a>{' '}
                    <form method="post" action={`/admin/exams/${exam.id}/delete`} class="inline-form">
                      <input type="hidden" name="csrf" value={props.csrf} />
                      <button class="btn btn-danger btn-sm" type="submit">
                        Hapus
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="Tidak ada ujian" />
      )}
    </Layout>
  )
}
