-- Alias awal: nama produk di ekspor Majoo -> menu di sistem Gustoo.
-- Sumber: ekspor "Detail Penjualan" Majoo 25-28 Des 2026 (395 transaksi).
-- Hanya nama yang jelas sama. Produk yang belum ada menunya (snack, food,
-- add-on, promo) sengaja tidak dipetakan.
-- Jalankan sekali; aman diulang (menimpa alias yang sama).

with v(alias, menu_nama) as (
  values
  ('Gusto Mocha', 'GUSTOO MOCHA'),
  ('Praline Nut', 'PRALINE NUT'),
  ('The Ketan Hitam', 'THEKETAN'),
  ('Ube Delight', 'UBE DELIGHT'),
  ('Bali Tropic', 'BALI TROPIC'),
  ('Vanilla Coffee', 'VANILA'),
  ('Caramel Coffee', 'CARAMEL'),
  ('Double Nut', 'DOUBLE NUT'),
  ('Gusto Irish', 'GUSTO IRISH'),
  ('Metangi', 'METANGI'),
  ('Aren', 'AREN'),
  ('OG Matcha Hokaido', 'OG MATCHA HOKAIDO'),
  ('Mango Matcha', 'MANGGA MATCHA'),
  ('Strawberry Matcha', 'STRAWBERRY MATCHA'),
  ('Black Sesame Matcha', 'BLACK SESAME MATCHA'),
  ('Ube Matcha', 'UBE MATCHA'),
  ('Matcha Coconut', 'COCONUT MATCHA'),
  ('Mango Tea', 'MANGGO ICE TEA'),
  ('Mixberry Tea', 'MIX BERRY ICE TEA'),
  ('Lychee Tea', 'LYCHEE ICE TEA'),
  ('Peach Tea', 'PEACH ICE TEA'),
  ('Lemon Tea', 'LEMON ICE TEA'),
  ('Watermelon Juice', 'WATERMELON'),
  ('Manggo Juice', 'MANGGO'),
  ('Pineapple Juice', 'PINEAPLE'),
  ('Tangerine Juice', 'TANGARINE'),
  ('Cappucino', 'CAPPUCINO'),
  ('Cafe Latte/Flat White', 'LATTE'),
  ('Long Black / Americano', 'AMERICANO / LONGBLACK'),
  ('Americano', 'AMERICANO / LONGBLACK'),
  ('Klepon', 'KLEPON')
)
insert into menu_alias (alias, menu_id)
select v.alias, m.id
from v join menu m on m.nama = v.menu_nama
on conflict (alias) do update set menu_id = excluded.menu_id;
