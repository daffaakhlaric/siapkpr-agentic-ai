import {jakartaDate} from './birth-date';
export const applicationSimulationWeights={unsecured_penalty:10,rejection_penalty:15,approval_reward:5} as const;
function dateOnly(v:unknown){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v?v:null}
/** Explicit contract-history proxy, never an approved RAC/application-history score. */
export function simulateCreditApplications(source:any,today=jakartaDate()){
 const history=source?.last_bi_result?.responseData?.creditReport?.contractsHistory?.credit;
 const parsedReference=dateOnly(today);if(!parsedReference)throw new Error('Tanggal acuan tidak valid');const reference:string=parsedReference;
 const cutoffDate=new Date(reference+'T00:00:00Z');const month=cutoffDate.getUTCMonth();cutoffDate.setUTCFullYear(cutoffDate.getUTCFullYear()-1);if(cutoffDate.getUTCMonth()!==month)cutoffDate.setUTCDate(0);const cutoff=cutoffDate.toISOString().slice(0,10);
 const counts={unsecured:0,secured_rejected:0,secured_approved:0};
 const rows:{creditor:string;date:string|null;category:string;points:number|null;reason:string}[]=[];
 const granted=history?.grantedCredit,notGranted=history?.notGrantedCredit;
 const available=Array.isArray(granted)&&Array.isArray(notGranted);
 const seen=new Set<string>();let unresolved=0,outside=0,pending=0,duplicates=0;
 function visit(item:any,approved:boolean){
  const common=approved?item?.commonData:item?.notGrantedContract;
  const id=common?.cbcontractCode;if(typeof id==='string'&&id){if(seen.has(id)){duplicates++;return}seen.add(id)}
  const date=dateOnly(approved?common?.startDate:common?.contractRequestDate);
  const creditor=typeof common?.providerCodeDesc==='string'?common.providerCodeDesc:'Kreditur belum tersedia';
  const row={creditor,date,category:'Tidak dihitung',points:null as number|null,reason:''};
  if(!date||date>reference){unresolved++;row.reason='Tanggal tidak tersedia / tidak valid';rows.push(row);return}
  if(date<=cutoff){outside++;row.reason='Di luar 12 bulan terakhir';rows.push(row);return}
  const phase=String(common?.contractPhaseDesc||'').toLowerCase();
  if(!approved&&!['refused','rejected','ditolak'].includes(phase)){pending++;row.reason='Belum disetujui bukan berarti ditolak';rows.push(row);return}
  const n=item?.collaterals?.collateralsSummary?.collateralsCounter;
  if(typeof n!=='number'||!Number.isInteger(n)||n<0){unresolved++;row.reason='Data agunan belum tersedia';rows.push(row);return}
  if(n===0){counts.unsecured++;row.category='Tanpa agunan tercatat';row.points=-applicationSimulationWeights.unsecured_penalty}
  else if(approved){counts.secured_approved++;row.category='Beragunan · disetujui';row.points=applicationSimulationWeights.approval_reward}
  else{counts.secured_rejected++;row.category='Beragunan · ditolak';row.points=-applicationSimulationWeights.rejection_penalty}
  row.reason=approved?'Tanggal mulai kontrak sebagai pendekatan tanggal pengajuan':'Tanggal permohonan pada sumber';rows.push(row);
 }
 if(available){granted.forEach((r:any)=>visit(r,true));notGranted.forEach((r:any)=>visit(r,false))}
 const included=Object.values(counts).reduce((a,b)=>a+b,0);
 const raw=available&&included>0?100-counts.unsecured*10-counts.secured_rejected*15+counts.secured_approved*5:null;
 return {available,reference,cutoff,counts,rows,included,unresolved,outside,pending,duplicates,raw,score:raw===null?null:Math.max(0,Math.min(100,raw)),weights:applicationSimulationWeights,version:'cas-contract-proxy-draft-1'};
}
