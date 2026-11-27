-- 0001_init.sql — skema awal LEMBAR CBT
PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','teacher','student')),
  class_id TEXT REFERENCES classes(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                         -- sha256 dari token cookie
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  ip TEXT,
  success INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts_lookup ON login_attempts(username, created_at);
CREATE INDEX idx_login_attempts_ip ON login_attempts(ip, created_at);

CREATE TABLE classes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE subjects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE exams (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES users(id),
  subject_id TEXT REFERENCES subjects(id),
  title TEXT NOT NULL,
  instructions TEXT,
  duration_minutes INTEGER NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','closed')),
  shuffle_questions INTEGER NOT NULL DEFAULT 0,
  shuffle_options INTEGER NOT NULL DEFAULT 0,
  max_violations INTEGER NOT NULL DEFAULT 3,
  violation_action TEXT NOT NULL DEFAULT 'warn' CHECK (violation_action IN ('log','warn','auto_submit')),
  fullscreen_prompt INTEGER NOT NULL DEFAULT 1,
  show_result INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_exams_teacher ON exams(teacher_id, created_at);
CREATE INDEX idx_exams_status ON exams(status, starts_at, ends_at);

CREATE TABLE exam_classes (
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id),
  PRIMARY KEY (exam_id, class_id)
);

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  image_alt TEXT,
  points REAL NOT NULL DEFAULT 1
);
CREATE INDEX idx_questions_exam ON questions(exam_id, position);

CREATE TABLE options (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  image_alt TEXT,
  is_correct INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_options_question ON options(question_id, position);

CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  attempt_number INTEGER NOT NULL DEFAULT 1,
  started_at INTEGER NOT NULL,
  deadline_at INTEGER NOT NULL,
  submitted_at INTEGER,
  submit_reason TEXT CHECK (submit_reason IN ('manual','timeout','violation','teacher')),
  question_order TEXT,
  option_orders TEXT,
  score REAL,
  violation_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER,
  session_id TEXT,
  UNIQUE (exam_id, student_id, attempt_number)
);
CREATE INDEX idx_attempts_exam ON attempts(exam_id);
CREATE INDEX idx_attempts_student ON attempts(student_id, submitted_at);
CREATE UNIQUE INDEX idx_attempts_active ON attempts(exam_id, student_id) WHERE submitted_at IS NULL;

CREATE TABLE retake_grants (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES users(id),
  granted_by TEXT NOT NULL REFERENCES users(id),
  granted_at INTEGER NOT NULL,
  used_attempt_id TEXT REFERENCES attempts(id)
);
CREATE INDEX idx_retake_grants_lookup ON retake_grants(exam_id, student_id, used_attempt_id);

CREATE TABLE answers (
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id),
  option_id TEXT REFERENCES options(id),
  is_flagged INTEGER NOT NULL DEFAULT 0,
  client_version INTEGER NOT NULL DEFAULT 0,
  is_correct INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (attempt_id, question_id)
);
CREATE INDEX idx_answers_attempt ON answers(attempt_id);

CREATE TABLE violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  duration_ms INTEGER,
  user_agent TEXT,
  dismissed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_violations_attempt ON violations(attempt_id);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
