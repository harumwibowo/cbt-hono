import type { CurrentUser, Flash } from '../types'
import { Layout, Notice } from './layout'

export function LoginPage(props: {
  error?: string | null
  username?: string
  next?: string
  flash?: Flash
}) {
  return (
    <html lang="id">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>Masuk · LEMBAR</title>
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
        <div class="login-shell">
          <section class="login-board">
            <div class="login-brand">
              <span class="login-wordmark">Lembar</span>
              <span class="login-kicker">Ujian online sekolah</span>
            </div>

            <p class="login-quote">
              Satu tempat untuk menyusun soal, mengawasi ujian, dan <em>menilai</em> tanpa
              kehilangan satu jawaban pun.
            </p>

            <p class="login-note">
              Jawaban siswa tersimpan otomatis. Kalau koneksi terputus, jawaban menunggu di
              perangkat dan dikirim ulang saat jaringan pulih.
            </p>

            <div class="login-meta">
              <span>Pilihan ganda</span>
              <span>Autosave</span>
              <span>Catatan pelanggaran</span>
              <span>Cloudflare Workers + D1</span>
            </div>
          </section>

          <section class="login-panel">
            <form class="login-form" method="post" action="/login" autocomplete="on">
              <h1 class="login-title">Masuk ke akun</h1>
              <p class="login-sub">Gunakan username dan password yang diberikan sekolah.</p>

              {props.flash ? <Notice tone={props.flash.tone}>{props.flash.text}</Notice> : null}
              {props.error ? <Notice tone="error">{props.error}</Notice> : null}

              <input type="hidden" name="next" value={props.next ?? ''} />

              <div class="field">
                <label class="label" for="username">
                  Username
                </label>
                <input
                  class="input"
                  id="username"
                  name="username"
                  type="text"
                  required
                  autocomplete="username"
                  autocapitalize="none"
                  spellcheck={false}
                  value={props.username ?? ''}
                  autofocus
                />
              </div>

              <div class="field">
                <label class="label" for="password">
                  Password
                </label>
                <input
                  class="input"
                  id="password"
                  name="password"
                  type="password"
                  required
                  autocomplete="current-password"
                />
              </div>

              <button class="btn btn-block" type="submit">
                Masuk
              </button>

              <p class="login-foot">
                Lupa password? Hubungi admin sekolah untuk reset. Setelah login pertama, ganti
                password bawaan.
              </p>
            </form>
          </section>
        </div>
        <script src="/assets/ui.js" defer></script>
      </body>
    </html>
  )
}

export function AccountPage(props: { user: CurrentUser; csrf: string; flash?: Flash }) {
  return (
    <Layout title="Akun" user={props.user} csrf={props.csrf} flash={props.flash} active="/akun/password">
      <div class="page-head">
        <div class="page-head-main">
          <h1 class="display">Akun dan password</h1>
          <p class="lead">
            Kamu masuk sebagai <strong>{props.user.username}</strong> ({props.user.full_name}).
            Ganti password bila masih memakai bawaan sekolah.
          </p>
        </div>
      </div>

      <div class="split">
        <section class="panel">
          <div class="panel-head">
            <h2 class="panel-title">Ganti password</h2>
          </div>
          <form method="post" action="/akun/password" class="form-grid">
            <input type="hidden" name="csrf" value={props.csrf} />
            <div class="field">
              <label class="label" for="current">
                Password sekarang
              </label>
              <input class="input" id="current" name="current" type="password" required autocomplete="current-password" />
            </div>
            <div class="field">
              <label class="label" for="next">
                Password baru
              </label>
              <input class="input" id="next" name="next" type="password" required minlength={8} autocomplete="new-password" />
              <span class="hint">Minimal 8 karakter. Gunakan kombinasi huruf dan angka.</span>
            </div>
            <div class="field">
              <label class="label" for="confirm">
                Ulangi password baru
              </label>
              <input class="input" id="confirm" name="confirm" type="password" required minlength={8} autocomplete="new-password" />
            </div>
            <div class="form-actions">
              <button class="btn" type="submit">
                Simpan password
              </button>
            </div>
          </form>
        </section>

        <aside class="split-aside">
          <div class="panel panel-flat">
            <div class="panel-head">
              <h2 class="panel-title">Detail akun</h2>
            </div>
            <dl class="stack-sm">
              <div>
                <div class="faint">Nama lengkap</div>
                <div>{props.user.full_name}</div>
              </div>
              <div>
                <div class="faint">Username</div>
                <div>{props.user.username}</div>
              </div>
              <div>
                <div class="faint">Peran</div>
                <div>{props.user.role === 'admin' ? 'Admin' : props.user.role === 'teacher' ? 'Guru' : 'Siswa'}</div>
              </div>
              {props.user.class_name ? (
                <div>
                  <div class="faint">Kelas</div>
                  <div>{props.user.class_name}</div>
                </div>
              ) : null}
            </dl>
          </div>
        </aside>
      </div>
    </Layout>
  )
}

export function ErrorPage(props: {
  user: CurrentUser | null
  csrf?: string
  title: string
  message: string
  status: number
}) {
  return (
    <Layout title={props.title} user={props.user} csrf={props.csrf}>
      <div class="page-head">
        <div class="page-head-main">
          <h1 class="display">{props.title}</h1>
          <p class="lead">{props.message}</p>
        </div>
      </div>
      <p>
        <a class="btn btn-ghost" href={props.user ? '/' : '/login'}>
          Kembali
        </a>
      </p>
    </Layout>
  )
}
