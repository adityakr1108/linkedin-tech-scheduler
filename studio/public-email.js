import {allow,random,json,error} from './auth.js';
import {memberOtpEmail} from './otp-email.js';

const utf=new TextEncoder();
const minutes=600000;
const keyPrefix='studio:otp:v1:';
const challenge='__Host-member-code';
const cookie=(value,age)=>challenge+'='+value+'; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age='+age;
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
async function redis(env,...command){
  const response=await fetch(env.UPSTASH_REDIS_REST_URL,{method:'POST',redirect:'error',
    headers:{authorization:'Bearer '+env.UPSTASH_REDIS_REST_TOKEN,'content-type':'application/json'},
    body:JSON.stringify(command),signal:AbortSignal.timeout(3500)});
  const result=await response.json();
  if(!response.ok||result.error)throw Error('Verification store unavailable');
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

export async function publicEmail(req,env,action,data,s,{hash,createSession,signup}){
  if(!env.UPSTASH_REDIS_REST_URL||!env.UPSTASH_REDIS_REST_TOKEN||!env.OTP_QUEUE||!env.BETA_SESSION_KEY||!env.STUDIO_OTP_RESEND_KEY||!env.STUDIO_OTP_FROM)
    return error('Email verification is temporarily unavailable.',503);
  const binding=action.startsWith('email-bind-');
  if(binding&&(!s||s.tag!==data.tag))return error('Sign in again.',401);
  if(action.endsWith('request')){
    const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return error('Enter a valid email address.');
    const profile=data.signup;
    if(profile&&(!['name','mobile','role'].every(field=>typeof profile[field]==='string'&&profile[field].trim().length>=2&&profile[field].length<=90)||
       !/^\+?[\d ()-]{7,24}$/.test(profile.mobile)||data.consent!==true))return error('Enter your name, mobile number and role, then confirm the terms.');
    const emailHash=await mac(env,'address:'+email);
    if(!await allow(env.DB,'member-email-ip:'+(req.headers.get('CF-Connecting-IP')||'local'),minutes,20)||
       !await redis(env,'SET',keyPrefix+'rate:'+emailHash,'1','NX','EX',60))return error('Wait a minute before requesting another code.',429);
    const nonce=random(),id=await hash(nonce),pin=code();
    const purpose=binding?'bind':'login';
    const target=binding?s.member:(await env.DB.prepare('SELECT member FROM beta_emails WHERE email_hash=?')
      .bind(emailHash).first())?.member;
    if(target||profile){
      const record={emailHash,member:target||'',purpose,secret:await mac(env,'code:'+nonce+pin),attempts:0,
        profile:!target&&profile?await encrypt(env,id,{name:profile.name.trim(),mobile:profile.mobile.trim(),role:profile.role.trim()}):null};
      const delivery=await encrypt(env,id,{email,pin,binding});
      await redis(env,'EVAL',"redis.call('SET',KEYS[1],ARGV[1],'EX',600); redis.call('SET',KEYS[2],ARGV[2],'EX',600); return 1",
        2,keyPrefix+'code:'+id,keyPrefix+'mail:'+id,JSON.stringify(record),delivery);
      try{await env.OTP_QUEUE.send({id})}catch{
        await redis(env,'DEL',keyPrefix+'code:'+id,keyPrefix+'mail:'+id);
        return error('Could not queue the code. Try again shortly.',503);
      }
    }
    return json({ok:true},200,[cookie(nonce,600)]);
  }
  const nonce=(req.headers.get('Cookie')||'').match(/(?:^|;\s*)__Host-member-code=([a-f0-9]{64})(?:;|$)/)?.[1];
  const denied=()=>error('The code is invalid or expired. Request a new code.',401);
  if(!nonce||typeof data.code!=='string'||!/^\d{8}$/.test(data.code))return denied();
  const id=await hash(nonce);
  const raw=await redis(env,'EVAL',consume,2,keyPrefix+'code:'+id,keyPrefix+'mail:'+id,
    binding?'bind':'login',await mac(env,'code:'+nonce+data.code),s?.member||'');
  if(!raw)return denied();
  const row=JSON.parse(raw);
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
  const session=member&&await createSession(member);
  return session?json({ok:true},200,[session,cookie('',0)]):denied();
}

export async function deliverOtp(batch,env){
  for(const message of batch.messages){
    const id=message.body?.id;
    if(typeof id!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(id)){message.ack();continue}
    try{
      const mailKey=keyPrefix+'mail:'+id;
      const sealed=await redis(env,'GET',mailKey);
      if(sealed){
        const {email,pin,binding}=await decrypt(env,id,sealed);
        const {subject,text,html}=memberOtpEmail(pin,binding);
        const result=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',
          signal:AbortSignal.timeout(8000),headers:{authorization:'Bearer '+env.STUDIO_OTP_RESEND_KEY,
            'content-type':'application/json','idempotency-key':'studio-otp/'+id},
          body:JSON.stringify({from:'Studio <'+env.STUDIO_OTP_FROM+'>',to:[email],subject,text,html})});
        if(!result.ok){
          if([400,401,403,422].includes(result.status)){
            await redis(env,'DEL',keyPrefix+'code:'+id,mailKey);
            console.warn('studio_otp_delivery_rejected',result.status);
            message.ack();
            continue;
          }
          throw Error('Email delivery unavailable');
        }
        await redis(env,'DEL',mailKey);
      }
      message.ack();
    }catch{message.retry({delaySeconds:15})}
  }
}
