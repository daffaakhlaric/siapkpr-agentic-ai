create table public.skorpintar_auth_state (
 scope text primary key, token_cipher text, expires_at timestamptz,
 revision bigint not null default 0, lease_owner uuid, lease_until timestamptz,
 last_attempt timestamptz, last_success timestamptz,
 failure_count integer not null default 0, last_error text, retry_after timestamptz
);
alter table public.skorpintar_auth_state enable row level security;
revoke all on public.skorpintar_auth_state from public, anon, authenticated;
grant all on public.skorpintar_auth_state to service_role;
create function public.skorpintar_auth_transition(p_scope text, p_op text, p_owner uuid default null,
 p_cipher text default null, p_expiry timestamptz default null, p_revision bigint default null, p_error text default null)
returns setof public.skorpintar_auth_state language plpgsql security definer set search_path = public, pg_temp as $$
begin
 insert into skorpintar_auth_state(scope) values(p_scope) on conflict do nothing;
 if p_op='claim' then
  update skorpintar_auth_state set lease_owner=p_owner,lease_until=clock_timestamp()+interval '45 seconds',last_attempt=clock_timestamp()
   where scope=p_scope and (lease_until is null or lease_until<clock_timestamp())
    and (retry_after is null or retry_after<=clock_timestamp()) and revision=p_revision;
 elsif p_op='save' then
  update skorpintar_auth_state set token_cipher=p_cipher,expires_at=p_expiry,revision=revision+1,
   lease_owner=null,lease_until=null,last_success=clock_timestamp(),failure_count=0,last_error=null,retry_after=null
   where scope=p_scope and lease_owner=p_owner and lease_until>clock_timestamp();
 elsif p_op='fail' then
  update skorpintar_auth_state set lease_owner=null,lease_until=null,failure_count=failure_count+1,
   last_error=p_error,retry_after=clock_timestamp()+make_interval(secs=>case when p_error='credentials' then 900 else least(900,30*power(2,least(failure_count,5)))::integer end)
   where scope=p_scope and lease_owner=p_owner and lease_until>clock_timestamp();
 elsif p_op='reject' then
  update skorpintar_auth_state set token_cipher=null,expires_at=null,revision=revision+1,
   retry_after=clock_timestamp()+interval '60 seconds',failure_count=failure_count+1,last_error='token_rejected'
   where scope=p_scope and revision=p_revision;
 elsif p_op='invalidate' then
  update skorpintar_auth_state set token_cipher=null,expires_at=null,revision=revision+1 where scope=p_scope and revision=p_revision;
 elsif p_op<>'read' then raise exception 'invalid operation';
 end if;
 return query select * from skorpintar_auth_state where scope=p_scope;
end $$;
revoke all on function public.skorpintar_auth_transition(text,text,uuid,text,timestamptz,bigint,text) from public,anon,authenticated;
grant execute on function public.skorpintar_auth_transition(text,text,uuid,text,timestamptz,bigint,text) to service_role;
