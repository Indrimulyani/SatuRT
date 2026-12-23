-- =========================================================================
-- SatuRT — Supabase PostgreSQL Schema + Multi-Role RLS + Storage Bucket
-- Jalankan SEKALI di: Supabase Dashboard -> SQL Editor -> New Query -> Run
-- Aman untuk dijalankan ulang (idempotent).
-- =========================================================================

create extension if not exists "pgcrypto";

-- -------------------------------------------------------------------------
-- 1. MASTER SETTINGS & RBAC (MULTI-ROLE PERMISSION UNION)
-- -------------------------------------------------------------------------
create table if not exists public.settings (
  key text primary key,
  value text not null default '',
  description text default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.roles (
  role_id text primary key,
  role_name text not null,
  permissions_json jsonb not null default '[]'::jsonb
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  short_name text not null default '',
  unit text not null default '-',
  nik text not null default '',
  kk_number text not null default '',
  birth_place text not null default '',
  birth_date date,
  gender text not null default 'Laki-laki',
  religion text not null default 'Islam',
  occupation text not null default '',
  marital_status text not null default 'Belum Menikah',
  education text not null default 'SMA / SMK',
  phone text not null default '',
  residency_status text not null default 'Tetap',
  must_change_password boolean not null default false,
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  role_id text not null references public.roles(role_id) on delete cascade,
  assigned_at timestamptz not null default now(),
  unique (email, role_id)
);
create index if not exists idx_user_roles_email on public.user_roles(lower(email));

-- -------------------------------------------------------------------------
-- 2. DATA WARGA & ANGGOTA KELUARGA (FULL JIWA PER NO. KK)
-- -------------------------------------------------------------------------
create table if not exists public.warga (
  id text primary key,
  kk_number text not null unique,
  head_name text not null,
  unit text not null default '-',
  phone text not null default '',
  members_count integer not null default 1,
  residency_status text not null default 'Tetap',
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.warga_members (
  id text primary key,
  kk_number text not null,
  family_role text not null default 'Anggota Lain',
  full_name text not null,
  nik text not null default '',
  birth_place text not null default '',
  birth_date date,
  gender text not null default 'Laki-laki',
  religion text not null default 'Islam',
  occupation text not null default '',
  marital_status text not null default 'Belum Menikah',
  education text not null default 'SMA / SMK',
  phone text not null default '',
  unit text not null default '-',
  residency_status text not null default 'Tetap',
  email text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_warga_members_kk on public.warga_members(kk_number);
create index if not exists idx_warga_members_email on public.warga_members(lower(email));

-- -------------------------------------------------------------------------
-- 3. SURAT-MENYURAT & PELAPORAN LINGKUNGAN
-- -------------------------------------------------------------------------
create table if not exists public.letters (
  id text primary key,
  letter_number text not null default '',
  verify_code text not null default '',
  template_id text not null default 'domisili',
  title text not null,
  applicant_name text not null,
  applicant_email text not null default '',
  unit text not null default '-',
  purpose text not null default '',
  extra_fields_json jsonb not null default '{}'::jsonb,
  attachments_json jsonb not null default '[]'::jsonb,
  mode text not null default 'active',
  status text not null default 'pending',
  notif_status boolean not null default true,
  copy_email boolean not null default false,
  reviewer_note text not null default '',
  signed_by text not null default '',
  signed_role text not null default '',
  signed_at timestamptz,
  signature_data text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_letters_verify_code on public.letters(upper(verify_code));
create index if not exists idx_letters_applicant on public.letters(lower(applicant_email));

create table if not exists public.reports (
  id text primary key,
  category text not null default 'Umum',
  title text not null,
  location text not null default '-',
  reporter_name text not null,
  reporter_email text not null default '',
  status text not null default 'pending',
  note text not null default '',
  resolution_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -------------------------------------------------------------------------
-- 4. KEUANGAN RT (IURAN & BUKU KAS)
-- -------------------------------------------------------------------------
create table if not exists public.payments (
  id text primary key,
  kk_number text not null default '',
  payer_name text not null,
  payer_email text not null default '',
  unit text not null default '-',
  period text not null,
  amount numeric(14,2) not null default 0,
  method text not null default 'Transfer BCA',
  status text not null default 'pending',
  proof_note text not null default '',
  created_at timestamptz not null default now(),
  verified_by text not null default '',
  verified_at timestamptz
);

create table if not exists public.cash_ledger (
  id text primary key,
  date date not null default current_date,
  type text not null check (type in ('income', 'expense')),
  account text not null default 'Bank RT',
  category text not null default 'Operasional',
  description text not null,
  amount numeric(14,2) not null default 0,
  recorded_by text not null default '',
  created_at timestamptz not null default now()
);

-- -------------------------------------------------------------------------
-- 5. KOMUNIKASI, KEGIATAN, FASILITAS & INVENTARIS
-- -------------------------------------------------------------------------
create table if not exists public.announcements (
  id text primary key,
  title text not null,
  category text not null default 'Info RT',
  priority text not null default 'Normal',
  body text not null,
  active boolean not null default true,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id text primary key,
  title text not null,
  event_date date not null,
  event_time text not null default '08.00 WIB',
  location text not null default '-',
  pic text not null default '',
  description text not null default '',
  rsvp_emails_json jsonb not null default '[]'::jsonb,
  status text not null default 'Terjadwal',
  created_at timestamptz not null default now()
);

create table if not exists public.facilities (
  id text primary key,
  name text not null,
  location text not null default '-',
  capacity integer not null default 20,
  status text not null default 'Tersedia',
  rules text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.facility_bookings (
  id text primary key,
  facility_id text not null references public.facilities(id) on delete cascade,
  facility_name text not null,
  applicant_name text not null,
  applicant_email text not null default '',
  unit text not null default '-',
  book_date date not null,
  session text not null default 'Pagi',
  purpose text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default now()
);
create index if not exists idx_bookings_slot on public.facility_bookings(facility_id, book_date, session);

create table if not exists public.inventory (
  id text primary key,
  name text not null,
  category text not null default 'Perlengkapan',
  qty integer not null default 1,
  condition text not null default 'Baik',
  location text not null default 'Gudang Balai',
  notes text not null default '',
  updated_at timestamptz not null default now()
);

-- -------------------------------------------------------------------------
-- 6. SISTEM: NOTIFIKASI, BACKUP & AUDIT LOG
-- -------------------------------------------------------------------------
create table if not exists public.notifications (
  id text primary key,
  recipient_email text not null default 'ALL',
  module text not null default 'sistem',
  target_id text not null default '',
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.backups (
  id text primary key,
  file_name text not null,
  file_url text not null default '#',
  size_label text not null default '0 KB',
  created_by text not null default '',
  status text not null default 'done',
  created_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id bigserial primary key,
  timestamp timestamptz not null default now(),
  actor_email text not null default '',
  action text not null,
  module text not null default 'sistem',
  target_id text not null default '',
  detail text not null default ''
);

-- -------------------------------------------------------------------------
-- 7. HELPER PERMISSION UNION & VERIFIKASI QR PUBLIK
-- -------------------------------------------------------------------------
create or replace function public.current_user_email()
returns text language sql stable security definer as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

create or replace function public.has_permission(p_perm text)
returns boolean language sql stable security definer as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.role_id = ur.role_id
    where lower(ur.email) = public.current_user_email()
      and r.permissions_json ? p_perm
  );
$$;

-- Lookup publik hanya untuk verifikasi QR surat resmi (tidak membuka data lain)
create or replace function public.verify_document_public(p_code text)
returns table (
  id text,
  letter_number text,
  verify_code text,
  title text,
  actor text,
  loc text,
  signed_by text,
  signed_role text,
  signed_at timestamptz,
  status text
) language sql stable security definer as $$
  select l.id, l.letter_number, l.verify_code, l.title,
         l.applicant_name, l.unit, l.signed_by, l.signed_role,
         l.signed_at, l.status
  from public.letters l
  where upper(l.verify_code) = upper(trim(p_code))
    and l.status = 'done'
  limit 1;
$$;

-- Trigger otomatis membuat row profiles & role 'warga' saat user daftar via Supabase Auth
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text := coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1));
  v_unit text := coalesce(new.raw_user_meta_data ->> 'unit', '-');
begin
  insert into public.profiles (user_id, email, full_name, short_name, unit, phone, nik, kk_number)
  values (
    new.id,
    lower(new.email),
    v_name,
    split_part(v_name, ' ', 1),
    v_unit,
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.raw_user_meta_data ->> 'nik', ''),
    coalesce(new.raw_user_meta_data ->> 'kk_number', '')
  )
  on conflict (user_id) do nothing;

  insert into public.user_roles (email, role_id)
  values (lower(new.email), 'warga')
  on conflict (email, role_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- -------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) — AKTIF DI SELURUH TABEL
-- -------------------------------------------------------------------------
alter table public.settings enable row level security;
alter table public.roles enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.warga enable row level security;
alter table public.warga_members enable row level security;
alter table public.letters enable row level security;
alter table public.reports enable row level security;
alter table public.payments enable row level security;
alter table public.cash_ledger enable row level security;
alter table public.announcements enable row level security;
alter table public.events enable row level security;
alter table public.facilities enable row level security;
alter table public.facility_bookings enable row level security;
alter table public.inventory enable row level security;
alter table public.notifications enable row level security;
alter table public.backups enable row level security;
alter table public.audit_log enable row level security;

-- Read policies
create policy settings_read on public.settings for select to authenticated using (true);
create policy settings_write on public.settings for all to authenticated using (public.has_permission('settings.manage')) with check (public.has_permission('settings.manage'));

create policy roles_read on public.roles for select to authenticated using (true);
create policy profiles_self_or_admin on public.profiles for select to authenticated using (user_id = auth.uid() or public.has_permission('warga.view') or public.has_permission('settings.manage'));
create policy profiles_update_self_or_admin on public.profiles for update to authenticated using (user_id = auth.uid() or public.has_permission('settings.manage')) with check (user_id = auth.uid() or public.has_permission('settings.manage'));

create policy user_roles_read on public.user_roles for select to authenticated using (lower(email) = public.current_user_email() or public.has_permission('settings.manage'));
create policy user_roles_admin on public.user_roles for all to authenticated using (public.has_permission('settings.manage')) with check (public.has_permission('settings.manage'));

create policy warga_read on public.warga for select to authenticated using (public.has_permission('warga.view'));
create policy warga_write on public.warga for all to authenticated using (public.has_permission('warga.manage')) with check (public.has_permission('warga.manage'));

create policy warga_members_read on public.warga_members for select to authenticated using (public.has_permission('warga.view') or lower(email) = public.current_user_email());
create policy warga_members_write on public.warga_members for all to authenticated using (public.has_permission('warga.manage')) with check (public.has_permission('warga.manage'));

create policy letters_read on public.letters for select to authenticated using (lower(applicant_email) = public.current_user_email() or public.has_permission('surat.approve'));
create policy letters_insert on public.letters for insert to authenticated with check (lower(applicant_email) = public.current_user_email() or public.has_permission('surat.approve'));
create policy letters_update on public.letters for update to authenticated using (public.has_permission('surat.approve') or lower(applicant_email) = public.current_user_email());

create policy reports_read on public.reports for select to authenticated using (lower(reporter_email) = public.current_user_email() or public.has_permission('pelaporan.manage'));
create policy reports_insert on public.reports for insert to authenticated with check (true);
create policy reports_update on public.reports for update to authenticated using (public.has_permission('pelaporan.manage'));

create policy payments_read on public.payments for select to authenticated using (lower(payer_email) = public.current_user_email() or public.has_permission('keuangan.manage'));
create policy payments_insert on public.payments for insert to authenticated with check (true);
create policy payments_update on public.payments for update to authenticated using (public.has_permission('keuangan.manage'));

create policy ledger_read on public.cash_ledger for select to authenticated using (public.has_permission('keuangan.view'));
create policy ledger_write on public.cash_ledger for all to authenticated using (public.has_permission('keuangan.manage')) with check (public.has_permission('keuangan.manage'));

create policy ann_read on public.announcements for select to authenticated using (true);
create policy ann_write on public.announcements for all to authenticated using (public.has_permission('komunikasi.manage')) with check (public.has_permission('komunikasi.manage'));

create policy events_read on public.events for select to authenticated using (true);
create policy events_write on public.events for all to authenticated using (public.has_permission('kegiatan.manage') or public.has_permission('kegiatan.view')) with check (true);

create policy facilities_read on public.facilities for select to authenticated using (true);
create policy facilities_write on public.facilities for all to authenticated using (public.has_permission('fasilitas.manage')) with check (public.has_permission('fasilitas.manage'));

create policy bookings_read on public.facility_bookings for select to authenticated using (lower(applicant_email) = public.current_user_email() or public.has_permission('fasilitas.manage'));
create policy bookings_insert on public.facility_bookings for insert to authenticated with check (true);
create policy bookings_update on public.facility_bookings for update to authenticated using (public.has_permission('fasilitas.manage'));

create policy inventory_read on public.inventory for select to authenticated using (public.has_permission('inventaris.view'));
create policy inventory_write on public.inventory for all to authenticated using (public.has_permission('inventaris.manage')) with check (public.has_permission('inventaris.manage'));

create policy notif_read on public.notifications for select to authenticated using (upper(recipient_email) = 'ALL' or lower(recipient_email) = public.current_user_email());
create policy notif_insert on public.notifications for insert to authenticated with check (true);
create policy notif_update on public.notifications for update to authenticated using (upper(recipient_email) = 'ALL' or lower(recipient_email) = public.current_user_email());

create policy backups_read on public.backups for select to authenticated using (public.has_permission('backup.view'));
create policy backups_write on public.backups for all to authenticated using (public.has_permission('backup.view')) with check (public.has_permission('backup.view'));

create policy audit_read on public.audit_log for select to authenticated using (public.has_permission('audit.view'));
create policy audit_insert on public.audit_log for insert to authenticated with check (true);

-- -------------------------------------------------------------------------
-- 9. STORAGE BUCKET UNTUK LAMPIRAN SURAT (KTP, KK, PDF)
-- -------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('saturt-attachments', 'saturt-attachments', false, 2097152)
on conflict (id) do nothing;

create policy saturt_att_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'saturt-attachments');
create policy saturt_att_read on storage.objects for select to authenticated
  using (bucket_id = 'saturt-attachments');

-- -------------------------------------------------------------------------
-- 10. SEED DATA AWAL (ROLES, SETTINGS & FASILITAS DEFAULT)
-- -------------------------------------------------------------------------
insert into public.roles (role_id, role_name, permissions_json) values
  ('warga', 'Warga', '["dashboard.view","surat.view","keuangan.view","komunikasi.view","pelaporan.view","kegiatan.view","fasilitas.view"]'::jsonb),
  ('ketua_rt', 'Ketua RT', '["dashboard.view","warga.view","warga.manage","surat.view","surat.approve","keuangan.view","keuangan.manage","komunikasi.view","komunikasi.manage","pelaporan.view","pelaporan.manage","kegiatan.view","kegiatan.manage","fasilitas.view","fasilitas.manage","inventaris.view","inventaris.manage","analytics.view","audit.view","backup.view","settings.manage"]'::jsonb),
  ('sekretaris', 'Sekretaris', '["dashboard.view","warga.view","warga.manage","surat.view","surat.approve","komunikasi.view","komunikasi.manage","kegiatan.view","kegiatan.manage","fasilitas.view","fasilitas.manage","inventaris.view"]'::jsonb),
  ('bendahara', 'Bendahara', '["dashboard.view","warga.view","surat.view","keuangan.view","keuangan.manage","komunikasi.view","pelaporan.view","kegiatan.view","fasilitas.view","inventaris.view","analytics.view"]'::jsonb)
on conflict (role_id) do nothing;

insert into public.settings (key, value, description) values
  ('rt_name', 'RT 05 / RW 03', 'Nama wilayah RT/RW'),
  ('village', 'Kel. Sukamaju', 'Kelurahan / Desa'),
  ('city', 'Jakarta Selatan', 'Kota / Kabupaten'),
  ('chairperson', 'Dimas Santoso', 'Nama Ketua RT'),
  ('phone_rt', '0812-3456-7801', 'No. HP Ketua RT'),
  ('treasurer', 'Hendra Wijaya', 'Nama Bendahara'),
  ('phone_bendahara', '0812-3456-7802', 'No. HP Bendahara'),
  ('secretary', 'Rina Marlina', 'Nama Sekretaris'),
  ('phone_sekretaris', '0813-4455-7803', 'No. HP Sekretaris'),
  ('admin_name', 'Admin RT 05', 'Nama Admin SatuRT'),
  ('phone_admin', '0811-2233-7800', 'No. HP Admin SatuRT'),
  ('dues_monthly_amount', '50000', 'Nominal iuran bulanan per KK (Rp)'),
  ('dues_due_day', '10', 'Tanggal jatuh tempo setiap bulan'),
  ('current_period', 'Des 2026', 'Periode iuran aktif')
on conflict (key) do nothing;

insert into public.facilities (id, name, location, capacity, status, rules) values
  ('FAS-001', 'Balai Warga RT 05', 'Jl. Sukamaju Tengah', 60, 'Tersedia', 'Wajib dibersihkan setelah pemakaian'),
  ('FAS-002', 'Lapangan Serbaguna', 'Blok A Utara', 80, 'Tersedia', 'Maksimal pukul 21.00 WIB'),
  ('FAS-003', 'Tenda & Kursi RT', 'Gudang Balai', 50, 'Tersedia', 'Pengembalian maksimal H+1')
on conflict (id) do nothing;
