import {randomUUID} from 'node:crypto';
import {encrypt,decrypt} from './crypto';
export class SkorPintarAuthError extends Error {
 constructor(public category:string){super(`Autentikasi SkorPintar tidak tersedia (${category}). Hubungi administrator integrasi.`)}
}
export type AuthState={token_cipher:string|null;expires_at:string|null;revision:number;lease_owner:string|null;lease_until:string|null;retry_after:string|null;last_error:string|null;last_attempt?:string;last_success?:string;failure_count?:number};
export type AuthStore=(op:string,args?:Record<string,unknown>)=>Promise<AuthState>;
export interface TokenSource {getValidAccessToken(rejectedToken?:string):Promise<string>;rejectAccessToken?(token:string):Promise<void>;diagnostics?():Promise<unknown>}
export function jwtExpiry(token:string):number {
 try {const exp=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).exp;return typeof exp==='number'&&Number.isFinite(exp)?exp*1000:0}catch{return 0}
}
// Server-only via server.ts. JWT decoding is expiry metadata, not signature validation.
export class SkorPintarAuthManager implements TokenSource {
 constructor(private store:AuthStore,private origin:string,private email:string,private password:string,private transport:typeof fetch=fetch){}
 async getValidAccessToken(rejectedToken?:string):Promise<string>{
  if(!this.email||!this.password)throw new SkorPintarAuthError('configuration');
  const deadline=Date.now()+25000,owner=randomUUID();
  while(Date.now()<deadline){
   let row=await this.state('read');
   let token:string|undefined;
   try{token=row.token_cipher?decrypt<string>(row.token_cipher):undefined}catch{throw new SkorPintarAuthError('encryption')}
   if(token&&token===rejectedToken){await this.state('invalidate',{p_revision:row.revision});continue}
   if(token&&Math.min(jwtExpiry(token),Date.parse(row.expires_at||''))>Date.now()+300000)return token;
   if(row.retry_after&&Date.parse(row.retry_after)>Date.now())throw new SkorPintarAuthError(row.last_error||'cooldown');
   row=await this.state('claim',{p_owner:owner,p_revision:row.revision});
   if(row.lease_owner!==owner){await new Promise(r=>setTimeout(r,150+Math.random()*150));continue}
   try{
    let response:Response;
    try{response=await this.transport(this.origin+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:this.email,password:this.password}),signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'})}catch{throw new SkorPintarAuthError('network_timeout')}
    if(!response.ok)throw new SkorPintarAuthError(response.status===401||response.status===403?'credentials':response.status===429?'rate_limit':'provider_unavailable');
    let body:any;try{body=await response.json()}catch{throw new SkorPintarAuthError('invalid_response')}
    const fresh=body?.data?.token??body?.data?.access_token??body?.data?.accessToken;
    if(body?.success===false||typeof fresh!=='string'||jwtExpiry(fresh)<=Date.now()+300000||fresh===rejectedToken)throw new SkorPintarAuthError('invalid_response');
    const saved=await this.state('save',{p_owner:owner,p_cipher:encrypt(fresh),p_expiry:new Date(jwtExpiry(fresh)).toISOString()});
    if(saved.lease_owner||!saved.token_cipher)throw new SkorPintarAuthError('lease_lost');
    // Always return the committed winner, never a token from a worker whose lease expired.
    return decrypt<string>(saved.token_cipher);
   }catch(e){const category=e instanceof SkorPintarAuthError?e.category:'invalid_response';await this.state('fail',{p_owner:owner,p_error:category});throw new SkorPintarAuthError(category)}
  }
  throw new SkorPintarAuthError('renewal_busy');
 }
 async rejectAccessToken(token:string){const row=await this.state('read');if(row.token_cipher&&decrypt<string>(row.token_cipher)===token)await this.state('reject',{p_revision:row.revision})}
 async diagnostics(){const s=await this.state('read');return {status:s.retry_after&&Date.parse(s.retry_after)>Date.now()?'cooldown':s.expires_at&&Date.parse(s.expires_at)>Date.now()?'ready':'renewal_required',last_success:s.last_success,last_attempt:s.last_attempt,failure_count:s.failure_count,last_error:s.last_error}}
 private async state(op:string,args?:Record<string,unknown>){try{return await this.store(op,args)}catch{throw new SkorPintarAuthError('shared_store')}}
}
