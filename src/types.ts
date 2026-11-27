export type Role = 'admin' | 'teacher' | 'student'

export type Bindings = {
  DB: D1Database
  ASSETS: Fetcher
}

export type CurrentUser = {
  id: string
  username: string
  full_name: string
  role: Role
  class_id: string | null
  class_name: string | null
  must_change_password: number
}

export type AppEnv = {
  Bindings: Bindings
  Variables: {
    user: CurrentUser | null
    csrf: string
  }
}

export type Flash = { tone: 'ok' | 'error' | 'info'; text: string } | null
