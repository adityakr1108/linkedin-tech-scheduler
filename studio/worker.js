import {complete} from './writer.js';
import {beta,cleanBeta} from './beta.js';
import {adminEmail,deliverOtp} from './public-email.js';
import {deliverAIRequests,retryAIRequests} from './ai-request-notifications.js';
import {readPlan,savePlan} from './schedule-store.js';
import {defaults,publishAt,draftMinutes} from './plan.js';
import {draftMembers} from './member-scheduler.js';
import {refreshOwnerClock} from './owner-clock.js';
export {OwnerPublishingClock} from './owner-clock.js';
import { validVisual } from './visual.js';
import { formatPost, instructions } from './post.js';
import {validType} from './post-types.js';
import {writeStory,readStory} from './story.js';
import { owner, createOwnerSession, logout, allow, random, json, error } from './auth.js';

const ORIGIN='https://studio.adityakr1108.tech';
const security = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow','Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security':'max-age=31536000','Cache-Control':'no-store'
};
// Keep reviews.topic as the scheduler slot key, independent of the editorial format.
const columns="id,day,COALESCE(json_extract(source,'$.postType'),topic) AS topic,test,deadline,body,version,state,visual_mode,json_extract(source,'$.visualPlan') AS visual_plan,visual IS NOT NULL AS has_visual";
const changed=()=>error('The post changed or closed. Refresh and review the latest version.',409);
const valid=text=>typeof text==='string'&&text.trim()&&text.length<=2900&&!/[\x00-\x09\x0b-\x1f\u202a-\u202e]/.test(text);

export function slot(day,now,kind,plan=defaults(true)){
  if(typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day))return null;
  const deadline=publishAt(day,plan);
  if(!Number.isFinite(deadline)||deadline<=now||deadline>now+366*86400000)return null;
  const date=new Date(deadline+19800000);
  const topic=({1:'knowledge',4:'news'})[date.getUTCDay()]||(kind==='news'?'news':'knowledge');
  return topic&&date.toISOString().slice(0,10)===day?{deadline,topic}:null;
}

async function generate(env,data){
  const notes=typeof data.notes==='string'?data.notes.trim():'';
  if(notes.length>2900)return error('Keep your topic under 2900 characters.');
  if(!await allow(env.DB,'generate',3600000,20))return error('AI limit reached for this hour. You can keep writing manually.',429);
  const member=env.STUDIO_MEMBER.trim();
  const previous=data.id?await env.DB.prepare('SELECT source FROM reviews WHERE id=? AND member=?').bind(data.id,member).first():null;
  const original=previous?JSON.parse(previous.source):null;
  const history=await env.DB.prepare('SELECT title FROM used_topics WHERE member=? ORDER BY rowid DESC LIMIT 24').bind(member).all();
  const prior=previous?[]:history.results.map(item=>item.title.slice(0,120));
  const reference=original?.url?original:{evidence:notes};
  const url=original?.url||notes.match(/https:\/\/[^\s<>]+/i)?.[0]?.replace(/[.,;]+$/,'')||'';
  const prompt=instructions(data.style||'auto',data.topic)+
    ' Preserve conditions and uncertainty. Explain each term as you introduce it. Do not output links. The source will be attached separately. Avoid previous topics, including reworded examples. For general topics, use your knowledge to develop a useful angle.';
  const withoutLinks=s=>s.replace(/https?:\/\/\S+/gi,'').trim();
  const story=await writeStory(complete,env,prompt,{notes:withoutLinks(notes),evidence:withoutLinks(reference.evidence),perspective:data.perspective,prior});
  const result=story.body;
  const clean=url?result.replaceAll(url,'').replace(/^\s*Source:\s*$/gim,''):result;
  const body=formatPost(clean);
  if(!valid(body)||body==='SKIP'||/https?:\/\/|www\./i.test(body))
    return error('Add more evidence or a different topic and try again.',422);
  const verdict=await complete(env,'Reply with PASS if the draft addresses the requested post type and topic, explains terms simply, and covers a different concept from previous topics. General knowledge and clearly hypothetical examples are allowed. Reject invented specific events, personal experiences, metrics and guarantees. For news, milestones, announcements and personal stories, require evidence for specific events. Otherwise reply FAIL.',{topic:data.topic||'knowledge',reference,body,prior});
  if(verdict!=='PASS')return error('The topic repeats earlier material or needs stronger evidence. Add a fresh example and source notes.',422);
  const text=body+(url?'\n\nSource: '+url:'');
  if(!valid(text))return error('The draft is too long. Try shorter notes.',422);
  if(!previous){
    const title=body.split('\n')[0].slice(0,170);
    const saved=await env.DB.prepare('INSERT OR IGNORE INTO used_topics(member,day,topic,title,url) VALUES(?,?,?,?,?) RETURNING title')
      .bind(member,new Date(Date.now()+19800000).toISOString().slice(0,10),data.topic==='news'?'news':'knowledge',title,url||'studio:'+title).first();
    if(!saved)return error('This source or opening has already been used. Pick a different one.',409);
  }
  return json({body:text,visual:story.visual});
}

export async function content(env,action,data){
  const db=env.DB, member=env.STUDIO_MEMBER?.trim();
  if(!member)return error('Profile binding unavailable.',503);
  if(action==='run-test-draft'){
    if(!['knowledge','news'].includes(data.topic))return error('Choose an engineering lesson or tech news.');
    const token=env.STUDIO_GITHUB_ACTIONS_TOKEN?.trim();
    if(!token)return error('The owner has not configured GitHub Actions dispatch.',503);
    if(!await allow(db,'owner-test-workflow',60000,1))return error('Wait a minute before running another test.',429);
    try{
      const result=await fetch('https://api.github.com/repos/adityakr1108/linkedin-tech-scheduler/actions/workflows/linkedin.yml/dispatches',{
        method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
        headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json',
          'x-github-api-version':'2022-11-28','user-agent':'Career-Studio'},
        body:JSON.stringify({ref:'main',inputs:{topic:data.topic,mode:'test-email'}})
      });
      if(result.ok)return json({ok:true},202);
      console.warn('studio_test_workflow_rejected',result.status);
      return error('GitHub declined the workflow request. Check the Actions token and workflow settings.',502);
    }catch{
      console.warn('studio_test_workflow_request_failed');
      return error('Studio could not confirm the request. Check GitHub Actions before retrying.',502);
    }
  }
  if(action==='schedule')return savePlan(db,member,data.plan);
  if(action==='list'){
    const {results}=await db.prepare('SELECT '+columns+' FROM reviews WHERE member=? AND (test=0 OR deadline>?) ORDER BY day DESC,deadline DESC').bind(member,Date.now()).all();
    return json({posts:results,now:Date.now(),plan:await readPlan(db,member,true)});
  }
  if(data.topic!==undefined&&!validType(data.topic))return error('Choose a valid post type.');
  if(action==='generate'){
    if(data.perspective!==undefined&&(typeof data.perspective!=='string'||data.perspective.length>240))return error('Use up to 240 characters for your perspective.');
    return generate(env,data);
  }
  if(action==='image'){
    const row=await db.prepare('SELECT visual FROM reviews WHERE id=? AND version=? AND member=?')
      .bind(data.id,data.version,member).first();
    return row?.visual?json(row):changed();
  }
  const mode=data.mode??'auto';
  if(!['auto','none','cover'].includes(mode))return error('Choose a valid visual style.');
  const plan=['create','edit'].includes(action)?await readPlan(db,member,true):null;
  if(action==='create'){
    const s=slot(data.day,Date.now(),data.topic,plan);
    if(!s||!valid(data.body))return error('Choose a future publishing date and enter 1–2900 characters.');
    const source={title:data.body.split('\n')[0],evidence:data.body,url:'',reference:data.body.match(/^Source: (https:\/\/\S+)$/m)?.[1]||'',visualPlan:readStory(data.visualPlan)};
    const row=await db.prepare("INSERT INTO reviews(id,day,topic,member,test,token_hash,deadline,source,body,visual_mode) VALUES(?,?,?,?,0,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING "+columns)
      .bind(crypto.randomUUID(),data.day,s.topic,member,'studio-'+random(),s.deadline,JSON.stringify({...source,reviewMinutes:draftMinutes(plan),postType:data.topic||s.topic}),data.body,mode).first();
    return row?json({row},201):error('There is already a post for that date. Open it to make changes.',409);
  }
  if(!['edit','approve','reject','withdraw'].includes(action)||typeof data.id!=='string'||!Number.isInteger(data.version))return error('Invalid operation.');
  if(action==='edit'&&!valid(data.body))return error('Enter 1–2900 characters without tabs.');
  const from=action==='approve'?"state='pending'":action==='withdraw'?"state='approved'":"state IN ('pending','approved')";
  const to={edit:'pending',approve:'approved',reject:'rejected',withdraw:'pending'}[action];
  const approve=action==='approve',edit=action==='edit';
  if(approve&&(!validVisual(data.visual)||(mode==='none')!==(data.visual==='none')))
    return error('Check the attachment before approval. Refresh to try again.');
  const image=approve&&mode!=='none'?data.visual:null;
  const target=edit&&data.day?slot(data.day,Date.now(),data.topic,plan):null;
  if(edit&&data.day&&!target)return error('Choose an available future publishing date.');
  // Moving a draft rotates its email link and makes the next reminder eligible.
  const postType=edit?data.topic??null:null;
  const row=await db.prepare("UPDATE OR IGNORE reviews SET state=?,body=COALESCE(?,body),version=version+1,"+
    "source=json_patch(source,?),"+
    "visual=?,visual_mode=COALESCE(?,visual_mode),"+
    "token_hash=CASE WHEN test=0 AND day<>? THEN ? ELSE token_hash END,"+
    "day=CASE WHEN test=0 THEN COALESCE(?,day) ELSE day END,"+
    "topic=CASE WHEN test=0 THEN COALESCE(?,topic) ELSE topic END,"+
    "deadline=CASE WHEN test=0 THEN COALESCE(?,deadline) ELSE deadline END "+
    "WHERE member=? AND id=? AND version=? AND deadline>? AND "+from+" RETURNING "+columns)
    .bind(to,edit?data.body:null,JSON.stringify({...(postType?{postType}:{}),...(edit?{visualPlan:readStory(data.visualPlan)}:{}),...(target?{reviewMinutes:draftMinutes(plan)}:{})}),image,approve||edit?mode:null,target?data.day:null,'studio-'+random(),
      target?data.day:null,target?.topic??null,target?.deadline??null,member,data.id,data.version,Date.now()).first();
  if(!row&&target)return error('Date taken or post changed. Refresh and check the calendar.',409);
  return row?json({row}):changed();
}

async function handle(req,env){
  const url=new URL(req.url);
  const local=String(env.STUDIO_LOCAL_DEV)==='true'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if(url.origin!==ORIGIN&&!local)return error('Unknown host',404);
  if(req.method==='GET'||req.method==='HEAD'){
    const path=url.pathname;
    if(path==='/'||path==='/index.html')
      return env.ASSETS.fetch(new Request(new URL('/home',url),{method:req.method}));
    if(['/login/','/signup/','/admin/','/admin/login/'].includes(path))
      return Response.redirect(new URL(path.slice(0,-1),url),302);
    if(path==='/admin'||path==='/admin/login'){
      const signedIn=Boolean(await owner(req,env));
      if(signedIn&&path==='/admin/login'&&url.searchParams.get('next')==='ai-requests')
        return Response.redirect(new URL('/beta/ai-requests',url),302);
      const destination=signedIn?'/admin':'/admin/login';
      if(path!==destination)return Response.redirect(new URL(destination,url),302);
      return env.ASSETS.fetch(new Request(new URL('/',url),{method:req.method}));
    }
  }
  if(['/login','/signup','/beta'].includes(url.pathname)||url.pathname.startsWith('/beta/')){
    const result=await beta(req,env,url);
    if(result.ok&&['/beta/schedule-post','/beta/unschedule','/beta/save','/beta/remove','/beta/career-facts'].includes(url.pathname)){
      try{await refreshOwnerClock(env)}catch{console.error('studio_member_clock_refresh_failed')}
    }
    return result;
  }
  if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
  const action=url.pathname.slice(5);
  if(req.method==='GET'&&action==='list'){
    if(!await owner(req,env))return error('Sign in to continue.',401);
    return content(env,action,{});
  }
  if(req.method!=='POST'||req.headers.get('origin')!==url.origin||
    req.headers.get('content-type')?.split(';')[0]!=='application/json')return error('Forbidden',403);
  if(Number(req.headers.get('Content-Length'))>(action==='approve'?750000:24000))return error('Request too large.',413);
  const data=await req.json().catch(()=>null);
  if(!data||typeof data!=='object'||Array.isArray(data))return error('Invalid request.');
  if(action==='logout')return logout(req,env);
  if(['request','verify'].includes(action))return adminEmail(req,env,action,data,()=>createOwnerSession(env));
  if(!await owner(req,env))return error('Session expired. Sign in again.',401);
  const result=await content(env,action,data);
  if(result.ok&&['schedule','create','edit','approve','reject','withdraw'].includes(action)){
    try{await refreshOwnerClock(env)}catch{console.error('studio_owner_clock_refresh_failed')}
  }
  return result;
}
export default {
  async queue(batch,env){
    const isAI=message=>(Number.isSafeInteger(message.body?.aiRequest)&&message.body.aiRequest>0)||
      (typeof message.body?.aiExtraRequest==='string'&&/^[a-f0-9-]{36}$/.test(message.body.aiExtraRequest));
    await Promise.all([
      deliverOtp({messages:batch.messages.filter(message=>!isAI(message))},env),
      deliverAIRequests(batch.messages.filter(isAI),env)
    ]);
  },
  async scheduled(event,env){
    if(event.cron==='30 * * * *'){
      try{await retryAIRequests(env)}catch{console.warn('studio_ai_notification_requeue_failed')}
      await env.DB.prepare('DELETE FROM studio_auth WHERE expires<=?').bind(Date.now()).run();
      await cleanBeta(env.DB);
      await draftMembers(env,event.scheduledTime);
      await refreshOwnerClock(env);
    }
  },
  async fetch(req,env){
    let result;
    try {result=await handle(req,env)}
    catch {result=error('Unable to complete this request. Refresh to check the latest status.',503)}
    const response=new Response(result.body,result);
    for(const [key,value] of Object.entries(security))response.headers.set(key,value);
    if(new URL(req.url).pathname==='/ocr/worker.min.js')
      response.headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
    return response;
  }
};
