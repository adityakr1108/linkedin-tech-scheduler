const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
export const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async text => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text))));
const COOKIE = '__Host-studio';
const CHALLENGE = '__Host-admin-code';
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
export async function createOwnerSession(env){
  const session=random();
  await env.DB.prepare("INSERT INTO studio_auth(id,kind,expires) VALUES(?,'session',?)")
    .bind(await hash(session),Date.now()+43200000).run();
  return cookie(COOKIE,session,43200);
}

export async function logout(req,env){
  const id=await owner(req,env);
  if(id)await env.DB.prepare('DELETE FROM studio_auth WHERE id=?').bind(id).run();
  return json({ok:true},200,[cookie(COOKIE,'',0),cookie(CHALLENGE,'',0)]);
}
