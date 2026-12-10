create function public.approve_plan(request_id uuid) returns uuid language plpgsql security definer set search_path=public as $$
declare a approval_requests;c consumers;p uuid;m uuid;v jsonb;mon int;begin
select * into a from approval_requests where id=request_id for update;
if not found or not can_verify(a.organization_id) then raise exception 'Not authorized';end if;
if a.status<>'draft' then raise exception 'Plan already processed';end if;
select * into c from consumers where id=a.consumer_id;
if jsonb_array_length(a.tasks)=0 then raise exception 'Plan has no tasks';end if;
if exists(select 1 from consumer_programs where consumer_id=c.id and status='active') then raise exception 'An active plan already exists; close it before approving another';end if;
insert into consumer_programs(organization_id,consumer_id,start_date,duration,status) values(a.organization_id,a.consumer_id,c.start_date,c.duration,'active') returning id into p;
for mon in 1..c.duration loop
insert into program_milestones(organization_id,consumer_id,program_id,month) values(a.organization_id,a.consumer_id,p,mon) returning id into m;
if c.savings_target>0 then insert into savings_obligations(organization_id,consumer_id,program_id,month,amount,due_date) values(a.organization_id,c.id,p,mon,c.savings_target,(date_trunc('month',c.start_date)+make_interval(months=>mon)-interval '1 day')::date);end if;
for v in select value from jsonb_array_elements(a.tasks) where (value->>'month')::int=mon loop
insert into milestone_tasks(organization_id,consumer_id,program_id,milestone_id,facility_id,title,description,assigned_staff,origin,agent,due_date,priority,status,required_evidence,verification_status,month)
values(a.organization_id,a.consumer_id,p,m,v->>'facility_id',v->>'title',v->>'description',v->>'assigned_staff','AI','Financial Milestone Planner',(v->>'due_date')::date,v->>'priority','pending',(v->>'required_evidence')::boolean,'unverified',mon);
end loop;end loop;
perform set_config('siapkpr.approving','yes',true);
update approval_requests set status='approved',approved_by=auth.uid() where id=request_id;
return p;end $$;
revoke all on function approve_plan(uuid) from public;grant execute on function approve_plan(uuid) to authenticated;
create function public.import_credit_report(p_consumer uuid,p_report jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare c consumers;r uuid;v jsonb;previous jsonb;old_facility jsonb;changes text;d date;begin
select * into c from consumers where id=p_consumer for update;
if not found or not can_write(c.organization_id) then raise exception 'Not authorized';end if;
if c.consent_until is null or c.consent_until<current_date then raise exception 'Valid consumer authorization required';end if;
d=(p_report->>'report_date')::date;
if d>current_date then raise exception 'Future report dates are not allowed';end if;
if jsonb_typeof(p_report->'facilities') is distinct from 'array' or jsonb_array_length(p_report->'facilities')>100 then raise exception 'Invalid facilities';end if;
if exists(select value->>'id' from jsonb_array_elements(p_report->'facilities') group by value->>'id' having count(*)>1) then raise exception 'Duplicate stable facility identifier';end if;
select facilities into previous from credit_reports where consumer_id=c.id and report_date<d order by report_date desc limit 1;
for v in select value from jsonb_array_elements(p_report->'facilities') loop
if coalesce(v->>'id','')='' or coalesce(v->>'lender','')='' or coalesce(v->>'borrower','') not in ('primary','spouse') or coalesce(v->>'status','') not in ('active','closed') or coalesce((v->>'outstanding')::numeric,-1)<0 or coalesce((v->>'original_limit')::numeric,-1)<0 or coalesce((v->>'installment')::numeric,-1)<0 or coalesce((v->>'collectibility')::int,0) not between 1 and 5 or coalesce((v->>'worst_collectibility')::int,0) not between 1 and 5 then raise exception 'Invalid facility';end if;
end loop;
insert into credit_reports(organization_id,consumer_id,report_date,source,facilities) values(c.organization_id,c.id,d,'Impor JSON (bukan koneksi resmi SLIK)',p_report->'facilities') returning id into r;
for v in select value from jsonb_array_elements(p_report->'facilities') loop
insert into credit_facilities(organization_id,consumer_id,stable_identifier,lender,borrower,latest_report_id) values(c.organization_id,c.id,v->>'id',v->>'lender',v->>'borrower',r) on conflict(consumer_id,stable_identifier) do update set latest_report_id=excluded.latest_report_id;
select value into old_facility from jsonb_array_elements(coalesce(previous,'[]')) where value->>'id'=v->>'id';
changes=case when old_facility is null then 'Fasilitas baru terdeteksi' when old_facility->>'collectibility'<>v->>'collectibility' then 'Perubahan kolektibilitas' when old_facility->>'status'<>v->>'status' then 'Perubahan status fasilitas' when old_facility->>'outstanding'<>v->>'outstanding' then 'Perubahan saldo terutang' else null end;
if changes is not null then insert into milestone_tasks(organization_id,consumer_id,facility_id,title,description,assigned_staff,origin,agent,due_date,priority,status,required_evidence,verification_status,month,dedupe_key) values(c.organization_id,c.id,v->>'id',changes||' · '||(v->>'lender'),'Bandingkan snapshot laporan dan verifikasi bukti. Pernyataan konsumen bukan bukti pelunasan.',c.officer,'AI','SLIK Monitoring Agent',current_date,'Tinggi','pending',false,'unverified',greatest(1,least(c.duration,extract(month from age(current_date,c.start_date))::int+1)),r::text||':'||(v->>'id'));end if;
end loop;
for v in select value from jsonb_array_elements(coalesce(previous,'[]')) old where not exists(select 1 from jsonb_array_elements(p_report->'facilities') new where new.value->>'id'=old.value->>'id') loop
insert into milestone_tasks(organization_id,consumer_id,title,description,assigned_staff,origin,agent,due_date,priority,status,required_evidence,verification_status,month,dedupe_key) values(c.organization_id,c.id,'Fasilitas tidak ditemukan · '||(v->>'lender'),'Tidak ditemukan bukan bukti lunas. Minta konfirmasi dan bukti pendukung.',c.officer,'AI','SLIK Monitoring Agent',current_date,'Tinggi','pending',false,'unverified',1,r::text||':missing:'||(v->>'id'));
end loop;return r;end $$;
revoke all on function import_credit_report(uuid,jsonb) from public;grant execute on function import_credit_report(uuid,jsonb) to authenticated;
