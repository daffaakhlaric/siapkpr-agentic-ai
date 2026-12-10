-- Paket pemeriksaan dan buku besar token (Bank BTN).
-- Satu paket per pengajuan, dipotong SEKALI saat pengajuan dibuat. Naik paket memotong selisih.
-- Harga dihitung server aplikasi (lib/v4/check-packages.ts) lalu dikirim ke fungsi ini; fungsi hanya
-- bisa dipanggil service role, mengunci akun token, memeriksa saldo, dan mencatat dalam satu transaksi.

alter table public.leads add column if not exists check_package text
  check (check_package in ('standard','kyb','ots','full'));
-- Isian tambahan paket (NIB, akta, NPWP badan, titik lokasi, kontak di lokasi). Terenkripsi di server aplikasi.
alter table public.leads add column if not exists package_fields_cipher text;

-- Organisasi yang memakai token. Tanpa baris di sini, pengajuan tidak dipotong token (alur SiapKPR internal).
create table if not exists public.token_accounts(
  organization_id uuid primary key references public.organizations,
  label text not null default 'Paket token',
  quota integer not null default 0 check (quota >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.token_ledger(
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.token_accounts(organization_id),
  lead_id uuid,
  package text check (package in ('standard','kyb','ots','full')),
  from_package text check (from_package in ('standard','kyb','ots','full')),
  amount integer not null check (amount <> 0),
  balance_after integer not null check (balance_after >= 0),
  reason text not null check (reason in ('topup','package','upgrade')),
  note text,
  actor_id uuid references auth.users,
  request_key uuid,
  created_at timestamptz not null default now(),
  foreign key (lead_id, organization_id) references public.leads(id, organization_id),
  check ((reason = 'topup') = (lead_id is null)),
  check ((reason = 'topup' and amount > 0) or (reason <> 'topup' and amount < 0))
);
-- Idempoten: satu potongan paket per pengajuan, satu potongan per kunci permintaan, satu naik paket per tujuan.
create unique index if not exists token_ledger_package_once on public.token_ledger(organization_id, lead_id) where reason = 'package';
create unique index if not exists token_ledger_upgrade_once on public.token_ledger(organization_id, lead_id, package) where reason = 'upgrade';
create unique index if not exists token_ledger_request_once on public.token_ledger(organization_id, request_key) where request_key is not null;
create index if not exists token_ledger_org_time on public.token_ledger(organization_id, created_at desc);

alter table public.token_accounts enable row level security;
alter table public.token_ledger enable row level security;
drop policy if exists token_accounts_read on public.token_accounts;
drop policy if exists token_ledger_read on public.token_ledger;
create policy token_accounts_read on public.token_accounts for select to authenticated using (org_role(organization_id) is not null);
create policy token_ledger_read on public.token_ledger for select to authenticated using (org_role(organization_id) is not null);
drop trigger if exists token_ledger_immutable on public.token_ledger;
create trigger token_ledger_immutable before update or delete on public.token_ledger for each row execute function reject_snapshot_mutation();

create or replace function public.token_balance(p_org uuid) returns integer language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::integer from token_ledger where organization_id = p_org $$;

-- Pengajuan baru + potongan paket dalam satu transaksi. Ulangan dengan request_key yang sama mengembalikan hasil lama.
create or replace function public.token_create_lead(
  p_org uuid, p_actor uuid, p_request uuid, p_name text, p_project text, p_company text, p_package text, p_cost integer
) returns jsonb language plpgsql security definer set search_path = public as $$
declare prior token_ledger; bal integer; new_lead uuid;
begin
  if p_cost is null or p_cost <= 0 then raise exception 'TOKEN_COST_INVALID'; end if;
  perform 1 from token_accounts where organization_id = p_org for update;
  if not found then raise exception 'TOKEN_ACCOUNT_MISSING'; end if;
  select * into prior from token_ledger where organization_id = p_org and request_key = p_request;
  if found then
    return jsonb_build_object('lead_id', prior.lead_id, 'cost', -prior.amount, 'balance', prior.balance_after, 'replayed', true);
  end if;
  bal := token_balance(p_org);
  if bal < p_cost then raise exception 'TOKEN_SHORT:%:%', p_cost, bal using errcode = 'P0001'; end if;
  insert into leads(organization_id, name, project_id, company_id, check_package)
    values (p_org, p_name, p_project, p_company, p_package) returning id into new_lead;
  insert into token_ledger(organization_id, lead_id, package, amount, balance_after, reason, actor_id, request_key)
    values (p_org, new_lead, p_package, -p_cost, bal - p_cost, 'package', p_actor, p_request);
  return jsonb_build_object('lead_id', new_lead, 'cost', p_cost, 'balance', bal - p_cost, 'replayed', false);
end $$;

-- Naik paket: memotong selisih. p_from harus sama dengan paket tersimpan (mencegah balapan dua petugas).
create or replace function public.token_upgrade_package(
  p_org uuid, p_actor uuid, p_request uuid, p_lead uuid, p_from text, p_to text, p_cost integer
) returns jsonb language plpgsql security definer set search_path = public as $$
declare prior token_ledger; bal integer; current_pkg text;
begin
  if p_cost is null or p_cost <= 0 then raise exception 'TOKEN_COST_INVALID'; end if;
  perform 1 from token_accounts where organization_id = p_org for update;
  if not found then raise exception 'TOKEN_ACCOUNT_MISSING'; end if;
  select * into prior from token_ledger where organization_id = p_org and request_key = p_request;
  if found then
    return jsonb_build_object('lead_id', prior.lead_id, 'package', prior.package, 'cost', -prior.amount, 'balance', prior.balance_after, 'replayed', true);
  end if;
  select check_package into current_pkg from leads where id = p_lead and organization_id = p_org for update;
  if not found then raise exception 'LEAD_NOT_FOUND'; end if;
  if current_pkg is distinct from p_from then raise exception 'PACKAGE_CHANGED:%', coalesce(current_pkg, 'none'); end if;
  bal := token_balance(p_org);
  if bal < p_cost then raise exception 'TOKEN_SHORT:%:%', p_cost, bal using errcode = 'P0001'; end if;
  update leads set check_package = p_to where id = p_lead and organization_id = p_org;
  insert into token_ledger(organization_id, lead_id, package, from_package, amount, balance_after, reason, actor_id, request_key)
    values (p_org, p_lead, p_to, p_from, -p_cost, bal - p_cost, 'upgrade', p_actor, p_request);
  return jsonb_build_object('lead_id', p_lead, 'package', p_to, 'cost', p_cost, 'balance', bal - p_cost, 'replayed', false);
end $$;

-- Tambah saldo. Hanya service role (skrip pemilik: scripts/topup-tokens.mjs), bukan dari UI bank.
create or replace function public.token_topup(p_org uuid, p_amount integer, p_note text) returns integer
language plpgsql security definer set search_path = public as $$
declare bal integer;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'TOKEN_TOPUP_INVALID'; end if;
  perform 1 from token_accounts where organization_id = p_org for update;
  if not found then raise exception 'TOKEN_ACCOUNT_MISSING'; end if;
  bal := token_balance(p_org) + p_amount;
  insert into token_ledger(organization_id, amount, balance_after, reason, note) values (p_org, p_amount, bal, 'topup', p_note);
  update token_accounts set quota = quota + p_amount, updated_at = now() where organization_id = p_org;
  return bal;
end $$;

revoke all on function public.token_create_lead(uuid, uuid, uuid, text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.token_upgrade_package(uuid, uuid, uuid, uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.token_topup(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.token_create_lead(uuid, uuid, uuid, text, text, text, text, integer) to service_role;
grant execute on function public.token_upgrade_package(uuid, uuid, uuid, uuid, text, text, integer) to service_role;
grant execute on function public.token_topup(uuid, integer, text) to service_role;

-- Akun token Bank BTN (saldo 0 sampai pemilik menambah saldo). Aman dijalankan ulang.
insert into public.token_accounts(organization_id, label)
  select id, 'Paket BTN' from public.organizations where name = 'Bank BTN'
  on conflict (organization_id) do nothing;
revoke all on function public.token_balance(uuid) from public, anon, authenticated;
grant execute on function public.token_balance(uuid) to service_role;
