import env from '@next/env';
import {createClient} from '@supabase/supabase-js';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
env.loadEnvConfig(process.cwd());
const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const {data,error}=await client.auth.signInWithPassword({email:'admin@siapkpr.com',password:process.env.SIAPKPR_BOOTSTRAP_ADMIN_PASSWORD});
if(error)throw Error('Diagnostic login failed');
try{
 const headers={Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'};
 const [target]=JSON.parse(await readFile('artifacts/v49/redacted-persisted-audit.json','utf8'));
 if(!target)throw Error('No audited target');
 async function read(){const r=await fetch('http://127.0.0.1:3000/api/v4?lead_id='+target.lead_id,{headers});if(!r.ok)throw Error('Read failed '+r.status);return (await r.json()).state}
 let state=await read();
 const doc=state.financial_documents.find(d=>d.kind==='statement'&&d.name==='SIAPKPR_Dummy_Rekening_Koran_6_Bulan.pdf'&&d.status!=='superseded');
 if(!doc)throw Error('Exact dummy statement not found');
 async function action(action,data){const r=await fetch('http://127.0.0.1:3000/api/v4',{method:'POST',headers,body:JSON.stringify({lead_id:target.lead_id,expected:state.version,id:randomUUID(),action,data})});if(!r.ok){const body=await r.json();throw Error(action+' '+r.status+' '+body.error)}state=await read();}
 const prior=state.statement_runs.filter(r=>r.document_id===doc.id).at(-1);
 if(!prior||prior.original.length===0)await action('statement-extract',{document_id:doc.id});
 const extraction=state.statement_runs.filter(r=>r.document_id===doc.id).at(-1);
 const expected=JSON.parse(await readFile('tests/fixtures/pdf/six-month-expected.json','utf8'));
 assert.deepEqual(extraction.original.map(({page,date,description,amount,direction,balance})=>({page,date,description,amount,direction,balance})),expected);
 assert.equal(extraction.periods.length,6);assert.ok(extraction.periods.every(p=>p.reconciled===true));
 assert.notEqual(state.financial_documents.find(d=>d.id===doc.id).status,'verified');
 await action('rac-from-profile',{});
 const score=state.scores.at(-1);
 assert.equal(score.data_coverage,7);assert.equal(score.score,null);assert.equal(state.model_status,'draft');
 assert.equal(score.details.filter(d=>d.score!==null).length,0);
 const report={pages:extraction.pages.length,transactions:extraction.original.length,failed:extraction.unrecognized.length,periods:extraction.periods.map(p=>({month:p.month,count:p.count,reconciled:p.reconciled})),history_preserved:state.statement_runs.length>1,document_verified:false,rac:{data_coverage:score.data_coverage,calculated:0,model:state.model_status},persisted_readback:true};
 await writeFile('artifacts/v49/persistence-verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await client.auth.signOut({scope:'local'})}
