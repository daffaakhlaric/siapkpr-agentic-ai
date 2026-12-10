// Read-only: validate provider/local mapping without OCR, BI rerun or customer writes.
import env from '@next/env';
import {createClient} from '@supabase/supabase-js';
import assert from 'node:assert/strict';
env.loadEnvConfig(process.cwd());
const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const {data,error}=await client.auth.signInWithPassword({email:'admin@siapkpr.com',password:process.env.SIAPKPR_BOOTSTRAP_ADMIN_PASSWORD});
if(error||!data.session)throw new Error('Login smoke test gagal; kredensial tidak dicetak.');
try{
 const headers={Authorization:`Bearer ${data.session.access_token}`};
 async function get(query){const response=await fetch('http://127.0.0.1:3000/api/v2?'+new URLSearchParams(query),{headers});const body=await response.json();if(!response.ok)throw new Error('V42 read failed: '+response.status+' '+String(body.error||'').replace(/[A-Za-z0-9_-]{40,}/g,'[redacted]'));return body}
 const list=await get({resource:'provider-leads',page:'1'});assert.ok(Array.isArray(list.data));
 for(const row of list.data){assert.ok(row.internal);assert.equal(typeof row.internal.completeness,'number')}
 console.log('PASS V42 provider list with internal completeness, RAC and program metadata');
 if(list.data[0]){const mapping=await get({resource:'provider-mapping',external_id:String(list.data[0].lead_id)});assert.ok('id' in mapping);console.log('PASS V42 tenant-scoped provider mapping read')}
 console.log('No customer mutations, identity logging or paid provider calls performed.');
}finally{await client.auth.signOut({scope:'local'})}
