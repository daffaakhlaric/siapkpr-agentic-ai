-- Role bank (bank_admin) untuk organisasi Bank BTN.
-- bank_admin dapat membaca, menulis, memverifikasi dan mengatur aturan bank di organisasinya.
alter table public.organization_members drop constraint if exists organization_members_role_check;
alter table public.organization_members add constraint organization_members_role_check
  check(role in ('super_admin','organization_admin','case_manager','field_officer','auditor','bank_admin'));

create or replace function public.can_write(org uuid) returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(org_role(org) in ('super_admin','organization_admin','case_manager','field_officer','bank_admin'),false) $$;
create or replace function public.can_verify(org uuid) returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(org_role(org) in ('super_admin','organization_admin','case_manager','bank_admin'),false) $$;

drop policy if exists bank_admin_insert on public.partner_banks;
drop policy if exists bank_admin_update on public.partner_banks;
create policy bank_admin_insert on public.partner_banks for insert to authenticated
  with check(org_role(organization_id) in ('super_admin','organization_admin','bank_admin'));
create policy bank_admin_update on public.partner_banks for update to authenticated
  using(org_role(organization_id) in ('super_admin','organization_admin','bank_admin'))
  with check(org_role(organization_id) in ('super_admin','organization_admin','bank_admin'));

-- Organisasi dan mitra bank BTN. Aman dijalankan ulang.
insert into public.organizations(id,name)
  select gen_random_uuid(),'Bank BTN' where not exists(select 1 from public.organizations where name='Bank BTN');
insert into public.partner_banks(organization_id,name)
  select o.id,'Bank BTN' from public.organizations o
  where o.name='Bank BTN' and not exists(select 1 from public.partner_banks b where b.organization_id=o.id);
