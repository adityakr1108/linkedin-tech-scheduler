import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {publishDue} from '../owner-publishing.js';

function setup(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec("CREATE TABLE reviews(id TEXT,day TEXT,body TEXT,visual TEXT,version INTEGER,state TEXT,member TEXT,test INTEGER,deadline INTEGER,source TEXT); CREATE TABLE owner_schedules(member TEXT,plan TEXT)");
  sql.prepare("INSERT INTO reviews VALUES('one','2026-12-28','Hello',NULL,1,'approved','owner',0,?, '{}')").run(Date.now()-1000);
  const prepare=q=>{
    const stmt=sql.prepare(q);
    const bind=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>stmt.run(...args)});
    return {...bind(),bind};
  };
  const mail=[];
  const env={DB:{prepare},OWNER_PUBLISHING_ENABLED:'true',STUDIO_MEMBER:'owner',LINKEDIN_ACCESS_TOKEN:'test',
    STUDIO_OWNER:'owner@example.org',MAIL:{send:async m=>mail.push(m)}};
  return {sql,env,mail,state:()=>sql.prepare('SELECT state FROM reviews').get().state};
}
test('publishes an approved post once',async t=>{
  const x=setup(t);let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(null,{status:201})});
  await publishDue(x.env);await publishDue(x.env);
  assert.equal(x.state(),'published');assert.equal(calls,1);
});
test('rate limits retry within the window; ambiguous delivery never retries',async t=>{
  const x=setup(t);let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;if(calls===1)return new Response(null,{status:429});throw Error('timeout')});
  await publishDue(x.env);assert.equal(x.state(),'approved');
  await publishDue(x.env);assert.equal(x.state(),'claimed');assert.equal(x.mail.length,1);
  await publishDue(x.env);assert.equal(calls,2);
});
test('paused or unconfigured publisher never sends',async t=>{
  const x=setup(t);let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(null,{status:201})});
  x.sql.prepare("INSERT INTO owner_schedules VALUES('owner','{\"paused\":true}')").run();
  await publishDue(x.env);
  x.env.OWNER_PUBLISHING_ENABLED='false';await publishDue(x.env);
  assert.equal(calls,0);assert.equal(x.state(),'approved');
});
