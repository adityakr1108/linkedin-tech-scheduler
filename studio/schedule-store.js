import {defaults,validatePlan} from './plan.js';
import {error,json} from './auth.js';

export async function readPlan(db,member,owner){
  const row=await db.prepare(owner?'SELECT * FROM owner_schedules WHERE member=?':'SELECT * FROM beta_schedules WHERE member=?').bind(member).first();
  return row?{...JSON.parse(row.plan),revision:row.revision,lastDay:row.last_day,outcome:row.outcome}:defaults(owner);
}

export async function savePlan(db,member,input,session=null){
  const owner=session===null;
  const parsed=validatePlan(input,owner);
  if(!parsed)return error('Check the schedule, active days and source notes.');
  const {revision,...plan}=parsed;
  const table=owner?'owner_schedules':'beta_schedules';
  const next=crypto.randomUUID(),args=[JSON.stringify(plan),next,member];
  const active=owner?'':' AND EXISTS (SELECT 1 FROM beta_sessions WHERE id=? AND member=? AND expires>?)';
  const guard=owner?[]:[session.id,member,Date.now()];
  const saved=revision?
    await db.prepare('UPDATE '+table+' SET plan=?,revision=? WHERE member=? AND revision=?'+active+' RETURNING revision')
      .bind(...args,revision,...guard).first():
    await db.prepare('INSERT OR IGNORE INTO '+table+'(plan,revision,member) SELECT ?,?,? WHERE 1'+active+' RETURNING revision')
      .bind(...args,...guard).first();
  if(!saved)return error('Schedule changed in another tab. Refresh before saving.',409);
  return json({plan:{...plan,revision:next}});
}
