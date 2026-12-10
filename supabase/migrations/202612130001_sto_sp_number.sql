-- Nomor Surat Pernyataan Save to Own terpadu: berurutan per organisasi per tahun (035/SPKK/SiapKPR/IX/2026).
-- Hanya diakses server (service role). Lihat docs/superpowers/specs/2026-12-10-save-to-own-terpadu-design.md.
create table if not exists public.sto_sp_counter(
  organization_id uuid not null references public.organizations,
  year integer not null check (year between 2000 and 2999),
  last integer not null default 0 check (last >= 0),
  updated_at timestamptz not null default now(),
  primary key (organization_id, year)
);
alter table public.sto_sp_counter enable row level security;
revoke all on public.sto_sp_counter from anon, authenticated;

create or replace function public.next_sp_number(p_org uuid, p_year integer)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.sto_sp_counter as c (organization_id, year, last)
  values (p_org, p_year, 1)
  on conflict (organization_id, year) do update set last = c.last + 1, updated_at = now()
  returning last;
$$;
revoke all on function public.next_sp_number(uuid, integer) from public;
grant execute on function public.next_sp_number(uuid, integer) to service_role;
