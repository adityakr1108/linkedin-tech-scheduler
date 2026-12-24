import lessons from './lessons.json' with {type:'json'};
import {complete} from './writer.js';
import {instructions,formatPost} from './post.js';
import {allow} from './auth.js';
const hour=3600000;

async function news(now){
  // Only fixed first-party feeds. Never follow a URL from a member's notes.
  const items=[];
  for(const feed of ['https://github.blog/changelog/feed/','https://blog.cloudflare.com/rss/']){
    try{
      const res=await fetch(feed,{redirect:'error',signal:AbortSignal.timeout(9000)});
      if(!res.ok)continue;
      const xml=(await res.text()).slice(0,1500000);
      for(const [,entry] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)){
        const field=tag=>(entry.match(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','i'))?.[1]||'')
          .replace(/<!\[CDATA\[|\]\]>/g,'').replace(/<[^>]*>/g,' ').replaceAll('&amp;','&').replace(/\s+/g,' ').trim();
        const url=field('link'),date=Date.parse(field('pubDate')),text=field('description');
        if(!(date<=now&&date>=now-7*24*hour)||text.length<100||!url.startsWith(new URL(feed).origin+'/')||/[\s<>\\]/.test(url))continue;
        items.push({url,date,notes:field('title')+'\n'+text.slice(0,1400)});
      }
    }catch{/* Another feed may have a current item. */}
  }
  return items.sort((a,b)=>b.date-a.date);
}

async function generate(env,row,day,rule,getNews){
  const db=env.DB,{member,revision}=row,plan=JSON.parse(row.plan);
  const history=await db.prepare('SELECT body FROM beta_posts WHERE member=? ORDER BY modified DESC LIMIT 60').bind(member).all();
  const prior=history.results.map(r=>r.body.split('\n')[0].slice(0,95));
  const used=new Set(history.results.map(r=>r.body.match(/^Source: (https:\/\/\S+)$/m)?.[1]));
  let source;
  if(rule.context==='notes'){
    source={notes:plan.notes,url:plan.notes.match(/https:\/\/[^\s<>]+/)?.[0]||''};
  }else{
    const options=rule.context==='news'?await getNews():lessons.map(([title,url,text])=>({url,notes:title+'\n'+text}));
    source=options.find(item=>!used.has(item.url));
    if(!source&&rule.context==='library')source=(await getNews()).find(item=>!used.has(item.url));
  }
  if(!source)return 'No fresh source';
  if(!await allow(db,'beta-ai',hour,60))return 'AI limit reached';
  // Recheck access and revision after fetching context and again on insert.
  const active=" FROM beta_schedules s JOIN beta_members m USING(member) WHERE s.member=? AND revision=? AND revoked_at IS NULL AND json_extract(plan,'$.paused')=0";
  if(!await db.prepare('SELECT 1'+active+' AND NOT EXISTS(SELECT 1 FROM beta_posts WHERE member=? AND day=?)')
    .bind(member,revision,member,day).first())return 'Skipped';
  const result=await complete(env.AI,instructions(plan.style,rule.topic)+' Choose a distinct new angle from the supplied facts. Avoid repeating prior topics. Return SKIP if unsupported.',
    {notes:source.notes,perspective:plan.perspective,prior:prior.slice(0,15)});
  const body=formatPost(result)+(source.url?'\n\nSource: '+source.url:'');
  if(!result||result==='SKIP'||/https?:\/\/|www\./i.test(result)||body.length>2900||prior.includes(body.split('\n')[0].slice(0,95)))return 'No suitable draft';
  const saved=await db.prepare('INSERT OR IGNORE INTO beta_posts(id,member,day,body,topic,mode,modified) SELECT ?,s.member,?,?,?,?,?'+active+' RETURNING id')
    .bind(crypto.randomUUID(),day,body,rule.topic,plan.mode,Date.now(),member,revision).first();
  return saved?'Draft ready':'Skipped';
}

export async function draftMembers(env,time){
  const now=Date.now();
  if(!Number.isFinite(time)||now-time>hour||time>now+60000)return;
  const local=new Date(time+19800000),day=local.toISOString().slice(0,10),weekday=local.getUTCDay();
  const db=env.DB;
  const {results}=await db.prepare(
    "SELECT member,revision,plan FROM beta_schedules JOIN beta_members USING(member) WHERE revoked_at IS NULL AND json_extract(plan,'$.paused')=0 "+
    "AND json_extract(plan,'$.hour')=? AND json_extract(plan,?) IS NOT NULL AND (last_day IS NULL OR last_day<?) "+
    "AND NOT EXISTS(SELECT 1 FROM beta_posts p WHERE p.member=beta_schedules.member AND p.day=?)")
    .bind(local.getUTCHours(),'$.days['+weekday+']',day,day).all();
  let feed;
  const getNews=()=>feed??=news(now);
  for(const row of results){
    const {member,revision}=row;
    const reserved=await db.prepare("UPDATE beta_schedules SET last_day=?,outcome='Preparing' WHERE member=? AND revision=? AND (last_day IS NULL OR last_day<?) RETURNING member")
      .bind(day,member,revision,day).first();
    if(!reserved)continue;
    let outcome='Generation failed';
    try{outcome=await generate(env,row,day,JSON.parse(row.plan).days[weekday],getNews)}
    catch{/* Keep drafts and notes out of logs. A failure never retries automatically. */}
    await db.prepare('UPDATE beta_schedules SET outcome=? WHERE member=? AND last_day=?').bind(outcome,member,day).run();
  }
}
