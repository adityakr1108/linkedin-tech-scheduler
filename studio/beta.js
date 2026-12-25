import {owner,allow,random,error,json} from './auth.js';
import {publish} from './beta-publish.js';
import {validVisual} from './visual.js';
import {complete} from './writer.js';
import {instructions,formatPost,styles} from './post.js';
import {validType} from './post-types.js';
import {memberEmail} from './member-email.js';
import {fetchNews,chooseNews} from './news.js';
import {writeStory,readStory} from './story.js';

const root='https://studio.adityakr1108.tech/beta', callback=root+'/callback';
const loginCookie='__Host-beta-login', sessionCookie='__Host-beta-session';
const utf=new TextEncoder(), hour=3600000;
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hash=async value=>b64(await crypto.subtle.digest('SHA-256',utf.encode(value)));
const cookie=(key,val,seconds)=>key+'='+val+'; Secure; HttpOnly; Path=/; SameSite='+
  (key===loginCookie?'Lax':'Strict')+'; Max-Age='+seconds;
function read(req,key){
  const value=(req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(key+'='))?.slice(key.length+1);
  return /^[a-f0-9]{64}$/.test(value)?value:null;
}
const ready=env=>Boolean(env.LINKEDIN_CLIENT_ID?.trim()&&env.LINKEDIN_CLIENT_SECRET?.trim()&&
  /^[A-Za-z0-9+/]{43}=$/.test(env.BETA_SESSION_KEY?.trim()||''));
const key=env=>crypto.subtle.importKey('raw',bytes(env.BETA_SESSION_KEY),'AES-GCM',false,['encrypt','decrypt']);
const context=(id,member,expires,iv)=>({name:'AES-GCM',iv,additionalData:utf.encode(JSON.stringify([id,member,expires]))});
async function seal(env,id,member,expires,data){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  return b64(iv)+'.'+b64(await crypto.subtle.encrypt(context(id,member,expires,iv),await key(env),utf.encode(JSON.stringify(data))));
}
async function session(req,env){
  const raw=read(req,sessionCookie);
  if(!raw)return null;
  const id=await hash(raw);
  const s=await env.DB.prepare('SELECT member,expires,sealed FROM beta_sessions JOIN beta_members USING(member) WHERE id=? AND expires>? AND revoked_at IS NULL').bind(id,Date.now()).first();
  if(!s)return null;
  const [iv,cipher]=s.sealed.split('.');
  const json=await crypto.subtle.decrypt(context(id,s.member,s.expires,bytes(iv)),await key(env),bytes(cipher));
  const payload=JSON.parse(new TextDecoder().decode(json));
  if(payload.tokenExpires&&payload.tokenExpires<=Date.now())payload.token=null;
  return {...payload,id,member:s.member,expires:s.expires,tag:await hash('tab:'+raw)};
}
async function rememberConnection(env,s){
  if(!s.token||s.expires<=Date.now())return;
  const sealed=await seal(env,'connection-v1',s.member,s.expires,{token:s.token,name:s.name});
  await env.DB.prepare('INSERT INTO beta_connections(member,sealed,expires) SELECT member,?,? FROM beta_members WHERE member=? AND revoked_at IS NULL ON CONFLICT(member) DO NOTHING')
    .bind(sealed,s.expires,s.member).run();
}
export async function savedMemberConnection(env,member){
  const row=await env.DB.prepare('SELECT c.sealed,c.expires FROM beta_connections c JOIN beta_members m USING(member) WHERE c.member=? AND c.expires>? AND m.revoked_at IS NULL')
    .bind(member,Date.now()).first();
  if(!row)return null;
  const [iv,cipher]=row.sealed.split('.');
  const plain=await crypto.subtle.decrypt(context('connection-v1',member,row.expires,bytes(iv)),await key(env),bytes(cipher));
  return JSON.parse(new TextDecoder().decode(plain)).token||null;
}
async function emailSession(env,member){
  const db=env.DB,now=Date.now();
  const row=await db.prepare('SELECT c.sealed,c.expires,d.display_name,m.consent FROM beta_members m LEFT JOIN beta_connections c USING(member) LEFT JOIN beta_directory d USING(member) WHERE m.member=? AND m.revoked_at IS NULL')
    .bind(member).first();
  if(!row)return null;
  async function unseal(id,expires,value){
    const [iv,cipher]=value.split('.');
    const plain=await crypto.subtle.decrypt(context(id,member,expires,bytes(iv)),await key(env),bytes(cipher));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  let name='LinkedIn member',token=null;
  if(row.sealed){
    const saved=await unseal('connection-v1',row.expires,row.sealed);
    name=saved.name||name;
    if(row.expires>now)token=saved.token;
  }else if(row.display_name){
    try{name=await unseal('directory-v1',row.consent,row.display_name)}catch{}
  }
  const raw=random(),id=await hash(raw),expires=now+12*hour;
  const sealed=await seal(env,id,member,expires,{name,token,tokenExpires:row.expires||0});
  const inserted=await db.prepare('INSERT INTO beta_sessions(id,member,sealed,expires) SELECT ?,member,?,? FROM beta_members WHERE member=? AND revoked_at IS NULL RETURNING id')
    .bind(id,sealed,expires,member).first();
  return inserted?cookie(sessionCookie,raw,12*3600):null;
}
export async function cleanBeta(db){
  await db.batch(['beta_invites','beta_oauth','beta_sessions','beta_email_codes','beta_connections'].map(table=>
    db.prepare('DELETE FROM '+table+' WHERE expires<=?').bind(Date.now())));
}
function redirect(status,session='',seconds=0){
  const headers=new Headers({Location:root+(status?'?notice='+status:''),'Cache-Control':'no-store'});
  headers.append('Set-Cookie',cookie(loginCookie,'',0));
  headers.append('Set-Cookie',cookie(sessionCookie,session,seconds));
  return new Response(null,{status:303,headers});
}
async function start(req,env,data){
  if(!ready(env))return error('LinkedIn sign-in is awaiting configuration.',503);
  if(data.consent!==true||data.notice!=='directory-v1')return error('Refresh the page and review the current terms before connecting.');
  if(!await allow(env.DB,'beta-login:'+(req.headers.get('CF-Connecting-IP')||'local'),600000,15))
    return error('Please try again in ten minutes.',429);
  const state=random(), browser=random(), invite=data.invite?await hash(String(data.invite)):null;
  await env.DB.prepare('INSERT INTO beta_oauth(id,invite,expires) VALUES(?,?,?)')
    .bind(await hash('directory-v1:'+state+browser),invite,Date.now()+600000).run();
  const query=new URLSearchParams({response_type:'code',client_id:env.LINKEDIN_CLIENT_ID.trim(),
    redirect_uri:callback,state,scope:'openid profile w_member_social'});
  return json({url:'https://www.linkedin.com/oauth/v2/authorization?'+query},200,[cookie(loginCookie,browser,600)]);
}
async function finish(req,env,params,trace){
  trace.stage='state';
  const browser=read(req,loginCookie), state=params.get('state'), code=params.get('code');
  if(!browser||!/^[a-f0-9]{64}$/.test(state||'')||!ready(env))return redirect('expired');
  const db=env.DB;
  const flow=await db.prepare('DELETE FROM beta_oauth WHERE id=? AND expires>? RETURNING invite')
    .bind(await hash('directory-v1:'+state+browser),Date.now()).first();
  if(!flow||!code||params.has('error'))return redirect('expired');
  trace.stage='token';
  const token=await fetch('https://www.linkedin.com/oauth/v2/accessToken',{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(12000),
    body:new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:callback,
      client_id:env.LINKEDIN_CLIENT_ID.trim(),client_secret:env.LINKEDIN_CLIENT_SECRET.trim()})});
  if(!token.ok){
    console.warn('beta_oauth_token_rejected',token.status);
    return redirect('token');
  }
  trace.stage='grant';
  const grant=await token.json();
  if(!grant.access_token||!Number.isInteger(grant.expires_in)||grant.expires_in<90||
    (grant.scope&&!grant.scope.split(/[ ,]+/).includes('w_member_social'))){
    console.warn('beta_oauth_grant_invalid');
    return redirect('permissions');
  }
  // Use only the identity returned for this access token. Never trust a browser-supplied member ID.
  trace.stage='identity';
  const info=await fetch('https://api.linkedin.com/v2/userinfo',{redirect:'manual',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Bearer '+grant.access_token}});
  if(!info.ok){
    console.warn('beta_oauth_identity_rejected',info.status);
    return redirect('identity');
  }
  const {sub:member,name}=await info.json();
  if(typeof member!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(member))return redirect('identity');
  trace.stage='encryption';
  const now=Date.now(),seconds=Math.min(12*3600,grant.expires_in-60),expires=now+seconds*1000;
  const raw=random(),id=await hash(raw);
  const display=String(name||'LinkedIn member').slice(0,90);
  const sealed=await seal(env,id,member,expires,{token:grant.access_token,name:display});
  const directoryName=await seal(env,'directory-v1',member,now,display);
  const connectionExpires=now+(grant.expires_in-60)*1000;
  const connection=await seal(env,'connection-v1',member,connectionExpires,{token:grant.access_token,name:display});
  // D1 batches are transactional. A new account can only be created from an unspent invitation.
  const old=read(req,sessionCookie);
  trace.stage='storage';
  const [, , , ,saved]=await db.batch([
    db.prepare('DELETE FROM beta_sessions WHERE id=?').bind(old?await hash(old):''),
    db.prepare('INSERT OR IGNORE INTO beta_members(member,joined,consent,admission) SELECT ?,?,?,id FROM beta_invites WHERE id=? AND expires>?')
      .bind(member,now,now,flow.invite,now),
    db.prepare('DELETE FROM beta_invites WHERE id=? AND EXISTS(SELECT 1 FROM beta_members WHERE admission=beta_invites.id)').bind(flow.invite),
    db.prepare('UPDATE beta_members SET consent=? WHERE member=? AND revoked_at IS NULL').bind(now,member),
    db.prepare('INSERT INTO beta_sessions(id,member,sealed,expires) SELECT ?,member,?,? FROM beta_members WHERE member=? AND revoked_at IS NULL RETURNING id')
      .bind(id,sealed,expires,member),
    db.prepare('INSERT INTO beta_directory(member,display_name,last_seen) SELECT member,?,? FROM beta_members WHERE member=? AND revoked_at IS NULL ON CONFLICT(member) DO UPDATE SET display_name=excluded.display_name,last_seen=excluded.last_seen')
      .bind(directoryName,now,member),
    db.prepare('INSERT INTO beta_connections(member,sealed,expires) SELECT member,?,? FROM beta_members WHERE member=? AND revoked_at IS NULL ON CONFLICT(member) DO UPDATE SET sealed=excluded.sealed,expires=excluded.expires')
      .bind(connection,connectionExpires,member)
  ]);
  if(saved.results.length)return redirect('',raw,seconds);
  const blocked=await db.prepare('SELECT 1 FROM beta_members WHERE member=? AND revoked_at IS NOT NULL').bind(member).first();
  console.warn(blocked?'beta_oauth_revoked':'beta_oauth_invitation_missing_or_expired');
  return redirect(blocked?'revoked':'invite');
}
const fields='id,day,body,mode,topic,visual_plan,version,status,modified';
const changed=()=>error('This draft changed or is no longer available. Reload your calendar.',409);
function valid(day){
  const time=Date.parse(day+'T00:00:00Z');
  return /^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===day;
}
import {readPlan,savePlan} from './schedule-store.js';
async function memberAction(env,s,action,data){
  const db=env.DB;
  if(action==='calendar'){
    if(!/^\d{4}-\d\d$/.test(data.month)||!valid(data.month+'-01'))return error('Choose a valid month.');
    const publicationFields=', (SELECT publish_at FROM beta_publications WHERE post=beta_posts.id AND version=beta_posts.version) AS scheduled_at, (SELECT failure FROM beta_publications WHERE post=beta_posts.id AND version=beta_posts.version) AS schedule_error';
    const {results}=await db.prepare('SELECT '+fields+publicationFields+' FROM beta_posts WHERE member=? AND day BETWEEN ? AND ? ORDER BY day')
      .bind(s.member,data.month+'-01',data.month+'-31').all();
    const recent=await db.prepare('SELECT topic FROM beta_posts WHERE member=? ORDER BY modified DESC,rowid DESC LIMIT 1').bind(s.member).first();
    const emailReady=!!await db.prepare('SELECT 1 FROM beta_emails WHERE member=?').bind(s.member).first();
    return json({name:s.name,tag:s.tag,posts:results,plan:await readPlan(db,s.member,false),defaultType:recent?.topic||'custom',emailReady,connected:!!s.token});
  }
  if(data.tag!==s.tag)return error('Your account changed. Refresh before continuing.',403);
  if(action==='posts'){
    const filters={
      queue:"status='draft' AND NOT EXISTS(SELECT 1 FROM beta_publications WHERE post=beta_posts.id AND failure IS NULL)",
      scheduled:"status='draft' AND day>=? AND EXISTS(SELECT 1 FROM beta_publications WHERE post=beta_posts.id AND failure IS NULL)",
      published:"status='published'",
      all:'1=1'
    };
    const filter=Object.hasOwn(filters,data.view)?filters[data.view]:null;
    if(!filter||!Number.isSafeInteger(data.page)||data.page<0||data.page>10000)return error('Choose a valid view.');
    // India calendar dates match the member scheduler.
    const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
    const args=[s.member,...(data.view==='scheduled'?[today]:[]),51,data.page*50];
    const {results}=await db.prepare('SELECT '+fields+', (SELECT publish_at FROM beta_publications WHERE post=beta_posts.id AND version=beta_posts.version) AS scheduled_at, (SELECT failure FROM beta_publications WHERE post=beta_posts.id AND version=beta_posts.version) AS schedule_error FROM beta_posts WHERE member=? AND '+filter+' ORDER BY day DESC LIMIT ? OFFSET ?')
      .bind(...args).all();
    return json({posts:results.slice(0,50),more:results.length>50});
  }
  if(action==='schedule')return savePlan(db,s.member,data.plan,s);
  if(action==='logout'||action==='disconnect'){
    if(action==='disconnect'){
      if(data.confirm!==true)return error('Confirm deletion.');
      await db.prepare('DELETE FROM beta_members WHERE member=? AND EXISTS(SELECT 1 FROM beta_sessions WHERE id=? AND member=beta_members.member)').bind(s.member,s.id).run();
    }else await db.prepare('DELETE FROM beta_sessions WHERE id=?').bind(s.id).run();
    return json({ok:true},200,[cookie(sessionCookie,'',0)]);
  }
  if(data.topic!==undefined&&!validType(data.topic))return error('Choose a valid post type.');
  if(action==='write'){
    if(data.style!==undefined&&!styles.some(([key])=>key===data.style))return error('Choose a valid writing style.');
    if(data.perspective!==undefined&&(typeof data.perspective!=='string'||data.perspective.length>240))return error('Use up to 240 characters for your perspective.');
    const research=data.topic==='news'&&data.research===true;
    if(typeof data.notes!=='string'||data.notes.length>2900)
      return error('Keep your topic under 2900 characters.');
    if(!await allow(db,'beta-write:'+s.member,hour,8)||!await allow(db,'beta-ai',hour,60))
      return error('Writing limit reached. You can still write manually.',429);
    let notes=data.notes, url=notes.match(/https:\/\/[^\s<>]+/i)?.[0]?.replace(/[.,;]+$/,'');
    if(research){
      const history=await db.prepare('SELECT body FROM beta_posts WHERE member=? ORDER BY modified DESC LIMIT 60').bind(s.member).all();
      const used=new Set(history.results.map(row=>row.body.match(/^Source: (https:\/\/\S+)$/m)?.[1]));
      const source=chooseNews(await fetchNews(),notes,used);
      if(!source)return error('No fresh matching announcement was found in the GitHub or Cloudflare feeds. Try a broader topic or provide source notes.',422);
      notes=source.notes;url=source.url;
    }
    const {body:text,visual}=await writeStory(complete,env,instructions(data.style||'auto',data.topic),{notes,perspective:data.perspective});
    if(text==='SKIP'||/https?:\/\/|www\./i.test(text))return error('Could not draft this post. Try a specific topic or choose another post type.',422);
    const body=formatPost(text)+(url?'\n\nSource: '+url:'');
    if(body.length>2900)return error('Shorten the notes and try again.');
    return json({body,visual});
  }
  if(action==='save'){
    if(typeof data.body!=='string'||!data.body.trim()||data.body.length>2900||
       typeof data.day!=='string'||!valid(data.day)||!['auto','none','cover'].includes(data.mode))return error('Check the date, text and image choice.');
    const visual=readStory(data.visualPlan);
    const args=[data.day,data.body.trim(),data.mode,data.topic??null,Date.now(),visual?JSON.stringify(visual):null];
    const row=data.id?
      await db.prepare("UPDATE OR IGNORE beta_posts SET day=?,body=?,mode=?,topic=COALESCE(?,topic),modified=?,visual_plan=?,version=version+1 WHERE id=? AND member=(SELECT member FROM beta_sessions WHERE id=?) AND version=? AND status='draft' RETURNING "+fields)
        .bind(...args,data.id,s.id,data.version).first():
      await db.prepare("INSERT OR IGNORE INTO beta_posts(day,body,mode,topic,modified,visual_plan,id,member) SELECT ?,?,?,COALESCE(?,'knowledge'),?,?,?,member FROM beta_sessions WHERE id=? RETURNING "+fields)
        .bind(...args,crypto.randomUUID(),s.id).first();
    return row?json({row}):error('Date already taken or draft changed. Reload your calendar.',409);
  }
  if(typeof data.id!=='string'||!Number.isInteger(data.version))return error('Choose a saved draft.');
  if(action==='unschedule'){
    const row=await db.prepare('DELETE FROM beta_publications WHERE post=? AND member=? AND version=? RETURNING post')
      .bind(data.id,s.member,data.version).first();
    return row?json({ok:true}):changed();
  }
  if(action==='schedule-post'){
    if(data.confirm!==true||!validVisual(data.visual)||!Number.isSafeInteger(data.at)||
       data.at<=Date.now()||data.at>Date.now()+366*86400000)return error('Choose a future time and confirm the preview.');
    if(!await savedMemberConnection(env,s.member))return error('Reconnect LinkedIn in Account before scheduling.',403);
    const row=await db.prepare("INSERT INTO beta_publications(post,member,version,publish_at,visual) SELECT id,member,version,?,? FROM beta_posts WHERE id=? AND member=? AND version=? AND status='draft' AND (mode='none')=? AND day=? ON CONFLICT(post) DO UPDATE SET version=excluded.version,publish_at=excluded.publish_at,visual=excluded.visual RETURNING post")
      .bind(data.at,data.visual,data.id,s.member,data.version,Number(data.visual==='none'),new Date(data.at+19800000).toISOString().slice(0,10)).first();
    return row?json({ok:true}):changed();
  }
  if(action==='remove'){
    const row=await db.prepare("DELETE FROM beta_posts WHERE id=? AND member=(SELECT member FROM beta_sessions WHERE id=?) AND version=? AND status='draft' RETURNING id")
      .bind(data.id,s.id,data.version).first();
    return row?json({ok:true}):changed();
  }
  if(action==='publish')return s.token?publish(env,s,data):error('Reconnect LinkedIn in Account before publishing.',403);
  return error('Unknown action.',404);
}

// Row numbers can be reused. Bind each management action to this admission and access state.
const accessRef=row=>hash(JSON.stringify(['access',row.admission,row.revoked_at]));
async function manageAccess(db,data){
  const {number,ref,operation}=data;
  if(!Number.isSafeInteger(number)||number<1||typeof ref!=='string'||data.confirm!==true||
    !['revoke','restore','remove'].includes(operation))return error('Confirm a valid member action.');
  if(operation==='remove'&&data.confirmation!=='REMOVE')return error('Type REMOVE to confirm removal.');
  const stale=()=>error('Membership changed. Refresh the directory before trying again.',409);
  const row=await db.prepare('SELECT admission,revoked_at FROM beta_members WHERE rowid=?').bind(number).first();
  if(!row||ref!==await accessRef(row))return stale();
  const match=' WHERE rowid=? AND admission=? AND revoked_at IS ? RETURNING rowid';
  const target=[number,row.admission,row.revoked_at];
  if(operation==='remove'){
    // Foreign keys delete the directory entry, drafts, post records and all sessions together.
    const removed=await db.prepare('DELETE FROM beta_members'+match).bind(...target).first();
    return removed?json({ok:true}):stale();
  }
  const revoke=operation==='revoke';
  if(revoke!==(row.revoked_at===null))return stale();
  const changes=[db.prepare('UPDATE beta_members SET revoked_at=?'+match).bind(revoke?Date.now():null,...target)];
  if(revoke){
    changes.push(db.prepare('DELETE FROM beta_sessions WHERE member IN (SELECT member FROM beta_members WHERE admission=? AND revoked_at IS NOT NULL)').bind(row.admission));
    changes.push(db.prepare('DELETE FROM beta_connections WHERE member IN (SELECT member FROM beta_members WHERE admission=? AND revoked_at IS NOT NULL)').bind(row.admission));
  }
  const [updated]=await db.batch(changes);
  return updated.results.length?json({ok:true}):stale();
}

async function directory(env,page=0){
  if(!Number.isSafeInteger(page)||page<0||page>100000)return error('Invalid page.');
  const db=env.DB,now=Date.now(),size=50;
  const [totals,list]=await db.batch([
    db.prepare(`SELECT COUNT(*) AS total,
      COUNT(revoked_at) AS revoked,
      (SELECT COUNT(*) FROM beta_invites WHERE expires>?) AS invitations,
      (SELECT COUNT(DISTINCT member) FROM beta_sessions WHERE expires>?) AS signedIn
      FROM beta_members`).bind(now,now),
    db.prepare(`SELECT m.rowid AS number,m.member,m.joined,m.consent AS lastLogin,m.admission,m.revoked_at,
      d.display_name,d.last_seen AS lastSeen,
      EXISTS(SELECT 1 FROM beta_sessions s WHERE s.member=m.member AND s.expires>?) AS signedIn,
      (SELECT COUNT(*) FROM beta_posts p WHERE p.member=m.member AND p.status='published') AS published
      FROM beta_members m LEFT JOIN beta_directory d ON d.member=m.member
      ORDER BY m.joined DESC,m.rowid DESC LIMIT ? OFFSET ?`).bind(now,size,page*size)
  ]);
  const members=await Promise.all(list.results.map(async row=>{
    let name='Name unavailable';
    if(row.display_name){
      try{
        const [iv,cipher]=row.display_name.split('.');
        const decoded=await crypto.subtle.decrypt(context('directory-v1',row.member,row.lastLogin,bytes(iv)),await key(env),bytes(cipher));
        name=JSON.parse(new TextDecoder().decode(decoded));
      }catch{/* A subsequent login refreshes the name after key rotation. */}
    }
    return {name,number:row.number,joined:row.joined,lastLogin:row.lastLogin,lastSeen:row.lastSeen,
      signedIn:Boolean(row.signedIn),published:row.published,revokedAt:row.revoked_at,ref:await accessRef(row)};
  }));
  return json({...totals.results[0],members,page,size});
}

export async function beta(req,env,url){
  const path=url.pathname;
  if(req.method==='GET'&&path==='/beta/callback'){
    const trace={stage:'callback'};
    try{return await finish(req,env,url.searchParams,trace)}catch{
      console.warn('beta_oauth_callback_exception',trace.stage);
      return redirect('failed');
    }
  }
  const adminPage=path==='/beta/invites'||path==='/beta/members';
  if(req.method==='GET'&&(adminPage||path==='/beta/tools.js')){
    if(!await owner(req,env)){
      return adminPage?Response.redirect(root,303):error('Not found.',404);
    }
    if(!adminPage)return env.ASSETS.fetch(req);
  }
  if(req.method==='GET'&&(adminPage||['/beta','/beta/','/beta/privacy'].includes(path))){
    const entry=adminPage?'/beta/tools.js':'/beta.js';
    return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Studio · Private beta</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/beta.css"><link rel="stylesheet" href="/schedule.css"><script type="module" src="'+entry+'"></script></head><body><main id="app">Opening Studio…</main><dialog id="panel"></dialog><div id="notice" role="status" hidden></div></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8'}});
  }
  if(req.method!=='POST'||req.headers.get('Origin')!==url.origin||req.headers.get('Content-Type')?.split(';')[0]!=='application/json')return error('Forbidden',403);
  const action=path.slice(6),size=['publish','schedule-post'].includes(action)?750000:24000;
  if(Number(req.headers.get('Content-Length'))>size)return error('Request too large.',413);
  const data=await req.json().catch(()=>null);
  if(!data||typeof data!=='object'||Array.isArray(data))return error('Invalid request.');
  if(action==='invite'||action==='members'||action==='access'){
    if(!await owner(req,env))return error('Sign in to the owner workspace first.',401);
    if(action==='access')return manageAccess(env.DB,data);
    if(action==='members')return directory(env,data.page);
    if(!ready(env))return error('Set up LinkedIn credentials before inviting members.',503);
    if(!await allow(env.DB,'beta-invite',hour,20))return error('Invitation limit reached.',429);
    const code=random();
    await env.DB.prepare('INSERT INTO beta_invites(id,expires) VALUES(?,?)').bind(await hash(code),Date.now()+24*hour).run();
    return json({url:root+'#invite='+code});
  }
  if(action==='start')return start(req,env,data);
  if(['email-request','email-verify'].includes(action))
    return memberEmail(req,env,action,data,null,{hash,createSession:member=>emailSession(env,member)});
  const s=await session(req,env);
  if(!s)return error('Sign in to continue.',401);
  if(['email-bind-request','email-bind-verify'].includes(action))
    return memberEmail(req,env,action,data,s,{hash,rememberConnection:member=>rememberConnection(env,member)});
  const result=await memberAction(env,s,action,data);
  if(result.ok&&action!=='disconnect'){
    const now=Date.now();
    try{
      await env.DB.prepare('UPDATE beta_directory SET last_seen=? WHERE member=? AND last_seen<?')
        .bind(now,s.member,now-60000).run();
    }catch{/* An activity timestamp must never change the result of a publishing request. */}
  }
  return result;
}
