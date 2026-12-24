import {allow,random,json,error} from './auth.js';
const utf=new TextEncoder(), minute=60000;
const challenge='__Host-member-code';
const cookie=(value,seconds)=>challenge+'='+value+'; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age='+seconds;
const read=req=>{
  const value=(req.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(challenge+'='))?.slice(challenge.length+1);
  return /^[a-f0-9]{64}$/.test(value||'')?value:null;
};
async function mac(env,value){
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(env.BETA_SESSION_KEY.trim()),c=>c.charCodeAt(0)),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,utf.encode('studio-member-email-v1:'+value))),
    b=>b.toString(16).padStart(2,'0')).join('');
}
function address(value){
  if(typeof value!=='string')return null;
  const email=value.trim().toLowerCase();
  return email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:null;
}
function code(){
  const n=new Uint32Array(1);
  do{crypto.getRandomValues(n)}while(n[0]>=4200000000);
  return String(n[0]%100000000).padStart(8,'0');
}
export async function memberEmail(req,env,action,data,s,helpers){
  const db=env.DB,now=Date.now(),{hash,createSession,rememberConnection}=helpers;
  if(!env.BETA_SESSION_KEY||!env.MAIL)return error('Email sign-in is not configured.',503);
  const binding=action.startsWith('email-bind-');
  if(binding&&(!s||data.tag!==s.tag))return error('Sign in again to set up email access.',401);
  if(action==='email-request'||action==='email-bind-request'){
    const email=address(data.email);
    if(!email)return error('Enter a valid email address.');
    const emailHash=await mac(env,'address:'+email);
    const ip=req.headers.get('CF-Connecting-IP')||'local';
    if(!await allow(db,'member-email-ip:'+ip,10*minute,20)||
       !await allow(db,'member-email-address:'+emailHash,minute,1))
      return error('Please wait a minute before requesting another code.',429);
    const nonce=random(),id=await hash(nonce),pin=code();
    const target=binding?s.member:(await db.prepare(
      'SELECT e.member FROM beta_emails e JOIN beta_members m USING(member) WHERE email_hash=? AND revoked_at IS NULL')
      .bind(emailHash).first())?.member;
    if(target){
      await db.prepare('INSERT INTO beta_email_codes(id,member,email_hash,purpose,secret,expires,attempts) VALUES(?,?,?,?,?,?,0)')
        .bind(id,target,emailHash,binding?'bind':'login',await mac(env,'code:'+nonce+pin),now+10*minute).run();
      try{
        await env.MAIL.send({from:{name:'Studio',email:'contact@adityakr1108.tech'},to:email,
          subject:'Your Studio sign-in code',
          text:'Your Studio verification code is '+pin+'. It expires in 10 minutes. Enter it only in the browser that requested it. Never share this code.'});
      }catch{
        await db.prepare('DELETE FROM beta_email_codes WHERE id=?').bind(id).run();
        console.warn('member_email_delivery_failed');
        if(binding)return error('Could not send the code. Please try again later.',503);
      }
    }
    return json({ok:true},200,[cookie(nonce,600)]);
  }
  if(action==='email-verify'||action==='email-bind-verify'){
    const nonce=read(req);
    const denied=()=>error('The code is invalid or expired. Request a new code.',401);
    if(!nonce||typeof data.code!=='string'||!/^\d{8}$/.test(data.code))return denied();
    const id=await hash(nonce),purpose=binding?'bind':'login';
    const [attempt,consumed]=await db.batch([
      db.prepare('UPDATE beta_email_codes SET attempts=attempts+1 WHERE id=? AND purpose=? AND expires>? AND attempts<5')
        .bind(id,purpose,now),
      db.prepare('DELETE FROM beta_email_codes WHERE id=? AND purpose=? AND expires>? AND attempts<=5 AND secret=? RETURNING member,email_hash')
        .bind(id,purpose,now,await mac(env,'code:'+nonce+data.code))
    ]);
    if(!attempt.meta.changes||!consumed.results.length)return denied();
    const row=consumed.results[0];
    if(binding&&row.member!==s.member)return denied();
    const active=await db.prepare('SELECT 1 FROM beta_members WHERE member=? AND revoked_at IS NULL').bind(row.member).first();
    if(!active)return denied();
    if(binding){
      let saved;
      try{saved=await db.prepare(
        'INSERT INTO beta_emails(member,email_hash,verified) SELECT member,?,? FROM beta_members WHERE member=? AND revoked_at IS NULL '+
        'ON CONFLICT(member) DO UPDATE SET email_hash=excluded.email_hash,verified=excluded.verified RETURNING member')
        .bind(row.email_hash,now,s.member).first()}catch{saved=null}
      if(!saved)return error('This email cannot be linked to this account.',409);
      await rememberConnection(s);
      return json({ok:true},200,[cookie('',0)]);
    }
    const current=await db.prepare('SELECT 1 FROM beta_emails WHERE member=? AND email_hash=?').bind(row.member,row.email_hash).first();
    if(!current)return denied();
    const sessionCookie=await createSession(row.member);
    if(!sessionCookie)return denied();
    return json({ok:true},200,[sessionCookie,cookie('',0)]);
  }
  return error('Unknown request.',404);
}
