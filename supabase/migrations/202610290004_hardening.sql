-- Only the validated import transaction may create new SLIK snapshots.
drop policy insert_org on credit_reports;
drop policy insert_org on credit_facilities;
drop policy update_org on credit_facilities;
-- Programs and milestones are activated through approve_plan, not direct browser writes.
drop policy insert_org on consumer_programs;
drop policy update_org on consumer_programs;
drop policy insert_org on program_milestones;
drop policy update_org on program_milestones;
drop policy insert_org on savings_obligations;
drop policy update_org on savings_obligations;
create function public.guard_document_path() returns trigger language plpgsql security definer set search_path=public,storage as $$ begin
if not exists(select 1 from storage.objects where bucket_id='documents' and name=new.path and split_part(name,'/',1)=new.organization_id::text and split_part(name,'/',2)=new.consumer_id::text) then raise exception 'Document not found in this consumer storage';end if;return new;end $$;
create trigger guard_document before insert or update on documents for each row execute function guard_document_path();
create function public.guard_consumer_verification() returns trigger language plpgsql security definer set search_path=public as $$ begin
if auth.uid() is not null and not can_verify(new.organization_id) and ((tg_op='INSERT' and (new.documents_complete or new.status='ready')) or (tg_op='UPDATE' and (new.documents_complete is distinct from old.documents_complete or new.status='ready' and old.status<>'ready' or new.income is distinct from old.income))) then raise exception 'Verified data requires case manager or admin';end if;return new;end $$;
create trigger guard_consumer before insert or update on consumers for each row execute function guard_consumer_verification();
