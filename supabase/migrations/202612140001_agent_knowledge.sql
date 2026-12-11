-- Basis pengetahuan Jennie: versi butir fakta (draf, disetujui, diganti). Agen hanya memakai versi disetujui.
-- Hanya diakses server (service role), pola sama dengan tabel agen lain. Lihat docs/PROMPT-AGEN-PENDAMPING-NASABAH.md Fase 3B.
create table if not exists public.agent_knowledge(
  organization_id uuid not null references public.organizations,
  version integer not null check (version > 0),
  status text not null check (status in ('draf','disetujui','diganti')),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  source text not null default '' check (length(source) <= 200),
  created_by text not null,
  created_at timestamptz not null default now(),
  approved_by text,
  approved_at timestamptz,
  primary key (organization_id, version)
);
-- Paling banyak satu draf terbuka dan satu versi disetujui per organisasi.
create unique index if not exists agent_knowledge_one_draft on public.agent_knowledge(organization_id) where status = 'draf';
create unique index if not exists agent_knowledge_one_active on public.agent_knowledge(organization_id) where status = 'disetujui';
alter table public.agent_knowledge enable row level security;
revoke all on public.agent_knowledge from anon, authenticated;
