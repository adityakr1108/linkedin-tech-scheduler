const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async text => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text))));
const COOKIE = '__Host-studio';
const CHALLENGE = '__Host-challenge';
const cookie = (name,value,seconds) =>
  name+'='+value+'; HttpOnly; Secure; Path=/; SameSite=Strict; Max-Age='+seconds;
function read(req,key) {
  const item = (req.headers.get('Cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(key+'='));
  const value = item?.slice(key.length+1);
  return /^[a-f0-9]{64}$/.test(value) ? value : null;
}
export function json(value,status=200,cookies=[]) {
  const headers = new Headers({'cache-control':'no-store'});
  for(const c of cookies) headers.append('Set-Cookie',c);
  return Response.json(value,{status,headers});
}
export const error = (message,status=400) => json({error:message},status);
export async function owner(req,env) {
  const session = read(req,COOKIE);
  if(!session) return null;
  const id = await hash(session);
  const row=await env.DB.prepare("SELECT id FROM studio_auth WHERE kind='session' AND id=? AND expires>?").bind(id,Date.now()).first();
  return row?.id;
}
export async function allow(db,name,period,limit){
  const now=Date.now();
  const key='limit-'+await hash(name+'-'+Math.floor(now/period));
  const row=await db.prepare("INSERT INTO studio_auth (id, kind, expires, uses) VALUES(?, 'limit', ?, 1) ON CONFLICT(id) DO UPDATE SET uses=uses+1 WHERE uses<? RETURNING uses")
    .bind(key,now+period,limit).first();
  return !!row;
}
export async function login(req,env,action,input){
  const db=env.DB, now=Date.now();
  if(action==='request'){
    if(!env.STUDIO_OWNER || !env.MAIL) return error('Sign-in has not been configured.',503);
    await db.prepare("DELETE FROM studio_auth WHERE expires<=?").bind(now).run();
    if(!await allow(db,req.headers.get('CF-Connecting-IP')||'local',600000,8))
      return error('Too many attempts. Try again in ten minutes.',429);
    const nonce=random();
    const accepted=()=>json({ok:true},200,[cookie(CHALLENGE,nonce,600)]);
    const address=env.STUDIO_OWNER.trim().toLowerCase();
    if(typeof input.email!=='string'||input.email.trim().toLowerCase()!==address) return accepted();
    if(!await allow(db,'owner',60000,1)||!await allow(db,'hour',3600000,8)) return accepted();
    const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0');
    const id=await hash(nonce);
    await db.prepare("INSERT INTO studio_auth(id,kind,secret,expires) VALUES(?,'code',?,?)")
      .bind(id,await hash(nonce+code),now+600000).run();
    try {
      await env.MAIL.send({
        from:{name:'Aditya Studio',email:'contact@adityakr1108.tech'},to:address,
        subject:'Your Studio sign-in code',
        text:'Your sign-in code for studio.adityakr1108.tech is '+code+'. It expires in 10 minutes. Enter it only in the browser that requested it. If you did not request it, ignore this message.',
        html:'<div style="font:16px/1.6 Arial;color:#222;max-width:500px;margin:auto;padding:32px"><strong style="font-size:22px">Studio<span style="color:#fc542d">.</span></strong><h2>Sign in to your workspace</h2><p>Use this code at studio.adityakr1108.tech in the browser that requested it.</p><p style="background:#f5f5f4;padding:20px;font:700 29px monospace;letter-spacing:4px">'+code+'</p><p>Expires in 10 minutes. Never share this code. If you didn’t request it, ignore this email.</p></div>'
      });
    } catch(err){
      await db.prepare('DELETE FROM studio_auth WHERE id=?').bind(id).run();
      console.error('Sign-in delivery unavailable',/^E_[A-Z_]+$/.test(err.code)?err.code:'mail');
      return error('Sign-in email could not be sent. Please try later.',503);
    }
    return accepted();
  }
  if(action==='verify'){
    const nonce=read(req,CHALLENGE);
    const denied=()=>error('The code is invalid or expired. Request another after five attempts.',401);
    if(!nonce||typeof input.code!=='string'||!/^\d{8}$/.test(input.code))return denied();
    const id=await hash(nonce);
    const [attempt,consumed]=await db.batch([
      db.prepare("UPDATE studio_auth SET uses=uses+1 WHERE id=? AND kind='code' AND expires>? AND uses<=5").bind(id,now),
      db.prepare("DELETE FROM studio_auth WHERE id=? AND kind='code' AND expires>? AND uses<=5 AND secret=? RETURNING id")
        .bind(id,now,await hash(nonce+input.code))
    ]);
    if(!attempt.meta.changes||!consumed.results.length)return denied();
    const session=random();
    await db.prepare("INSERT INTO studio_auth(id,kind,expires) VALUES(?,'session',?)")
      .bind(await hash(session),now+43200000).run();
    return json({ok:true},200,[cookie(COOKIE,session,43200),cookie(CHALLENGE,'',0)]);
  }
  if(action==='logout'){
    const id=await owner(req,env);
    if(id) await db.prepare('DELETE FROM studio_auth WHERE id=?').bind(id).run();
    return json({ok:true},200,[cookie(COOKIE,'',0),cookie(CHALLENGE,'',0)]);
  }
  return error('Unknown request',404);
}
