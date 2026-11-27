import { Hono } from 'hono'
import type { AppEnv } from './types'
import { loadUser, requireAuth, requireRole } from './middleware/auth'
import { csrfGuard, securityHeaders } from './middleware/csrf'
import authRoutes from './routes/auth'
import adminRoutes from './routes/admin'
import teacherRoutes from './routes/teacher'
import studentRoutes from './routes/student'
import { ErrorPage } from './views/auth'
import { homeFor } from './views/layout'

const app = new Hono<AppEnv>()

app.use('*', securityHeaders)
app.use('*', loadUser)
app.use('*', csrfGuard)

/* halaman dan API publik */
app.route('/', authRoutes)

/* area terproteksi */
app.use('/akun/*', requireAuth)
app.use('/admin', requireAuth, requireRole('admin'))
app.use('/admin/*', requireAuth, requireRole('admin'))
app.use('/api/admin/*', requireAuth, requireRole('admin'))

app.use('/teacher', requireAuth, requireRole('teacher', 'admin'))
app.use('/teacher/*', requireAuth, requireRole('teacher', 'admin'))
app.use('/api/teacher/*', requireAuth, requireRole('teacher', 'admin'))

app.use('/student', requireAuth, requireRole('student'))
app.use('/student/*', requireAuth, requireRole('student'))
app.use('/exam/*', requireAuth, requireRole('student'))
app.use('/api/student/*', requireAuth, requireRole('student'))

app.route('/', adminRoutes)
app.route('/', teacherRoutes)
app.route('/', studentRoutes)

app.get('/', (c) => {
  const user = c.get('user')
  if (!user) return c.redirect('/login', 303)
  return c.redirect(homeFor(user.role), 303)
})

app.get('/kesehatan', (c) => c.json({ ok: true, at: Date.now() }))

app.notFound((c) => {
  const user = c.get('user')
  return c.html(
    <ErrorPage
      user={user}
      csrf={c.get('csrf')}
      status={404}
      title="Halaman tidak ditemukan"
      message="Alamat yang kamu buka tidak tersedia. Periksa tautan atau kembali ke dasbor."
    />,
    404,
  )
})

app.onError((err, c) => {
  const requestId = crypto.randomUUID()
  console.error(`[${requestId}] ${c.req.method} ${new URL(c.req.url).pathname}`, err)
  const user = c.get('user')
  if (new URL(c.req.url).pathname.startsWith('/api/')) {
    return c.json({ error: 'Terjadi kesalahan di server.', request_id: requestId }, 500)
  }
  return c.html(
    <ErrorPage
      user={user}
      csrf={c.get('csrf')}
      status={500}
      title="Terjadi kesalahan"
      message={`Permintaan gagal diproses. Sertakan ID ${requestId} bila menghubungi admin.`}
    />,
    500,
  )
})

export default app
