import {simulateCreditApplications} from "../lib/v4/credit-application-simulation";
import * as nextEnv from '@next/env';
import {createClient} from '@supabase/supabase-js';
import {createHmac} from 'node:crypto';
import {SkorPintarAuthManager,SkorPintarAuthError} from '../lib/v2/skorpintar-auth';
import {SkorPintar} from '../lib/v2/skorpintar';
nextEnv.loadEnvConfig(process.cwd());
async function main(){
 const e=process.env;
 const base=e.SKORPINTAR_API_BASE_URL||e.SKORPINTAR_BASE_URL||'https://api.beta.skorpintar.com';
 new SkorPintar(base,'validation-only');
 const origin=new URL(base).origin,email=e.SKORPINTAR_AUTH_EMAIL?.trim(),password=e.SKORPINTAR_AUTH_PASSWORD,key=e.INTEGRATION_ENCRYPTION_KEY;
 if(!email||!password||!key||!e.SKORPINTAR_ORGANIZATION_ID)throw new SkorPintarAuthError('configuration');
 const scope=createHmac('sha256',key).update(JSON.stringify([e.SKORPINTAR_ORGANIZATION_ID.split(',')[0].trim(),origin,email,password])).digest('hex');
 const db=createClient(e.NEXT_PUBLIC_SUPABASE_URL!,e.SUPABASE_SECRET_KEY||e.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
 const store=async(op:string,args?:Record<string,unknown>)=>{const {data,error}=await db.rpc('skorpintar_auth_transition',{p_scope:scope,p_op:op,...args});if(error||!data?.[0])throw new Error('store');return data[0]};
 const manager=new SkorPintarAuthManager(store,origin,email,password);
 const client=new SkorPintar(origin,manager);
 const list=await client.leadPage(1,true);
 const rows=Array.isArray(list.data)?list.data:[];
 function schema(value:any,path='',depth=0):any{
  if(depth>10)return typeof value;
  if(Array.isArray(value))return {count:value.length,sample:value.length?schema(value[0],path+'[]',depth+1):null};
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,schema(v,path+'.'+k,depth+1)]));
  return value===null?'null':typeof value;
 }
 for(const row of rows.slice(0,2)){
  const detail=await client.detail(String(row.lead_id));
  const lead=detail.data.lead;
  const result=simulateCreditApplications(lead);console.log(JSON.stringify({history_available:result.available,score:result.score,included:result.included,unresolved:result.unresolved,outside:result.outside,pending:result.pending,counts:result.counts}));
 }

}
main().catch(e=>{console.error(JSON.stringify({status:'failed',category:e instanceof SkorPintarAuthError?e.category:'configuration_or_provider'}));process.exitCode=1});

