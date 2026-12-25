import {publishDue} from './owner-publishing.js';
import {defaults,draftMinutes,publishAt} from './plan.js';
import {readPlan} from './schedule-store.js';
import {nextMemberPublication,publishMemberDue} from './member-publishing.js';

const minute=60000, lead=30*minute, window=10*minute, ist=330*minute;
const dayAt=t=>new Date(t+ist).toISOString().slice(0,10);
const dayStart=day=>Date.parse(day+'T00:00:00+05:30');

export function nextWake(now,rows,plan){
  const times=[];
  const add=t=>{if(Number.isFinite(t)&&t>now)times.push(t)};
  for(const row of rows){
    if(row.state==='pending'){
      add(row.deadline-lead);
      // A late refresh inside the reminder window should deliver promptly.
      if(now>=row.deadline-lead&&now<row.deadline&&!row.reminded)add(now+1000);
    }
    if(row.state==='approved'){
      add(row.deadline);
      if(now>=row.deadline&&now<row.deadline+window)add(Math.min(now+minute,row.deadline+window));
    }
  }
  // Seed alarms before the external draft generator creates its row.
  if(!plan.paused)for(let i=0;i<3;i++){
    const day=dayAt(now+i*86400000),start=dayStart(day);
    if(!plan.days[new Date(start+ist).getUTCDay()])continue;
    const deadline=publishAt(day,plan),review=start+draftMinutes(plan)*minute;
    add(Math.max(deadline-lead,review+2*minute));
    add(deadline);
  }
  return times.length?Math.min(...times):null;
}

export async function remindUnapproved(env,now=Date.now()){
  const member=env.STUDIO_MEMBER?.trim();
  if(!member||!env.STUDIO_OWNER||!env.MAIL)return;
  const rows=await env.DB.prepare("SELECT id,day,deadline FROM reviews WHERE member=? AND test=0 AND state='pending' AND deadline>? AND deadline<=? AND COALESCE(json_extract(source,'$.remindedDeadline'),0)<>deadline AND NOT EXISTS(SELECT 1 FROM owner_schedules WHERE member=reviews.member AND json_extract(plan,'$.paused')=1) LIMIT 20")
    .bind(member,now,now+lead).all();
  for(const row of rows.results){
    const marked=await env.DB.prepare("UPDATE reviews SET source=json_set(source,'$.remindedDeadline',deadline) WHERE id=? AND deadline=? AND state='pending' AND COALESCE(json_extract(source,'$.remindedDeadline'),0)<>deadline RETURNING id")
      .bind(row.id,row.deadline).first();
    if(!marked)continue;
    try{
      await env.MAIL.send({from:{name:'Aditya Studio',email:'contact@adityakr1108.tech'},to:env.STUDIO_OWNER,
        subject:'Studio · Review your scheduled post',
        text:'Your post for '+row.day+' is still awaiting approval and is due in about 30 minutes. Review it in Studio: https://studio.adityakr1108.tech'});
    }catch{console.error('studio_review_reminder_failed',row.id)}
  }
}

export class OwnerPublishingClock {
  constructor(ctx,env){this.ctx=ctx;this.env=env}
  async refresh(){
    const env=this.env,now=Date.now(),member=env.STUDIO_MEMBER?.trim();
    const memberAt=await nextMemberPublication(env.DB);
    if(!member||!env.STUDIO_OWNER||!env.MAIL){
      if(memberAt===null)await this.ctx.storage.deleteAlarm();
      else await this.ctx.storage.setAlarm(Math.max(now+1000,memberAt));
      return;
    }
    const plan=await readPlan(env.DB,member,true);
    const {results}=await env.DB.prepare("SELECT state,deadline,json_extract(source,'$.remindedDeadline')=deadline AS reminded FROM reviews WHERE member=? AND test=0 AND state IN ('pending','approved') AND deadline>? AND deadline<?")
      .bind(member,now-window,now+3*86400000).all();
    const ownerAt=nextWake(now,results,plan);
    const next=memberAt===null?ownerAt:Math.min(ownerAt??Infinity,Math.max(now+1000,memberAt));
    if(next===null)await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
  }
  async fetch(){await this.refresh();return new Response('OK')}
  async alarm(){
    const now=Date.now();
    await publishMemberDue(this.env,now);
    await remindUnapproved(this.env,now);
    if(this.env.OWNER_PUBLISHING_ENABLED==='true')await publishDue(this.env,now);
    await this.refresh();
  }
}

export async function refreshOwnerClock(env){
  if(!env.OWNER_CLOCK)return;
  const stub=env.OWNER_CLOCK.get(env.OWNER_CLOCK.idFromName('owner'));
  await stub.fetch('https://owner-clock/refresh');
}
