import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {SkorPintarAuthManager,SkorPintarAuthError,jwtExpiry,type AuthStore} from '../lib/v2/skorpintar-auth';
import {SkorPintar} from '../lib/v2/skorpintar';
import {encrypt} from '../lib/v2/crypto';
const origin='https://api.beta.skorpintar.com';
process.env.INTEGRATION_ENCRYPTION_KEY=randomBytes(32).toString('base64');
const jwt=(seconds:number,id='new')=>'header.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+seconds,id})).toString('base64url')+'.signature';
async function setup(){
 const db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role;');
 await db.exec(await readFile('supabase/migrations/202611230001_skorpintar_auth.sql','utf8'));
 const store:AuthStore=async(op,args={})=>{const r=await db.query<any>('select * from skorpintar_auth_transition($1,$2,$3,$4,$5,$6,$7)',['synthetic',op,args.p_owner??null,args.p_cipher??null,args.p_expiry??null,args.p_revision??null,args.p_error??null]);return r.rows[0]};
 let logins=0;let response:()=>Promise<Response>=async()=>Response.json({success:true,data:{token:jwt(3600)}});
 const transport:typeof fetch=async(url,init)=>{logins++;assert.equal(String(url),origin+'/api/v1/auth/login');assert.equal(init?.redirect,'error');assert.equal(init?.cache,'no-store');return response()};
 const manager=()=>new SkorPintarAuthManager(store,origin,'synthetic@example.invalid','synthetic-password',transport);
 return {db,store,manager,logins:()=>logins,respond:(f:()=>Promise<Response>)=>response=f};
}
test('auth shared SQL store: valid/expired/near expiry, concurrent instances, restart, stale 401, encryption and ACL',async()=>{
 const s=await setup();try{
 await Promise.all(Array.from({length:5},()=>s.manager().getValidAccessToken()));assert.equal(s.logins(),1);
 const token=await s.manager().getValidAccessToken();assert.equal(s.logins(),1);
 const row=await s.store('read');assert.ok(!row.token_cipher?.includes(token));assert.ok(row.last_success);
 for(const seconds of [-1,299]){
  const old=jwt(seconds);await s.db.query('update skorpintar_auth_state set token_cipher=$1,expires_at=$2',[encrypt(old),new Date(jwtExpiry(old)).toISOString()]);
  await s.manager().getValidAccessToken();
 }
 assert.equal(s.logins(),3);
 const rejected=await s.manager().getValidAccessToken();
 const replacement=jwt(7200,'replacement');s.respond(async()=>Response.json({data:{token:replacement}}));
 assert.equal(await s.manager().getValidAccessToken(rejected),replacement);assert.equal(s.logins(),4);
 assert.equal(await s.manager().getValidAccessToken(rejected),replacement);assert.equal(s.logins(),4);
 await s.manager().rejectAccessToken(replacement);await assert.rejects(()=>s.manager().getValidAccessToken(),/token_rejected/);assert.equal(s.logins(),4);
 const diagnostics=JSON.stringify(await s.manager().diagnostics());assert.ok(!diagnostics.includes(replacement));assert.ok(!diagnostics.includes('password'));
 await s.db.exec('set role authenticated');await assert.rejects(()=>s.db.query('select * from skorpintar_auth_state'));
 await assert.rejects(()=>s.store('read'));await s.db.exec('reset role');
 }finally{await s.db.close()}
});
for(const [category,status] of [['credentials',401],['credentials',403],['rate_limit',429],['provider_unavailable',500],['invalid_response',200],['network_timeout',0]] as const)
 test('auth controlled '+category+' '+status+' and cooldown',async()=>{const s=await setup();try{
 s.respond(async()=>{if(status===0)throw Error('secret upstream message');return Response.json({password:'never expose'}, {status})});
 await assert.rejects(()=>s.manager().getValidAccessToken(),(e:any)=>e instanceof SkorPintarAuthError&&e.category===category&&!e.message.includes('never expose'));
 await assert.rejects(()=>s.manager().getValidAccessToken());assert.equal(s.logins(),1);
 assert.equal((await s.store('read')).failure_count,1);
 }finally{await s.db.close()}});
test('auth lease recovery and fencing prevent crashed worker overwriting winner',async()=>{const s=await setup();try{
 const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
 await s.store('claim',{p_owner:a,p_revision:0});await s.db.exec("update skorpintar_auth_state set lease_until=now()-interval '1 second'");
 await s.store('claim',{p_owner:b,p_revision:0});await s.store('save',{p_owner:a,p_cipher:'stale',p_expiry:new Date().toISOString()});assert.equal((await s.store('read')).token_cipher,null);
 await s.db.exec("update skorpintar_auth_state set lease_until=now()-interval '1 second'");await s.manager().getValidAccessToken();assert.equal(s.logins(),1);
 }finally{await s.db.close()}});
test('auth unavailable shared store fails closed; missing credentials and missing JWT expiry',async()=>{
 const manager=new SkorPintarAuthManager(async()=>{throw Error('secret')},origin,'email','pass');await assert.rejects(()=>manager.getValidAccessToken(),/shared_store/);
 await assert.rejects(()=>new SkorPintarAuthManager(async()=>{throw Error('unexpected')},origin,'','').getValidAccessToken(),/configuration/);
 assert.equal(jwtExpiry('bad'),0);
});
test('client 401 recovers once; 403 no renewal; mutations and OCR GET never replay',async()=>{
 for(const [method,path,status,expected] of [['GET','/leads',401,2],['GET','/leads',403,1],['POST','/leads/L/bi-checking',401,1],['PUT','/leads/L',401,1],['GET','/leads/L/ktp-detail',401,1]] as const){
 let calls=0,renewals=0;const source={getValidAccessToken:async(rejected?:string)=>{if(rejected)renewals++;return 'token'}};
 const client=new SkorPintar(origin,source,async()=>{calls++;return Response.json({}, {status})});
 await assert.rejects(()=>client.request(path,method));assert.equal(calls,expected);assert.equal(renewals,status===401?1:0);
 }
 let calls=0;const client=new SkorPintar(origin,{getValidAccessToken:async()=> 'token'},async()=>++calls===1?Response.json({}, {status:401}):Response.json({data:{}}));await client.profile();assert.equal(calls,2);
});
