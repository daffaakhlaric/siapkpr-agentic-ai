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
 await client.profile();
 console.log(JSON.stringify({profile_read:'passed',diagnostics:await manager.diagnostics()}));
 // A new manager represents a serverless restart, reusing the committed encrypted token.
 const restarted=new SkorPintarAuthManager(store,origin,email,password);
 await new SkorPintar(origin,restarted).profile();
 console.log(JSON.stringify({restart_profile_read:'passed',diagnostics:await restarted.diagnostics()}));
}
main().catch(e=>{console.error(JSON.stringify({status:'failed',category:e instanceof SkorPintarAuthError?e.category:'configuration_or_provider'}));process.exitCode=1});

