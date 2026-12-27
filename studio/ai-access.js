import {error,json} from './auth.js';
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
  const row=await env.DB.prepare(`INSERT INTO beta_ai_grants(member,status,reason,updated)
    SELECT member,'pending',?,? FROM beta_members WHERE member=? AND revoked_at IS NULL
    ON CONFLICT(member) DO UPDATE SET status='pending',reason=excluded.reason,updated=excluded.updated
      WHERE beta_ai_grants.status='declined' AND beta_ai_grants.updated<? RETURNING status`)
    .bind(reason.trim(),Date.now(),member,Date.now()-86400000).first();
  return row?json(row):error('An AI access decision is already active. Contact the owner if you need it reviewed.',409);
}

export async function manageAI(env,data){
  if(!data.member){
    const {results}=await env.DB.prepare(`SELECT member,m.rowid AS number,status,reason,allowance,updated,
      COALESCE((SELECT SUM(units) FROM beta_ai_usage WHERE month=? AND member=g.member),0) AS used
      FROM beta_ai_grants g JOIN beta_members m USING(member) WHERE revoked_at IS NULL
      ORDER BY status='pending' DESC,updated DESC,member LIMIT 50 OFFSET ?`)
      .bind(month(),Number.isSafeInteger(data.page)&&data.page>=0?Math.min(data.page,10000)*50:0).all();
    return json({requests:results});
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
