-- Hasil layanan verifikasi (multiplatform, nomor HP, perusahaan, alamat). Nilai mentah sensitif (NIK, nomor HP)
-- tidak disimpan: hanya hash masukan dan ringkasan hasil. Hanya service role yang menulis; baca per organisasi.
create table if not exists public.vendor_checks(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  kind text not null check (kind in ('multiplatform','phone','company','address')),
  status text not null check (status in ('running','success','no_record','failed','uncertain','invalid_input')),
  input_hash text not null,
  mode text not null check (mode in ('dummy','live')),
  vendor_code text,
  transaction_id text,
  pricing text check (pricing in ('FREE','PAY')),
  summary jsonb not null default '{}',
  superseded boolean not null default false,
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id)
);
-- Satu hasil aktif per (lead, layanan, masukan): panggilan bersamaan hanya satu yang jalan; hasil berbayar dipakai ulang.
create unique index if not exists vendor_checks_active on public.vendor_checks(organization_id, lead_id, kind, input_hash) where not superseded and status in ('running','success','no_record','uncertain');
create index if not exists vendor_checks_lead on public.vendor_checks(organization_id, lead_id, created_at desc);
alter table public.vendor_checks enable row level security;
drop policy if exists vendor_checks_read on public.vendor_checks;
create policy vendor_checks_read on public.vendor_checks for select to authenticated using (org_role(organization_id) is not null);
revoke insert, update, delete on public.vendor_checks from anon, authenticated;
drop trigger if exists vendor_checks_touch on public.vendor_checks;
create trigger vendor_checks_touch before update on public.vendor_checks for each row execute function touch_updated_at();
