create function public.v2_save_program(p_org uuid,p_lead uuid,p_kind text,p_data jsonb) returns uuid language plpgsql security definer set search_path=public as $$declare rid uuid;n int;i int;dt date;start_date date;amt numeric;begin
perform 1 from leads where id=p_lead and organization_id=p_org for update;if not found then raise exception 'Lead not found';end if;
start_date=(p_data->>'start_date')::date;
if p_kind='saving' then
if (p_data->>'monthly')::numeric<=0 or (p_data->>'target')::numeric<=0 then raise exception 'Invalid saving targets';end if;
n=ceil((p_data->>'target')::numeric/(p_data->>'monthly')::numeric);if n>120 then raise exception 'Saving plan exceeds 120 months; adjust contribution';end if;
insert into saving_plans(organization_id,lead_id,status,data) values(p_org,p_lead,'active',p_data) returning id into rid;
for i in 1..n loop
dt=(start_date+make_interval(months=>i-1))::date;amt=least((p_data->>'monthly')::numeric,(p_data->>'target')::numeric-(i-1)*(p_data->>'monthly')::numeric);
insert into saving_milestones(organization_id,lead_id,status,data) values(p_org,p_lead,'pending',jsonb_build_object('parent_id',rid,'month',i,'due_date',dt,'amount',amt));end loop;
update leads set program_status='saving_active',journey_status='saving_or_rent' where id=p_lead;
elsif p_kind='rent' then
n=(p_data->>'months')::int;if n not between 1 and 120 or (p_data->>'credit_percent')::numeric not between 0 and 100 then raise exception 'Invalid rental terms';end if;
insert into rent_to_own_contracts(organization_id,lead_id,status,data) values(p_org,p_lead,'draft',p_data) returning id into rid;
for i in 1..n loop dt=(start_date+make_interval(months=>i-1))::date;insert into rent_payment_schedules(organization_id,lead_id,status,data) values(p_org,p_lead,'pending',jsonb_build_object('parent_id',rid,'month',i,'due_date',dt,'amount',(p_data->>'monthly_rent')::numeric));end loop;
else raise exception 'Invalid program kind';end if;return rid;end $$;
revoke all on function v2_save_program(uuid,uuid,text,jsonb) from public;grant execute on function v2_save_program(uuid,uuid,text,jsonb) to service_role;
create function public.v2_payment_schedule() returns trigger language plpgsql security definer set search_path=public as $$declare total numeric;begin
if new.status='verified' then
if tg_table_name='saving_transactions' then
select coalesce(sum((data->>'amount')::numeric),0) into total from saving_transactions where organization_id=new.organization_id and lead_id=new.lead_id and status='verified' and data->>'parent_id'=new.data->>'parent_id' and data->>'month'=new.data->>'month';
update saving_milestones set status=case when total>=(data->>'amount')::numeric then 'completed' else 'partial' end where organization_id=new.organization_id and lead_id=new.lead_id and data->>'parent_id'=new.data->>'parent_id' and data->>'month'=new.data->>'month';
elsif tg_table_name='rent_payments' then
select coalesce(sum((data->>'amount')::numeric),0) into total from rent_payments where organization_id=new.organization_id and lead_id=new.lead_id and status='verified' and data->>'parent_id'=new.data->>'parent_id' and data->>'month'=new.data->>'month';
update rent_payment_schedules set status=case when total>=(data->>'amount')::numeric then 'completed' else 'partial' end where organization_id=new.organization_id and lead_id=new.lead_id and data->>'parent_id'=new.data->>'parent_id' and data->>'month'=new.data->>'month';
end if;end if;return new;end $$;
create trigger saving_schedule_update after insert or update on saving_transactions for each row execute function v2_payment_schedule();
create trigger rent_schedule_update after insert or update on rent_payments for each row execute function v2_payment_schedule();
create function public.v2_recurring_task() returns trigger language plpgsql security definer set search_path=public as $$declare next_date date;begin
if new.status='completed' and old.status<>'completed' and new.data->>'recurrence'='monthly' then
next_date=((new.data->>'due_date')::date+interval '1 month')::date;
insert into tasks(organization_id,lead_id,status,data) values(new.organization_id,new.lead_id,'pending',(new.data-'evidence_path'-'verified_by'-'verified_at')||jsonb_build_object('due_date',next_date,'recurring_parent',new.id));
end if;return new;end $$;
create trigger task_recurrence after update on tasks for each row execute function v2_recurring_task();
