-- =====================================================================
-- Migrasi keamanan: tutup pendaftaran publik + batasi akses ke staff
-- Jalankan di Supabase > SQL Editor setelah schema.sql
-- =====================================================================

-- 1. Daftar email yang boleh punya akun (allowlist)
create table if not exists staff_allowlist (
  email  text primary key,
  dibuat timestamptz not null default now()
);
insert into staff_allowlist(email) values ('igustiagung00@gmail.com') on conflict do nothing;

-- 2. Trigger: tolak pembuatan user dengan email di luar allowlist.
--    Ini yang menutup jalur "signup sendiri" walau signup di dashboard masih nyala.
create or replace function public.blokir_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from staff_allowlist where lower(email) = lower(new.email)) then
    raise exception 'Pendaftaran ditutup. Akun dibuat oleh admin cafe.';
  end if;
  return new;
end $$;

drop trigger if exists trg_blokir_signup on auth.users;
create trigger trg_blokir_signup before insert on auth.users
for each row execute function public.blokir_signup();

-- 3. Tabel staff: siapa saja yang boleh baca/tulis data cafe
create table if not exists staff (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  nama     text,
  dibuat   timestamptz not null default now()
);

-- Ganti UID di bawah dengan UID user Agung di Authentication > Users
insert into staff(user_id, nama)
select id, 'Agung' from auth.users where email = 'igustiagung00@gmail.com'
on conflict (user_id) do nothing;

create or replace function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where user_id = auth.uid());
$$;
revoke all on function is_staff() from anon;
grant execute on function is_staff() to authenticated;

alter table staff enable row level security;
drop policy if exists "staff baca" on staff;
create policy "staff baca" on staff for select to authenticated using (is_staff());
revoke all on staff from anon;
grant select on staff to authenticated;

-- 4. Ganti semua policy "for all to authenticated using (true)" jadi khusus staff
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies
           where schemaname='public'
             and tablename in ('bahan','menu','resep','pesanan','pesanan_item','mutasi_stok','menu_alias','impor_batch','majoo_settings')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['bahan','menu','resep','pesanan','pesanan_item','mutasi_stok','menu_alias','impor_batch','majoo_settings']
  loop
    execute format('create policy "staff only" on public.%I for all to authenticated using (is_staff()) with check (is_staff())', t);
  end loop;
end $$;

-- 5. Cek hasil
select tablename, policyname, roles::text, qual
from pg_policies where schemaname='public' order by tablename;
