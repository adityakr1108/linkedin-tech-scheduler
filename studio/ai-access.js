import {directoryName} from './directory-name.js';
import {error,json} from './auth.js';
import {queueAIRequest} from './ai-request-notifications.js';
const month=()=>new Date().toISOString().slice(0,7);
const enabled=env=>env.STUDIO_PUBLIC_SIGNUP==='true';

export async function aiStatus(env,member){
  if(!enabled(env))return {status:'approved',used:0,allowance:null};
  const row=await env.DB.prepare(`SELECT status,allowance,COALESCE((SELECT SUM(units)
    FROM beta_ai_usage WHERE member=g.member AND month=?),0) AS used FROM beta_ai_grants g WHERE member=?`)
    .bind(month(),member).first();
  return row||{status:'none',used:0,allowance:0};
}

export async function requestAI(env,member,reason){
  if(typeof reason!=='string'||reason.trim().length<8||reason.length>500)return error('Describe your intended AI use in 8–500 characters.');
  const now=Date.now();
  const row=await env.DB.prepare(`INSERT INTO beta_ai_grants(member,status,reason,updated)
    SELECT member,'pending',?,? FROM beta_members WHERE member=? AND revoked_at IS NULL
    ON CONFLICT(member) DO UPDATE SET status='pending',reason=excluded.reason,updated=excluded.updated
      WHERE beta_ai_grants.status='declined' AND beta_ai_grants.updated<? RETURNING status`)
    .bind(reason.trim(),now,member,now-86400000).first();
  if(!row)return error('An AI access decision is already active. Contact the owner if you need it reviewed.',409);
  await queueAIRequest(env,member,now);
  return json(row);
}

export async function manageAI(env,data){
  if(!data.member){
    const filter=['pending','approved','declined','suspended'].includes(data.filter)?data.filter:null;
    const {results}=await env.DB.prepare(`SELECT member,m.rowid AS number,d.display_name,m.consent AS lastLogin,status,reason,allowance,updated,
      COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=? AND member=g.member),0) AS used
      FROM beta_ai_grants g JOIN beta_members m USING(member) LEFT JOIN beta_directory d USING(member)
      WHERE revoked_at IS NULL AND (? IS NULL OR status=?)
      ORDER BY status='pending' DESC,updated DESC,member LIMIT 21 OFFSET ?`)
      .bind(month(),filter,filter,Number.isSafeInteger(data.page)&&data.page>=0?Math.min(data.page,10000)*20:0).all();
    const {results:counts}=await env.DB.prepare(`SELECT status,COUNT(*) AS count
      FROM beta_ai_grants JOIN beta_members USING(member) WHERE revoked_at IS NULL GROUP BY status`).all();
    const {used}=await env.DB.prepare('SELECT COALESCE(SUM(units),0) AS used FROM beta_ai_usage WHERE month=?').bind(month()).first();
    const limit=Number(env.STUDIO_AI_MONTHLY_LIMIT)||0;
    const requests=await Promise.all(results.slice(0,20).map(async ({display_name,lastLogin,...row})=>
      ({...row,name:await directoryName(env,{display_name,lastLogin,member:row.member})})));
    return json({requests,hasMore:results.length>20,counts:Object.fromEntries(counts.map(row=>[row.status,row.count])),
      budget:{used,limit,remaining:Math.max(0,limit-used)}});
  }
  if(!['approved','declined','suspended'].includes(data.status)||!Number.isInteger(data.allowance)||
     data.allowance<0||data.allowance>500||(data.status==='approved'&&!data.allowance)||!Number.isSafeInteger(data.updated))
    return error('Choose an action and a valid monthly allowance.');
  const row=await env.DB.prepare(`UPDATE beta_ai_grants SET status=?,allowance=?,updated=? WHERE member=? AND updated=?
    AND EXISTS(SELECT 1 FROM beta_members WHERE member=? AND revoked_at IS NULL) RETURNING status`)
    .bind(data.status,data.status==='approved'?data.allowance:0,Date.now(),data.member,data.updated,data.member).first();
  return row?json(row):error('This request changed. Refresh and try again.',409);
}

export async function reserveAI(env,member,units,id=crypto.randomUUID()){
  if(!enabled(env))return true;
  const cap=Number(env.STUDIO_AI_MONTHLY_LIMIT);
  if(!Number.isSafeInteger(cap)||cap<1)return false;
  const period=month();
  const row=await env.DB.prepare(`INSERT OR IGNORE INTO beta_ai_usage(id,member,month,units)
    SELECT ?,g.member,?,? FROM beta_ai_grants g JOIN beta_members m USING(member)
    WHERE g.member=? AND g.status='approved' AND m.revoked_at IS NULL
      AND COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=? AND member=g.member),0)+? <= g.allowance
      AND COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=?),0)+? <= ?
    RETURNING id`).bind(id,period,units,member,period,units,period,units,cap).first();
  return Boolean(row);
}

// A visual repair can make a second call. Reserve independently before each provider invocation.
export function budgetedWriter(complete,env,member){
  if(!enabled(env))return complete;
  return async (_env,prompt,input)=>{
    if(!await reserveAI(env,member,1))throw Error('Studio AI allowance is unavailable');
    return complete({AI:env.AI},prompt,input);
  };
}
