import {json} from './auth.js';
import {aiStatus} from './ai-access.js';

const dayMs=86400000;
const studioDate=timestamp=>new Date(timestamp+19800000).toISOString().slice(0,10);
const tracked=new Set(['save','schedule-post','write','resume-review']);

export async function recordActivity(db,member,action,now){
  if(!tracked.has(action))return;
  await db.prepare(`INSERT INTO beta_activity(member,day,action,count) VALUES(?,?,?,1)
    ON CONFLICT(member,day,action) DO UPDATE SET count=count+1`)
    .bind(member,studioDate(now),action).run();
}

export async function memberProfile(env,session){
  const now=Date.now();
  const start=now+19800000-(now+19800000)%dayMs-29*dayMs-19800000;
  const dates=[studioDate(start),studioDate(now)];
  const [history,publications,schedules]=await env.DB.batch([
    env.DB.prepare("SELECT day,action,count FROM beta_activity WHERE member=? AND day BETWEEN ? AND ? AND action<>'publish'")
      .bind(session.member,...dates),
    env.DB.prepare(`SELECT date(modified/1000,'unixepoch','+330 minutes') AS day,'publish' AS action,COUNT(*) AS count
      FROM beta_posts WHERE member=? AND status='published' AND modified BETWEEN ? AND ? GROUP BY day`)
      .bind(session.member,start,now),
    env.DB.prepare(`SELECT COUNT(*) AS count FROM beta_publications p JOIN beta_posts d ON d.id=p.post
      WHERE p.member=? AND p.failure IS NULL AND p.publish_at>? AND d.status='draft' AND d.version=p.version`)
      .bind(session.member,now)
  ]);
  const results=[...history.results,...publications.results];
  const totals={}, days=new Map();
  for(const {day,action,count} of results){
    totals[action]=(totals[action]||0)+count;
    days.set(day,(days.get(day)||0)+count);
  }
  const activity=Array.from({length:30},(_,i)=>{
    const date=studioDate(now-(29-i)*dayMs);
    return {date,count:days.get(date)||0};
  });
  let streak=0;
  for(let i=activity.at(-1).count?29:28;i>=0&&activity[i].count;i--)streak++;
  return json({activity,activeDays:days.size,streak,totals,upcoming:schedules.results[0]?.count||0,ai:await aiStatus(env,session.member)});
}
