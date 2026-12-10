import test from 'node:test';import assert from 'node:assert/strict';
import {simulateCreditApplications as run} from '../lib/v4/credit-application-simulation';
const credit=(id:string,date:string,n:unknown)=>({commonData:{cbcontractCode:id,startDate:date,providerCodeDesc:'Synthetic'},collaterals:{collateralsSummary:{collateralsCounter:n}}});
const source=(grantedCredit:any[],notGrantedCredit:any[]=[])=>({last_bi_result:{responseData:{creditReport:{contractsHistory:{credit:{grantedCredit,notGrantedCredit}}}}}});
test('CAS contract proxy uses snapshot dates and collateral; pending is not rejected',()=>{
 const s=source([credit('a','2026-01-01',0),credit('b','2026-02-01',0),credit('c','2026-03-01',1),credit('d','2024-01-01',0)], [{notGrantedContract:{contractRequestDate:'2026-01-01',contractPhaseDesc:'Requested'}}]);
 const r=run(s,'2026-11-24');assert.equal(r.score,85);assert.equal(r.pending,1);assert.equal(r.outside,1);assert.equal(r.counts.secured_rejected,0);
});
test('CAS missing, invalid, future, duplicate and out-of-period data cannot create a default 100',()=>{
 assert.equal(run({},'2026-11-24').score,null);assert.equal(run(source([]),'2026-11-24').score,null);
 const r=run(source([credit('a','2026-02-30',0),credit('b','2027-01-01',0),credit('c','2026-01-01',null),credit('d','2026-01-01',1),credit('d','2026-01-01',1)]),'2026-11-24');assert.equal(r.unresolved,3);assert.equal(r.duplicates,1);assert.equal(r.included,1);assert.equal(r.raw,105);assert.equal(r.score,100);
 assert.equal(run(source(Array.from({length:11},(_,i)=>credit(String(i),'2026-01-01',0))),'2026-11-24').score,0);
 assert.equal(run(source([credit('a','2025-02-28',0)]),'2026-02-28').included,0);
});
test('CAS refused requires explicit collateral evidence',()=>{
 const rejected={notGrantedContract:{contractRequestDate:'2026-01-01',contractPhaseDesc:'Refused'},collaterals:{collateralsSummary:{collateralsCounter:1}}};assert.equal(run(source([], [rejected]),'2026-11-24').score,85);
 const missing={notGrantedContract:rejected.notGrantedContract};assert.equal(run(source([],[missing]),'2026-11-24').score,null);
});
