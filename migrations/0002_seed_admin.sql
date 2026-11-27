-- 0002_seed_admin.sql — akun admin awal (password: admin123, wajib diganti saat login pertama)
INSERT INTO users (id, username, full_name, password_hash, role, class_id, is_active, must_change_password, created_at)
VALUES (
  'u-admin-0001',
  'admin',
  'Administrator Sekolah',
  'pbkdf2$sha256$100000$6c5180bdd5e1eea019a8b8f39198774a$918098e5087b0593ec02fe0ac99f2746f32b46d33257c485750afa35ad6a3d2d',
  'admin',
  NULL,
  1,
  1,
  1764230400000
);
