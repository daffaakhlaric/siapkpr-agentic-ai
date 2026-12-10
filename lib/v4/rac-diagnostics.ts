import type {State} from './engine';
import {racWeights,sensitive} from './rac';
import {profileRacInputs} from './enrichment';
import {bankStatementAssessment,statementIndicators} from './bank-statements';
import {sourceDob} from './birth-date';
import {ageOn} from './simple-rac';

const present=(value:any):boolean=>value!==null&&value!==undefined&&value!==''&&(typeof value!=='object'||Object.values(value).some(present));
const draftFields:Record<string,string[]>={age:['birth_date'],occupation:['employee_type','employment_start','business_category'],geolocation:['distance_minutes','home_address','address','project_address'],education:['education'],dependents:['dependent_category'],marital:['marital'],digital:['digital_footprint','paylater_uses','ewallet_uses']};
export function racDiagnostics(state:State,source:any,today:string){
 const inputs=profileRacInputs(state,today),bank=bankStatementAssessment(state,'borrower',today);
 if(state.statement_runs?.length)for(const [key] of statementIndicators)inputs[key]=bank.cards.find(c=>c.key===key)?.score===null?null:bank.inputs[key];
 inputs.age=ageOn(sourceDob(source,today)||undefined,today);
 const draft=state.enrichment?.data.borrower as any;
 const rows=racWeights.map(([key,label])=>{
  const rule=state.rules.find(r=>r.key===key),eligible=present(inputs[key]);
  const bankCard=bank.cards.find(c=>c.key===key);
  const saved=eligible||(draftFields[key]||[]).some(field=>present(draft?.[field]))||(key==='dual_income'&&present(state.enrichment?.data.application));
  const reasons:string[]=[];
  if(!eligible)reasons.push(bankCard?.reason||(saved?'Data draft tersimpan; belum menjadi profil terverifikasi':key==='age'?'Tanggal lahir sumber belum tersedia':'Input terverifikasi belum tersedia'));
  if(!rule?.reviewed)reasons.push('Formula indikator menunggu persetujuan');
  if(sensitive.has(key)&&!rule?.fairness_reviewed)reasons.push('Review fairness belum selesai');
  if(rule?.effective&&rule.effective>today)reasons.push('Aturan belum efektif');
  return {key,label,saved,eligible,source:key==='age'?'Identitas SkorPintar':bankCard?'Rekening koran terverifikasi':key==='slik'||key==='recent_credit'?'Data kredit dan pemetaan yang disetujui':'Profil SIAPKPR',reasons};
 });
 return {rows,eligible:rows.filter(r=>r.eligible).length,total:rows.length,percent:Math.round(rows.filter(r=>r.eligible).length/rows.length*100)};
}
