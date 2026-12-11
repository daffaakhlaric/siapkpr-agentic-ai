-- Prospek untuk Jennie (Fase 3B): nomor yang didaftarkan tim SiapKPR sebelum menjadi nasabah.
-- Satu prospek = satu baris leads (draf lokal) + satu baris di sini. Isi (nama panggilan, sumber, proyek incaran, tonggak corong) terenkripsi.
create table if not exists public.agent_prospect(
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  data text not null check (length(data) <= 20000),
  updated_at timestamptz not null default now(),
  primary key (organization_id, lead_id),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id) on delete cascade
);
alter table public.agent_prospect enable row level security;
revoke all on public.agent_prospect from anon, authenticated;
drop trigger if exists agent_prospect_touch on public.agent_prospect;
create trigger agent_prospect_touch before update on public.agent_prospect for each row execute function touch_updated_at();
