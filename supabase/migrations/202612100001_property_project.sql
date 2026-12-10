-- Master proyek perumahan (admin SiapKPR): rekening program per proyek, tipe unit, harga, dan spesifikasi.
-- Hanya diakses server (service role).
create table if not exists public.property_project(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  name text not null,
  developer text not null default '',
  location text not null default '',
  bank_name text not null default '',
  account_number text not null default '' check (account_number ~ '^([0-9]{6,20})?$'),
  account_holder text not null default '',
  units jsonb not null default '[]',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists property_project_name on public.property_project(organization_id, lower(name));
alter table public.property_project enable row level security;
revoke all on public.property_project from anon, authenticated;
drop trigger if exists property_project_touch on public.property_project;
create trigger property_project_touch before update on public.property_project for each row execute function touch_updated_at();
