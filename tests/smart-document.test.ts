import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {PDFDocument} from 'pdf-lib';
import {emptyState} from '../lib/v4/engine';
import {smartDocument,maskedDocumentPreview} from '../lib/v4/smart-document';
import {declarationPdf} from '../lib/v4/declaration-pdf';
import {run} from './fixtures/bank-statements';
const source={name:'NASABAH SINTETIS',id_card_extract:{nik:'0000000000001234',address:'Alamat pengujian sintetis',date_of_birth:'1990-01-01',city:'Kota Uji'}};
function fixture(duration=6){const s=emptyState();s.profiles.push({owner:'borrower',verified:true,statements:[],history:[],savings:[],bonuses:[],salary:10000000,additional:0,employer:'Perusahaan Uji',address:'Kantor Uji',employment:'Karyawan',tenure:'5 tahun'} as any);s.programs.push({id:'synthetic-program',kind:'saving',status:'active',version:'test-only',created_at:'2026-11-20',terms:{property:'Properti sintetis',target:duration*1000000,calculation:{fee:2000000}},schedule:Array.from({length:duration},(_,i)=>({month:i+1,due:`2027-${String(i+1).padStart(2,'0')}-01`,saving:1000000,fee:100000,debt:0,total:1100000}))});return s}
const selection={type:'saving',program:'synthetic-program',date:'2026-11-20'};
test('V49 document uses persisted source, masks ordinary identity preview and keeps program schedules',()=>{
 for(const duration of [6,12]){const s=fixture(duration),v=smartDocument(s,{name:'old'},source,selection);assert.deepEqual(v.missing,[]);assert.equal(v.fields.name,source.name);assert.equal(v.fields.income,'10000000');assert.equal(v.schedule.length,duration);assert.equal(maskedDocumentPreview(v).fields.identity_reference,'••••••••••••1234');assert.equal(v.template.legal_approved,false)}
});
test('V49 missing address/employment and unverified income remain missing; no invented financial values',()=>{
 const s=fixture();s.profiles=[];const v=smartDocument(s,{}, {...source,id_card_extract:{...source.id_card_extract,address:''}},selection);
 for(const key of ['address','employer','employment','tenure','income'])assert.ok(v.missing.includes(key));
 assert.equal(v.fields.income,'');
});
test('V49 only missing contextual values can be completed; persisted identity cannot be overridden',()=>{
 const s=fixture();const v=smartDocument(s,{},source,{...selection,completion:{name:'Override',identity_reference:'123',city:'Other',income:'999'}});
 assert.equal(v.fields.name,source.name);assert.equal(v.fields.city,'Kota Uji');assert.equal(v.fields.income,'10000000');
 const consent=smartDocument(s,{},source,{type:'processing',date:'2026-11-20'});assert.ok(consent.missing.includes('retention'));assert.ok(consent.missing.includes('recipients'));assert.ok(consent.missing.includes('expires'));
});
test('V49 no active program cannot create a commitment, and selected programs stay separate',()=>{
 const s=fixture();s.programs[0].status='draft';assert.ok(smartDocument(s,{},source,selection).missing.includes('active_program'));
 s.programs[0].status='active';s.programs.push({...s.programs[0],id:'second',schedule:s.programs[0].schedule.slice(0,2)});
 assert.equal(smartDocument(s,{},source,{...selection,program:'second'}).schedule.length,2);
 assert.ok(smartDocument(s,{},source,{...selection,type:'recovery'}).missing.includes('active_program'));
});
test('V49 immutable auto-fill snapshot generates multipage synthetic PDF without modifying source',async()=>{
 const s=fixture(12),v=smartDocument(s,{},source,selection);
 const created=run(s,'declaration-create',{type:v.type,program:v.program,fields:v.fields});
 const d=created.declarations!.at(-1)!;
 d.source_snapshot={lead_id:'synthetic',source_versions:v.sources,variables:structuredClone(v.fields),schedule:structuredClone(v.schedule),obligations:[],created_by:'Synthetic tester',created_at:'2026-11-20'};
 s.profiles[0].salary=20000000;assert.equal(d.fields.income,'10000000');
 const bytes=await declarationPdf(d,d.program_snapshot),pdf=await PDFDocument.load(bytes);
 assert.ok(pdf.getPageCount()>=3);await mkdir('artifacts/v49',{recursive:true});await writeFile('artifacts/v49/synthetic-commitment-12.pdf',bytes);
});
test('V49 draft template cannot request signatures or receive signed status',()=>{
 const s=fixture(),v=smartDocument(s,{},source,selection);
 let state=run(s,'declaration-create',{type:v.type,program:v.program,fields:v.fields});const id=state.declarations!.at(-1)!.id;
 state=run(state,'declaration-generated',{id,path:'synthetic/draft.pdf',hash:'a'.repeat(64)});
 assert.throws(()=>run(state,'declaration-request-signature',{id}),/belum disetujui/);
 assert.throws(()=>run(state,'declaration-signed',{id}),/belum disetujui/);
 assert.throws(()=>run(state,'declaration-review',{id}),/template yang disetujui/);
});
