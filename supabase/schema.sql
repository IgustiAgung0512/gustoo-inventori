-- =====================================================================
-- GUSTOO COFFEE - Sistem Inventori Stok
-- Skema database Supabase (Postgres)
-- Jalankan file ini di Supabase > SQL Editor > New query > Run
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. TABEL MASTER
-- ---------------------------------------------------------------------

-- Bahan baku / bahan jadi yang stoknya dilacak
create table if not exists bahan (
  id            uuid primary key default gen_random_uuid(),
  nama          text not null unique,
  satuan        text not null check (satuan in ('GR','ML','PCS')),
  harga_beli    numeric not null default 0,   -- harga per kemasan
  isi_kemasan   numeric not null default 1 check (isi_kemasan > 0), -- ukuran kemasan dalam satuan
  stok          numeric not null default 0,   -- stok saat ini (satuan dasar)
  stok_min      numeric not null default 0,   -- batas peringatan stok menipis
  kategori      text,
  aktif         boolean not null default true,
  updated_at    timestamptz not null default now()
);

-- Menu yang dijual
create table if not exists menu (
  id            uuid primary key default gen_random_uuid(),
  nama          text not null unique,
  kategori      text not null default 'LAINNYA',
  harga_jual    numeric not null default 0,
  aktif         boolean not null default true,
  urutan        int not null default 0
);

-- Resep / bill of materials: 1 baris = 1 bahan yang dipakai untuk 1 porsi menu
create table if not exists resep (
  id            uuid primary key default gen_random_uuid(),
  menu_id       uuid not null references menu(id) on delete cascade,
  bahan_id      uuid not null references bahan(id) on delete restrict,
  qty           numeric not null check (qty > 0),  -- dalam satuan bahan
  unique (menu_id, bahan_id)
);

-- ---------------------------------------------------------------------
-- 2. TABEL TRANSAKSI
-- ---------------------------------------------------------------------

create sequence if not exists pesanan_kode_seq;

create table if not exists pesanan (
  id            uuid primary key default gen_random_uuid(),
  kode          text not null default ('GC-' || to_char(now(),'YYMMDD') || '-' || lpad(nextval('pesanan_kode_seq')::text, 3, '0')),
  waktu         timestamptz not null default now(),
  total         numeric not null default 0,   -- omzet
  hpp           numeric not null default 0,   -- harga pokok
  catatan       text,
  status        text not null default 'selesai' check (status in ('selesai','batal')),
  dibuat_oleh   uuid
);

create table if not exists pesanan_item (
  id            uuid primary key default gen_random_uuid(),
  pesanan_id    uuid not null references pesanan(id) on delete cascade,
  menu_id       uuid references menu(id) on delete set null,
  nama_menu     text not null,
  qty           int not null check (qty > 0),
  harga_satuan  numeric not null default 0,
  hpp_satuan    numeric not null default 0
);

-- Semua pergerakan stok: masuk (beli), keluar (pesanan), koreksi (opname)
create table if not exists mutasi_stok (
  id            uuid primary key default gen_random_uuid(),
  bahan_id      uuid not null references bahan(id) on delete cascade,
  waktu         timestamptz not null default now(),
  tipe          text not null check (tipe in ('masuk','keluar','koreksi')),
  qty           numeric not null,          -- selalu positif; arah ditentukan tipe
  harga_satuan  numeric,
  ref_id        uuid,                      -- id pesanan untuk tipe keluar
  catatan       text
);

create index if not exists idx_pesanan_waktu on pesanan (waktu desc);
create index if not exists idx_item_pesanan on pesanan_item (pesanan_id);
create index if not exists idx_mutasi_bahan on mutasi_stok (bahan_id, waktu desc);
create index if not exists idx_mutasi_waktu on mutasi_stok (waktu desc);
create index if not exists idx_resep_menu on resep (menu_id);

-- ---------------------------------------------------------------------
-- 3. FUNGSI: catat pesanan + potong stok (atomik)
-- ---------------------------------------------------------------------
create or replace function catat_pesanan(p_items jsonb, p_catatan text default null)
returns uuid
language plpgsql
security invoker
as $$
declare
  v_id     uuid;
  v_total  numeric := 0;
  v_hpp    numeric := 0;
  it       jsonb;
  r        record;
  v_qty    numeric;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Pesanan kosong';
  end if;

  insert into pesanan (catatan, dibuat_oleh)
  values (p_catatan, auth.uid())
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((it->>'qty')::numeric, 0);
    if v_qty <= 0 then continue; end if;

    insert into pesanan_item (pesanan_id, menu_id, nama_menu, qty, harga_satuan, hpp_satuan)
    values (v_id,
            nullif(it->>'menu_id','')::uuid,
            it->>'nama',
            v_qty::int,
            coalesce((it->>'harga')::numeric, 0),
            coalesce((it->>'hpp')::numeric, 0));

    v_total := v_total + coalesce((it->>'harga')::numeric, 0) * v_qty;
    v_hpp   := v_hpp   + coalesce((it->>'hpp')::numeric, 0) * v_qty;

    -- potong stok sesuai resep
    for r in
      select rp.bahan_id, sum(rp.qty * v_qty) as pakai
      from resep rp
      where rp.menu_id = nullif(it->>'menu_id','')::uuid
      group by rp.bahan_id
    loop
      update bahan set stok = stok - r.pakai, updated_at = now() where id = r.bahan_id;
      insert into mutasi_stok (bahan_id, tipe, qty, ref_id, catatan)
      values (r.bahan_id, 'keluar', r.pakai, v_id, 'Pesanan');
    end loop;
  end loop;

  update pesanan set total = v_total, hpp = v_hpp where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- 4. FUNGSI: batalkan pesanan + kembalikan stok
-- ---------------------------------------------------------------------
create or replace function batalkan_pesanan(p_id uuid)
returns void
language plpgsql
security invoker
as $$
declare r record;
begin
  if (select status from pesanan where id = p_id) = 'batal' then
    raise exception 'Pesanan sudah dibatalkan';
  end if;

  for r in select bahan_id, sum(qty) as qty from mutasi_stok
           where ref_id = p_id and tipe = 'keluar' group by bahan_id loop
    update bahan set stok = stok + r.qty, updated_at = now() where id = r.bahan_id;
    insert into mutasi_stok (bahan_id, tipe, qty, ref_id, catatan)
    values (r.bahan_id, 'masuk', r.qty, p_id, 'Pembatalan pesanan');
  end loop;

  update pesanan set status = 'batal' where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- 5. FUNGSI: tambah stok (pembelian) dan koreksi (opname)
-- ---------------------------------------------------------------------
create or replace function tambah_stok(p_bahan uuid, p_qty numeric, p_harga numeric default null, p_catatan text default null)
returns void
language plpgsql
security invoker
as $$
begin
  if p_qty is null or p_qty <= 0 then raise exception 'Jumlah harus lebih dari 0'; end if;

  update bahan
     set stok = stok + p_qty,
         harga_beli = coalesce(p_harga, harga_beli),
         updated_at = now()
   where id = p_bahan;

  insert into mutasi_stok (bahan_id, tipe, qty, harga_satuan, catatan)
  values (p_bahan, 'masuk', p_qty,
          case when p_harga is null then null else p_harga / nullif((select isi_kemasan from bahan where id = p_bahan),0) end,
          p_catatan);
end $$;

create or replace function koreksi_stok(p_bahan uuid, p_stok numeric, p_catatan text default null)
returns void
language plpgsql
security invoker
as $$
declare v_selisih numeric;
begin
  select p_stok - stok into v_selisih from bahan where id = p_bahan;
  update bahan set stok = p_stok, updated_at = now() where id = p_bahan;
  insert into mutasi_stok (bahan_id, tipe, qty, catatan)
  values (p_bahan, 'koreksi', abs(coalesce(v_selisih,0)),
          coalesce(p_catatan, 'Koreksi stok opname') || ' (' || case when coalesce(v_selisih,0) >= 0 then '+' else '-' end || ')');
end $$;

grant execute on function catat_pesanan(jsonb, text) to authenticated;
grant execute on function batalkan_pesanan(uuid) to authenticated;
grant execute on function tambah_stok(uuid, numeric, numeric, text) to authenticated;
grant execute on function koreksi_stok(uuid, numeric, text) to authenticated;

-- ---------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY
--    Data hanya bisa dibaca/ditulis oleh user yang login (staff cafe).
--    Anon key (publik di file config.js) tidak bisa akses data sama sekali.
-- ---------------------------------------------------------------------
alter table bahan         enable row level security;
alter table menu          enable row level security;
alter table resep         enable row level security;
alter table pesanan       enable row level security;
alter table pesanan_item  enable row level security;
alter table mutasi_stok   enable row level security;

drop policy if exists "staff bahan"   on bahan;
drop policy if exists "staff menu"    on menu;
drop policy if exists "staff resep"   on resep;
drop policy if exists "staff pesanan" on pesanan;
drop policy if exists "staff item"    on pesanan_item;
drop policy if exists "staff mutasi"  on mutasi_stok;

create policy "staff bahan"   on bahan        for all to authenticated using (true) with check (true);
create policy "staff menu"    on menu         for all to authenticated using (true) with check (true);
create policy "staff resep"   on resep        for all to authenticated using (true) with check (true);
create policy "staff pesanan" on pesanan      for all to authenticated using (true) with check (true);
create policy "staff item"    on pesanan_item for all to authenticated using (true) with check (true);
create policy "staff mutasi"  on mutasi_stok  for all to authenticated using (true) with check (true);

revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
