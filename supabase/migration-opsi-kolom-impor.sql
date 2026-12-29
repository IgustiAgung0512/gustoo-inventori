-- =====================================================================
-- Kolom opsional hasil impor Majoo: metode bayar, jenis order, status bayar
-- Jalankan sekali di Supabase > SQL Editor. Aman diulang.
-- =====================================================================

alter table pesanan add column if not exists metode_bayar text;
alter table pesanan add column if not exists jenis_order  text;
alter table pesanan add column if not exists status_bayar text;

-- ganti fungsi impor: tambah 3 parameter opsional di belakang
drop function if exists catat_pesanan_impor(jsonb, timestamptz, text, text);

create or replace function catat_pesanan_impor(
  p_items   jsonb,
  p_waktu   timestamptz,
  p_kode    text default null,
  p_catatan text default null,
  p_metode  text default null,
  p_jenis   text default null,
  p_status  text default null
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

  insert into pesanan (waktu, catatan, kode, dibuat_oleh, metode_bayar, jenis_order, status_bayar)
  values (coalesce(p_waktu, now()), p_catatan,
          coalesce(p_kode, 'IMP-' || to_char(coalesce(p_waktu, now()), 'YYMMDD-HH24MISS')),
          auth.uid(), nullif(p_metode, ''), nullif(p_jenis, ''), nullif(p_status, ''))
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

grant execute on function catat_pesanan_impor(jsonb, timestamptz, text, text, text, text, text) to authenticated;
