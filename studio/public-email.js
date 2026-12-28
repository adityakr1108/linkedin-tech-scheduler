import {allow,random,json,error} from './auth.js';
import {memberOtpEmail} from './otp-email.js';

const utf=new TextEncoder();
const minutes=600000;
const keyPrefix='studio:otp:v1:';
const challenge='__Host-member-code';
const ownerChallenge='__Host-admin-code';
const cookie=(value,age,name=challenge)=>name+'='+value+'; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age='+age;
const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const to64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const bytes=env=>from64(env.BETA_SESSION_KEY.trim());
const aes=env=>crypto.subtle.importKey('raw',bytes(env),'AES-GCM',false,['encrypt','decrypt']);
async function encrypt(env,id,payload){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const result=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:utf.encode('otp-delivery:'+id)},
    await aes(env),utf.encode(JSON.stringify(payload)));
  return to64(iv)+'.'+to64(result);
}
async function decrypt(env,id,sealed){
  const [iv,cipher]=sealed.split('.');
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(iv),additionalData:utf.encode('otp-delivery:'+id)},
    await aes(env),from64(cipher));
  return JSON.parse(new TextDecoder().decode(plain));
}
async function mac(env,value){
  const k=await crypto.subtle.importKey('raw',bytes(env),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',k,utf.encode('studio-member-email-v1:'+value))),
    b=>b.toString(16).padStart(2,'0')).join('');
}
function code(){
  const n=new Uint32Array(1);
  do{crypto.getRandomValues(n)}while(n[0]>=4200000000);
  return String(n[0]%100000000).padStart(8,'0');
}
class OtpServiceError extends Error {
  constructor(stage,reason,status){
    super('OTP dependency unavailable');
    this.stage=stage;
    this.reason=reason;
    this.status=status;
  }
}

function logFailure(err,action='delivery'){
  console.warn('studio_otp_failure',{
    action,stage:err instanceof OtpServiceError?err.stage:'internal',
    reason:err instanceof OtpServiceError?err.reason:'unexpected',
    ...(err instanceof OtpServiceError&&err.status?{upstreamStatus:err.status}:{})
  });
}

async function step(stage,operation){
  try{return await operation()}
  catch(err){if(err instanceof OtpServiceError)throw err;throw new OtpServiceError(stage,'operation_failed')}
}

async function redis(env,...command){
  const stage='redis_'+command[0].toLowerCase();
  let response;
  try{
    // Manual mode works on this compatibility date. The status check below rejects redirects.
    response=await fetch(env.UPSTASH_REDIS_REST_URL.trim(),{method:'POST',redirect:'manual',
      headers:{authorization:'Bearer '+env.UPSTASH_REDIS_REST_TOKEN.trim(),'content-type':'application/json'},
      body:JSON.stringify(command),signal:AbortSignal.timeout(3500)});
  }catch(err){
    throw new OtpServiceError(stage,err?.name==='TimeoutError'?'timeout':'request_failed');
  }
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result||result.error||!Object.hasOwn(result,'result')){
    const providerError=typeof result?.error==='string'?result.error:'';
    const reason=response.status===401||/WRONGPASS|NOAUTH/i.test(providerError)?'invalid_credentials':
      response.status===403||/NOPERM|READONLY|read.only/i.test(providerError)?'write_permission':
      response.status===429?'rate_limited':result?.error?'command_rejected':'invalid_response';
    throw new OtpServiceError(stage,reason,response.status);
  }
  return result.result;
}
const consume=`
local raw=redis.call('GET',KEYS[1])
if not raw then return false end
local item=cjson.decode(raw)
if item.purpose~=ARGV[1] or (item.purpose=='bind' and item.member~=ARGV[3]) then return false end
if item.secret==ARGV[2] then
  redis.call('DEL',KEYS[1],KEYS[2])
  return raw
end
item.attempts=item.attempts+1
if item.attempts>=5 then redis.call('DEL',KEYS[1],KEYS[2])
else redis.call('SET',KEYS[1],cjson.encode(item),'KEEPTTL') end
return false`;

export async function publicEmail(req,env,action,data,s,helpers){
  const required=['UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','OTP_QUEUE','BETA_SESSION_KEY','STUDIO_OTP_RESEND_KEY','STUDIO_OTP_FROM'];
  const missing=required.filter(name=>typeof env[name]==='string'?!env[name].trim():!env[name]);
  if(missing.length){
    console.warn('studio_otp_config_missing',{missing});
    return error('Email verification is temporarily unavailable.',503);
  }
  try{return await processEmail(req,env,action,data,s,helpers)}
  catch(err){
    logFailure(err,action);
    return error('Email verification is temporarily unavailable. Try again shortly.',503);
  }
}

export function adminEmail(req,env,action,data,createSession){
  if(!env.STUDIO_OWNER?.trim())return error('Sign-in has not been configured.',503);
  const hash=async value=>to64(await crypto.subtle.digest('SHA-256',utf.encode(value)));
  return publicEmail(req,env,'admin-email-'+action,data,null,{hash,createSession});
}

async function processEmail(req,env,action,data,s,{hash,createSession,signup}){
  const binding=action.startsWith('email-bind-');
  const admin=action.startsWith('admin-email-');
  const cookieName=admin?ownerChallenge:challenge;
  const purpose=admin?'admin':binding?'bind':'login';
  if(binding&&(!s||s.tag!==data.tag))return error('Sign in again.',401);
  if(action.endsWith('request')){
    const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return error('Enter a valid email address.');
    const profile=admin?null:data.signup;
    if(profile&&(!['name','mobile','role'].every(field=>typeof profile[field]==='string'&&profile[field].trim().length>=2&&profile[field].length<=90)||
       !/^\+?[\d ()-]{7,24}$/.test(profile.mobile)||data.consent!==true))return error('Enter your name, mobile number and role, then confirm the terms.');
    const emailHash=await step('challenge_key',()=>mac(env,(admin?'admin-address:':'address:')+email));
    if(!await step('d1_rate_limit',()=>allow(env.DB,(admin?'admin':'member')+'-email-ip:'+(req.headers.get('CF-Connecting-IP')||'local'),minutes,admin?8:20))||
       !await redis(env,'SET',keyPrefix+'rate:'+emailHash,'1','NX','EX',60))return error('Wait a minute before requesting another code.',429);
    const nonce=random(),id=await hash(nonce),pin=code();
    const target=admin?email===env.STUDIO_OWNER.trim().toLowerCase()&&
      await step('d1_rate_limit',()=>allow(env.DB,'admin-email-hour',3600000,8)):
      binding?s.member:(await step('d1_email_lookup',()=>env.DB.prepare('SELECT member FROM beta_emails WHERE email_hash=?')
      .bind(emailHash).first()))?.member;
    if(target||profile){
      const record={emailHash,member:target||'',purpose,secret:await mac(env,'code:'+nonce+pin),attempts:0,
        profile:!target&&profile?await encrypt(env,id,{name:profile.name.trim(),mobile:profile.mobile.trim(),role:profile.role.trim()}):null};
      const delivery=await encrypt(env,id,{email,pin,binding,admin});
      await redis(env,'EVAL',"redis.call('SET',KEYS[1],ARGV[1],'EX',600); redis.call('SET',KEYS[2],ARGV[2],'EX',600); return 1",
        2,keyPrefix+'code:'+id,keyPrefix+'mail:'+id,JSON.stringify(record),delivery);
      try{await env.OTP_QUEUE.send({id})}catch{
        logFailure(new OtpServiceError('queue_send','operation_failed'),action);
        try{await redis(env,'DEL',keyPrefix+'code:'+id,keyPrefix+'mail:'+id)}catch(err){logFailure(err,action)}
        return error('Could not queue the code. Try again shortly.',503);
      }
    }
    return json({ok:true},200,[cookie(nonce,600,cookieName)]);
  }
  const nonce=(req.headers.get('Cookie')||'').split(';').map(value=>value.trim())
    .find(value=>value.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  const denied=()=>error('The code is invalid or expired. Request a new code.',401);
  if(!/^[a-f0-9]{64}$/.test(nonce||'')||typeof data.code!=='string'||!/^\d{8}$/.test(data.code))return denied();
  const id=await hash(nonce);
  const raw=await redis(env,'EVAL',consume,2,keyPrefix+'code:'+id,keyPrefix+'mail:'+id,
    purpose,await mac(env,'code:'+nonce+data.code),s?.member||'');
  if(!raw)return denied();
  const row=JSON.parse(raw);
  if(admin){
    const address=await mac(env,'admin-address:'+env.STUDIO_OWNER.trim().toLowerCase());
    if(row.emailHash!==address)return denied();
    const session=await step('d1_session',createSession);
    return json({ok:true},200,[session,cookie('',0,cookieName)]);
  }
  if(binding){
    try{
      const saved=await env.DB.prepare(`INSERT INTO beta_emails(member,email_hash,verified)
        SELECT member,?,? FROM beta_members WHERE member=? AND revoked_at IS NULL
        ON CONFLICT(member) DO UPDATE SET email_hash=excluded.email_hash,verified=excluded.verified RETURNING member`)
        .bind(row.emailHash,Date.now(),s.member).first();
      if(saved)return json({ok:true},200,[cookie('',0)]);
    }catch{}
    return error('This email cannot be linked to this account.',409);
  }
  const member=row.profile?await signup(row.emailHash,await decrypt(env,id,row.profile)):
    (await env.DB.prepare('SELECT member FROM beta_emails WHERE member=? AND email_hash=?').bind(row.member,row.emailHash).first())?.member;
  const session=member&&await step('d1_session',()=>createSession(member));
  return session?json({ok:true},200,[session,cookie('',0)]):denied();
}

export function sendStudioEmail(env,email,{subject,text,html},id){
  return fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',
    signal:AbortSignal.timeout(8000),headers:{authorization:'Bearer '+env.STUDIO_OTP_RESEND_KEY.trim(),
      'content-type':'application/json','idempotency-key':id},
    body:JSON.stringify({from:'Studio <'+env.STUDIO_OTP_FROM.trim()+'>',to:[email],subject,text,html})});
}

export async function deliverOtp(batch,env){
  for(const message of batch.messages){
    const id=message.body?.id;
    if(typeof id!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(id)){message.ack();continue}
    try{
      const mailKey=keyPrefix+'mail:'+id;
      const sealed=await redis(env,'GET',mailKey);
      if(sealed){
        const {email,pin,binding,admin}=await decrypt(env,id,sealed);
        const result=await sendStudioEmail(env,email,memberOtpEmail(pin,binding,admin),'studio-otp/'+id);
        if(!result.ok){
          if([400,401,403,422].includes(result.status)){
            await redis(env,'DEL',keyPrefix+'code:'+id,mailKey);
            console.warn('studio_otp_delivery_rejected',result.status);
            message.ack();
            continue;
          }
          throw new OtpServiceError('resend_send','retryable_response',result.status);
        }
        await redis(env,'DEL',mailKey);
      }
      message.ack();
    }catch(err){logFailure(err);message.retry({delaySeconds:15})}
  }
}
