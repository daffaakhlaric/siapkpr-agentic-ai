-- V4.2 additive template history; customer enrichment/declarations reuse encrypted journeys/events.
create table public.declaration_template_versions(id uuid primary key,organization_id uuid not null references organizations,ciphertext text not null,reviewer uuid not null references auth.users,created_at timestamptz not null default now());
alter table public.declaration_template_versions enable row level security;
create index declaration_template_org on public.declaration_template_versions(organization_id,created_at desc);
create trigger declaration_template_immutable before update or delete on public.declaration_template_versions for each row execute function reject_snapshot_mutation();
grant select,insert on public.declaration_template_versions to service_role;
create function public.v42_import_lead(p_org uuid,p_user uuid,p_external text,p_data jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare lid uuid;cid uuid;r text;begin
select role into r from organization_members where organization_id=p_org and user_id=p_user;if r is null or r='auditor' then raise exception 'Write denied';end if;
perform pg_advisory_xact_lock(hashtext('import:'||p_org::text||':'||p_external));
select id,customer_id into lid,cid from leads where organization_id=p_org and external_id=p_external for update;
if lid is null then
 insert into customers(organization_id,name) values(p_org,coalesce(nullif(btrim(p_data->>'name'),''),'Nama belum tersedia')) returning id into cid;
 insert into leads(organization_id,customer_id,external_id,name,project_id,company_id,intake_status,assigned_sales,next_action,last_checked_at) values(p_org,cid,p_external,coalesce(nullif(btrim(p_data->>'name'),''),'Nama belum tersedia'),coalesce(nullif(btrim(p_data->>'project_id'),''),'unmapped'),p_data->>'company_id',coalesce(nullif(btrim(p_data->>'intake_status'),''),'unknown'),nullif(btrim(p_data->>'assigned_sales'),''),nullif(btrim(p_data->>'next_action'),''),nullif(btrim(p_data->>'last_checked_at'),'')::timestamptz) returning id into lid;
else
 if cid is null then insert into customers(organization_id,name) select organization_id,name from leads where id=lid returning id into cid;end if;
 update leads set customer_id=cid,name=coalesce(nullif(btrim(p_data->>'name'),''),name),project_id=coalesce(nullif(btrim(p_data->>'project_id'),''),project_id),assigned_sales=coalesce(nullif(btrim(p_data->>'assigned_sales'),''),assigned_sales),intake_status=coalesce(nullif(btrim(p_data->>'intake_status'),''),intake_status),next_action=coalesce(nullif(btrim(p_data->>'next_action'),''),next_action),last_checked_at=coalesce(nullif(btrim(p_data->>'last_checked_at'),'')::timestamptz,last_checked_at) where id=lid;
end if;
if not exists(select 1 from skorpintar_lead_mappings where lead_id=lid and organization_id=p_org) then insert into skorpintar_lead_mappings(organization_id,lead_id,status,data) values(p_org,lid,'active',jsonb_build_object('external_id',p_external,'customer_id',cid,'source','SkorPintar','synced_at',now()));else update skorpintar_lead_mappings set data=data||jsonb_build_object('synced_at',now()) where lead_id=lid and organization_id=p_org;end if;
insert into v2_audit_logs(organization_id,lead_id,action,actor_id) values(p_org,lid,'lead:import-or-sync',p_user);return lid;end $$;
revoke all on function public.v42_import_lead(uuid,uuid,text,jsonb) from public;grant execute on function public.v42_import_lead(uuid,uuid,text,jsonb) to service_role;
create or replace function public.v4_commit(p_org uuid,p_lead uuid,p_user uuid,p_expected integer,p_id uuid,p_action text,p_cipher text,p_reference_hash text default null,p_posting jsonb default null) returns integer
language plpgsql security definer set search_path=public as $$
declare r text;v integer;prior v4_events;
begin
 select role into r from organization_members where organization_id=p_org and user_id=p_user;
 if r is null or r='auditor' then raise exception 'Write denied';end if;
 if p_action in ('declaration-verify','declaration-reject','declaration-supersede','coverage-confirm','profile-verify','obligation-verify','quote-verify','activate','payment-verify','payment-reject','creditor-confirm') and r not in ('super_admin','organization_admin','finance') then raise exception 'Finance/Admin required';end if;
 if p_action in ('template-save','template-load','declaration-policy','rules-load','rules-save','rules-publish') and r not in ('super_admin','organization_admin') then raise exception 'Admin required';end if;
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
 if p_action='template-save' then insert into declaration_template_versions(id,organization_id,ciphertext,reviewer) values(p_id,p_org,p_cipher,p_user);end if;
 if p_action in ('rules-save','rules-publish') then insert into v4_model_versions(id,organization_id,status,ciphertext,reviewer) values(p_id,p_org,case when p_action='rules-publish' then 'published' else 'draft' end,p_cipher,p_user);end if;
 insert into v2_audit_logs(organization_id,lead_id,action,actor_id,entity_id) values(p_org,p_lead,'v4:'||p_action,p_user,p_id);
 return p_expected+1;
end $$;
revoke all on function public.v4_commit(uuid,uuid,uuid,integer,uuid,text,text,text,jsonb) from public;
grant execute on function public.v4_commit(uuid,uuid,uuid,integer,uuid,text,text,text,jsonb) to service_role;
-- Private evidence stays in the existing lead-documents bucket; no public policies.
