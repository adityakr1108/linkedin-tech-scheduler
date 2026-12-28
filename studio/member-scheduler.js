import lessons from './lessons.json' with {type:'json'};
import {complete} from './writer.js';
import {writeStory} from './story.js';
import {instructions,formatPost} from './post.js';
import {allow} from './auth.js';
import {aiStatus,budgetedWriter} from './ai-access.js';
const hour=3600000;
const dayMs=24*hour;

import {fetchNews as news} from './news.js';
async function generate(env,row,day,rule,getNews){
  const db=env.DB,{member,revision}=row,plan=JSON.parse(row.plan);
  const access=await aiStatus(env,member);
  if(access.status!=='approved'||(access.allowance!==null&&access.used>=access.allowance))return 'AI access or allowance required';
  const history=await db.prepare('SELECT body FROM beta_posts WHERE member=? ORDER BY modified DESC LIMIT 60').bind(member).all();
  const prior=history.results.map(r=>r.body.split('\n')[0].slice(0,95));
  const used=new Set(history.results.map(r=>r.body.match(/^Source: (https:\/\/\S+)$/m)?.[1]));
  let source;
  if(rule.context==='career'){
    const fact=await db.prepare(`SELECT id,body FROM beta_career_facts f WHERE member=? AND (?<>'announcement' OR milestone=1)
      AND NOT EXISTS(SELECT 1 FROM beta_used_facts WHERE fact=f.id) ORDER BY created,id LIMIT 1`).bind(member,rule.topic).first();
    if(fact)source={notes:fact.body,url:'',fact:fact.id};
  }else if(rule.context==='notes'){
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
  const story=await writeStory(budgetedWriter(complete,env,member),env,instructions(plan.style,rule.topic)+' Choose a distinct new angle from the supplied facts. Avoid repeating prior topics. Return SKIP if unsupported.',
    {notes:source.notes,perspective:plan.perspective,prior:prior.slice(0,15)});
  const result=story.body;
  const body=formatPost(result)+(source.url?'\n\nSource: '+source.url:'');
  if(!result||result==='SKIP'||/https?:\/\/|www\./i.test(result)||body.length>2900||prior.includes(body.split('\n')[0].slice(0,95)))return 'No suitable draft';
  const id=crypto.randomUUID();
  const factCheck=source.fact?' AND EXISTS(SELECT 1 FROM beta_career_facts WHERE id=? AND member=s.member AND NOT EXISTS(SELECT 1 FROM beta_used_facts WHERE fact=?))':'';
  const insert=db.prepare('INSERT OR IGNORE INTO beta_posts(id,member,day,body,topic,mode,modified,visual_plan) SELECT ?,s.member,?,?,?,?,?,?'+active+factCheck+' RETURNING id')
    .bind(id,day,body,rule.topic,plan.mode,Date.now(),story.visual?JSON.stringify(story.visual):null,member,revision,...(source.fact?[source.fact,source.fact]:[]));
  if(!source.fact)return await insert.first()?'Draft ready':'Skipped';
  const [saved]=await db.batch([insert,
    db.prepare('INSERT OR IGNORE INTO beta_used_facts(fact) SELECT ? WHERE EXISTS(SELECT 1 FROM beta_posts WHERE id=?)').bind(source.fact,id),
    db.prepare('INSERT INTO beta_fact_drafts(post,fact) SELECT id,? FROM beta_posts WHERE id=?').bind(source.fact,id)
  ]);
  return saved.results.length?'Draft ready':'Skipped';
}

export async function draftMembers(env,time){
  const now=Date.now();
  if(!Number.isFinite(time)||now-time>hour||time>now+60000)return;
  const local=new Date(time+19800000),runDay=local.toISOString().slice(0,10);
  const db=env.DB;
  const {results}=await db.prepare(
    "SELECT member,revision,plan FROM beta_schedules JOIN beta_members USING(member) WHERE revoked_at IS NULL AND json_extract(plan,'$.paused')=0 "+
    "AND json_extract(plan,'$.hour')=? AND (last_day IS NULL OR last_day<?)")
    .bind(local.getUTCHours(),runDay).all();
  let feed;
  const getNews=()=>feed??=news(now);
  for(const row of results){
    const {member,revision}=row;
    const plan=JSON.parse(row.plan),publishDate=new Date(local.getTime()+(plan.reviewDays??0)*dayMs);
    const day=publishDate.toISOString().slice(0,10),rule=plan.days[publishDate.getUTCDay()];
    if(!rule)continue;
    const reserved=await db.prepare("UPDATE beta_schedules SET last_day=?,outcome='Preparing' WHERE member=? AND revision=? AND (last_day IS NULL OR last_day<?) AND NOT EXISTS(SELECT 1 FROM beta_posts WHERE member=? AND day=?) RETURNING member")
      .bind(runDay,member,revision,runDay,member,day).first();
    if(!reserved)continue;
    let outcome='Generation failed';
    try{outcome=await generate(env,row,day,rule,getNews)}
    catch{/* Keep drafts and notes out of logs. A failure never retries automatically. */}
    await db.prepare('UPDATE beta_schedules SET outcome=? WHERE member=? AND revision=? AND last_day=?').bind(outcome,member,revision,runDay).run();
  }
}
