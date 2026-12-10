-- Agen AI follow up WhatsApp (admin SiapKPR). Nomor HP, isi pesan, dan kunci sesi disimpan terenkripsi oleh server.
-- Semua tabel hanya diakses server (service role): RLS aktif tanpa policy untuk anon/authenticated.
create table if not exists public.wa_session(
  organization_id uuid primary key references public.organizations,
  status text not null default 'disconnected' check (status in ('disconnected','connecting','connected')),
  transport text not null default 'mock' check (transport in ('mock','baileys','cloud-api')),
  phone_last4 text,
  connected_at timestamptz,
  session_cipher text,
  updated_at timestamptz not null default now()
);
create table if not exists public.wa_consent(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  phone_cipher text not null,
  phone_hash text not null,
  opted_in_at timestamptz,
  opted_out_at timestamptz,
  source text not null,
  paused boolean not null default false,
  paused_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, lead_id),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id)
);
create index if not exists wa_consent_phone on public.wa_consent(organization_id, phone_hash);
create table if not exists public.agent_action(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  lead_id uuid,
  kind text not null,
  trigger text not null,
  dedupe_key text not null,
  status text not null check (status in ('diusulkan','disetujui','mengirim','terkirim','ditahan','gagal','ditolak','dibatalkan','selesai')),
  autonomy text not null check (autonomy in ('otomatis','usulan','mati')),
  reason text,
  body_cipher text,
  data jsonb not null default '{}',
  recipient text not null check (recipient in ('customer','admin')),
  reply boolean not null default false,
  attempts int not null default 0,
  next_attempt_at timestamptz,
  not_after date,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (organization_id, dedupe_key),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id)
);
create index if not exists agent_action_queue on public.agent_action(organization_id, status, created_at desc);
create table if not exists public.wa_message(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  direction text not null check (direction in ('in','out')),
  author text not null check (author in ('customer','agent','admin')),
  body_cipher text not null,
  status text not null check (status in ('diterima','terkirim','dibaca','gagal')),
  wa_id text,
  action_id uuid references public.agent_action,
  at timestamptz not null default now(),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id)
);
create unique index if not exists wa_message_wa_id on public.wa_message(organization_id, wa_id) where wa_id is not null;
create index if not exists wa_message_lead on public.wa_message(organization_id, lead_id, at);
-- kind '_settings' menyimpan pengaturan umum (saklar agen, jam senyap, batas laju) di kolom settings.
create table if not exists public.agent_policy(
  organization_id uuid not null references public.organizations,
  kind text not null,
  active boolean not null default true,
  autonomy text not null default 'usulan' check (autonomy in ('otomatis','usulan','mati')),
  settings jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (organization_id, kind)
);
create table if not exists public.agent_template(
  organization_id uuid not null references public.organizations,
  code text not null,
  body text not null,
  language text not null default 'id',
  updated_at timestamptz not null default now(),
  primary key (organization_id, code, language)
);
create table if not exists public.agent_audit(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  lead_id uuid,
  action_id uuid,
  actor text not null,
  kind text not null,
  body_cipher text,
  reason text,
  result text not null,
  created_at timestamptz not null default now()
);
create index if not exists agent_audit_org on public.agent_audit(organization_id, created_at desc);
-- Bukti bayar dari WhatsApp: hasil baca (terenkripsi), lima pemeriksaan, dan keputusan.
create table if not exists public.agent_proof(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  status text not null check (status in ('otomatis','manual','perlu_cek','ulang','janggal','dibatalkan')),
  image_hash text not null,
  combo_hash text,
  data_cipher text not null,
  confidence numeric,
  checks jsonb not null default '{}',
  late_days int not null default 0,
  month int,
  program_id text,
  payment_id uuid,
  reason text,
  received_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text,
  foreign key (lead_id, organization_id) references public.leads(id, organization_id)
);
create index if not exists agent_proof_queue on public.agent_proof(organization_id, status, received_at desc);
create index if not exists agent_proof_hash on public.agent_proof(organization_id, image_hash);

do $$ declare t text; begin
  foreach t in array array['wa_session','wa_consent','agent_action','wa_message','agent_policy','agent_template','agent_audit','agent_proof'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['wa_session','wa_consent','agent_action','agent_policy','agent_template'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function touch_updated_at()', t || '_touch', t);
  end loop;
end $$;
drop trigger if exists agent_audit_immutable on public.agent_audit;
create trigger agent_audit_immutable before update or delete on public.agent_audit for each row execute function reject_snapshot_mutation();
