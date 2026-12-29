# Gustoo Coffee — Sistem Inventori Stok

Aplikasi stok bahan untuk Gustoo Coffee. Stok berkurang otomatis setiap ada pesanan, karena setiap menu punya resep (bill of materials).

- Front-end statis: `index.html` + `assets/` (bisa dibuka di GitHub Pages).
- Database: Supabase (Postgres). Data bahan, menu, resep, pesanan, dan mutasi stok tersimpan di server, bukan di browser.
- Login: email + password (Supabase Auth). Anon/publishable key di `assets/config.js` hanya bisa dipakai setelah login; akses anon ditutup oleh Row Level Security.

## Isi repo

| File | Keterangan |
| --- | --- |
| `index.html` | Halaman aplikasi |
| `assets/app.js` | Semua logika: kasir, stok, resep, laporan |
| `assets/styles.css` | Tampilan |
| `assets/config.js` | URL proyek + publishable key Supabase |
| `assets/seed-data.js` | Data awal (bahan, menu, resep) untuk mode demo |
| `supabase/schema.sql` | Skema tabel, fungsi, dan RLS |
| `supabase/seed.sql` | Data awal dari file COST GUSTOO COFFE. 2026.xlsx |
| `supabase/migration-impor-majoo.sql` | Tabel alias/impor + fungsi impor + setelan Majoo |
| `supabase/migration-keamanan-staff.sql` | Allowlist signup, tabel staff, fungsi `is_staff()`, RLS staff only |
| `supabase/migration-alias-majoo.sql` | Alias awal nama produk Majoo ke menu sistem (31 nama) |
| `supabase/migration-opsi-kolom-impor.sql` | Kolom opsional impor: metode bayar, jenis order, status bayar |
| `supabase/migration-menu-majoo.sql` | 36 menu tambahan dari ekspor Majoo (resep belum diisi) |

## Cara pakai

1. Buka halaman web, masuk dengan email & password staff.
2. **Stok** → tombol **Masuk** setiap kali belanja bahan (isi jumlah + harga kemasan).
3. **Kasir** → klik menu sesuai pesanan → **Simpan pesanan**. Stok bahan otomatis berkurang sesuai resep, HPP dan laba dihitung.
   Kalau penjualan dicatat di Majoo, pakai tab **Impor**: unggah ekspor **Detail Penjualan** (Excel, CSV, atau PDF hasil print), cocokkan nama produk, lalu impor. Stok terpotong per transaksi.
4. **Stok** → tombol **Koreksi** untuk opname (samakan dengan hitungan fisik).
5. **Laporan** → omzet, HPP, laba kotor, bahan terpakai, stok kritis, riwayat pesanan (bisa dibatalkan dan stok kembali).

## Data awal

35 bahan, 31 menu, 156 baris resep, diambil dari file **COST GUSTOO COFFE. 2026.xlsx** (tab PRICE, RECIPE COFFEE, COFFEE COST, SISTEM MAJO). Harga bahan = harga per kemasan dibagi isi kemasan. HPP belum termasuk garnish/susut 10%.

Catatan: resep KLEPON disusun dari tab RECIPE COFFEE (belum ada di COFFEE COST), dan resep TANGARINE di file sumber memakai bahan PINEAPLE sehingga perlu dicek ke dapur.

Menu tambahan dari ekspor Majoo (36 produk: Food, Snack, Non Coffee, Coffee, Add-on/Pelengkap) **belum punya resep**, jadi stok untuk menu itu belum terpotong. Kolom `keterangan` di tabel menu menandainya, dan kartu menu di aplikasi menampilkan "Resep belum diisi".


## Keamanan akses (penting)

- **Pendaftaran publik ditutup.** Ada trigger `trg_blokir_signup` di `auth.users` yang menolak pembuatan user dengan email yang tidak terdaftar di tabel `staff_allowlist`. Percobaan signup lewat API akan gagal dengan pesan "Pendaftaran ditutup".
- **RLS di semua tabel** (bahan, menu, resep, pesanan, pesanan_item, mutasi_stok, menu_alias, impor_batch, majoo_settings) memakai policy `staff only` dengan fungsi `is_staff()`, yaitu cek apakah `auth.uid()` ada di tabel `staff`. User yang login tapi bukan staff tidak bisa baca maupun tulis.
- `anon` tidak punya akses ke tabel mana pun.
- Publishable key di `assets/config.js` aman dipublikasikan karena tanpa login dan tanpa status staff, semua request ditolak.

### Menambah staff baru (jangan lewat signup)

1. Masukkan email staff ke allowlist:
   `insert into staff_allowlist(email) values ('email@staff.com');`
2. Buat akunnya di Supabase: Authentication > Users > Add user (isi email + password, auto confirm). Bisa juga lewat invite.
3. Daftarkan sebagai staff:
   `insert into staff (user_id, nama) select id, 'Nama Staff' from auth.users where email = 'email@staff.com';`
4. Cabut akses staff: `delete from staff where user_id = '...';` (akunnya boleh tetap ada, tapi tidak bisa akses data lagi).

## Setup ulang dari nol

1. Buat proyek Supabase baru.
2. SQL Editor → jalankan `supabase/schema.sql`, lalu `supabase/seed.sql`, lalu `supabase/migration-impor-majoo.sql`, lalu `supabase/migration-keamanan-staff.sql`, lalu `supabase/migration-opsi-kolom-impor.sql`, lalu `supabase/migration-menu-majoo.sql`, lalu `supabase/migration-alias-majoo.sql` (setelah menu ada).
3. Authentication → Users → tambah user email + password (auto confirm).
4. Isi `assets/config.js` dengan Project URL dan publishable key proyek.
5. Daftarkan user itu sebagai staff (lihat bagian Keamanan akses).
