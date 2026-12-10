alter table consumers add column income_stable boolean not null default false;
alter table partner_banks add constraint valid_rules check(
 jsonb_typeof(eligibility_rules->'max_dbr')='number' and (eligibility_rules->>'max_dbr')::numeric>0 and (eligibility_rules->>'max_dbr')::numeric<=1
 and jsonb_typeof(eligibility_rules->'minimum_savings_months')='number' and (eligibility_rules->>'minimum_savings_months')::int between 1 and 12
 and eligibility_rules ? 'max_dbr' and eligibility_rules ? 'minimum_savings_months');
drop policy insert_org on partner_banks;
drop policy update_org on partner_banks;
create policy bank_admin_insert on partner_banks for insert to authenticated with check(org_role(organization_id) in ('super_admin','organization_admin'));
create policy bank_admin_update on partner_banks for update to authenticated using(org_role(organization_id) in ('super_admin','organization_admin')) with check(org_role(organization_id) in ('super_admin','organization_admin'));
create function public.guard_income_stability() returns trigger language plpgsql security definer set search_path=public as $$ begin
if auth.uid() is not null and not can_verify(new.organization_id) and ((tg_op='INSERT' and new.income_stable) or (tg_op='UPDATE' and new.income_stable is distinct from old.income_stable)) then raise exception 'Stability verification requires a case manager';end if;return new;end $$;
create trigger guard_stability before insert or update on consumers for each row execute function guard_income_stability();
