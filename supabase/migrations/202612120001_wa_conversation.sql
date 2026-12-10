-- Inbox WhatsApp: status per percakapan (label, sudah dibaca, waktu agen aktif lagi setelah admin mengambil alih).
-- Hanya diakses server (service role), pola sama dengan tabel agen lain. Lihat docs/superpowers/specs/2026-12-10-inbox-design.md.
create table if not exists public.wa_conversation(
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  labels text[] not null default '{}' check (cardinality(labels) <= 10),
  read_at timestamptz,
  resume_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (organization_id, lead_id),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id)
);
create index if not exists wa_conversation_resume on public.wa_conversation(organization_id, resume_at) where resume_at is not null;

alter table public.wa_conversation enable row level security;
revoke all on public.wa_conversation from anon, authenticated;
drop trigger if exists wa_conversation_touch on public.wa_conversation;
create trigger wa_conversation_touch before update on public.wa_conversation for each row execute function touch_updated_at();
