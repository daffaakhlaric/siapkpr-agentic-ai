create extension if not exists pg_cron;
-- Runs inside PostgreSQL: advisory lock prevents concurrent runs, each org is retryable.
create function public.run_scheduled_jobs(run_date date default current_date) returns void language plpgsql security definer set search_path=public as $$
declare o record;j uuid;c record;report jsonb;score int;ratio numeric;paid int;rules jsonb;begin
if not pg_try_advisory_xact_lock(728104) then return;end if;
for o in select id from organizations loop
insert into scheduled_jobs(organization_id,job_key,status) values(o.id,'daily:'||run_date,'pending') on conflict do nothing;
select id into j from scheduled_jobs where organization_id=o.id and job_key='daily:'||run_date and status<>'completed' for update;
if j is null then continue;end if;
update scheduled_jobs set status='running',attempts=attempts+1,last_error=null where id=j;
begin
update milestone_tasks set status='overdue',priority='Tinggi' where organization_id=o.id and due_date<run_date and status not in ('completed','verified','overdue');
insert into notifications(organization_id,consumer_id,message,dedupe_key) select organization_id,consumer_id,'Pengingat: '||title||' · jatuh tempo '||due_date,'task:'||id||':'||run_date from milestone_tasks where organization_id=o.id and status not in ('completed','verified') and due_date<=run_date+3 on conflict do nothing;
for c in select * from consumers where organization_id=o.id and status in ('active','ready') loop
if c.consent_until>=run_date then
insert into milestone_tasks(organization_id,consumer_id,title,description,assigned_staff,origin,agent,due_date,priority,status,required_evidence,verification_status,month,dedupe_key) values(o.id,c.id,'Tinjauan SLIK bulanan','Impor JSON berotorisasi; MVP tidak memanggil penyedia resmi.',c.officer,'AI','SLIK Monitoring Agent',(date_trunc('month',run_date)+interval '27 days')::date,'Sedang','pending',false,'unverified',least(c.duration,greatest(1,extract(month from age(run_date,c.start_date))::int+1)),'slik:'||c.id||':'||to_char(run_date,'YYYY-MM')) on conflict do nothing;
end if;
if not exists(select 1 from scheduled_jobs where organization_id=o.id and job_key='readiness:'||c.id||':'||to_char(run_date,'YYYY-MM') and status='completed') then
select facilities into report from credit_reports where consumer_id=c.id order by report_date desc limit 1;
select count(distinct month) into paid from savings_transactions where consumer_id=c.id and status='verified';
select (coalesce(sum((value->>'installment')::numeric) filter(where value->>'status'='active'),0)+c.target_installment)/greatest(1,c.income) into ratio from jsonb_array_elements(coalesce(report,'[]'));
select eligibility_rules into rules from partner_banks where organization_id=o.id and name=c.bank limit 1;
score=(case when report is not null then 20 else 0 end)+(case when report is not null and not exists(select 1 from jsonb_array_elements(report) where value->>'status'='active' and (value->>'collectibility')::int>1) then 20 else 0 end)+(case when ratio<=coalesce((rules->>'max_dbr')::numeric,.35) then 20 else 10 end)+least(20,round(paid*20.0/coalesce((rules->>'minimum_savings_months')::int,3))::int)+(case when c.documents_complete then 10 else 0 end)+(case when c.income_stable then 10 else 0 end);
update consumers set readiness=score where id=c.id;
insert into ai_runs(organization_id,consumer_id,agent,status,output) values(o.id,c.id,'KPR Readiness Agent','completed',jsonb_build_object('score',score,'internal_assessment',true));
insert into scheduled_jobs(organization_id,job_key,status,attempts) values(o.id,'readiness:'||c.id||':'||to_char(run_date,'YYYY-MM'),'completed',1) on conflict(organization_id,job_key) do update set status='completed';
end if;end loop;
update program_milestones m set status=case when not exists(select 1 from milestone_tasks t where t.milestone_id=m.id and t.status not in ('completed','verified')) and exists(select 1 from milestone_tasks t where t.milestone_id=m.id) then 'completed' when exists(select 1 from milestone_tasks t where t.milestone_id=m.id and t.status='overdue') then 'overdue' else 'in_progress' end where organization_id=o.id;
update scheduled_jobs set status='completed' where id=j;
exception when others then update scheduled_jobs set status='failed',last_error=sqlstate where id=j;end;
end loop;end $$;
revoke all on function run_scheduled_jobs(date) from public,anon,authenticated;
grant execute on function run_scheduled_jobs(date) to service_role;
select cron.schedule('siapkpr-daily-operations','0 0 * * *',$$select public.run_scheduled_jobs(current_date);$$);
-- Hourly retry picks up failed rows; completed daily/monthly work is deduplicated.
select cron.schedule('siapkpr-retry-failed','15 * * * *',$$select public.run_scheduled_jobs(current_date);$$);
