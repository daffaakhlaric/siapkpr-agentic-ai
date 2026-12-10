-- Pusat otomasi: playbook dan jalannya. Playbook bawaan ada di kode (lib/v4/agent/playbooks.ts);
-- tabel ini menyimpan perubahan admin dan playbook buatan sendiri. Hanya diakses server (service role).
create table if not exists public.playbooks(
  organization_id uuid not null references public.organizations,
  code text not null,
  name text not null,
  description text not null default '',
  trigger jsonb not null,
  stop_on text,
  steps jsonb not null default '[]',
  autonomy text not null default 'usulan' check (autonomy in ('otomatis','usulan','mati')),
  active boolean not null default true,
  version int not null default 1,
  rules jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  primary key (organization_id, code)
);
create table if not exists public.playbook_runs(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  playbook text not null,
  lead_id uuid not null,
  key text not null,
  status text not null check (status in ('berjalan','menunggu','selesai','dihentikan','gagal')),
  step int not null default 0,
  next_at timestamptz,
  result text,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, key),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id)
);
-- Satu nasabah tidak boleh punya dua run aktif dari playbook yang sama.
create unique index if not exists playbook_runs_active on public.playbook_runs(organization_id, playbook, lead_id) where status in ('berjalan','menunggu');
create index if not exists playbook_runs_org on public.playbook_runs(organization_id, created_at desc);

do $$ declare t text; begin
  foreach t in array array['playbooks','playbook_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function touch_updated_at()', t || '_touch', t);
  end loop;
end $$;
