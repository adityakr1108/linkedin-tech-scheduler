import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {nextWake,remindUnapproved} from '../owner-clock.js';
import {defaults} from '../plan.js';

test('alarms target the reminder and publishing times',()=>{
  const now=Date.parse('2026-12-28T08:00:00+05:30');
  const deadline=Date.parse('2026-12-28T09:00:00+05:30');
  const plan=defaults(true);
  assert.equal(nextWake(now,[{state:'pending',deadline}],plan),deadline-1800000);
  assert.equal(nextWake(deadline-1800000,[{state:'pending',deadline,reminded:1}],plan),deadline);
});
test('only pending live posts receive one reminder',async t=>{
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec("CREATE TABLE reviews(id TEXT,day TEXT,deadline INTEGER,member TEXT,test INTEGER,state TEXT,source TEXT); CREATE TABLE owner_schedules(member TEXT,plan TEXT)");
  const now=Date.now(),insert=sql.prepare('INSERT INTO reviews VALUES(?,?,?,?,?,?,?)');
  for(const [id,state,deadline] of [['pending','pending',now+1700000],['approved','approved',now+1700000],['late','pending',now-1],['early','pending',now+1900000]])
    insert.run(id,'2026-12-28',deadline,'owner',0,state,'{}');
  const prepare=q=>{const stmt=sql.prepare(q);return {bind:(...args)=>({all:()=>({results:stmt.all(...args)}),first:()=>stmt.get(...args)})}};
  const mail=[],env={DB:{prepare},STUDIO_MEMBER:'owner',STUDIO_OWNER:'owner@example.org',MAIL:{send:async m=>mail.push(m)}};
  await remindUnapproved(env,now);await remindUnapproved(env,now);
  assert.equal(mail.length,1);
});
