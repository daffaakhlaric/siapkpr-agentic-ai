-- Fictional data only. No real identities, provider responses, or payment evidence.
insert into organizations(id,name) values('10000000-0000-4000-8000-000000000001','SiapKPR Indonesia') on conflict do nothing;
do $$ declare org uuid='10000000-0000-4000-8000-000000000001';cid uuid;p uuid;mil uuid;rep uuid;i int;mon int;title text;names text[]=array['Daffa Pratama','Nadia Putri','Rizky Ramadhan','Siti Aisyah','Andi Saputra','Dewi Lestari','Bima Setiawan','Anisa Rahma','Fajar Hidayat','Putri Maharani','Arif Wibowo','Rina Aprilia'];lender text;begin
insert into developers(organization_id,name) values(org,'Citra Properti'),(org,'Harmoni Land'),(org,'Graha Nusantara');
insert into housing_projects(organization_id,name,developer_id) select org,'Citra Harmoni Residence',id from developers where name='Citra Properti' and organization_id=org limit 1;
insert into partner_banks(organization_id,name) values(org,'BTN'),(org,'BSI'),(org,'Mandiri');
foreach title in array array['Credit Analyst','Financial Milestone Planner','Task & Follow-up Agent','SLIK Monitoring Agent','KPR Readiness Agent'] loop insert into ai_agents(organization_id,name) values(org,title) on conflict do nothing;end loop;
for i in 1..12 loop
cid=('20000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
if exists(select 1 from consumers where id=cid) then continue;end if;
insert into consumers(id,organization_id,name,email,project,developer,bank,officer,status,readiness,income,expenses,savings_target,target_installment,duration,start_date,consent_until,documents_complete)
values(cid,org,names[i],'konsumen'||i||'@example.test',(array['Citra Harmoni Residence','Serpong Garden Village','Grand Bekasi City'])[(i-1)%3+1],(array['Citra Properti','Harmoni Land','Graha Nusantara'])[(i-1)%3+1],(array['BTN','BSI','Mandiri'])[(i-1)%3+1],(array['Sarah Wijaya','Ahmad Fauzi','Dina Rahma'])[(i-1)%3+1],case when i>10 then 'onboarding' else 'active' end,20,15000000,5000000,2500000,3500000,6,'2026-08-01','2027-02-01',false);
insert into financial_profiles(organization_id,consumer_id,income,expenses) values(org,cid,15000000,5000000);
insert into credit_reports(organization_id,consumer_id,report_date,source,facilities) values(org,cid,'2026-10-05','Data simulasi',jsonb_build_array(jsonb_build_object('id','daffa-pinjol-a','lender','Pinjol A','borrower','primary','original_limit',5000000,'outstanding',4000000,'installment',500000,'collectibility',2,'worst_collectibility',2,'status','active'),jsonb_build_object('id','daffa-pinjol-b','lender','Pinjol B','borrower','primary','original_limit',3500000,'outstanding',3000000,'installment',400000,'collectibility',1,'worst_collectibility',2,'status','active'),jsonb_build_object('id','daffa-pinjol-c','lender','Pinjol C','borrower','primary','original_limit',2500000,'outstanding',2000000,'installment',300000,'collectibility',1,'worst_collectibility',1,'status','active'))) returning id into rep;
insert into credit_facilities(organization_id,consumer_id,stable_identifier,lender,borrower,latest_report_id) select org,cid,value->>'id',value->>'lender','primary',rep from credit_reports,jsonb_array_elements(facilities) where credit_reports.id=rep;
if i=1 then
insert into consumer_programs(organization_id,consumer_id,start_date,duration,status) values(org,cid,'2026-08-01',6,'active') returning id into p;
for mon in 1..6 loop
insert into program_milestones(organization_id,consumer_id,program_id,month) values(org,cid,p,mon) returning id into mil;
insert into savings_obligations(organization_id,consumer_id,program_id,month,amount,due_date) values(org,cid,p,mon,2500000,('2026-08-01'::date+make_interval(months=>mon)-interval '1 day')::date);
foreach title in array case when mon<=3 then array['Setor tabungan developer','Lunasi Pinjol '||(array['A','B','C'])[mon],'Unggah dan verifikasi bukti pelunasan','Tinjau SLIK bulanan','Check-in dan verifikasi bulan sebelumnya'] else array['Setor tabungan developer','Pantau utang baru','Lengkapi dokumen pendukung','Tinjau perbaikan SLIK','Hitung ulang kesiapan KPR'] end loop
insert into milestone_tasks(organization_id,consumer_id,program_id,milestone_id,title,description,assigned_staff,origin,agent,due_date,priority,status,required_evidence,verification_status,month) values(org,cid,p,mil,title,'Contoh fiktif. Staf harus memverifikasi bukti sebelum penyelesaian.','Sarah Wijaya','AI','Financial Milestone Planner',('2026-08-01'::date+make_interval(months=>mon)-interval '1 day')::date,'Sedang','pending',title like '%bukti%' or title like 'Setor%' or title like 'Lunasi%','unverified',mon);
end loop;end loop;
else
insert into milestone_tasks(organization_id,consumer_id,title,description,assigned_staff,origin,agent,due_date,priority,status,required_evidence,verification_status,month) values(org,cid,'Tinjau laporan SLIK bulanan','Data simulasi; lakukan verifikasi sumber.',(array['Sarah Wijaya','Ahmad Fauzi','Dina Rahma'])[(i-1)%3+1],'AI','SLIK Monitoring Agent','2026-10-30','Sedang','pending',false,'unverified',3);
end if;end loop;end $$;
