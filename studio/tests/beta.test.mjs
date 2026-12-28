import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker.js';
import {defaults} from '../plan.js';
import {publishMemberDue} from '../member-publishing.js';
import {reserveAI} from '../ai-access.js';

const origin='https://studio.adityakr1108.tech',month='2027-01',day=month+'-11';
function setup(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  for(const file of ['schema.sql','beta.sql','schedules.sql','member-publishing.sql','public-studio.sql','ai-request-notifications.sql','ai-extra-usage.sql'])sql.exec(readFileSync(file,'utf8'));
  function prepare(q){
    const stmt=sql.prepare(q);
    function bind(...args){
      const first=()=>stmt.get(...args),all=()=>({results:stmt.all(...args)}),run=()=>({meta:stmt.run(...args)});
      return {first,all,run,batch:stmt.columns().length?all:run};
    }
    return {...bind(),bind};
  }
  const env={DB:{prepare,batch:items=>items.map(item=>item.batch())},LINKEDIN_CLIENT_ID:'app',
    LINKEDIN_CLIENT_SECRET:'secret',BETA_SESSION_KEY:Buffer.alloc(32,1).toString('base64')};
  let fail=false;
  const sends=[],uploads=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url.startsWith('https://api.linkedin.com/'))assert.equal(options.redirect,'manual');
    if(url==='https://www.linkedin.com/oauth/v2/accessToken')
      return Response.json({access_token:'access-'+options.body.get('code'),expires_in:54000});
    if(url==='https://api.linkedin.com/v2/userinfo'){
      const sub=options.headers.Authorization.split('-')[1];
      return Response.json({sub,name:'Member '+sub});
    }
    if(url==='https://api.linkedin.com/v2/assets?action=registerUpload'){
      return Response.json({value:{asset:'urn:li:digitalmediaAsset:abc',uploadMechanism:{
        'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest':{uploadUrl:'https://api.linkedin.com/mediaUpload/test'}}}});
    }
    if(url==='https://api.linkedin.com/mediaUpload/test'){
      uploads.push({auth:options.headers.Authorization,data:Buffer.from(options.body).toString('base64')});
      return new Response('',{status:201});
    }
    if(url==='https://api.linkedin.com/v2/ugcPosts'){
      sends.push({auth:options.headers.Authorization,body:JSON.parse(options.body)});
      if(fail)throw Error('Timed out');
      return new Response('',{status:201});
    }
    throw Error('Unexpected request');
  });
  async function call(path,data,session='',site=origin){
    const req=new Request(origin+'/beta/'+path,{method:data?'POST':'GET',
      headers:{Origin:site,'Content-Type':'application/json',Cookie:session},body:JSON.stringify(data)});
    const r=await worker.fetch(req,env);
    return {status:r.status,location:r.headers.get('location'),cookies:r.headers.getSetCookie().map(c=>c.split(';')[0]),
      data:data?await r.json():null};
  }
  const invite='a'.repeat(64);
  async function issue(value){
    const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))).toString('base64');
    sql.prepare('INSERT INTO beta_invites VALUES(?,?)').run(digest,Date.now()+300000);
  }
  async function begin(member,invite){
    const start=await call('start',{invite,consent:true,notice:'directory-v1'});
    const url=new URL(start.data.url);
    assert.equal(url.searchParams.get('scope'),'openid profile w_member_social');
    assert.equal(url.searchParams.get('enable_extended_login'),'true');
    assert.equal(url.searchParams.get('redirect_uri'),origin+'/beta/callback');
    const path='callback?code='+member+'&state='+url.searchParams.get('state');
    return {cookie:start.cookies[0],finish:cookie=>call(path,undefined,cookie)};
  }
  async function login(member,code=invite){
    if(code)await issue(code);
    const flow=await begin(member,code),res=await flow.finish(flow.cookie);
    assert.equal(res.location,origin+'/beta');
    const cookie=res.cookies[1],session=await call('calendar',{month},cookie);
    assert.equal(session.data.name,'Member '+member);
    const act=(path,data={})=>call(path,{tag:session.data.tag,...data},cookie);
    return {act,cookie,session,save:body=>act('save',{day,body,mode:'none'})};
  }
  return {sql,env,sends,uploads,call,login,begin,invite,issue,fail:()=>{fail=true}};
}

test('members can explicitly schedule a reviewed post and it publishes once at its time',async t=>{
  const x=setup(t),member=await x.login('alice');
  x.env.STUDIO_PUBLIC_SIGNUP='true';
  const at=Math.floor((Date.now()+3600000)/60000)*60000;
  const day=new Date(at+19800000).toISOString().slice(0,10);
  const saved=(await member.act('save',{day,body:'A custom post',mode:'none',topic:'custom'})).data.row;
  const args={id:saved.id,version:saved.version,at,visual:'none',confirm:true};
  assert.equal((await member.act('schedule-post',{...args,confirm:false})).status,400);
  assert.equal((await member.act('schedule-post',args)).status,200);
  const cal=await member.act('calendar',{month:day.slice(0,7)});
  assert.equal(cal.data.ai.status,'none');
  assert.equal(cal.data.posts[0].scheduled_at,at);
  await publishMemberDue(x.env,at-1);assert.equal(x.sends.length,0);
  await publishMemberDue(x.env,at);await publishMemberDue(x.env,at);
  assert.equal(x.sends.length,1);
  assert.equal(x.sends[0].body.specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text,'A custom post');
});

test('profile counts older published posts from the same source as the Published page',async t=>{
  const x=setup(t),member=await x.login('history');
  const publishedAt=Date.now()-2*86400000;
  const day=new Date(publishedAt+19800000).toISOString().slice(0,10);
  const account=x.sql.prepare('SELECT member FROM beta_members').get().member;
  x.sql.prepare("INSERT INTO beta_posts(id,member,day,body,mode,modified,status) VALUES(?,?,?,?,'none',?,'published')")
    .run('published-before-tracking',account,day,'A publication from before activity tracking',publishedAt);
  // Newer databases may have also recorded the same publication in the activity log.
  x.sql.prepare("INSERT INTO beta_activity(member,day,action,count) VALUES(?,?,'publish',1)").run(account,day);
  const published=await member.act('posts',{view:'published',page:0});
  const profile=await member.act('profile');
  assert.equal(profile.status,200);
  assert.equal(published.data.posts.length,1);
  assert.equal(profile.data.totals.publish,1);
  assert.equal(profile.data.activity.find(item=>item.date===day).count,1);
});
test('verified email codes create isolated sessions without LinkedIn sign-in',async t=>{
  const x=setup(t),mail=[];
  x.env.MAIL={send:async message=>mail.push(message)};
  const a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  const bound=await a.act('email-bind-request',{email:'one@example.com'});
  assert.equal(bound.status,200);
  assert.equal(mail[0].from.email,'no-reply@adityakr1108.tech');
  assert.equal(mail[0].subject,'Verify your Studio email');
  assert.match(mail[0].html,/Verify your email/);
  assert.match(mail[0].html,/VERIFICATION CODE/);
  const pin=mail[0].text.match(/Verification code: (\d{8})/)[1];
  const cookie=bound.cookies[0]+'; '+a.cookie;
  assert.equal((await x.call('email-bind-verify',{tag:b.session.data.tag,code:pin},bound.cookies[0]+'; '+b.cookie)).status,401);
  // Request again after the address rate limit for the correct session.
  x.sql.exec('DELETE FROM studio_auth WHERE id LIKE \'limit-%\'');
  const retry=await a.act('email-bind-request',{email:'one@example.com'});
  const next=mail.at(-1).text.match(/Verification code: (\d{8})/)[1];
  assert.equal((await x.call('email-bind-verify',{tag:a.session.data.tag,code:next},retry.cookies[0]+'; '+a.cookie)).status,200);
  x.sql.exec('DELETE FROM studio_auth WHERE id LIKE \'limit-%\'');
  const unknown=await x.call('email-request',{email:'unknown@example.com'});
  assert.equal(unknown.status,200);assert.equal(mail.length,2);
  const request=await x.call('email-request',{email:'ONE@example.com'});
  assert.equal(mail.at(-1).from.email,'no-reply@adityakr1108.tech');
  assert.match(mail.at(-1).html,/Sign in to Studio/);
  const loginCode=mail.at(-1).text.match(/Verification code: (\d{8})/)[1];
  const verified=await x.call('email-verify',{code:loginCode},request.cookies[0]);
  assert.equal(verified.status,200);
  const calendar=await x.call('calendar',{month},verified.cookies[0]);
  assert.equal(calendar.data.name,'Member one');assert.equal(calendar.data.emailReady,true);
  assert.equal(calendar.data.connected,true);
  assert.equal((await x.call('email-verify',{code:loginCode},request.cookies[0])).status,401);
});

test('member workspace views are isolated and validate pagination',async t=>{
  const x=setup(t);
  const a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  await a.save('First member draft');
  await b.save('Second member draft');
  const first=(await a.act('posts',{view:'all',page:0})).data.posts;
  assert.equal(first.length,1);
  assert.equal(first[0].body,'First member draft');
  assert.equal((await b.act('posts',{view:'queue',page:0})).data.posts[0].body,'Second member draft');
  assert.equal((await a.act('posts',{view:'published',page:0})).data.posts.length,0);
  assert.equal((await a.act('posts',{view:'all',page:-1})).status,400);
  assert.equal((await a.act('posts',{view:'members',page:0})).status,400);
  assert.equal((await x.call('posts',{view:'all',page:0})).status,401);
});

test('opt-in scheduler isolates members and skips paused, revoked, stale and duplicate runs',async t=>{
  const x=setup(t);
  let now=Date.parse(day+'T08:00:00+05:30');
  t.mock.method(Date,'now',()=>now);
  const a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  const schedule=()=>worker.scheduled({cron:'30 * * * *',scheduledTime:now},x.env);
  const calls=[];
  x.env.AI={run:async(model,input)=>{calls.push(input);return {response:'A fresh post on my project.'}}};
  const plan=defaults(false);
  assert.deepEqual(a.session.data.plan,plan);
  await schedule();
  assert.equal(calls.length,0);
  plan.paused=false;
  plan.days[1]={topic:'project',context:'notes'};
  assert.equal((await a.act('schedule',{plan})).status,400);
  plan.notes='I wrote a new planner for developers.';
  plan.perspective='Teachers';
  plan.mode='cover';
  const active=(await a.act('schedule',{plan})).data.plan;
  assert.ok(active.revision);
  assert.equal((await a.act('schedule',{plan})).status,409);
  const paused=(await a.act('schedule',{plan:{...active,paused:true}})).data.plan;
  assert.equal((await b.act('calendar',{month})).data.plan.notes,'');
  await schedule();
  assert.equal(calls.length,0);
  await a.act('schedule',{plan:{...paused,paused:false}});
  await b.act('schedule',{plan:{...plan,hour:9}});
  await schedule();
  await schedule();
  assert.equal(calls.length,1);
  assert.match(calls[0].messages[1].content,/Teachers/);
  const calendar=(await a.act('calendar',{month})).data;
  assert.equal(calendar.plan.outcome,'Draft ready');
  assert.equal(calendar.posts[0].topic,'project');
  assert.equal(calendar.posts[0].mode,'cover');
  assert.equal(calendar.posts[0].status,'draft');
  assert.equal((await b.act('calendar',{month})).data.posts.length,0);
  x.sql.exec('UPDATE beta_members SET revoked_at=1');
  now+=3600000;
  await schedule();
  assert.equal(calls.length,1);
  assert.equal(x.sends.length,0);
});

test('member schedules use the selected source, keep references and reject stale results',async t=>{
  const x=setup(t);
  const now=Date.parse(day+'T08:00:00+05:30');
  t.mock.method(Date,'now',()=>now);
  const a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  const plan={...defaults(false),paused:false};
  await a.act('schedule',{plan});
  plan.days[1]={topic:'news',context:'news'};
  const newsPlan=(await b.act('schedule',{plan})).data.plan;
  const url='https://github.blog/changelog/example/';
  globalThis.fetch.mock.mockImplementation(async()=>new Response('<rss><item><title>Release</title><link>'+url+
    '</link><pubDate>'+new Date(now-60000).toUTCString()+'</pubDate><description>'+'Facts about the release. '.repeat(8)+'</description></item></rss>'));
  let calls=0;
  x.env.AI={run:async(model,input)=>{
    calls++;
    if(input.messages[1].content.includes('Release')){
      assert.equal((await b.act('schedule',{plan:{...newsPlan,paused:true}})).status,200);
      return {response:'A news update'};
    }
    return {response:'How retries work'};
  }};
  await worker.scheduled({cron:'30 * * * *',scheduledTime:now},x.env);
  assert.equal(calls,2);
  assert.match((await a.act('calendar',{month})).data.posts[0].body,/Source: https:\/\/aws\.amazon\.com/);
  assert.equal((await b.act('calendar',{month})).data.posts.length,0);
});

test('a member review lead creates one private draft for the future publishing day',async t=>{
  const x=setup(t);
  let now=Date.parse('2026-12-30T08:00:00+05:30');
  t.mock.method(Date,'now',()=>now);
  const member=await x.login('ahead');
  const days=Array(7).fill(null);
  days[0]={topic:'project',context:'notes'};
  const plan={...defaults(false),paused:false,days,reviewDays:4,publishMinutes:600,notes:'Implemented a checkout inventory adjustment.'};
  assert.equal((await member.act('schedule',{plan:{...plan,reviewDays:31}})).status,400);
  const saved=await member.act('schedule',{plan});
  assert.equal(saved.status,200);
  assert.equal(saved.data.plan.reviewDays,4);
  assert.equal(saved.data.plan.publishMinutes,600);
  let calls=0;
  x.env.AI={run:async()=>{calls++;return {response:'How I updated checkout inventory.'}}};
  await worker.scheduled({cron:'30 * * * *',scheduledTime:now},x.env);
  await worker.scheduled({cron:'30 * * * *',scheduledTime:now},x.env);
  const queue=(await member.act('posts',{view:'queue',page:0})).data.posts;
  assert.deepEqual(queue.map(post=>[post.day,post.status,post.scheduled_at]),[['2027-01-03','draft',null]]);
  assert.equal(calls,1);
  assert.equal(x.sends.length,0);
});

test('a selected post template survives saving and reopening the draft',async t=>{
  const x=setup(t),member=await x.login('templates');
  const saved=await member.act('save',{day,body:'I built an inventory service.',mode:'cover',topic:'project',template:'launch'});
  assert.equal(saved.status,200);
  assert.equal(saved.data.row.template,'launch');
  const result=await member.act('posts',{view:'queue',page:0});
  assert.equal(result.data.posts[0].template,'launch');
  const cleared=await member.act('save',{day,id:saved.data.row.id,version:saved.data.row.version,body:'Updated draft.',mode:'cover',template:''});
  assert.equal(cleared.data.row.template,null);
});

test('scheduler skips prewritten posts and stays paused across days',async t=>{
  const x=setup(t);
  let now=Date.parse(day+'T08:00:00+05:30');
  t.mock.method(Date,'now',()=>now);
  const a=await x.login('one');
  const plan=defaults(false);
  plan.paused=false;
  plan.days.fill(plan.days[1]);
  const active=(await a.act('schedule',{plan})).data.plan;
  assert.equal((await a.save('Already written')).status,200);
  let calls=0;
  x.env.AI={run:async()=>{calls++;return {response:'Unexpected'}}};
  await worker.scheduled({cron:'30 * * * *',scheduledTime:now},x.env);
  assert.equal((await a.act('schedule',{plan:{...active,paused:true}})).status,200);
  now+=86400000;
  await worker.scheduled({cron:'30 * * * *',scheduledTime:now},x.env);
  assert.equal(calls,0);
});

test('OAuth requires explicit consent, the initiating browser, a single-use state and a valid invitation',async t=>{
  const x=setup(t);
  assert.equal((await x.call('start',{})).status,400);
  assert.equal((await x.call('start',{consent:true},'','https://other.test')).status,403);
  assert.equal((await x.call('invite',{})).status,401);
  await x.issue(x.invite);
  const a=await x.begin('one',x.invite);
  assert.match((await a.finish('')).location,/expired/);
  const ok=await a.finish(a.cookie);
  assert.equal(ok.location,origin+'/beta');
  assert.match((await a.finish(a.cookie)).location,/expired/);
  const b=await x.begin('two',x.invite);
  assert.match((await b.finish(b.cookie)).location,/invite/);
  const s=await x.login('one',null);
  assert.doesNotMatch(JSON.stringify(s.session),/access-one/);
  assert.doesNotMatch(x.sql.prepare('SELECT sealed FROM beta_sessions').get().sealed,/access-one/);
});
test('two accounts can share a date but cannot read, change, delete or publish each other’s drafts',async t=>{
  const x=setup(t),a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  const {row}= (await a.save('Private to one')).data;
  assert.equal((await b.save('Private to two')).status,200);
  assert.equal((await a.save('Duplicate')).status,409);
  const list=await b.act('calendar',{month,member:'one'});
  assert.deepEqual(list.data.posts.map(p=>p.body),['Private to two']);
  for(const action of ['save','remove','publish']){
    const res=await b.act(action,{...row,member:'one',confirm:true,visual:'none'});
    assert.equal(res.status,409);
  }
  assert.equal((await b.act('publish',{...row,tag:a.session.data.tag,visual:'none',confirm:true})).status,403);
  assert.equal(x.sends.length,0);
});
test('only explicit Publish now can send the saved version using the logged-in member token once',async t=>{
  const x=setup(t),a=await x.login('one'),{row}=(await a.save('Reviewed')).data;
  const post={...row,body:'spoof',member:'other',visual:'none'};
  await worker.scheduled({cron:'30 * * * *'},x.env);
  assert.equal((await a.act('publish',post)).status,400);
  assert.equal((await a.act('publish',{...post,confirm:true,version:0})).status,409);
  assert.equal(x.sends.length,0);
  const results=await Promise.all([1,2].map(()=>a.act('publish',{...post,confirm:true})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(x.sends.length,1);
  const {auth,body}=x.sends[0];
  assert.equal(auth,'Bearer access-one');
  assert.equal(body.author,'urn:li:person:one');
  assert.equal(body.specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text,'Reviewed');
});
test('uncertain delivery is locked and cannot be resent',async t=>{
  const x=setup(t),a=await x.login('one'),{row}=(await a.save('Once')).data;
  x.fail();
  const post={...row,visual:'none',confirm:true};
  assert.equal((await a.act('publish',post)).status,502);
  assert.equal((await a.act('publish',post)).status,409);
  assert.equal((await a.act('calendar',{month})).data.posts[0].status,'unconfirmed');
  assert.equal(x.sends.length,1);
});
test('LinkedIn rejection identifies reconnect and keeps the draft editable',async t=>{
  const x=setup(t),a=await x.login('one'),{row}=(await a.save('Review again')).data;
  globalThis.fetch.mock.mockImplementation(async()=>new Response('private provider details',{status:401}));
  const result=await a.act('publish',{...row,visual:'none',confirm:true});
  assert.equal(result.status,502);
  assert.match(result.data.error,/Reconnect LinkedIn/);
  assert.doesNotMatch(result.data.error,/private provider details/);
  assert.equal((await a.act('calendar',{month})).data.posts[0].status,'draft');
});
test('image registration rejection reports image access and leaves draft editable',async t=>{
  const x=setup(t),a=await x.login('one');
  const {row}=(await a.act('save',{day,mode:'auto',body:'Image draft'})).data;
  const visual=Buffer.from('89504e470d0a1a0a0000000d49484452000004b0000002f8'+'00'.repeat(200)+'0000000049454e44ae426082','hex').toString('base64');
  globalThis.fetch.mock.mockImplementation(async()=>new Response('',{status:403}));
  const result=await a.act('publish',{...row,visual,confirm:true});
  assert.equal(result.status,502);
  assert.match(result.data.error,/image access/);
  assert.equal((await a.act('calendar',{month})).data.posts[0].status,'draft');
});
test('an image draft requires the preview and uploads those exact bytes with the same member token',async t=>{
  const x=setup(t),a=await x.login('one');
  const {row}=(await a.act('save',{day,mode:'auto',body:'Picture'})).data;
  const visual=Buffer.from('89504e470d0a1a0a0000000d49484452000004b0000002f8'+'00'.repeat(200)+'0000000049454e44ae426082','hex').toString('base64');
  assert.equal((await a.act('publish',{...row,confirm:true,visual:'none'})).status,409);
  assert.equal((await a.act('publish',{...row,confirm:true,visual})).status,200);
  assert.deepEqual(x.uploads,[{auth:'Bearer access-one',data:visual}]);
  assert.equal(x.sends[0].body.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory,'IMAGE');
});
test('post types and defaults follow each member and guide the AI without publishing',async t=>{
  const x=setup(t),a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  const draft={day,mode:'auto',body:'My first workshop',topic:'story'};
  const {row}=(await a.act('save',draft)).data;
  assert.equal(row.topic,'story');
  assert.equal((await a.act('calendar',{month:'2027-02'})).data.defaultType,'story');
  assert.equal((await b.act('calendar',{month})).data.defaultType,'custom');
  assert.equal((await b.act('save',{...draft,topic:'constructor'})).status,400);
  assert.equal((await a.act('save',{...row,topic:'opinion'})).data.row.topic,'opinion');
  assert.equal((await a.act('calendar',{month})).data.posts[0].topic,'opinion');
  let prompt,material;
  x.env.AI={run:async(_,req)=>{
    prompt=req.messages[0].content;material=JSON.parse(req.messages[1].content);
    return {response:'I hosted a workshop.'};
  }};
  const input={notes:'I hosted a workshop. https://example.org/event',topic:'story',perspective:'For teachers'};
  const output=await a.act('write',input);
  assert.equal(output.status,200);
  assert.match(prompt,/first-person story/);
  assert.doesNotMatch(prompt,/backend developers|breakdown/);
  assert.equal(material.perspective,input.perspective);
  assert.match(output.data.body,/Source: https:\/\/example.org\/event/);
  assert.equal(x.sends.length,0);
});
test('member news research supplies first-party facts to AI and attaches the source',async t=>{
  const x=setup(t),a=await x.login('one');
  const url='https://github.blog/changelog/example/';
  globalThis.fetch.mock.mockImplementation(async feed=>new Response(feed.includes('github')?
    '<rss><item><title>Database release</title><link>'+url+'</link><pubDate>'+
    new Date(Date.now()-60000).toUTCString()+'</pubDate><description>'+
    'A database feature is now available. '.repeat(6)+'</description></item></rss>':'<rss/>'));
  let calls=0;
  x.env.AI={run:async(model,request)=>{
    calls++;
    assert.equal(model,'@cf/openai/gpt-oss-120b');
    assert.match(request.messages[1].content,/Database release/);
    return {response:'A database feature is now available.'};
  }};
  const result=await a.act('write',{topic:'news',notes:'',research:true});
  assert.equal(result.status,200);
  assert.equal(calls,1);
  assert.match(result.data.body,/Source: https:\/\/github.blog\/changelog\/example\//);
  assert.equal(x.sends.length,0);
});
test('generated visual plans survive saving and calendar review',async t=>{
  const x=setup(t),a=await x.login('one');
  const visual={kind:'comparison',title:'Cache freshness and load',steps:[
    {label:'Long expiry',detail:'Fewer refreshes, more stale values.'},
    {label:'Short expiry',detail:'Fresher values, more reads.'}
  ]};
  x.env.AI={run:async()=>({response:JSON.stringify({body:'Cache expiry changes read traffic.',visual})})};
  const generated=await a.act('write',{topic:'knowledge',notes:'Redis cache expiry trades freshness for database reads.'});
  assert.deepEqual(generated.data.visual,visual);
  const saved=await a.act('save',{day,topic:'knowledge',mode:'auto',body:generated.data.body,visualPlan:generated.data.visual});
  assert.deepEqual(JSON.parse(saved.data.row.visual_plan),visual);
  const calendar=await a.act('calendar',{month});
  assert.deepEqual(JSON.parse(calendar.data.posts[0].visual_plan),visual);
});
test('expired session cleanup never publishes',async t=>{
  const x=setup(t),a=await x.login('one');
  await a.save('Keep this');
  x.sql.exec('UPDATE beta_sessions SET expires=1');
  assert.equal((await a.act('calendar',{month})).status,401);
  await worker.scheduled({cron:'30 * * * *'},x.env);
  assert.equal(x.sql.prepare('SELECT count(*) AS n FROM beta_sessions').get().n,0);
  assert.equal(x.sql.prepare('SELECT count(*) AS n FROM beta_posts').get().n,1);
  assert.equal(x.sends.length,0);
});
test('sign-out deletes a token, deletion removes drafts and all sessions of that user only',async t=>{
  const x=setup(t),a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  await a.save('Remove');
  await b.save('Preserve');
  await a.act('logout');
  assert.equal((await a.act('calendar',{month})).status,401);
  const again=await x.login('one',null);
  await again.act('disconnect',{confirm:true});
  assert.equal((await again.act('calendar',{month})).status,401);
  assert.equal(x.sql.prepare('SELECT count(*) AS n FROM beta_posts').get().n,1);
  assert.equal((await b.act('calendar',{month})).data.posts[0].body,'Preserve');
});
test('admin screens and scripts require a live owner session even on a direct visit',async t=>{
  const x=setup(t),member=await x.login('visitor');
  const raw='d'.repeat(64), cookie='__Host-studio='+raw;
  const id=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('hex');
  x.sql.prepare("INSERT INTO studio_auth(id,kind,expires) VALUES(?,'session',?)").run(id,Date.now()+60000);
  x.env.ASSETS={fetch:()=>new Response('private script')};
  const get=(path,session)=>worker.fetch(new Request(origin+'/beta/'+path,{headers:{cookie:session}}),x.env);
  for(const session of ['',member.cookie]){
    for(const path of ['members','invites']){
      const response=await get(path,session);
      assert.equal(response.status,303);
      assert.equal(response.headers.get('Location'),origin+'/admin/login');
      assert.equal(response.headers.get('Cache-Control'),'no-store');
    }
    assert.equal((await get('tools.js',session)).status,404);
  }
  assert.match(await (await get('',member.cookie)).text(),/src="\/beta.js"/);
  for(const path of ['members','invites']){
    assert.match(await (await get(path,cookie)).text(),/src="\/beta\/tools.js"/);
  }
  assert.equal(await (await get('tools.js',cookie)).text(),'private script');
  x.sql.exec("UPDATE studio_auth SET expires=0 WHERE kind='session'");
  assert.equal((await get('members',cookie)).status,303);
  assert.equal((await get('tools.js',cookie)).status,404);
});
test('only the owner can list members, with minimal fields and no content or secrets',async t=>{
  const x=setup(t);
  const raw='c'.repeat(64), cookie='__Host-studio='+raw;
  const id=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('hex');
  x.sql.prepare("INSERT INTO studio_auth(id,kind,expires) VALUES(?,'session',?)").run(id,Date.now()+60000);
  const view=async()=>(await x.call('members',{},cookie)).data;
  assert.equal((await x.call('members',{})).status,401);
  assert.equal((await view()).total,0);
  assert.equal((await x.call('start',{consent:true})).status,400);
  const a=await x.login('one'),b=await x.login('two','b'.repeat(64));
  assert.equal((await a.act('members')).status,401);
  await x.issue('d'.repeat(64));
  const {row}=(await a.save('Private content')).data;
  await a.act('publish',{...row,confirm:true,visual:'none'});
  await b.act('logout');
  const data=await view();
  assert.deepEqual([data.total,data.signedIn,data.invitations],[2,1,1]);
  const account=data.members.find(m=>m.name==='Member one');
  assert.equal(account.signedIn,true);
  assert.equal(account.published,1);
  assert.deepEqual(Object.keys(account).sort(),['joined','lastLogin','lastSeen','name','number','published','ref','revokedAt','signedIn']);
  assert.doesNotMatch(JSON.stringify(data),/Private content|access-one|sealed|admission/);
  assert.doesNotMatch(x.sql.prepare('SELECT display_name FROM beta_directory').get().display_name,/Member/);
  await a.act('disconnect',{confirm:true});
  assert.equal((await view()).total,1);
  assert.equal(x.sql.prepare('SELECT COUNT(*) AS n FROM beta_directory').get().n,1);
  x.sql.exec("DELETE FROM studio_auth WHERE kind='session'");
  assert.equal((await x.call('members',{},cookie)).status,401);
});

test('general writing accepts a short topic and uses the selected post type',async t=>{
  const x=setup(t),a=await x.login('one');
  let prompt,material;
  x.env.AI={run:async(_model,request)=>{
    if(!prompt){
      prompt=request.messages[0].content;
      material=JSON.parse(request.messages[1].content);
    }
    return {response:JSON.stringify({body:'Practice explaining design trade-offs aloud.',visual:null})};
  }};
  const result=await a.act('write',{topic:'career',notes:'Big tech interviews'});
  assert.equal(result.status,200);
  assert.match(prompt,/Career advice/);
  assert.match(prompt,/general knowledge/);
  assert.equal(material.notes,'Big tech interviews');
});

async function admin(x){
  const raw='f'.repeat(64),cookie='__Host-studio='+raw;
  const id=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('hex');
  x.sql.prepare("INSERT INTO studio_auth(id,kind,expires) VALUES(?,'session',?)").run(id,Date.now()+60000);
  const list=async()=>(await x.call('members',{},cookie)).data;
  const find=async name=>(await list()).members.find(m=>m.name==='Member '+name);
  const manage=(m,operation,extra={})=>x.call('access',{number:m.number,ref:m.ref,operation,confirm:true,...extra},cookie);
  return {cookie,list,find,manage};
}

test('every Studio action enforces the expected session and origin',async t=>{
  const x=setup(t);
  x.env.STUDIO_PUBLIC_SIGNUP='true';
  const member=await x.login('accessMatrix',null),owner=await admin(x);
  const routes={
    member:['calendar','profile','posts','schedule','save','remove','publish','schedule-post','unschedule',
      'write','ai-status','ai-request','ai-extra-request','resume-review','career-facts','logout','disconnect','email-bind-request','email-bind-verify']
      .map(action=>'/beta/'+action),
    owner:[...['invite','members','access','ai-manage'].map(action=>'/beta/'+action),
      ...['list','schedule','generate','image','create','edit','approve','reject','withdraw','run-test-draft'].map(action=>'/api/'+action)]
  };
  const request=(path,{session='',site=origin,method='POST',body={}}={})=>worker.fetch(new Request(origin+path,{
    method,headers:{Origin:site,Cookie:session,'Content-Type':'application/json'},
    body:method==='POST'?JSON.stringify(body):undefined
  }),x.env);
  for(const [required,paths] of Object.entries(routes)){
    for(const path of paths){
      const wrongRole=required==='owner'?member.cookie:owner.cookie;
      assert.equal((await request(path)).status,401,path+' anonymous');
      assert.equal((await request(path,{session:wrongRole})).status,401,path+' wrong role');
      assert.equal((await request(path,{session:member.cookie+'; '+owner.cookie,site:'https://example.test'})).status,403,path+' foreign origin');
      const actual=await request(path,{method:'GET'});
      if(path==='/beta/members'){
        assert.equal(actual.status,303,path+' GET');
        assert.equal(new URL(actual.headers.get('location')).pathname,'/admin/login');
      }else{
        assert.equal(actual.status,path==='/api/list'?401:403,path+' GET');
      }
    }
  }
  const sessionBefore=await request('/beta/profile',{session:member.cookie,body:{tag:member.session.data.tag}});
  assert.equal(sessionBefore.status,200);
  assert.equal((await request('/beta/profile',{session:member.cookie,body:{tag:'invalid'}})).status,403);
  assert.equal((await request('/beta/resume-review',{session:member.cookie,body:{
    tag:member.session.data.tag,text:'Sample resume details. '.repeat(9),target:'Backend Engineer',level:'Mid'
  }})).status,403);
  assert.equal((await request('/beta/start',{body:{consent:true,notice:'directory-v1',connect:true}})).status,401);
  assert.equal((await request('/beta/start',{body:{consent:true,notice:'directory-v1'}})).status,200);
  const invalidCallback=await request('/beta/callback',{method:'GET'});
  assert.equal(invalidCallback.status,303);
  assert.equal(new URL(invalidCallback.headers.get('location')).searchParams.get('notice'),'expired');
  assert.ok(invalidCallback.headers.getSetCookie().every(cookie=>cookie.includes('Max-Age=0')));
  assert.equal(x.sends.length,0);
});

test('public signup and OTP routes issue no session before verification',async t=>{
  const x=setup(t);
  const queued=[];
  Object.assign(x.env,{STUDIO_PUBLIC_SIGNUP:'true',STUDIO_OWNER:'owner@example.test',
    UPSTASH_REDIS_REST_URL:'https://redis.example.test',UPSTASH_REDIS_REST_TOKEN:'test-token',
    STUDIO_OTP_RESEND_KEY:'test-key',STUDIO_OTP_FROM:'otp@example.test',OTP_QUEUE:{async send(body){queued.push(body)}}});
  x.env.ASSETS={fetch:async()=>new Response('<html>Studio shell</html>')};
  const request=(path,method='GET',body)=>worker.fetch(new Request(origin+path,{
    method,headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),x.env);
  for(const path of ['/','/login','/signup','/beta','/beta/privacy','/admin/login'])
    assert.equal((await request(path)).status,200,path);
  for(const path of ['/admin','/beta/members','/beta/invites','/beta/ai-requests']){
    const response=await request(path);
    assert.ok([302,303].includes(response.status),path);
    assert.equal(new URL(response.headers.get('location')).pathname,'/admin/login',path);
  }
  assert.equal((await request('/beta/tools.js')).status,404);
  for(const path of ['/beta/email-request','/api/request'])
    assert.equal((await request(path,'POST',{email:'invalid'})).status,400,path);
  for(const path of ['/beta/email-verify','/api/verify']){
    const response=await request(path,'POST',{code:'12345678'});
    assert.equal(response.status,401,path);
    assert.deepEqual(response.headers.getSetCookie(),[],path);
  }
  const logout=await request('/api/logout','POST',{});
  assert.equal(logout.status,200);
  assert.ok(logout.headers.getSetCookie().every(cookie=>cookie.includes('Max-Age=0')));
  assert.equal(queued.length,0);
});

test('only the owner can revoke, restore or remove access with explicit confirmation',async t=>{
  const x=setup(t),a=await x.login('one'),owner=await admin(x),m=await owner.find('one');
  for(const operation of ['revoke','restore','remove']){
    const request={operation,number:m.number,ref:m.ref,confirm:true,confirmation:'REMOVE'};
    assert.equal((await x.call('access',request)).status,401);
    assert.equal((await a.act('access',request)).status,401);
    assert.equal((await x.call('access',request,owner.cookie,'https://example.org')).status,403);
    assert.equal((await owner.manage(m,operation,{confirm:false})).status,400);
  }
  assert.equal((await owner.manage(m,'remove')).status,400);
  assert.equal((await owner.manage(m,'revoke',{ref:'wrong'})).status,409);
  assert.equal((await owner.manage(m,'restore')).status,409);
  assert.equal((await owner.find('one')).signedIn,true);
});

test('revocation clears all sessions and prevents OAuth re-entry until restored',async t=>{
  const x=setup(t),a=await x.login('one'),other=await x.login('two','b'.repeat(64));
  const second=await x.login('one',null),owner=await admin(x),m=await owner.find('one');
  const {row}=(await a.save('Preserve this draft')).data;
  const pending=await x.begin('one');
  assert.equal((await owner.manage(m,'revoke')).status,200);
  assert.equal((await owner.list()).revoked,1);
  assert.equal((await owner.list()).signedIn,1);
  assert.equal(x.sql.prepare("SELECT COUNT(*) AS n FROM beta_sessions WHERE member='one'").get().n,0);
  for(const device of [a,second]){
    assert.equal((await device.act('calendar',{month})).status,401);
    assert.equal((await device.act('publish',{...row,visual:'none',confirm:true})).status,401);
  }
  assert.equal((await pending.finish(pending.cookie)).location,origin+'/beta?notice=revoked');
  const fresh='d'.repeat(64);
  await x.issue(fresh);
  const attempt=await x.begin('one',fresh);
  assert.equal((await attempt.finish(attempt.cookie)).location,origin+'/beta?notice=revoked');
  const blocked=await owner.find('one');
  assert.equal(blocked.name,m.name);assert.equal(blocked.lastLogin,m.lastLogin);
  assert.equal(blocked.signedIn,false);assert.ok(blocked.revokedAt);
  assert.equal((await owner.manage(m,'remove',{confirmation:'REMOVE'})).status,409);
  assert.equal((await other.save('Other account')).status,200);
  assert.equal((await owner.manage(blocked,'restore')).status,200);
  assert.equal((await a.act('calendar',{month})).status,401);
  const back=await x.login('one',null);
  assert.equal(back.session.data.posts[0].body,'Preserve this draft');
  assert.equal(x.sends.length,0);
});

test('removal deletes only the selected workspace and stale references cannot remove a new account',async t=>{
  const x=setup(t),other=await x.login('two'),a=await x.login('one','b'.repeat(64)),owner=await admin(x);
  await a.save('Delete this');await other.save('Keep this');
  const m=await owner.find('one'),remove=()=>owner.manage(m,'remove',{confirmation:'REMOVE'});
  assert.equal((await remove()).status,200);
  for(const table of ['beta_posts','beta_directory','beta_sessions','beta_members']){
    assert.deepEqual(x.sql.prepare('SELECT member FROM '+table).all().map(r=>r.member),['two']);
  }
  assert.equal((await a.act('calendar',{month})).status,401);
  const attempt=await x.begin('one');
  assert.equal((await attempt.finish(attempt.cookie)).location,origin+'/beta?notice=invite');
  const back=await x.login('one','c'.repeat(64));
  assert.equal(back.session.data.posts.length,0);
  assert.equal((await owner.find('one')).number,m.number);
  assert.equal((await remove()).status,409);
  assert.equal((await owner.list()).total,2);
  assert.equal((await other.act('calendar',{month})).data.posts[0].body,'Keep this');
});

test('public email signup queues delivery, permits manual drafts, and requires LinkedIn for sharing',async t=>{
  const x=setup(t),store=new Map(),queue=[];
  let email;
  const linkedin=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url==='https://api.resend.com/emails'){
      assert.equal(options.redirect,'manual');
      assert.match(options.headers['idempotency-key'],/^studio-(otp|ai-request)\//);
      email=JSON.parse(options.body);
      return Response.json({id:'queued-email'});
    }
    if(url!=='https://redis.example.test')return linkedin(url,options);
    const [command,...args]=JSON.parse(options.body);
    let result;
    if(command==='SET'){
      result=args.includes('NX')&&store.has(args[0])?null:'OK';
      if(result)store.set(args[0],args[1]);
    }else if(command==='GET')result=store.get(args[0])??null;
    else if(command==='DEL'){for(const key of args)store.delete(key);result=1}
    else if(command==='EVAL'){
      const [script,count,codeKey,mailKey,...values]=args;
      assert.equal(count,2);
      if(script.includes('ARGV[3]')){
        const record=JSON.parse(store.get(codeKey)||'null');
        if(record&&record.purpose===values[0]&&record.secret===values[1]){
          result=JSON.stringify(record);store.delete(codeKey);store.delete(mailKey);
        }else result=null;
      }else{store.set(codeKey,values[0]);store.set(mailKey,values[1]);result=1}
    }else throw Error('Unrecognized Redis command');
    return Response.json({result});
  });
  Object.assign(x.env,{STUDIO_PUBLIC_SIGNUP:'true',STUDIO_AI_MONTHLY_LIMIT:'9',
    STUDIO_OWNER:'owner@example.test',
    UPSTASH_REDIS_REST_URL:'https://redis.example.test',UPSTASH_REDIS_REST_TOKEN:'mock',
    OTP_QUEUE:{async send(value){queue.push(value)}},STUDIO_OTP_RESEND_KEY:'mock',STUDIO_OTP_FROM:'otp@example.test'});
  const requested=await x.call('email-request',{email:'new@example.test',
    signup:{name:'Example Engineer',mobile:'+919876543210',role:'Backend Developer'},consent:true});
  assert.equal(requested.status,200);
  assert.equal(email,undefined);
  assert.equal(queue.length,1);
  assert.deepEqual(Object.keys(queue[0]),['id']);
  let ack=false;
  await worker.queue({messages:[{body:queue[0],ack(){ack=true},retry(){assert.fail('Unexpected retry')}}]},x.env);
  assert.equal(ack,true);
  const code=email.text.match(/Verification code: (\d{8})/)[1];
  const verified=await x.call('email-verify',{code},requested.cookies[0]);
  assert.equal(verified.status,200);
  assert.equal((await x.call('email-verify',{code},requested.cookies[0])).status,401);
  const memberCookie=verified.cookies[0];
  const calendar=await x.call('calendar',{month},memberCookie);
  assert.equal(calendar.data.name,'Example Engineer');
  assert.equal(calendar.data.connected,false);
  assert.equal(calendar.data.ai.status,'none');
  const act=(path,data={})=>x.call(path,{tag:calendar.data.tag,...data},memberCookie);
  const draft=(await act('save',{day,body:'An original manual post',mode:'none'})).data.row;
  const publish={id:draft.id,version:draft.version,visual:'none',confirm:true};
  assert.equal((await act('publish',publish)).status,403);
  assert.equal((await act('write',{notes:'How checkout retries work'})).status,403);
  assert.equal((await act('ai-request',{reason:'Review my resume and plan technical articles.'})).status,200);
  assert.equal(queue.length,2);
  assert.deepEqual(Object.keys(queue[1]),['aiRequest']);
  await worker.queue({messages:[{body:queue[1],ack(){},retry(){assert.fail('Unexpected notification retry')}}]},x.env);
  assert.deepEqual(email.to,['owner@example.test']);
  assert.match(email.html,/Example Engineer/);
  assert.match(email.html,/Review my resume and plan technical articles/);
  assert.match(email.html,/\/beta\/ai-requests/);
  assert.equal(x.sql.prepare('SELECT COUNT(*) AS count FROM beta_ai_notifications').get().count,0);
  assert.equal((await act('ai-manage')).status,401);
  assert.equal((await act('save',{id:draft.id,version:draft.version,day,body:'Still allowed to edit while pending',mode:'none'})).status,200);

  const started=await act('start',{connect:true,consent:true,notice:'directory-v1'});
  const state=new URL(started.data.url).searchParams.get('state');
  const linked=await x.call('callback?code=external&state='+state,undefined,started.cookies[0]);
  assert.equal(linked.location,origin+'/beta');
  const connected=await x.call('calendar',{month},linked.cookies[1]);
  assert.equal(connected.data.connected,true);
  assert.equal(connected.data.posts[0].id,draft.id);
  const profile=await x.call('profile',{tag:connected.data.tag},linked.cookies[1]);
  assert.equal(profile.status,200);
  assert.equal(profile.data.activity.length,30);
  assert.equal(profile.data.totals.save,2);
  assert.equal(profile.data.streak,1);
  const current=connected.data.posts[0];
  const published=await x.call('publish',{...publish,version:current.version,tag:connected.data.tag},linked.cookies[1]);
  assert.equal(published.status,200,JSON.stringify(published.data));
  assert.equal(x.sends[0].body.author,'urn:li:person:external');

  const owner=await admin(x);
  const requests=await x.call('ai-manage',{page:0},owner.cookie);
  assert.equal(requests.status,200,JSON.stringify(requests.data));
  const grant=requests.data.requests[0];
  const approval=await x.call('ai-manage',{member:grant.member,updated:grant.updated,status:'approved',allowance:3},owner.cookie);
  assert.equal(approval.status,200);
  const resume='Backend Developer. Built a Go service to accept and validate checkout requests. Used PostgreSQL transactions and a checkout key to prevent duplicate orders.';
  let calls=0;
  x.env.AI={async run(){if(++calls===1)return {response:'{"ratings":['};return {response:JSON.stringify({
    currentRole:'Backend Developer',targetRole:'Backend Engineer',level:'Mid',ratings:[4,3,3,3,4,2],
    summary:'The resume shows relevant backend work and needs clearer evidence of scope.',
    assessments:Array.from({length:6},()=>({reason:'The resume describes checkout work.',quote:'Built a Go service',
      nextStep:'Explain ownership of the checkout operation.'})),
    strengths:[{heading:'Concrete implementation',quote:'Built a Go service',why:'Names what was delivered.'},
      {heading:'Unverifiable claim',quote:'I led ten engineers',why:'This was not in the resume.'}],
    findings:[{heading:'Explain the scope',quote:'Used PostgreSQL transactions and a checkout key to prevent duplicate orders.',
      category:5,priority:'high',issue:'The scope is unclear.',why:'Readers need context.',
      fix:'Name the operation and write down the failure case.',rewrite:''}]
  })}}};
  const review=()=>x.call('resume-review',{text:resume,target:'Backend Engineer',level:'Mid',tag:connected.data.tag},linked.cookies[1]);
  const report=await review();
  assert.equal(report.status,200,JSON.stringify(report.data));
  assert.equal(report.data.score,80);
  assert.equal(report.data.rubric,'studio-resume-v2');
  assert.equal(report.data.breakdown.length,6);
  assert.equal(report.data.breakdown[5].points,10);
  assert.equal(report.data.findings[0].priority,'high');
  assert.equal(report.data.strengths.length,1);
  assert.equal((await review()).status,429);
  assert.equal(calls,2);
});

test('extra AI requests require approval and add at most 20 units for the current month',async t=>{
  const x=setup(t),queue=[],emails=[],linkedin=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url!=='https://api.resend.com/emails')return linkedin(url,options);
    emails.push(JSON.parse(options.body));
    return Response.json({id:'extra-ai-email'});
  });
  Object.assign(x.env,{STUDIO_PUBLIC_SIGNUP:'true',STUDIO_AI_MONTHLY_LIMIT:'9',STUDIO_OWNER:'owner@example.test',
    STUDIO_OTP_RESEND_KEY:'mock',STUDIO_OTP_FROM:'otp@example.test',OTP_QUEUE:{async send(body){queue.push(body)}}});
  const member=await x.login('extraMember',null),owner=await admin(x);
  const manage=data=>x.call('ai-manage',data,owner.cookie);
  const request=units=>member.act('ai-extra-request',{units,reason:'I need more units to review revisions to my resume.'});
  const name=x.sql.prepare('SELECT member FROM beta_members').get().member;
  assert.equal((await request(8)).status,409);
  x.sql.prepare("INSERT INTO beta_ai_grants VALUES(?,'approved','Original request',3,?)").run(name,Date.now());
  assert.equal((await request(21)).status,400);
  assert.equal((await request(1.5)).status,400);
  assert.equal((await request(8)).status,200);
  assert.equal((await request(8)).status,409);
  assert.equal(queue.length,1);
  const pending=(await manage({filter:'extra'})).data;
  assert.equal(pending.pendingExtra,1);
  assert.equal(pending.requests[0].extraUnits,8);
  const extraRequest=pending.requests[0].extraRequest;
  assert.equal(queue[0].aiExtraRequest,extraRequest);
  const message={body:queue[0],ack(){},retry(){assert.fail('Unexpected notification retry')}};
  await worker.queue({messages:[message]},x.env);
  await worker.queue({messages:[message]},x.env);
  assert.equal(emails.length,1);
  assert.deepEqual(emails[0].to,['owner@example.test']);
  assert.match(emails[0].html,/8 extra AI units/);
  assert.match(emails[0].html,/review revisions to my resume/);
  const approve=extraRequest=>manage({extraRequest,status:'approved'});
  assert.equal((await member.act('ai-manage',{extraRequest,status:'approved'})).status,401);
  assert.equal(await reserveAI(x.env,name,4),false);
  assert.equal(await reserveAI(x.env,name,3),true);
  assert.equal((await approve(extraRequest)).status,409);
  x.env.STUDIO_AI_MONTHLY_LIMIT='30';
  assert.equal((await approve(extraRequest)).status,200);
  assert.equal((await approve(extraRequest)).status,409);
  const profile=(await member.act('profile')).data.ai;
  assert.equal(profile.allowance,11);
  assert.equal(profile.extra.available,12);
  assert.equal(await reserveAI(x.env,name,8),true);
  assert.equal((await request(13)).status,409);
  assert.equal((await request(12)).status,200);
  const second=(await manage({filter:'extra'})).data.requests[0].extraRequest;
  assert.equal((await manage({extraRequest:second,status:'declined'})).status,200);
  assert.equal((await request(12)).status,409);
  x.sql.prepare("UPDATE beta_ai_extra_usage SET updated=updated-86400001 WHERE request_id=?").run(second);
  assert.equal((await request(12)).status,200);
  const third=(await manage({filter:'extra'})).data.requests[0].extraRequest;
  assert.equal((await approve(third)).status,200);
  assert.equal((await request(1)).status,409);
  assert.equal((await member.act('profile')).data.ai.allowance,23);
  x.sql.prepare("UPDATE beta_ai_extra_usage SET month='2000-01'").run();
  assert.equal((await member.act('profile')).data.ai.allowance,3);
});

test('public LinkedIn signup requires no invitation and starts with no AI grant',async t=>{
  const x=setup(t);
  x.env.STUDIO_PUBLIC_SIGNUP='true';
  const user=await x.login('publicMember',null);
  assert.equal(user.session.data.connected,true);
  assert.equal(user.session.data.ai.status,'none');
});

test('public OTP reports a Redis credential failure without logging request data',async t=>{
  const x=setup(t);
  Object.assign(x.env,{STUDIO_PUBLIC_SIGNUP:'true',UPSTASH_REDIS_REST_URL:' https://redis.example.test ',
    UPSTASH_REDIS_REST_TOKEN:' fake-private-token ',STUDIO_OTP_RESEND_KEY:'private-resend-key',
    STUDIO_OTP_FROM:'otp@example.test',OTP_QUEUE:{async send(){assert.fail('Queue must not run')}}});
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://redis.example.test');
    assert.equal(options.redirect,'manual');
    assert.equal(options.headers.authorization,'Bearer fake-private-token');
    return Response.json({error:'WRONGPASS fake-private-token'},{status:401});
  });
  const warn=t.mock.method(console,'warn',()=>{});
  const result=await x.call('email-request',{email:'private-user@example.test'});
  assert.equal(result.status,503);
  assert.deepEqual(warn.mock.calls.map(call=>call.arguments),[['studio_otp_failure',{
    action:'email-request',stage:'redis_set',reason:'invalid_credentials',upstreamStatus:401
  }]]);
});

test('public OTP stops on a Redis redirect without forwarding credentials',async t=>{
  const x=setup(t);
  Object.assign(x.env,{STUDIO_PUBLIC_SIGNUP:'true',UPSTASH_REDIS_REST_URL:'https://redis.example.test',
    UPSTASH_REDIS_REST_TOKEN:'test-token',STUDIO_OTP_RESEND_KEY:'test-resend-key',
    STUDIO_OTP_FROM:'otp@example.test',OTP_QUEUE:{async send(){assert.fail('Queue must not run')}}});
  const fetch=t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'https://redis.example.test');
    assert.equal(options.redirect,'manual');
    return new Response(null,{status:307,headers:{Location:'https://other.example.test'}});
  });
  const warn=t.mock.method(console,'warn',()=>{});
  const result=await x.call('email-request',{email:'member@example.test'});
  assert.equal(result.status,503);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(warn.mock.calls[0].arguments[1].upstreamStatus,307);
});
