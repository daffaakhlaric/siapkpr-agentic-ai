import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState} from '../lib/v4/engine';
import {racDiagnostics} from '../lib/v4/rac-diagnostics';
import {draftRules,scoreModel} from '../lib/v4/rac';
test('V49 explains 7 percent and zero calculated criteria without approving a draft',()=>{
 const state=emptyState();
 const diagnostics=racDiagnostics(state,{id_card_extract:{date_of_birth:'1990-05-20'}},'2026-11-20');
 assert.equal(diagnostics.eligible,1);assert.equal(diagnostics.percent,7);
 const score=scoreModel(draftRules(),{age:36},false,'2026-11-20T00:00:00Z');
 assert.equal(score.data_coverage,7);assert.equal(score.score,null);
 assert.equal(score.details.filter(d=>d.score!==null).length,0);
 assert.match(score.details[0].reason,/persetujuan/);
 assert.match(score.details[1].reason,/Input terverifikasi/);
 assert.equal(state.model_status,'draft');
});
test('V49 independently approved indicator computes while overall model stays draft',()=>{
 const rules=draftRules();Object.assign(rules[0],{reviewed:true,fairness_reviewed:true,effective:'2026-01-01',ranges:[{min:21,max:40,score:100}]});
 const result=scoreModel(rules,{age:36},false,'2026-11-20T00:00:00Z');
 assert.equal(result.details[0].score,100);assert.equal(result.details[0].contribution,2);assert.equal(result.score,null);
 assert.equal(result.details[1].score,null);
});
test('V49 missing data is unavailable rather than zero or a complete input',()=>{
 const diagnostics=racDiagnostics(emptyState(),{},'2026-11-20');
 assert.equal(diagnostics.eligible,0);assert.equal(diagnostics.total,14);
 assert.match(diagnostics.rows[0].reasons.join(';'),/Tanggal lahir/);
});
