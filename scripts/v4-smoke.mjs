// Read-only authenticated smoke test; credentials and customer data never logged.
import env from '@next/env';
import {createClient} from '@supabase/supabase-js';
import assert from 'node:assert/strict';
env.loadEnvConfig(process.cwd());
const client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const anonymous=await fetch('http://127.0.0.1:3000/api/v4');assert.equal(anonymous.status,401);console.log('PASS V4 anonymous denied');
const {data,error}=await client.auth.signInWithPassword({email:'admin@siapkpr.com',password:process.env.SIAPKPR_BOOTSTRAP_ADMIN_PASSWORD});
if(error||!data.session)throw new Error('Login smoke test gagal; kredensial tidak dicetak.');
try{const headers={Authorization:`Bearer ${data.session.access_token}`};const response=await fetch('http://127.0.0.1:3000/api/v4',{headers});const body=await response.json();if(!response.ok)throw new Error(`V4 read failed (${response.status}): ${body.error}`);assert.ok(Array.isArray(body.rows));console.log('PASS V4 authenticated report read');const leads=await fetch('http://127.0.0.1:3000/api/v2?resource=leads&limit=1',{headers});const result=await leads.json();if(result.rows?.[0]){const detail=await fetch('http://127.0.0.1:3000/api/v4?lead_id='+result.rows[0].id,{headers});assert.equal(detail.status,200);const value=await detail.json();assert.ok(Array.isArray(value.state.programs));console.log('PASS V4 scoped lead read');}console.log('No customer mutations or paid provider calls performed.');}finally{await client.auth.signOut({scope:'local'})}
