import {directoryName} from './directory-name.js';
import {error,json} from './auth.js';
import {queueAIRequest,queueExtraAIRequest} from './ai-request-notifications.js';
export const aiMonth=()=>new Date().toISOString().slice(0,7);
const extraLimit=20;
const enabled=env=>env.STUDIO_PUBLIC_SIGNUP==='true';

export async function aiStatus(env,member){
  if(!enabled(env))return {status:'approved',used:0,allowance:null};
  const period=aiMonth();
  const row=await env.DB.prepare(`SELECT g.status,g.allowance,COALESCE((SELECT SUM(units)
    FROM beta_ai_usage WHERE member=g.member AND month=?),0) AS used,
    COALESCE(e.approved,0) AS extraApproved,e.requested,e.status AS extraStatus,e.updated AS extraUpdated
    FROM beta_ai_grants g LEFT JOIN beta_ai_extra_usage e ON e.member=g.member AND e.month=? WHERE g.member=?`)
    .bind(period,period,member).first();
  if(!row)return {status:'none',used:0,allowance:0};
  const {status,used,allowance,extraApproved,requested,extraStatus,extraUpdated}=row;
  return status==='approved'
    ?{status,used,allowance:allowance+extraApproved,extra:{approved:extraApproved,available:extraLimit-extraApproved,
      requested,status:extraStatus,retryAt:extraStatus==='declined'?extraUpdated+86400000:null}}
    :{status,used,allowance};
}

export async function requestExtraAI(env,member,units,reason){
  if(!Number.isInteger(units)||units<1||units>extraLimit)return error('Choose between 1 and 20 extra AI units.');
  if(typeof reason!=='string'||reason.trim().length<8||reason.length>500)return error('Describe what you need the extra units for in 8–500 characters.');
  const id=crypto.randomUUID(),now=Date.now();
  const row=await env.DB.prepare(`INSERT INTO beta_ai_extra_usage(member,month,requested,reason,status,request_id,updated)
    SELECT g.member,?,?,?,'pending',?,? FROM beta_ai_grants g JOIN beta_members m USING(member)
    WHERE g.member=? AND g.status='approved' AND m.revoked_at IS NULL
    ON CONFLICT(member,month) DO UPDATE SET requested=excluded.requested,reason=excluded.reason,status='pending',
      request_id=excluded.request_id,updated=excluded.updated,notified=0
    WHERE beta_ai_extra_usage.status<>'pending' AND beta_ai_extra_usage.approved+excluded.requested<=?
      AND (beta_ai_extra_usage.status<>'declined' OR beta_ai_extra_usage.updated<=?)
    RETURNING status`).bind(aiMonth(),units,reason.trim(),id,now,member,extraLimit,now-86400000).first();
  if(!row)return error('Extra units require active AI access, no pending request, and room under the monthly cap. After a decline, wait 24 hours to request again.',409);
  await queueExtraAIRequest(env,id);
  return json(row);
}

async function decideExtraAI(env,data){
  if(typeof data.extraRequest!=='string'||!['approved','declined'].includes(data.status))return error('Choose an action for the extra AI request.');
  const approving=data.status==='approved',period=aiMonth(),cap=Number(env.STUDIO_AI_MONTHLY_LIMIT);
  const row=await env.DB.prepare(`UPDATE beta_ai_extra_usage SET status=?,approved=approved+CASE WHEN ?=1 THEN requested ELSE 0 END,updated=?
    WHERE request_id=? AND month=? AND status='pending'
    AND EXISTS(SELECT 1 FROM beta_ai_grants g JOIN beta_members m USING(member)
      WHERE g.member=beta_ai_extra_usage.member AND g.status='approved' AND m.revoked_at IS NULL)
    AND (?=0 OR (approved+requested<=? AND requested+COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=?),0)<=?))
    RETURNING status`).bind(data.status,Number(approving),Date.now(),data.extraRequest,period,Number(approving),extraLimit,period,
      Number.isSafeInteger(cap)&&cap>0?cap:0).first();
  return row?json(row):error('This request is no longer available or the shared AI budget is too low. Refresh and try again.',409);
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
  if(Object.hasOwn(data,'extraRequest'))return decideExtraAI(env,data);
  if(!data.member){
    const period=aiMonth();
    const filter=['pending','approved','declined','suspended','extra'].includes(data.filter)?data.filter:null;
    const {results}=await env.DB.prepare(`SELECT g.member,m.rowid AS number,d.display_name,m.consent AS lastLogin,
      g.status,g.reason,g.allowance,g.updated,COALESCE(e.approved,0) AS extraApproved,
      CASE WHEN g.status='approved' AND e.status='pending' THEN e.request_id END AS extraRequest,
      e.requested AS extraUnits,e.reason AS extraReason,e.updated AS extraUpdated,
      COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=? AND member=g.member),0) AS used
      FROM beta_ai_grants g JOIN beta_members m USING(member) LEFT JOIN beta_directory d USING(member)
      LEFT JOIN beta_ai_extra_usage e ON e.member=g.member AND e.month=?
      WHERE revoked_at IS NULL AND (? IS NULL OR g.status=? OR (?='extra' AND g.status='approved' AND e.status='pending'))
      ORDER BY (g.status='pending' OR extraRequest IS NOT NULL) DESC,COALESCE(CASE WHEN extraRequest IS NOT NULL THEN e.updated END,g.updated) DESC,g.member LIMIT 21 OFFSET ?`)
      .bind(period,period,filter,filter,filter,Number.isSafeInteger(data.page)&&data.page>=0?Math.min(data.page,10000)*20:0).all();
    const {results:counts}=await env.DB.prepare(`SELECT status,COUNT(*) AS count
      FROM beta_ai_grants JOIN beta_members USING(member) WHERE revoked_at IS NULL GROUP BY status`).all();
    const {count:pendingExtra}=await env.DB.prepare(`SELECT COUNT(*) AS count FROM beta_ai_extra_usage e
      JOIN beta_ai_grants g USING(member) JOIN beta_members m USING(member)
      WHERE e.month=? AND e.status='pending' AND g.status='approved' AND m.revoked_at IS NULL`).bind(period).first();
    const {used}=await env.DB.prepare('SELECT COALESCE(SUM(units),0) AS used FROM beta_ai_usage WHERE month=?').bind(period).first();
    const limit=Number(env.STUDIO_AI_MONTHLY_LIMIT)||0;
    const requests=await Promise.all(results.slice(0,20).map(async ({display_name,lastLogin,...row})=>
      ({...row,name:await directoryName(env,{display_name,lastLogin,member:row.member})})));
    return json({requests,hasMore:results.length>20,pendingExtra,counts:Object.fromEntries(counts.map(row=>[row.status,row.count])),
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
  const period=aiMonth();
  const row=await env.DB.prepare(`INSERT OR IGNORE INTO beta_ai_usage(id,member,month,units)
    SELECT ?,g.member,?,? FROM beta_ai_grants g JOIN beta_members m USING(member)
    WHERE g.member=? AND g.status='approved' AND m.revoked_at IS NULL
      AND COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=? AND member=g.member),0)+? <=
        g.allowance+COALESCE((SELECT approved FROM beta_ai_extra_usage WHERE month=? AND member=g.member),0)
      AND COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=?),0)+? <= ?
    RETURNING id`).bind(id,period,units,member,period,units,period,period,units,cap).first();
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
