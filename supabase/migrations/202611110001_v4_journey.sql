-- V4 aggregates use encrypted versioned snapshots. Financial transitions are
-- committed together with an immutable event under a per-lead row lock.
alter table public.v2_documents add column sha256 text check(sha256 is null or sha256 ~ '^[a-f0-9]{64}$');
alter table public.organization_members drop constraint organization_members_role_check;
alter table public.organization_members add constraint organization_members_role_check check(role in ('super_admin','organization_admin','case_manager','field_officer','finance','auditor'));
create table public.v4_journeys(
 organization_id uuid not null references organizations,lead_id uuid not null,
 version integer not null check(version>=0),ciphertext text not null,
 updated_at timestamptz not null default now(),primary key(organization_id,lead_id),
 foreign key(lead_id,organization_id) references leads(id,organization_id));
create table public.v4_events(
 id uuid primary key,organization_id uuid not null references organizations,lead_id uuid not null,
 version integer not null,action text not null,actor_id uuid not null references auth.users,
 ciphertext text not null,created_at timestamptz not null default now(),
 unique(organization_id,lead_id,version),foreign key(lead_id,organization_id) references leads(id,organization_id));
alter table public.v4_journeys enable row level security;
alter table public.v4_events enable row level security;
create index v4_events_tenant on public.v4_events(organization_id,lead_id,created_at desc);
create trigger v4_events_immutable before update or delete on public.v4_events for each row execute function reject_snapshot_mutation();
create table public.v4_model_versions(id uuid primary key,organization_id uuid not null references organizations,status text not null check(status in ('draft','published')),ciphertext text not null,reviewer uuid not null references auth.users,created_at timestamptz not null default now());
alter table public.v4_model_versions enable row level security;
create index v4_models_lookup on public.v4_model_versions(organization_id,created_at desc);
create trigger v4_models_immutable before update or delete on public.v4_model_versions for each row execute function reject_snapshot_mutation();
create table public.v4_payment_references(organization_id uuid not null references organizations,reference_hash text not null,lead_id uuid not null,payment_id uuid not null unique,primary key(organization_id,reference_hash),foreign key(lead_id,organization_id) references leads(id,organization_id));
create table public.v4_postings(
 event_id uuid primary key references v4_events,payment_id uuid not null unique,
 organization_id uuid not null references organizations,lead_id uuid not null,
 saving bigint not null check(saving>=0),fee bigint not null check(fee>=0),debt bigint not null check(debt>=0),unapplied bigint not null check(unapplied>=0),amount bigint not null check(amount>0),
 reconciliation_hash text not null,actor_id uuid not null references auth.users,created_at timestamptz not null default now(),
 check(saving+fee+debt+unapplied=amount),unique(organization_id,reconciliation_hash),foreign key(lead_id,organization_id) references leads(id,organization_id));
alter table public.v4_payment_references enable row level security;
alter table public.v4_postings enable row level security;
create trigger v4_postings_immutable before update or delete on public.v4_postings for each row execute function reject_snapshot_mutation();
create trigger v4_payment_reference_immutable before update or delete on public.v4_payment_references for each row execute function reject_snapshot_mutation();
grant select,insert,update on public.v4_journeys to service_role;
grant select,insert on public.v4_events,public.v4_model_versions to service_role;
grant select on public.v4_postings,public.v4_payment_references to service_role;
create function public.v4_commit(p_org uuid,p_lead uuid,p_user uuid,p_expected integer,p_id uuid,p_action text,p_cipher text,p_reference_hash text default null,p_posting jsonb default null) returns integer
language plpgsql security definer set search_path=public as $$
declare r text;v integer;prior v4_events;
begin
 select role into r from organization_members where organization_id=p_org and user_id=p_user;
 if r is null or r='auditor' then raise exception 'Write denied';end if;
 if p_action in ('profile-verify','obligation-verify','quote-verify','activate','payment-verify','payment-reject','creditor-confirm') and r not in ('super_admin','organization_admin','finance') then raise exception 'Finance/Admin required';end if;
 if p_action in ('rules-save','rules-publish') and r not in ('super_admin','organization_admin') then raise exception 'Admin required';end if;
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
 if p_action in ('rules-save','rules-publish') then insert into v4_model_versions(id,organization_id,status,ciphertext,reviewer) values(p_id,p_org,case when p_action='rules-publish' then 'published' else 'draft' end,p_cipher,p_user);end if;
 insert into v2_audit_logs(organization_id,lead_id,action,actor_id,entity_id) values(p_org,p_lead,'v4:'||p_action,p_user,p_id);
 return p_expected+1;
end $$;
revoke all on function public.v4_commit(uuid,uuid,uuid,integer,uuid,text,text,text,jsonb) from public;
grant execute on function public.v4_commit(uuid,uuid,uuid,integer,uuid,text,text,text,jsonb) to service_role;
-- Private evidence stays in the existing lead-documents bucket; no public policies.
