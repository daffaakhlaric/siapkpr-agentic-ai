create function public.v2_finalize_lead(p_org uuid,p_lead uuid) returns uuid language plpgsql security definer set search_path=public as $$declare l leads;cid uuid;begin
select * into l from leads where id=p_lead and organization_id=p_org for update;if not found then raise exception 'Lead not found';end if;
cid=l.customer_id;if cid is null then insert into customers(organization_id,name) values(p_org,l.name) returning id into cid;end if;
update leads set customer_id=cid,intake_status='published' where id=p_lead;
if not exists(select 1 from skorpintar_lead_mappings where lead_id=p_lead) then insert into skorpintar_lead_mappings(organization_id,lead_id,status,data) values(p_org,p_lead,'active',jsonb_build_object('customer_id',cid,'external_id',l.external_id));end if;return cid;end $$;
revoke all on function v2_finalize_lead(uuid,uuid) from public;grant execute on function v2_finalize_lead(uuid,uuid) to service_role;
create function public.v2_approve_actions(p_org uuid,p_request uuid,p_user uuid) returns void language plpgsql security definer set search_path=public as $$declare a v2_approval_requests;t jsonb;begin
select * into a from v2_approval_requests where id=p_request and organization_id=p_org for update;if not found or a.status<>'draft' then raise exception 'Request already processed';end if;
for t in select value from jsonb_array_elements(a.data->'tasks') loop insert into tasks(organization_id,lead_id,status,data) values(p_org,a.lead_id,'pending',t);end loop;
update v2_approval_requests set status='approved',data=data||jsonb_build_object('approved_by',p_user,'approved_at',now()) where id=p_request;end $$;
revoke all on function v2_approve_actions(uuid,uuid,uuid) from public;grant execute on function v2_approve_actions(uuid,uuid,uuid) to service_role;
