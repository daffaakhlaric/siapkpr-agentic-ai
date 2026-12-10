-- Pembatalan validasi pembayaran (agen WhatsApp). Posting asli tidak diubah; pembatalan dicatat terpisah.
-- Untuk payment-reverse, p_reference_hash berisi id pembayaran yang dibatalkan.
create table if not exists public.v4_posting_reversals(
  event_id uuid primary key references public.v4_events,
  payment_id uuid not null unique references public.v4_postings(payment_id),
  organization_id uuid not null references public.organizations,
  lead_id uuid not null,
  actor_id uuid not null references auth.users,
  created_at timestamptz not null default now()
);
alter table public.v4_posting_reversals enable row level security;
revoke all on public.v4_posting_reversals from anon, authenticated;
grant select on public.v4_posting_reversals to service_role;
drop trigger if exists v4_posting_reversal_immutable on public.v4_posting_reversals;
create trigger v4_posting_reversal_immutable before update or delete on public.v4_posting_reversals for each row execute function reject_snapshot_mutation();
create or replace function public.v4_commit(p_org uuid,p_lead uuid,p_user uuid,p_expected integer,p_id uuid,p_action text,p_cipher text,p_reference_hash text default null,p_posting jsonb default null) returns integer
language plpgsql security definer set search_path=public as $$
declare r text;v integer;prior v4_events;
begin
 select role into r from organization_members where organization_id=p_org and user_id=p_user;
 if r is null or r='auditor' then raise exception 'Write denied';end if;
 if p_action in ('statement-score','financial-document-verify','financial-document-reject') and r not in ('super_admin','organization_admin','finance','bank_admin') then raise exception 'Finance/Admin required';end if;
 if p_action in ('declaration-verify','declaration-reject','declaration-supersede','coverage-confirm','profile-verify','obligation-verify','quote-verify','activate','payment-verify','payment-reject','payment-reverse','creditor-confirm') and r not in ('super_admin','organization_admin','finance') then raise exception 'Finance/Admin required';end if;
 if p_action='document-policy' and r not in ('super_admin','organization_admin','bank_admin') then raise exception 'Admin required';end if;
 if p_action in ('project-label','template-save','template-load','declaration-policy','rules-load','rules-save','rules-publish') and r not in ('super_admin','organization_admin') then raise exception 'Admin required';end if;
 perform 1 from leads where id=p_lead and organization_id=p_org for update;
 if not found then raise exception 'Lead not found';end if;
 select * into prior from v4_events where id=p_id;
 if found then
  if prior.organization_id<>p_org or prior.lead_id<>p_lead or prior.actor_id<>p_user or prior.action<>p_action then raise exception 'Idempotency conflict';end if;
  return prior.version;
 end if;
 select version into v from v4_journeys where organization_id=p_org and lead_id=p_lead;
 if coalesce(v,0)<>p_expected then raise exception 'Version conflict: reload and retry';end if;
 if length(p_cipher)>4000000 then raise exception 'Snapshot limit exceeded';end if;
 if p_action='payment-save' then
  if p_reference_hash is null or p_reference_hash !~ '^[a-f0-9]{64}$' then raise exception 'Payment reference required';end if;
  insert into v4_payment_references(organization_id,reference_hash,lead_id,payment_id) values(p_org,p_reference_hash,p_lead,p_id);
 end if;
 insert into v4_journeys(organization_id,lead_id,version,ciphertext) values(p_org,p_lead,p_expected+1,p_cipher)
 on conflict(organization_id,lead_id) do update set version=excluded.version,ciphertext=excluded.ciphertext,updated_at=now();
 insert into v4_events(id,organization_id,lead_id,version,action,actor_id,ciphertext) values(p_id,p_org,p_lead,p_expected+1,p_action,p_user,p_cipher);
 if p_action='payment-verify' then
  if p_posting is null then raise exception 'Verified allocation required';end if;
  perform 1 from v4_payment_references where organization_id=p_org and lead_id=p_lead and payment_id=(p_posting->>'payment_id')::uuid;
  if not found then raise exception 'Payment ownership mismatch';end if;
  insert into v4_postings(event_id,payment_id,organization_id,lead_id,saving,fee,debt,unapplied,amount,reconciliation_hash,actor_id) values(p_id,(p_posting->>'payment_id')::uuid,p_org,p_lead,(p_posting->>'saving')::bigint,(p_posting->>'fee')::bigint,(p_posting->>'debt')::bigint,(p_posting->>'unapplied')::bigint,(p_posting->>'amount')::bigint,p_posting->>'reconciliation_hash',p_user);
 elsif p_posting is not null then raise exception 'Unexpected ledger posting';end if;
 if p_action='payment-reverse' then
  insert into v4_posting_reversals(event_id,payment_id,organization_id,lead_id,actor_id)
  select p_id,payment_id,organization_id,lead_id,p_user from v4_postings where organization_id=p_org and lead_id=p_lead
   and payment_id not in (select payment_id from v4_posting_reversals) and payment_id=p_reference_hash::uuid;
  if not found then raise exception 'Verified posting not found';end if;
 end if;
 if p_action='template-save' then insert into declaration_template_versions(id,organization_id,ciphertext,reviewer) values(p_id,p_org,p_cipher,p_user);end if;
 if p_action in ('rules-save','rules-publish') then insert into v4_model_versions(id,organization_id,status,ciphertext,reviewer) values(p_id,p_org,case when p_action='rules-publish' then 'published' else 'draft' end,p_cipher,p_user);end if;
 insert into v2_audit_logs(organization_id,lead_id,action,actor_id,entity_id) values(p_org,p_lead,'v4:'||p_action,p_user,p_id);
 return p_expected+1;
end $$;
revoke all on function public.v4_commit(uuid,uuid,uuid,integer,uuid,text,text,text,jsonb) from public;
grant execute on function public.v4_commit(uuid,uuid,uuid,integer,uuid,text,text,text,jsonb) to service_role;
