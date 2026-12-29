-- =====================================================================
-- Menu tambahan dari ekspor Majoo "Detail Penjualan" 25-28 Des 2026.
-- 36 produk yang belum ada di master menu. Nama ditulis persis seperti di
-- Majoo supaya impor berikutnya langsung cocok tanpa alias.
-- Harga jual = harga yang paling sering muncul (modus) di ekspor.
-- Resep sengaja BELUM diisi: stok untuk menu ini belum bisa terpotong
-- sampai bahan dan qty per porsi ditentukan.
-- Jalankan sekali di Supabase > SQL Editor. Aman diulang.
-- =====================================================================

alter table menu add column if not exists keterangan text;

insert into menu (nama, kategori, harga_jual, urutan, keterangan) values
  ('Frenc Fries', 'Snack', 19000, 31, 'Resep belum diisi'),
  ('Still Water', 'Non Coffee', 9000, 32, 'Resep belum diisi. Perlu dicek: mungkin menu lama dengan nama lain.'),
  ('Chocolate', 'Non Coffee', 29000, 33, 'Resep belum diisi. Perlu dicek: mungkin menu lama dengan nama lain.'),
  ('Rice Bowl Ayam Sambal Matah', 'Food', 37000, 34, 'Resep belum diisi'),
  ('Nachos', 'Snack', 28000, 35, 'Resep belum diisi'),
  ('Apple Pie', 'Snack', 23000, 36, 'Resep belum diisi'),
  ('Chicken Burger + french fries', 'Food', 47000, 37, 'Resep belum diisi'),
  ('Homade fries', 'Snack', 18000, 38, 'Resep belum diisi'),
  ('Banana Tempura', 'Snack', 23000, 39, 'Resep belum diisi'),
  ('Rice Bowl Ayam Teriyaki', 'Food', 39000, 40, 'Resep belum diisi'),
  ('Rice Bowl Rendang Ayam', 'Food', 37000, 41, 'Resep belum diisi'),
  ('Matcha', 'Non Coffee', 29000, 42, 'Resep belum diisi. Perlu dicek: mungkin menu lama dengan nama lain.'),
  ('Vegie Springroll', 'Food', 19000, 43, 'Resep belum diisi'),
  ('Chicken Quessadilla', 'Snack', 39000, 44, 'Resep belum diisi'),
  ('ICE TEA', 'Non Coffee', 15000, 45, 'Resep belum diisi. Perlu dicek: mungkin menu lama dengan nama lain.'),
  ('Ube', 'Non Coffee', 29000, 46, 'Resep belum diisi. Perlu dicek: mungkin menu lama dengan nama lain.'),
  ('Buffallo Wing', 'Snack', 29000, 47, 'Resep belum diisi'),
  ('Croisant Plain', 'Snack', 26000, 48, 'Resep belum diisi'),
  ('Risotto Arrancini', 'Food', 24000, 49, 'Resep belum diisi'),
  ('Passion Fruit Tea', 'Non Coffee', 19000, 50, 'Resep belum diisi. Perlu dicek: mungkin menu lama dengan nama lain.'),
  ('Oat/Soya milk', 'Add-on/Pelengkap', 7000, 51, 'Resep belum diisi'),
  ('Danish', 'Snack', 26000, 52, 'Resep belum diisi'),
  ('Croissant Sandwich', 'Food', 45000, 53, 'Resep belum diisi'),
  ('Espresso', 'Coffee', 20000, 54, 'Resep belum diisi. Perlu dicek: mungkin menu lama dengan nama lain.'),
  ('Espresso shot', 'Add-on/Pelengkap', 10000, 55, 'Resep belum diisi'),
  ('Custom Amount', 'Add-on/Pelengkap', 0, 56, 'Resep belum diisi. Item harga bebas di Majoo, bukan menu tetap.'),
  ('Combo Croissant & Coffee', 'Food', 45000, 57, 'Resep belum diisi. Promo di Majoo.'),
  ('Pancake', 'Food', 33000, 58, 'Resep belum diisi. Promo di Majoo.'),
  ('Chef Salad', 'Food', 35000, 59, 'Resep belum diisi'),
  ('Christmas Combo', 'Food', 185000, 60, 'Resep belum diisi. Promo di Majoo.'),
  ('Christmas Breakfast', 'Food', 65000, 61, 'Resep belum diisi. Promo di Majoo.'),
  ('Cheese Cream', 'Add-on/Pelengkap', 5000, 62, 'Resep belum diisi'),
  ('Matcha croisant', 'Snack', 26000, 63, 'Resep belum diisi'),
  ('Caramel Nut Cider', 'Non Coffee', 32000, 64, 'Resep belum diisi. Promo di Majoo.'),
  ('cream cheese', 'Add-on/Pelengkap', 7000, 65, 'Resep belum diisi'),
  ('Nata De Coco', 'Add-on/Pelengkap', 5000, 66, 'Resep belum diisi')
on conflict (nama) do nothing;
