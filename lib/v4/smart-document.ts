import {z} from 'zod';
import type {State} from './engine';
import {milestones} from './engine';
import {declarationTypes,declarationTitles,draftTemplates} from './declarations';
import {sourceDob} from './birth-date';
import {stoSpFields,stoTemplate} from './sto-sp';
export const documentSelection=z.object({type:z.enum(declarationTypes),program:z.string().optional(),date:z.iso.date(),completion:z.record(z.string(),z.string().max(2000)).default({}),new_inquiry:z.boolean().default(false)});
export function smartDocument(state:State,lead:any,source:any,selection:unknown){
 const v=documentSelection.parse(selection),identity=source?.id_card_extract||{},profile=state.profiles.find(p=>p.owner==='borrower'&&p.verified),draft=state.enrichment?.data.borrower;
 const template=[...(state.templates||draftTemplates())].reverse().find(t=>t.type===v.type)??(v.type==='sto'?stoTemplate():draftTemplates().find(t=>t.type===v.type)!);
 const program=state.programs.find(p=>p.id===v.program);
 const text=(...values:any[])=>values.find(x=>typeof x==='string'&&x.trim())?.trim()||'';
 const fields:Record<string,string>={name:text(source?.name,identity.name,identity.nama,lead?.name),identity_reference:text(identity.nik,source?.nik),address:text(identity.address,identity.alamat,source?.address),birth_date:sourceDob(source,v.date)||'',marital:text(identity.marital_status,identity.status_perkawinan,profile?.marital,draft?.marital),employer:text(profile?.employer,draft?.employer),employer_address:text(profile?.address,draft?.address),employment:text(profile?.employment,draft?.employment),tenure:text(profile?.tenure,(draft as any)?.employment_start),income:profile?.salary!=null&&profile.additional!=null?String(profile.salary+profile.additional):'',financial_status:profile?'Profil terverifikasi':'Profil belum terverifikasi',purpose:template.title,city:text(identity.city,identity.kota,source?.city),date:v.date,spouse_name:text(state.enrichment?.data.co_borrower.name)};
 if(v.type==='sto'&&program?.kind==='sto')Object.assign(fields,stoSpFields(program,fields,{salary:Number((draft as any)?.salary)||null}));
 const required=['name','identity_reference','address','city','date'];
 if(['saving','recovery'].includes(v.type))required.push('employer','employment','tenure','income');
 if(['processing','credit','joint'].includes(v.type))required.push('retention','recipients','expires');
 if(v.type==='joint')required.push('spouse_name');
 for(const m of template.body.matchAll(/\{\{\s*(\w+)\s*\}\}/g))required.push(m[1]);
 // Only absent contextual values can be supplied; persisted source fields are immutable here.
 const contextual=new Set(['city','retention','recipients','expires']);
 const completed:string[]=[];
 for(const [key,value] of Object.entries(v.completion))if(contextual.has(key)&&!fields[key]&&value.trim()){fields[key]=value.trim();completed.push(key)}
 const missing=[...new Set(required)].filter(key=>!fields[key]);
 if(v.type==='sto'&&(!program||program.kind!=='sto'))missing.push('program');
 if(['saving','recovery'].includes(v.type)&&(!program||program.status!=='active'||program.kind!==(v.type==='saving'?'saving':'debt')))missing.push('active_program');
 if(v.type==='credit'&&!v.new_inquiry)missing.push('new_inquiry');
 return {type:v.type,program:program?.id,fields,missing,contextual:[...contextual],new_inquiry:v.new_inquiry,template:{id:template.id,version:template.version,title:template.title,legal_approved:template.legal_approved},sources:{journey_version:state.version,lead_updated_at:lead?.updated_at||null,program_version:program?.version||null,profile_verified:!!profile,contextual_unverified:completed},schedule:(program?.schedule||[]).map(row=>({...row,status:milestones(state,v.date).find(m=>m.program===program?.id&&m.id===program?.id+':'+row.month)?.status||'planned',evidence:'Bukti pembayaran dan verifikasi petugas'})),obligations:state.obligations.filter(o=>o.owner==='borrower'),title:declarationTitles[v.type]};
}
export function maskedDocumentPreview(value:ReturnType<typeof smartDocument>){return {...value,fields:{...value.fields,identity_reference:value.fields.identity_reference?value.fields.identity_reference.replace(/.(?=.{4})/g,'•'):''}}}
