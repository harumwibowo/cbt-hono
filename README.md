# LEMBAR — aplikasi ujian online sederhana

Ujian pilihan ganda untuk sekolah kecil: guru menyusun soal, siswa mengerjakan dengan
jawaban tersimpan otomatis, sistem mencatat indikasi kecurangan (pindah/tutup tab), dan
nilai dihitung sepenuhnya di server. Dibangun sesuai `prd.md` dengan **Hono + Cloudflare
Workers + D1** dalam satu Worker (halaman SSR dan API JSON).

## Deploy ke akun Cloudflare sendiri

Prasyarat: Node.js 20+, akun Cloudflare gratis, dan `npx wrangler login` sekali saja.

```bash
git clone https://github.com/harumwibowo/cbt-hono.git
cd cbt-hono
npm install
npx wrangler login                       # sekali saja per komputer
npx wrangler d1 create lembar-cbt        # salin "database_id" yang tercetak
```

Buka `wrangler.jsonc` dan **ganti `database_id`** dengan milik Anda (juga `database_name`
bila memakai nama lain), lalu:

```bash
npm run db:migrate:remote   # buat tabel + akun admin awal
npm run deploy              # terbit di https://lembar-cbt.<subdomain>.workers.dev
```

Login pertama: **`admin` / `admin123`** — aplikasi langsung meminta Anda menggantinya.
Setelah itu buat kelas & mata pelajaran, lalu akun guru dan siswa (satu per satu atau
import CSV).

Tanpa akun Cloudflare? Semua langkah di atas tetap bisa dicoba lokal dengan
`npm run db:migrate:local && npm run dev` (lihat bagian berikut).

> Kuota D1 gratis: 100.000 baris ditulis dan 5 juta baris dibaca per hari. Dengan 50 soal
> per ujian, satu siswa memakai ±160 tulisan untuk ujian 90 menit — sekitar 600 siswa/hari.
> Ujian yang sudah pernah dikerjakan tidak boleh diubah soalnya.

## Fitur

- **Auth**: username/password (PBKDF2-SHA256, 100.000 iterasi), sesi cookie HttpOnly +
  SameSite=Lax + Secure di HTTPS, batas 5 percobaan gagal per 15 menit, wajib ganti
  password pada login pertama, reset password oleh admin.
- **Admin**: ringkasan sekolah, CRUD akun (tanpa hapus riwayat — nonaktifkan), import
  **siswa dan guru** via CSV, kelas & mata pelajaran, hapus ujian/percobaan beserta seluruh
  datanya (dicatat di audit log).
- **Guru**: editor ujian + soal pilihan ganda (satu kunci, bobot, gambar via URL/ID
  Google Drive, **2–10 opsi adaptif**), **impor soal dari Excel/CSV**, acak soal & opsi per
  siswa, jadwal buka/tutup, batas pelanggaran
  (`log` / `warn` / `auto_submit`), buka/tutup ujian, monitor peserta, hasil + statistik,
  ekspor CSV, izin mengulang per siswa, abaikan pelanggaran.
- **Siswa**: dashboard ujian tersedia/akan datang/riwayat, pengerjaan dengan timer dari
  server, navigasi nomor, tandai ragu-ragu, **tombol “Selesai” terkunci sampai semua soal
  dijawab**, autosave dengan antrean `localStorage` + retry backoff, deteksi pindah
  tab/blur/tutup halaman/keluar layar penuh, halaman hasil. Di ponsel, grid nomor soal
  lebih ringkas, tombol Sebelumnya/Berikutnya/Ragu-ragu menjadi ikon saja, area “Selesai”
  berada di bawah soal, dan daftar nomor bisa dilipat — **default terlipat di layar
  sempit** agar soal langsung terlihat; pilihan pengguna tersimpan di perangkat.
- **Penilaian**: dihitung server saat submit, `Σ bobot benar ÷ Σ bobot × 100`. Nilai resmi
  = nilai tertinggi dari semua percobaan. Kunci jawaban tidak pernah dikirim ke siswa.
- **Penutupan lazy**: percobaan yang melewati deadline dianggap selesai saat diakses lagi
  atau saat guru membuka monitor/hasil.

## Menjalankan di lokal

Prasyarat: Node.js 20+ dan `npm`.

```bash
npm install
npm run db:migrate:local     # buat D1 lokal + seed admin
npm run dev                  # http://127.0.0.1:8787
```

Akun awal: **`admin` / `admin123`** — wajib diganti saat login pertama.

Alur mencoba cepat:

1. Login admin → ganti password → **Kelas & mapel** (buat kelas dan mapel) → **Pengguna**
   (buat akun guru dan siswa, atau import CSV).
2. Login guru → **Buat ujian baru** → tambah soal → **Buka ujian**.
3. Login siswa → **Mulai ujian** → jawab → **Selesai**.
4. Login guru → **Monitor** dan **Hasil** (ekspor CSV, izin ulang, log pelanggaran).

## Format impor soal dari Excel

Di editor ujian, panel **Impor soal dari Excel** menerima `.xlsx`, `.xls`, atau `.csv`.
Unduh **template** di `/assets/template-soal.xlsx` (atau tautan “Unduh template” di halaman).

Baris pertama wajib header:

| Kolom | Isi |
|---|---|
| `soal` | teks pertanyaan (wajib) |
| `opsi_a` … `opsi_j` | teks opsi; minimal dua terisi, maksimal 10 |
| `kunci` | huruf opsi benar (`A`–`J`), nomor (`1`–`10`), atau teks opsi persis |
| `bobot` | angka, opsional (default 1) |
| `gambar` | URL https atau ID/tautan Google Drive, opsional |
| `alt` | teks alternatif gambar, opsional |

- Satu baris = satu soal; header `pilihan_1`… atau `option A` juga dikenali.
- CSV boleh memakai pemisah `;` (Excel Indonesia) maupun `,`.
- Baris tanpa kunci yang cocok, kurang dari dua opsi, atau password/gambar tidak valid
  akan dilewati dan dilaporkan; baris lain tetap masuk.
- Maksimal 60 soal per unggahan; unggah lagi untuk sisanya. Soal baru ditambahkan di
  urutan terakhir, dan impor ditolak bila ujian sudah punya jawaban siswa.

## Format CSV import pengguna

Pemisah kolom: **titik koma (;)** — format yang dipakai Excel dengan pengaturan Indonesia.
Pemisah koma tetap diterima karena dideteksi otomatis dari baris pertama.

Kolom: `username; nama; kelas; password` dan kolom opsional `peran`.

```csv
username;nama;kelas;password;peran
budi;Budi Santoso;VII A;budi12345;siswa
rina;Bu Rina;;rina12345;guru
260126;Alif Muhammad Yunus;X;12345678;siswa
```

- Header opsional; urutan kolom dikenali dari header (`username`, `nama`, `kelas`,
  `password`, `peran`). Tanpa header dipakai urutan di atas.
- Pilihan **Jenis akun** di halaman import menentukan peran bila kolom `peran` tidak ada:
  *Siswa*, *Guru*, atau *Ikuti kolom peran*.
- Nilai `peran`: `siswa`/`student` atau `guru`/`teacher` (huruf besar-kecil tidak masalah).
- Kelas hanya dipakai untuk siswa; kelas baru dibuat otomatis bila belum ada.
- Password awal minimal 8 karakter dan wajib diganti saat login pertama.
- Baris yang gagal (username tidak valid, duplikat, password pendek) dilewati dan
  dilaporkan di pesan hasil import.
- Ekspor hasil ujian memakai format **Excel (.xlsx)**; ekspor CSV lama masih tersedia lewat
  `?format=csv`.
- Impor besar dipecah otomatis per 10 baris (server menerima maksimal 20 baris per
  permintaan) agar tidak melewati batas resource Worker. Biarkan halaman terbuka sampai
  ringkasan hasil muncul.

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Jalankan Worker lokal + D1 lokal |
| `npm run db:migrate:local` | Terapkan migrasi ke D1 lokal |
| `npm run db:migrate:remote` | Terapkan migrasi ke D1 Cloudflare |
| `npm run typecheck` | Cek tipe TypeScript (`tsc --noEmit`) |
| `npm run build` | Bundle uji ke `dist/` tanpa deploy |
| `npm run deploy` | Deploy ke Cloudflare Workers |
| `node scripts/smoke.mjs` | Uji end-to-end API terhadap server lokal **(DB bersih)** |
| `node scripts/shots.mjs` | Ambil tangkapan layar review ke `review-shots/` (jalankan setelah `smoke.mjs`) |

`scripts/smoke.mjs` mengubah password admin menjadi `adminbaru123` dan membuat data uji.
Jalankan hanya pada database lokal yang masih bersih. Untuk mengulang dari nol:

```bash
# hentikan wrangler dev, lalu
rm -rf .wrangler/state && npm run db:migrate:local
```

## Deployment aktif

| Item | Nilai |
|---|---|
| URL | https://lembar-cbt.wibowoharum.workers.dev |
| Worker | `lembar-cbt` (satu Worker: halaman SSR + API) |
| Database | D1 `lembar-cbt`, region APAC |
| Observability | Worker Logs aktif |

Password admin produksi sudah diputar saat deploy pertama (tidak memakai password seed
`admin123`) dan tetap wajib diganti saat login pertama. Setelah login, buat kelas, mapel,
akun guru, dan akun siswa lewat dasbor admin.

## Deploy ulang dari nol

1. Buat database D1 lalu salin `database_id` ke `wrangler.jsonc`:

   ```bash
   npx wrangler d1 create lembar-cbt
   ```

2. Terapkan migrasi ke database remote:

   ```bash
   npm run db:migrate:remote
   ```

3. Deploy:

   ```bash
   npm run deploy
   ```

4. Login dengan `admin` / `admin123`, segera ganti password, lalu buat kelas, mapel, akun
   guru, dan akun siswa.

> Jika database dibuat di akun Cloudflare berbeda, sesuaikan juga `account_id` pada
> `wrangler.jsonc` (lihat `npx wrangler whoami`).

Binding yang dipakai: `DB` (D1) dan `ASSETS` (folder `public/`). Observability Worker aktif.
Tidak ada secret/env tambahan.

## Struktur proyek

```
migrations/            SQL D1 (skema + seed admin)
public/assets/         styles.css, exam.js, monitor.js, editor.js
scripts/               smoke.mjs (uji end-to-end), shots.mjs (screenshot review)
src/index.tsx          entry Hono + middleware + error handling
src/middleware/        auth (sesi & peran), csrf, security headers
src/routes/            auth, admin, teacher, student (halaman + API)
src/lib/               hash, session, exam, grading, image, csv, rate limit, db
src/views/             komponen JSX SSR (layout, auth, admin, guru, siswa, ujian)
```

## Catatan keamanan

- Password: PBKDF2-HMAC-SHA256 + salt 16 byte per pengguna. Hash tidak pernah dikirim
  ke klien.
- Sesi disimpan di tabel `sessions` sebagai SHA-256 dari token; cookie `HttpOnly`,
  `SameSite=Lax`, `Secure` saat HTTPS. Logout menghapus baris sesi.
- CSRF: header `Origin` harus cocok + token per sesi (header `x-csrf-token`, field `csrf`,
  atau `csrf` di body JSON/sendBeacon).
- Kontrol akses per peran dan per kepemilikan ujian (`teacher_id`); admin boleh semua.
- Kunci jawaban hanya dibaca di server saat penilaian. Respons siswa tidak memuatnya.
- URL gambar: hanya `https://` atau ID Google Drive, maksimum 2048 karakter, ditolak untuk
  `javascript:`/`data:`. CSP membatasi `img-src` ke `https:`. Gambar dirender dengan
  `loading="lazy"` dan `referrerpolicy="no-referrer"`.
- Semua request yang mengubah data divalidasi ulang di server; autosave memakai
  `client_version` sehingga request terlambat tidak menimpa jawaban baru. Menandai atau
  membatalkan ragu-ragu tidak menghapus jawaban: klien mengirim ulang pilihan terbaru dan
  server memakai `COALESCE` agar `option_id` kosong tidak menimpa jawaban lama.
- `next` pada login hanya dipakai bila halamannya memang untuk peran pengguna; pengguna yang
  membuka halaman peran lain diarahkan kembali ke dasbornya (bukan halaman kosong).
- Error server mencatat `request_id` (juga dikirim ke klien) untuk penelusuran.

## Pemecahan masalah

- **“Halaman kedaluwarsa / Token keamanan tidak valid”** — token CSRF di formulir berasal dari
  halaman lama. Muat ulang halaman lalu kirim sekali lagi. Token dari tab/sesi lain milik akun
  yang sama tetap diterima, dan `Origin` yang tidak bisa diurai (mis. `null` dari browser
  dalam aplikasi) tidak lagi menggagalkan login.
- **Sesi berakhir tiba-tiba** — cookie sesi berlaku 12 jam. Setelah admin mereset password,
  semua sesi pengguna tersebut dihapus, jadi login ulang diperlukan.
- **Ujian tidak muncul di siswa** — periksa status ujian (`Dibuka`), jendela waktu, dan kelas
  peserta; siswa tanpa kelas tidak melihat ujian apa pun.
- **Nilai siswa tidak tampil** — opsi “Tampilkan nilai ke siswa” harus dicentang di pengaturan
  ujian.

## Keterbatasan yang diketahui

- Deteksi kecurangan berbasis browser bersifat pencegah, bukan jaminan: perangkat kedua,
  VM, atau browser yang dimodifikasi tidak dapat dicegah.
- Deteksi tab di ponsel kurang andal; layout mendukung tablet dan ponsel secara terbatas.
- Tidak ada cron: penutupan percobaan yang melewati waktu bersifat lazy (FR-S7).
- Data disimpan sampai dihapus manual oleh admin. Ekspor CSV hasil sebelum menghapus ujian.
- Gambar eksternal (Drive) bergantung pada izin berbagi file; guru sebaiknya menguji tautan
  sebelum ujian dibuka. Drive dapat membatasi akses saat banyak siswa memuat serentak.

## Uji yang sudah dijalankan

`node scripts/smoke.mjs` (54 pemeriksaan, lolos) mencakup: login + wajib ganti password,
penolakan CSRF, CRUD kelas/mapel/akun, import CSV siswa, import CSV guru (mode guru maupun
kolom `peran`), pembuatan ujian + soal, soal dengan enam opsi adaptif, penolakan lebih dari
10 opsi, impor soal dari Excel (2 valid + 1 baris bermasalah dilewati), publish, mulai ujian,
autosave (termasuk penolakan versi klien lama), pelanggaran, heartbeat, penilaian 25/100,
izin mengulang, nilai tertinggi sebagai nilai resmi, dismiss pelanggaran, ekspor Excel (.xlsx), pencarian di monitor & hasil, dan
hapus ujian oleh admin.
