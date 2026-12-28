-- =====================================================================
-- Migrasi: Impor penjualan (Majoo) + jalur Open API Majoo
-- Jalankan di Supabase > SQL Editor setelah schema.sql
-- =====================================================================

-- 1. Alias nama menu (nama menu di Majoo -> menu di sistem kita)
create table if not exists menu_alias (
  id          uuid primary key default gen_random_uuid(),
  alias       text not null unique,
  menu_id     uuid not null references menu(id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- 2. Riwayat impor
create table if not exists impor_batch (
  id         uuid primary key default gen_random_uuid(),
  waktu      timestamptz not null default now(),
  sumber     text not null default 'majoo',
  nama_file  text,
  baris      int not null default 0,
  pesanan    int not null default 0,
  total      numeric not null default 0,
  catatan    text
);

-- 3. Setelan koneksi Majoo Open API (belum aktif sampai kredensial diisi)
create table if not exists majoo_settings (
  id          int primary key default 1 check (id = 1),
  base_url    text,
  api_key     text,
  aktif       boolean not null default false,
  last_sync   timestamptz,
  updated_at  timestamptz not null default now()
);
insert into majoo_settings (id) values (1) on conflict (id) do nothing;

-- 4. Catat pesanan hasil impor pada tanggal tertentu (stok tetap dipotong)
create or replace function catat_pesanan_impor(
  p_items  jsonb,
  p_waktu  timestamptz,
  p_kode   text default null,
  p_catatan text default null
)
returns uuid
language plpgsql
security invoker
as $$
declare
  v_id    uuid;
  v_total numeric := 0;
  v_hpp   numeric := 0;
  it      jsonb;
  r       record;
  v_qty   numeric;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Data impor kosong';
  end if;

  insert into pesanan (waktu, catatan, kode, dibuat_oleh)
  values (coalesce(p_waktu, now()), p_catatan, coalesce(p_kode, 'IMP-' || to_char(coalesce(p_waktu, now()), 'YYMMDD-HH24MISS')), auth.uid())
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
    v_hpp   := v_hpp + coalesce((it->>'hpp')::numeric, 0) * v_qty;

    for r in
      select rp.bahan_id, sum(rp.qty * v_qty) as pakai
      from resep rp
      where rp.menu_id = nullif(it->>'menu_id','')::uuid
      group by rp.bahan_id
    loop
      update bahan set stok = stok - r.pakai, updated_at = now() where id = r.bahan_id;
      insert into mutasi_stok (bahan_id, tipe, qty, ref_id, catatan)
      values (r.bahan_id, 'keluar', r.pakai, v_id, 'Impor penjualan');
    end loop;
  end loop;

  update pesanan set total = v_total, hpp = v_hpp where id = v_id;
  return v_id;
end $$;

grant execute on function catat_pesanan_impor(jsonb, timestamptz, text, text) to authenticated;

-- 5. RLS + hak akses
alter table menu_alias    enable row level security;
alter table impor_batch   enable row level security;
alter table majoo_settings enable row level security;

drop policy if exists "staff alias"   on menu_alias;
drop policy if exists "staff impor"   on impor_batch;
drop policy if exists "staff majoo"   on majoo_settings;

create policy "staff alias" on menu_alias     for all to authenticated using (true) with check (true);
create policy "staff impor" on impor_batch    for all to authenticated using (true) with check (true);
create policy "staff majoo" on majoo_settings for all to authenticated using (true) with check (true);

grant select, insert, update, delete on menu_alias, impor_batch, majoo_settings to authenticated;
revoke all on menu_alias, impor_batch, majoo_settings from anon;

-- 6. Cek
select
  (select count(*) from menu_alias) as alias,
  (select count(*) from majoo_settings) as majoo_settings;
