import test from 'node:test';
import assert from 'node:assert/strict';
import {planMilestones} from '../lib/v2/milestone-plan';
const base={income:10000000,expenses:4000000,installments:2000000,reserve:1000000,target_dp:6000000,initial_savings:1000000,monthly_dp:2000000,months:3,debts:[{reference:'a',lender:'Fixture',balance:4000000}]};
test('milestones stay within available cash and expose unfinished targets',()=>{const r=planMilestones(base);assert.equal(r.cash_available,3000000);assert.equal(r.dp_shortfall,0);assert.equal(r.debt_remaining,0);for(const m of r.months)assert.ok(m.dp+m.repayments.reduce((s,p)=>s+p.amount,0)<=r.cash_available);assert.equal(r.months[2].dp,1000000)});
test('deficit creates no imaginary payments and existing installments are not freed automatically',()=>{const r=planMilestones({...base,income:5000000});assert.equal(r.cash_available,-2000000);assert.equal(r.debt_remaining,4000000);assert.equal(r.dp_shortfall,5000000);assert.ok(r.months.every(m=>m.dp===0&&m.repayments.every(p=>p.amount===0)));assert.equal(base.debts[0].balance,4000000)});
test('duplicate facility references and invalid inputs are rejected',()=>{assert.throws(()=>planMilestones({...base,debts:[base.debts[0],base.debts[0]]}));assert.throws(()=>planMilestones({...base,months:0}));assert.throws(()=>planMilestones({...base,income:NaN}))});
