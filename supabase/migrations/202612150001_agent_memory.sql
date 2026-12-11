-- Ingatan per nasabah untuk Jennie: fakta yang disebut nasabah sendiri (nama panggilan, tanggal gajian, janji, dan sejenisnya).
-- Isi disimpan terenkripsi di kolom data oleh server. Hanya diakses server (service role). Lihat docs/PROMPT-AGEN-PENDAMPING-NASABAH.md Fase 3D.
create table if not exists public.agent_memory(
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  data text not null check (length(data) <= 20000),
  updated_at timestamptz not null default now(),
  primary key (organization_id, lead_id),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id) on delete cascade
);
alter table public.agent_memory enable row level security;
revoke all on public.agent_memory from anon, authenticated;
drop trigger if exists agent_memory_touch on public.agent_memory;
create trigger agent_memory_touch before update on public.agent_memory for each row execute function touch_updated_at();
