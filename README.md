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

## Cara pakai

1. Buka halaman web, masuk dengan email & password staff.
2. **Stok** → tombol **Masuk** setiap kali belanja bahan (isi jumlah + harga kemasan).
3. **Kasir** → klik menu sesuai pesanan → **Simpan pesanan**. Stok bahan otomatis berkurang sesuai resep, HPP dan laba dihitung.
4. **Stok** → tombol **Koreksi** untuk opname (samakan dengan hitungan fisik).
5. **Laporan** → omzet, HPP, laba kotor, bahan terpakai, stok kritis, riwayat pesanan (bisa dibatalkan dan stok kembali).

## Data awal

35 bahan, 31 menu, 156 baris resep, diambil dari file **COST GUSTOO COFFE. 2026.xlsx** (tab PRICE, RECIPE COFFEE, COFFEE COST, SISTEM MAJO). Harga bahan = harga per kemasan dibagi isi kemasan. HPP belum termasuk garnish/susut 10%.

Catatan: resep KLEPON disusun dari tab RECIPE COFFEE (belum ada di COFFEE COST), dan resep TANGARINE di file sumber memakai bahan PINEAPLE sehingga perlu dicek ke dapur.

## Setup ulang dari nol

1. Buat proyek Supabase baru.
2. SQL Editor → jalankan `supabase/schema.sql`, lalu `supabase/seed.sql`.
3. Authentication → Users → tambah user email + password (auto confirm).
4. Isi `assets/config.js` dengan Project URL dan publishable key proyek.
