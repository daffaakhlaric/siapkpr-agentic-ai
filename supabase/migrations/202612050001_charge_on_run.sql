-- Keputusan baru: draf gratis. Token dipotong SEKALI saat "Jalankan dan potong N token" di langkah 8
-- (sebelum BI Checking SkorPintar). Bila pemeriksaan gagal pasti, token dikembalikan otomatis (alasan 'refund').
-- Paket boleh diganti selama draf belum dijalankan. Naik paket (bayar selisih) hanya untuk lead yang sudah dijalankan.

-- Alasan 'refund': jumlah positif untuk lead. Ganti aturan tanda jumlah dan relasi lead.
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.token_ledger'::regclass and contype = 'c' loop
    execute format('alter table public.token_ledger drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.token_ledger
  add constraint token_ledger_package_values check (package in ('standard','kyb','ots','full')),
  add constraint token_ledger_from_package_values check (from_package in ('standard','kyb','ots','full')),
  add constraint token_ledger_amount_nonzero check (amount <> 0),
  add constraint token_ledger_balance_nonnegative check (balance_after >= 0),
  add constraint token_ledger_reason_values check (reason in ('topup','package','upgrade','refund')),
  add constraint token_ledger_lead_scope check ((reason = 'topup') = (lead_id is null)),
  add constraint token_ledger_amount_sign check ((reason in ('topup','refund') and amount > 0) or (reason in ('package','upgrade') and amount < 0));

-- Satu potongan aktif per lead ditegakkan di fungsi (potongan dikurangi refund), bukan indeks unik,
-- supaya lead yang dikembalikan tokennya bisa dijalankan ulang.
drop index if exists public.token_ledger_package_once;
create index if not exists token_ledger_lead on public.token_ledger(organization_id, lead_id, created_at);

drop function if exists public.token_create_lead(uuid, uuid, uuid, text, text, text, text, integer);

-- true bila lead sudah dipotong token paket dan belum dikembalikan.
create or replace function public.token_lead_charged(p_org uuid, p_lead uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from token_ledger where organization_id = p_org and lead_id = p_lead and reason = 'package')
       > (select count(*) from token_ledger where organization_id = p_org and lead_id = p_lead and reason = 'refund') $$;

-- Potong token paket untuk draf yang dijalankan. Idempoten per request_key; tidak memotong dua kali.
create or replace function public.token_charge_lead(
  p_org uuid, p_actor uuid, p_request uuid, p_lead uuid, p_package text, p_cost integer
) returns jsonb language plpgsql security definer set search_path = public as $$
declare prior token_ledger; bal integer; current_pkg text;
begin
  if p_cost is null or p_cost <= 0 then raise exception 'TOKEN_COST_INVALID'; end if;
  perform 1 from token_accounts where organization_id = p_org for update;
  if not found then raise exception 'TOKEN_ACCOUNT_MISSING'; end if;
  select * into prior from token_ledger where organization_id = p_org and request_key = p_request;
  if found then
    if prior.lead_id is distinct from p_lead then raise exception 'REQUEST_REUSED'; end if;
    return jsonb_build_object('lead_id', prior.lead_id, 'cost', -prior.amount, 'balance', token_balance(p_org), 'replayed', true);
  end if;
  select check_package into current_pkg from leads where id = p_lead and organization_id = p_org for update;
  if not found then raise exception 'LEAD_NOT_FOUND'; end if;
  if current_pkg is distinct from p_package then raise exception 'PACKAGE_CHANGED:%', coalesce(current_pkg, 'none'); end if;
  if token_lead_charged(p_org, p_lead) then
    return jsonb_build_object('lead_id', p_lead, 'cost', 0, 'balance', token_balance(p_org), 'replayed', true, 'already_charged', true);
  end if;
  bal := token_balance(p_org);
  if bal < p_cost then raise exception 'TOKEN_SHORT:%:%', p_cost, bal using errcode = 'P0001'; end if;
  insert into token_ledger(organization_id, lead_id, package, amount, balance_after, reason, actor_id, request_key)
    values (p_org, p_lead, p_package, -p_cost, bal - p_cost, 'package', p_actor, p_request);
  return jsonb_build_object('lead_id', p_lead, 'cost', p_cost, 'balance', bal - p_cost, 'replayed', false);
end $$;

-- Kembalikan potongan paket terakhir bila pemeriksaan gagal pasti. Tidak melakukan apa-apa bila tidak ada potongan aktif.
create or replace function public.token_refund_lead(p_org uuid, p_lead uuid, p_note text) returns integer
language plpgsql security definer set search_path = public as $$
declare last_charge token_ledger; bal integer;
begin
  perform 1 from token_accounts where organization_id = p_org for update;
  if not found then raise exception 'TOKEN_ACCOUNT_MISSING'; end if;
  if not token_lead_charged(p_org, p_lead) then return 0; end if;
  select * into last_charge from token_ledger where organization_id = p_org and lead_id = p_lead and reason = 'package' order by created_at desc, id desc limit 1;
  bal := token_balance(p_org) - last_charge.amount;
  insert into token_ledger(organization_id, lead_id, package, amount, balance_after, reason, note)
    values (p_org, p_lead, last_charge.package, -last_charge.amount, bal, 'refund', left(coalesce(p_note, 'Pemeriksaan gagal'), 200));
  return -last_charge.amount;
end $$;

-- Naik paket hanya untuk lead yang sudah dijalankan (sebelum itu paket cukup diganti di langkah 1).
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
    return jsonb_build_object('lead_id', prior.lead_id, 'package', prior.package, 'cost', -prior.amount, 'balance', token_balance(p_org), 'replayed', true);
  end if;
  select check_package into current_pkg from leads where id = p_lead and organization_id = p_org for update;
  if not found then raise exception 'LEAD_NOT_FOUND'; end if;
  if current_pkg is distinct from p_from then raise exception 'PACKAGE_CHANGED:%', coalesce(current_pkg, 'none'); end if;
  if not token_lead_charged(p_org, p_lead) then raise exception 'NOT_CHARGED'; end if;
  bal := token_balance(p_org);
  if bal < p_cost then raise exception 'TOKEN_SHORT:%:%', p_cost, bal using errcode = 'P0001'; end if;
  update leads set check_package = p_to where id = p_lead and organization_id = p_org;
  insert into token_ledger(organization_id, lead_id, package, from_package, amount, balance_after, reason, actor_id, request_key)
    values (p_org, p_lead, p_to, p_from, -p_cost, bal - p_cost, 'upgrade', p_actor, p_request);
  return jsonb_build_object('lead_id', p_lead, 'package', p_to, 'cost', p_cost, 'balance', bal - p_cost, 'replayed', false);
end $$;

revoke all on function public.token_lead_charged(uuid, uuid) from public, anon, authenticated;
revoke all on function public.token_charge_lead(uuid, uuid, uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.token_refund_lead(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.token_lead_charged(uuid, uuid) to service_role;
grant execute on function public.token_charge_lead(uuid, uuid, uuid, uuid, text, integer) to service_role;
grant execute on function public.token_refund_lead(uuid, uuid, text) to service_role;
