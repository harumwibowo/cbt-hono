# PRD: Aplikasi Ujian Online Sederhana

| Item | Detail |
|---|---|
| Versi | 1.1 (Draft) |
| Tanggal | 27 November 2026 |
| Status | Draft untuk review |

## 1. Ringkasan

Aplikasi ujian online sederhana untuk sekolah/lembaga kecil. Guru membuat ujian dan soal, siswa mengerjakan ujian secara online dengan jawaban tersimpan otomatis (autosave), dan sistem mendeteksi indikasi kecurangan berupa perpindahan atau penutupan tab. Admin mengelola pengguna dan data master.

Aplikasi berjalan sepenuhnya di Cloudflare Workers (frontend dan backend) dengan database Cloudflare D1.

## 2. Tujuan dan Non-Tujuan

### Tujuan
- Ujian dapat dibuat, dijalankan, dan dinilai tanpa alat tambahan.
- Jawaban siswa tidak hilang saat koneksi terputus atau browser tertutup.
- Guru mendapat catatan pelanggaran (pindah/tutup tab) per siswa.
- Biaya infrastruktur rendah dan deployment sederhana (satu proyek Workers).

### Non-Tujuan (di luar cakupan v1)
- Proctoring kamera/mikrofon, perekaman layar.
- Login SSO / OAuth / registrasi mandiri.
- Aplikasi mobile native.
- Bank soal lintas sekolah, integrasi LMS.
- Pembuatan soal dengan AI.
- Tipe soal selain pilihan ganda (esai/uraian, benar-salah, isian singkat).
- Notifikasi (email, WhatsApp, push).
- Penghapusan data otomatis (retensi dilakukan manual oleh admin).
- Upload dan penyimpanan file gambar di dalam aplikasi (R2); gambar hanya dirujuk lewat URL/ID Google Drive.

## 3. Tech Stack

| Komponen | Pilihan |
|---|---|
| Framework | Hono (TypeScript) |
| Runtime / Hosting | Cloudflare Workers (frontend + API dalam satu Worker) |
| Database | Cloudflare D1 (SQLite) |
| Frontend | Hono JSX (server-rendered) + JavaScript vanilla/ringan untuk interaksi (autosave, deteksi tab). Static asset melalui Workers Static Assets |
| Auth | Username + password, sesi via cookie (HttpOnly, Secure, SameSite=Lax) |
| Hashing password | PBKDF2 via Web Crypto API (kompatibel dengan Workers) |
| Validasi | Zod (`@hono/zod-validator`) |
| Tooling | Wrangler, migrasi D1 via `wrangler d1 migrations` |

Catatan: sesi disimpan di tabel `sessions` pada D1 (token acak, disimpan dalam bentuk hash), sehingga tidak butuh layanan tambahan seperti KV.

## 4. Peran Pengguna

| Peran | Deskripsi |
|---|---|
| Admin | Mengelola akun (guru, siswa), kelas, dan mata pelajaran. Melihat seluruh ujian. |
| Guru | Membuat dan mengelola ujian serta soal miliknya, menugaskan ke kelas, memantau ujian berlangsung, melihat hasil dan log pelanggaran. |
| Siswa | Login, melihat ujian yang tersedia untuk kelasnya, mengerjakan ujian, melihat hasil (jika diizinkan guru). |

### Matriks Hak Akses

| Fitur | Admin | Guru | Siswa |
|---|:-:|:-:|:-:|
| Kelola pengguna (CRUD) | ✓ | – | – |
| Kelola kelas & mapel | ✓ | – | – |
| Buat/ubah ujian & soal | ✓ | ✓ (miliknya) | – |
| Lihat hasil & log pelanggaran | ✓ | ✓ (ujian miliknya) | – |
| Izinkan siswa mengulang ujian | ✓ | ✓ (ujian miliknya) | – |
| Hapus data ujian/percobaan | ✓ | – | – |
| Mengerjakan ujian | – | – | ✓ |
| Lihat nilai sendiri | – | – | ✓ (jika dibuka) |
| Ubah password sendiri | ✓ | ✓ | ✓ |

## 5. Fitur dan Kebutuhan Fungsional

### 5.1 Autentikasi
- FR-A1: Login dengan username dan password.
- FR-A2: Password disimpan sebagai hash (PBKDF2 + salt unik per pengguna), tidak pernah disimpan atau dikembalikan dalam bentuk asli.
- FR-A3: Sesi berbasis cookie dengan masa berlaku (default 12 jam), logout menghapus sesi di server.
- FR-A4: Pembatasan percobaan login gagal (misal 5x per 15 menit per username/IP), lalu ditunda sementara.
- FR-A5: Pengguna dapat mengganti password sendiri; admin dapat mereset password pengguna.
- FR-A6: Akses halaman dan API dibatasi per peran melalui middleware Hono.
- FR-A7: Seed akun admin awal melalui skrip/migrasi (password wajib diganti pada login pertama).

### 5.2 Manajemen Pengguna dan Data Master (Admin)
- FR-M1: CRUD pengguna (username unik, nama lengkap, peran, status aktif/nonaktif).
- FR-M2: Import siswa massal via CSV (username, nama, kelas, password awal).
- FR-M3: CRUD kelas dan mata pelajaran.
- FR-M4: Menonaktifkan pengguna tanpa menghapus riwayat ujiannya.
- FR-M5: Admin dapat menghapus data secara manual: satu percobaan, atau satu ujian beserta seluruh soal, percobaan, jawaban, dan log pelanggarannya. Penghapusan meminta konfirmasi dan dicatat di audit log. Tidak ada penghapusan otomatis; data disimpan sampai dihapus manual.

### 5.3 Manajemen Ujian dan Soal (Guru)
- FR-E1: Membuat ujian: judul, mata pelajaran, deskripsi/instruksi, durasi (menit), jendela waktu (mulai dan selesai), kelas peserta.
- FR-E2: Tipe soal hanya **pilihan ganda** dengan satu jawaban benar.
- FR-E3: Setiap soal memiliki teks, daftar opsi (minimal 2), satu opsi sebagai kunci jawaban, dan bobot nilai.
- FR-E4: Opsi acak urutan soal dan urutan opsi per siswa.
- FR-E5: Status ujian: `draft` → `published` → `closed`. Ujian yang sudah ada jawaban siswa tidak dapat diubah soalnya.
- FR-E6: Pengaturan ujian: batas maksimal pelanggaran, aksi saat melebihi batas (hanya catat / peringatan / auto-submit), tampilkan nilai ke siswa setelah selesai (ya/tidak).
- FR-E7: Penilaian sepenuhnya otomatis oleh server saat submit (jumlah bobot soal benar dibagi total bobot, skala 0-100).
- FR-E8: Siswa dapat mengulang ujian **hanya jika guru pemilik ujian atau admin mengizinkan** (izin per siswa per ujian, sekali pakai). Setiap izin menghasilkan satu percobaan baru; percobaan lama tetap tersimpan sebagai riwayat. Nilai resmi siswa untuk ujian tersebut adalah **nilai tertinggi** di antara semua percobaan yang selesai, dan seluruh riwayat percobaan (beserta nilainya) tetap terlihat oleh guru/admin. Percobaan ulang tetap harus berada dalam jendela waktu ujian (guru dapat memperpanjang `ends_at` bila perlu).
- FR-E9: Soal dan opsi jawaban dapat memuat **satu gambar** yang dirujuk lewat input teks, tanpa upload file ke aplikasi. Input yang diterima:
  - **URL penuh** (wajib `https://`), atau
  - **ID file Google Drive** (atau tautan berbagi Drive, yang ID-nya diekstrak otomatis).
  Server menormalkan input ke satu URL tampilan (`image_url`). Untuk Google Drive: `https://drive.google.com/thumbnail?id=<ID>&sz=w1000`. File Drive harus dibagikan dengan akses "Siapa saja yang memiliki link"; editor soal menampilkan pratinjau dan peringatan jika gambar gagal dimuat. Aplikasi tidak mengunduh atau menyimpan gambar. Validasi: skema harus `https`, panjang maksimum 2048 karakter, tolak `javascript:`/`data:`, dan ID Drive harus cocok pola `[A-Za-z0-9_-]{10,}`. Gambar dirender dengan `<img loading="lazy" referrerpolicy="no-referrer">` dan teks alternatif opsional dari guru.

### 5.3a Pengerjaan Ujian (Siswa)
- FR-S1: Dashboard siswa menampilkan ujian yang tersedia, akan datang, dan selesai.
- FR-S2: Siswa memulai ujian dalam jendela waktu yang ditetapkan. Saat mulai, server mencatat `started_at` dan menghitung `deadline = min(started_at + durasi, akhir jendela ujian)`.
- FR-S3: Timer ditampilkan di klien tetapi **otoritas waktu ada di server**. Jawaban yang masuk setelah deadline (+ toleransi kecil, misal 5 detik) ditolak.
- FR-S4: Satu siswa hanya boleh memiliki satu percobaan aktif per ujian. Memuat ulang halaman melanjutkan percobaan yang sama dengan sisa waktu yang benar. Setelah percobaan selesai, siswa tidak dapat memulai lagi kecuali ada izin ulang (FR-E8).
- FR-S5: Navigasi soal bebas (nomor soal, tandai ragu-ragu), indikator soal terjawab/belum.
- FR-S6: Tombol "Selesai" dengan dialog konfirmasi yang menampilkan jumlah soal belum terjawab.
- FR-S7: Saat waktu habis, ujian otomatis di-submit (di klien, dan di server dengan penutupan lazy: percobaan yang melewati deadline dianggap selesai saat diakses berikutnya atau saat guru melihat hasil).

### 5.4 Autosave Jawaban
- FR-AS1: Setiap perubahan jawaban langsung disimpan ke server (debounce ≤ 500 ms).
- FR-AS2: Endpoint penyimpanan bersifat idempoten (upsert per `attempt_id + question_id`) dengan nomor versi/timestamp klien agar request yang datang terlambat tidak menimpa jawaban yang lebih baru.
- FR-AS3: Indikator status simpan di UI: "Menyimpan…", "Tersimpan", "Gagal menyimpan – mencoba lagi".
- FR-AS4: Jika jaringan terputus, jawaban ditahan di antrean lokal (`localStorage`) dan dikirim ulang otomatis dengan backoff saat koneksi pulih; siswa diberi peringatan jelas bahwa jawaban belum tersimpan di server.
- FR-AS5: Saat halaman dimuat ulang atau dibuka di perangkat lain, jawaban terakhir dipulihkan dari server (sumber kebenaran), dengan merge terhadap antrean lokal yang belum terkirim.
- FR-AS6: Sebelum submit akhir, klien memastikan seluruh antrean tersinkron; jika gagal, siswa diberi tahu dan diminta mencoba lagi.

### 5.5 Anti-Curang (Deteksi Pindah/Tutup Tab)
Deteksi dilakukan di klien dan dilaporkan ke server; server menjadi pencatat resmi.

- FR-AC1: Deteksi event berikut selama ujian berlangsung:
  - `visibilitychange` (tab disembunyikan / pindah tab / minimize)
  - `blur` pada window (pindah aplikasi/jendela)
  - `pagehide` / `beforeunload` (tab atau browser ditutup, memuat ulang halaman), dikirim dengan `navigator.sendBeacon`
  - Keluar dari mode layar penuh (`fullscreenchange`), hanya jika siswa sebelumnya memilih masuk layar penuh
- FR-AC2: Setiap pelanggaran dicatat di server: jenis event, waktu, durasi di luar tab (dihitung saat kembali), dan user agent.
- FR-AC3: Saat siswa kembali ke tab, tampil peringatan modal berisi jumlah pelanggaran dan batas maksimal.
- FR-AC4: Jika jumlah pelanggaran melewati batas yang diatur guru, sistem menjalankan aksi terkonfigurasi: hanya mencatat, menampilkan peringatan keras, atau **auto-submit** ujian.
- FR-AC5: Tambahan pencegahan ringan di klien (best effort): nonaktifkan klik kanan, copy/cut/paste pada area soal, dan pintasan cetak. Ini bukan jaminan keamanan.
- FR-AC6: Guru dapat melihat log pelanggaran per siswa (ringkasan jumlah dan detail kronologis) di halaman hasil, serta penanda di daftar peserta.
- FR-AC7: Server mendeteksi indikator tambahan: percobaan ujian yang dibuka bersamaan dari dua sesi/perangkat (sesi lama ditandai dan dicatat sebagai pelanggaran).
- FR-AC8: Guru/admin dapat mengabaikan (dismiss) pelanggaran tertentu atau mengizinkan siswa mengulang ujian (FR-E8), dengan pencatatan audit.
- FR-AC9: Mode layar penuh **tidak wajib**, tetapi tersedia di halaman pengerjaan ujian: saat ujian dimulai siswa ditawari masuk layar penuh (tombol juga tersedia sepanjang ujian). Siswa boleh menolak tanpa dikenai pelanggaran. Jika siswa sudah masuk layar penuh lalu keluar, kejadian itu dicatat sebagai pelanggaran. Deteksi pindah/tutup tab (FR-AC1) aktif sepanjang halaman pengerjaan ujian, terlepas dari layar penuh.

**Keterbatasan yang diketahui:** deteksi berbasis browser tidak dapat dicegah sepenuhnya (mis. perangkat kedua, virtual machine, atau script yang dimodifikasi). Fitur ini dimaksudkan sebagai pencegah dan alat bukti pendukung, bukan jaminan mutlak. Keputusan sanksi tetap pada guru.

### 5.6 Pemantauan dan Hasil (Guru/Admin)
- FR-R1: Halaman monitor ujian berlangsung: daftar siswa, status (belum mulai / mengerjakan / selesai), jumlah soal terjawab, jumlah pelanggaran, waktu terakhir aktif (polling berkala, misal 10 detik).
- FR-R2: Halaman hasil: nilai resmi per siswa (nilai tertinggi dari semua percobaan), rata-rata kelas, nilai tertinggi/terendah, detail jawaban per percobaan.
- FR-R3: Ekspor hasil ke CSV.
- FR-R4: Riwayat percobaan per siswa (jika ada pengulangan) beserta tombol "Izinkan mengulang".

## 6. Kebutuhan Non-Fungsional

| Area | Kebutuhan |
|---|---|
| Performa | Respons API autosave p95 < 300 ms. Mendukung 200 siswa serentak dalam satu ujian (perkiraan beban puncak: ±20 tulis autosave/detik + ±13 heartbeat/detik). |
| Keandalan | Tidak ada kehilangan jawaban yang sudah berstatus "Tersimpan". Jawaban gagal terkirim tertahan di antrean lokal. |
| Keamanan | Hash password PBKDF2, cookie HttpOnly/Secure, proteksi CSRF (cek header Origin + token untuk request mengubah data), validasi input di server, kunci jawaban tidak pernah dikirim ke klien siswa, kontrol akses per peran dan per kepemilikan. URL gambar divalidasi (hanya https) dan CSP membatasi sumber gambar ke `https:`. |
| Privasi | Hanya data minimum yang disimpan (nama, username, kelas). Log pelanggaran hanya berisi data teknis browser. |
| Retensi | Data disimpan tanpa batas waktu sampai dihapus manual oleh admin (FR-M5). Ukuran database D1 dipantau secara berkala. |
| Kompatibilitas | Chrome, Edge, Firefox, Safari versi terbaru (desktop). Layout responsif untuk tablet. Ujian di ponsel didukung secara terbatas (deteksi tab di mobile kurang andal). |
| Aksesibilitas | Kontras memadai, navigasi keyboard, label form yang jelas. |
| Bahasa | Antarmuka Bahasa Indonesia. |
| Observabilitas | Cloudflare Workers Logs/Observability aktif; error tercatat dengan ID permintaan. |

## 7. Arsitektur

```
Browser ──HTTPS──> Cloudflare Worker (Hono)
                     ├─ Halaman (Hono JSX, SSR) + static assets
                     ├─ API /api/* (JSON)
                     ├─ Middleware: auth, role guard, CSRF, rate limit
                     └─ D1 binding (DB)
```

- Satu Worker menjalankan halaman dan API. Static asset (JS klien, CSS) dilayani dari Workers Static Assets.
- Akses D1 melalui binding `DB`. Operasi yang butuh atomisitas (submit ujian + hitung nilai) menggunakan `db.batch()`.
- Rate limiting login dihitung dari tabel `login_attempts` di D1 (alternatif: Workers Rate Limiting binding).
- Auto-submit karena waktu habis tidak memakai cron pada v1; digunakan penutupan lazy (lihat FR-S7). Cron Trigger dapat ditambahkan di versi berikutnya untuk merapikan data.

### Struktur Proyek yang Disarankan

```
/
├─ wrangler.jsonc
├─ migrations/            # SQL migrasi D1
├─ src/
│  ├─ index.tsx           # entry Hono
│  ├─ middleware/         # auth, role, csrf
│  ├─ routes/
│  │  ├─ auth.ts
│  │  ├─ admin.ts
│  │  ├─ teacher.ts
│  │  └─ student.ts
│  ├─ views/              # komponen JSX
│  ├─ lib/                # hash, session, grading, validators
│  └─ db/                 # query helper
└─ public/
   ├─ exam.js             # autosave + anti-curang (klien)
   └─ styles.css
```

## 8. Model Data (D1 / SQLite)

Semua `id` memakai teks (UUID/ULID); waktu disimpan sebagai epoch milidetik (INTEGER) atau ISO UTC.

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','teacher','student')),
  class_id TEXT REFERENCES classes(id),       -- hanya untuk siswa
  is_active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                         -- hash dari token
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  ip TEXT,
  success INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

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
  fullscreen_prompt INTEGER NOT NULL DEFAULT 1,  -- tawarkan layar penuh (opsional bagi siswa)
  show_result INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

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
  image_url TEXT,                               -- URL ternormalisasi (URL penuh / Google Drive)
  image_alt TEXT,
  points REAL NOT NULL DEFAULT 1
);

CREATE TABLE options (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  image_alt TEXT,
  is_correct INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id),
  student_id TEXT NOT NULL REFERENCES users(id),
  attempt_number INTEGER NOT NULL DEFAULT 1,
  started_at INTEGER NOT NULL,
  deadline_at INTEGER NOT NULL,
  submitted_at INTEGER,
  submit_reason TEXT CHECK (submit_reason IN ('manual','timeout','violation','teacher')),
  question_order TEXT,                          -- JSON array id soal (jika diacak)
  score REAL,
  violation_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER,
  UNIQUE (exam_id, student_id, attempt_number)
);

-- Maksimal satu percobaan aktif (belum disubmit) per siswa per ujian
CREATE UNIQUE INDEX idx_attempts_active
  ON attempts(exam_id, student_id) WHERE submitted_at IS NULL;

CREATE TABLE retake_grants (
  id TEXT PRIMARY KEY,
  exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES users(id),
  granted_by TEXT NOT NULL REFERENCES users(id),
  granted_at INTEGER NOT NULL,
  used_attempt_id TEXT REFERENCES attempts(id)   -- NULL = belum dipakai
);

CREATE TABLE answers (
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id),
  option_id TEXT REFERENCES options(id),        -- untuk PG
  is_flagged INTEGER NOT NULL DEFAULT 0,
  client_version INTEGER NOT NULL DEFAULT 0,
  is_correct INTEGER,                           -- diisi server saat submit
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                           -- tab_hidden, window_blur, page_close, fullscreen_exit, multi_session
  occurred_at INTEGER NOT NULL,
  duration_ms INTEGER,
  user_agent TEXT,
  dismissed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_questions_exam ON questions(exam_id, position);
CREATE INDEX idx_attempts_exam ON attempts(exam_id);
CREATE INDEX idx_violations_attempt ON violations(attempt_id);
CREATE INDEX idx_sessions_user ON sessions(user_id);
```

Catatan:
- Pengulangan ujian memakai tabel `retake_grants`. Saat siswa menekan "Mulai" pada ujian yang sudah pernah diselesaikan, server mencari izin yang belum dipakai; jika ada, dibuat percobaan baru (`attempt_number + 1`) dan izin ditandai terpakai. Jika tidak ada, permintaan ditolak.
- Penghapusan manual oleh admin memakai `ON DELETE CASCADE` sehingga jawaban dan log pelanggaran ikut terhapus. Catat penghapusan di `audit_logs`.

## 9. Rancangan API (Ringkas)

Semua endpoint `/api/*` mengembalikan JSON dan memerlukan sesi, kecuali login.

### Auth
| Method | Path | Peran | Keterangan |
|---|---|---|---|
| POST | `/api/auth/login` | publik | Login username + password |
| POST | `/api/auth/logout` | semua | Hapus sesi |
| GET | `/api/auth/me` | semua | Profil sesi saat ini |
| POST | `/api/auth/change-password` | semua | Ganti password sendiri |

### Admin
| Method | Path | Keterangan |
|---|---|---|
| GET/POST | `/api/admin/users` | Daftar / buat pengguna |
| PATCH/DELETE | `/api/admin/users/:id` | Ubah, nonaktifkan |
| POST | `/api/admin/users/:id/reset-password` | Reset password |
| POST | `/api/admin/users/import` | Import CSV siswa |
| CRUD | `/api/admin/classes`, `/api/admin/subjects` | Data master |
| DELETE | `/api/admin/exams/:id` | Hapus ujian beserta seluruh soal, percobaan, jawaban, dan log pelanggaran |
| DELETE | `/api/admin/attempts/:id` | Hapus satu percobaan |

### Guru
| Method | Path | Keterangan |
|---|---|---|
| GET/POST | `/api/teacher/exams` | Daftar / buat ujian |
| GET/PATCH/DELETE | `/api/teacher/exams/:id` | Detail, ubah, hapus (draft) |
| POST | `/api/teacher/exams/:id/publish` \| `/close` | Ubah status |
| CRUD | `/api/teacher/exams/:id/questions` | Kelola soal dan opsi |
| GET | `/api/teacher/exams/:id/monitor` | Status peserta real-time (polling) |
| GET | `/api/teacher/exams/:id/results` | Hasil, `?format=csv` untuk ekspor |
| GET | `/api/teacher/attempts/:id` | Detail jawaban + log pelanggaran |
| POST | `/api/teacher/exams/:id/retakes` | Izinkan siswa mengulang (body: `student_id`); juga dapat dipanggil admin |
| PATCH | `/api/teacher/violations/:id` | Dismiss pelanggaran |

### Siswa
| Method | Path | Keterangan |
|---|---|---|
| GET | `/api/student/exams` | Daftar ujian untuk kelasnya |
| POST | `/api/student/exams/:id/start` | Mulai/lanjutkan percobaan (percobaan baru hanya jika belum pernah mengerjakan atau ada izin ulang), mengembalikan soal (tanpa kunci), jawaban tersimpan, dan `deadline_at` |
| PUT | `/api/student/attempts/:id/answers/:questionId` | Autosave jawaban (upsert, idempoten, berisi `client_version`) |
| POST | `/api/student/attempts/:id/violations` | Laporkan pelanggaran (juga dipanggil via `sendBeacon`) |
| POST | `/api/student/attempts/:id/heartbeat` | Update `last_seen_at`, mengembalikan sisa waktu dan jumlah pelanggaran |
| POST | `/api/student/attempts/:id/submit` | Submit akhir, server menghitung nilai PG |
| GET | `/api/student/attempts/:id/result` | Hasil (jika `show_result` aktif) |

## 10. Alur Utama

### 10.1 Pengerjaan Ujian
1. Siswa login → dashboard → pilih ujian yang berstatus `published` dan dalam jendela waktu.
2. `POST /start`: server membuat `attempt` (atau melanjutkan yang ada), menghitung `deadline_at`, mengacak urutan jika diaktifkan, dan mengembalikan soal tanpa kunci jawaban.
3. Klien menampilkan soal, timer, dan mengaktifkan modul autosave + anti-curang.
4. Setiap jawaban berubah → `PUT /answers/:questionId`. Heartbeat tiap ±15 detik.
5. Pelanggaran terdeteksi → `POST /violations`; server menambah `violation_count` dan membalas aksi (peringatan / auto-submit).
6. Siswa menekan Selesai atau waktu habis → `POST /submit`; server mengunci percobaan, menghitung nilai PG, dan menyimpan `submitted_at`.

### 10.2 Alur Pelanggaran
```
Event (tab hidden/blur/close) → klien catat waktu →
  saat kembali: hitung durasi, kirim ke server →
  server: simpan violation, increment count →
    count > max? → jalankan aksi (log / warn / auto-submit)
  klien: tampilkan peringatan
Untuk tab/browser ditutup: sendBeacon dikirim saat pagehide;
jika gagal terkirim, klien mengirim catatan tertunda saat sesi dilanjutkan.
```

## 11. Kebutuhan Antarmuka (Ringkas)

| Halaman | Peran | Isi utama |
|---|---|---|
| Login | semua | Form username/password |
| Dashboard Admin | admin | Ringkasan pengguna, ujian |
| Kelola Pengguna / Kelas / Mapel | admin | Tabel + form, import CSV |
| Daftar Ujian | guru | Tabel ujian, status, aksi |
| Editor Ujian | guru | Pengaturan ujian, daftar soal, editor soal (termasuk input URL/ID gambar dengan pratinjau) |
| Monitor Ujian | guru | Status peserta, jumlah terjawab, pelanggaran |
| Hasil Ujian | guru | Nilai, statistik, detail jawaban, log pelanggaran, riwayat percobaan, izin ulang |
| Dashboard Siswa | siswa | Ujian tersedia/akan datang/selesai |
| Halaman Ujian | siswa | Soal, navigasi nomor, timer, status simpan, peringatan pelanggaran, tombol layar penuh (opsional) |
| Hasil Siswa | siswa | Nilai dan ringkasan (jika dibuka) |

## 12. Metrik Keberhasilan

- 0 laporan kehilangan jawaban yang berstatus "Tersimpan".
- ≥ 99% request autosave berhasil pada percobaan pertama atau retry otomatis.
- Guru dapat membuat ujian 20 soal pilihan ganda dalam < 15 menit.
- 100% pelanggaran tab-switch terdeteksi pada browser desktop yang didukung (pengujian manual).
- Uji beban 200 siswa serentak selesai tanpa kehilangan jawaban dan dengan p95 autosave < 300 ms.

## 13. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Koneksi siswa tidak stabil | Jawaban tertunda | Antrean lokal + retry backoff + indikator status jelas |
| Deteksi tab bisa dilewati | Kecurangan lolos | Komunikasikan sebagai pencegah, kombinasikan dengan acak soal/opsi dan peninjauan guru |
| Positif palsu (notifikasi sistem, pop-up OS menyebabkan blur) | Siswa diberi sanksi tidak adil | Jangan auto-submit berdasarkan `blur` saja; guru bisa dismiss pelanggaran; ambang batas dapat diatur |
| Beban D1 saat ujian serentak (tulis banyak) | Latensi naik | Debounce klien, upsert ringan, indeks tepat, uji beban sebelum rilis; batas ukuran per-database D1 dipantau |
| Penyalahgunaan login (brute force) | Akun diambil alih | Rate limit login, penundaan bertahap, hash PBKDF2 |
| Kunci jawaban bocor | Integritas ujian rusak | Kunci tidak pernah dikirim ke klien siswa; penilaian hanya di server |
| Jam perangkat siswa tidak akurat | Timer salah | Timer berbasis `deadline_at` dari server dan sinkronisasi lewat heartbeat |
| Data menumpuk karena tidak ada penghapusan otomatis | Database D1 mendekati batas ukuran | Admin menghapus ujian lama secara berkala; tampilkan ukuran/jumlah data di dashboard admin; sarankan ekspor CSV sebelum menghapus |
| Gambar eksternal tidak tampil (link mati, file Drive tidak publik, atau Drive membatasi akses saat 200 siswa memuat bersamaan) | Soal tidak lengkap saat ujian | Pratinjau dan validasi di editor, anjurkan guru menguji link dengan akun lain sebelum publish, gunakan endpoint thumbnail Drive, tampilkan teks alternatif bila gagal, siswa dapat melapor lewat tombol "muat ulang gambar" |
| Host gambar eksternal dapat melacak siswa (IP, waktu akses) | Privasi | `referrerpolicy="no-referrer"`, dokumentasikan kepada guru agar memakai sumber tepercaya |

## 14. Rencana Rilis

| Fase | Cakupan |
|---|---|
| M1 – Fondasi | Setup Hono + Workers + D1, migrasi, auth, role guard, CRUD pengguna/kelas/mapel |
| M2 – Ujian | CRUD ujian dan soal pilihan ganda, publish/close, penugasan kelas |
| M3 – Pengerjaan | Alur start/submit, timer server, autosave dengan antrean offline |
| M4 – Anti-Curang | Deteksi tab/blur/close/fullscreen, log pelanggaran, aksi otomatis, monitor guru |
| M5 – Hasil | Penilaian otomatis, izin ulang, statistik, ekspor CSV, hapus data manual oleh admin |
| M6 – Hardening | Rate limit, CSRF, uji beban, perbaikan UI, dokumentasi deploy |

## 15. Keputusan

| # | Pertanyaan | Keputusan |
|---|---|---|
| 1 | Jumlah siswa serentak | 200 siswa per ujian |
| 2 | Tipe soal | Hanya pilihan ganda |
| 3 | Pengulangan ujian | Boleh, atas izin guru pemilik ujian atau admin |
| 4 | Layar penuh | Tidak wajib, tetapi tersedia di halaman pengerjaan ujian |
| 5 | Notifikasi | Tidak diperlukan |
| 6 | Retensi data | Disimpan sampai dihapus manual oleh admin |
| 7 | Nilai resmi saat ada pengulangan | Nilai tertinggi |
| 8 | Gambar pada soal/opsi | Hanya lewat input URL penuh (https) atau ID file Google Drive; tanpa upload/R2 |
