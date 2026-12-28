import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.js';

function setup(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec(readFileSync('schema.sql','utf8'));
  sql.exec(readFileSync('schedules.sql','utf8'));
  sql.exec("CREATE TABLE reviews (id TEXT PRIMARY KEY,day TEXT,topic TEXT,member TEXT,test INTEGER,token_hash TEXT,deadline INTEGER,source TEXT,body TEXT,visual TEXT,visual_mode TEXT DEFAULT 'auto',version INTEGER DEFAULT 1,state TEXT DEFAULT 'pending');");
  sql.exec('CREATE UNIQUE INDEX one_live_review ON reviews(day) WHERE test=0');
  sql.exec("CREATE TABLE used_topics(member TEXT,day TEXT,topic TEXT,title TEXT,url TEXT, UNIQUE(member,title), UNIQUE(member,url))");
  let now=Date.parse('2026-12-27T15:00:00+05:30'),code='';
  t.mock.method(Date,'now',()=>now);
  function prepare(q){
    const stmt=sql.prepare(q);
    function bind(...args){return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>stmt.run(...args),batch(){
      if(stmt.columns().length)return {results:stmt.all(...args)};
      return {meta:stmt.run(...args)};
    }}}
    return {...bind(),bind};
  }
  const store=new Map(),queue=[];
  const entry=key=>{
    const value=store.get(key);
    return value?.expires>now?value.data:null;
  };
  const put=(key,data,seconds=600)=>store.set(key,{data,expires:now+1000*seconds});
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url==='https://api.resend.com/emails'){
      const mail=JSON.parse(options.body);
      assert.deepEqual(mail.to,[env.STUDIO_OWNER]);
      assert.equal(mail.subject,'Your Studio admin sign-in code');
      code=mail.text.match(/Verification code: (\d{8})/)[1];
      return Response.json({id:'test-mail'});
    }
    assert.equal(url,'https://redis.example.test');
    const [command,...args]=JSON.parse(options.body);
    let result;
    if(command==='SET'){
      result=entry(args[0])?null:'OK';
      if(result)put(args[0],args[1],args[4]);
    }else if(command==='GET')result=entry(args[0]);
    else if(command==='DEL'){for(const key of args)store.delete(key);result=1}
    else{
      assert.equal(command,'EVAL');
      const [script,,codeKey,mailKey,...values]=args;
      if(script.includes('ARGV[3]')){
        const record=JSON.parse(entry(codeKey)||'null');
        result=null;
        if(record&&record.purpose===values[0]){
          if(record.secret===values[1])result=JSON.stringify(record);
          if(result||++record.attempts>=5){store.delete(codeKey);store.delete(mailKey)}
          else store.get(codeKey).data=JSON.stringify(record);
        }
      }else{put(codeKey,values[0]);put(mailKey,values[1]);result=1}
    }
    return Response.json({result});
  });
  const env={DB:{prepare,batch:stmts=>stmts.map(s=>s.batch())},STUDIO_MEMBER:'owner',STUDIO_OWNER:'private@example.org',
    BETA_SESSION_KEY:btoa('a'.repeat(32)),UPSTASH_REDIS_REST_URL:'https://redis.example.test',
    UPSTASH_REDIS_REST_TOKEN:'test-token',STUDIO_OTP_RESEND_KEY:'test-resend-key',STUDIO_OTP_FROM:'otp@example.test',
    OTP_QUEUE:{async send(value){queue.push(value)}},
    AI:{run:async(model,request)=>{
      assert.equal(model,'@cf/openai/gpt-oss-120b');
      return {response:request.messages[0].content.includes('PASS')?'PASS':'Generated draft for review'};
    }}};
  const origin='https://studio.adityakr1108.tech';
  async function call(action,data,cookie='',from=origin){
    const req=new Request(origin+'/api/'+action,{method:data?'POST':'GET',headers:{Origin:from,Cookie:cookie,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});
    const response=await worker.fetch(req,env);
    const cookies=response.headers.getSetCookie();
    return {code:response.status,cookie:cookies[0]?.split(';')[0],cookies,data:await response.json()};
  }
  const request=async()=>{
    const response=await call('request',{email:env.STUDIO_OWNER});
    assert.equal(response.code,200);
    assert.equal(queue.length,1);
    await worker.queue({messages:[{body:queue.shift(),ack(){},retry(){assert.fail('Unexpected retry')}}]},env);
    return response.cookie;
  };
  const signIn=async()=>{const token=await request();return call('verify',{code},token)};
  return {env,call,request,signIn,code:()=>code,sql,advance:n=>{now+=n}};
}
test('owner times are in IST, can cross UTC midnight and keep saved deadlines',async t=>{
  const x=setup(t),{cookie}=await x.signIn();
  const initial=(await x.call('list',null,cookie)).data.plan;
  const plan={...initial,hour:0,minute:10,publishMinutes:47};
  for(const invalid of [{publishMinutes:10},{minute:60},{publishMinutes:1440},{hour:1}]){
    assert.equal((await x.call('schedule',{plan:{...plan,...invalid}},cookie)).code,400);
  }
  const update=await x.call('schedule',{plan},cookie);
  assert.equal(update.code,200);
  const day='2026-12-28',deadline=Date.parse(day+'T00:47:00+05:30');
  const {data:{row}}=await x.call('create',{day,body:'Scheduled on Monday'},cookie);
  assert.equal(row.topic,'knowledge');
  assert.equal(row.deadline,deadline);
  assert.equal((await x.call('schedule',{plan:{...update.data.plan,publishMinutes:861}},cookie)).code,200);
  assert.equal((await x.call('list',null,cookie)).data.posts[0].deadline,deadline);
});

test('owner schedule keeps default days and rejects stale or invalid updates',async t=>{
  const x=setup(t),{cookie}=await x.signIn();
  const plan=(await x.call('list',null,cookie)).data.plan;
  assert.equal(plan.paused,false);
  assert.equal(plan.days[4].context,'news');
  assert.equal((await x.call('schedule',{plan})).code,401);
  assert.equal((await x.call('schedule',{plan:{...plan,hour:9}},cookie)).code,400);
  const save=await x.call('schedule',{plan:{...plan,paused:true}},cookie);
  assert.equal(save.code,200);
  assert.equal((await x.call('list',null,cookie)).data.plan.paused,true);
  assert.equal((await x.call('schedule',{plan},cookie)).code,409);
});

test('only the owner can request the fixed private test draft workflow',async t=>{
  const x=setup(t),{cookie}=await x.signIn();
  assert.equal((await x.call('run-test-draft',{topic:'news'})).code,401);
  assert.equal((await x.call('run-test-draft',{topic:'news'},cookie)).code,503);
  x.env.STUDIO_GITHUB_ACTIONS_TOKEN='test-workflow-token';
  const dispatch=t.mock.method(globalThis,'fetch',async (url,request)=>{
    assert.equal(url,'https://api.github.com/repos/adityakr1108/linkedin-tech-scheduler/actions/workflows/linkedin.yml/dispatches');
    assert.equal(request.method,'POST');
    assert.equal(request.redirect,'manual');
    assert.equal(request.headers.authorization,'Bearer test-workflow-token');
    assert.deepEqual(JSON.parse(request.body),{ref:'main',inputs:{topic:'news',mode:'test-email'}});
    return new Response(null,{status:204});
  });
  assert.equal((await x.call('run-test-draft',{topic:'custom'},cookie)).code,400);
  assert.equal((await x.call('run-test-draft',{topic:'news'},cookie,'https://example.test')).code,403);
  const accepted=await x.call('run-test-draft',{topic:'news',mode:'live',ref:'other'},cookie);
  assert.equal(accepted.code,202);
  assert.deepEqual(accepted.data,{ok:true});
  assert.equal((await x.call('run-test-draft',{topic:'news'},cookie)).code,429);
  assert.equal(dispatch.mock.callCount(),1);
});

test('authenticates only the owner and only in the requesting browser',async t=>{
  const x=setup(t);
  assert.equal((await x.call('list')).code,401);
  assert.equal((await x.call('request',{email:'other@example.org'})).code,200);
  assert.equal(x.code(),'');
  const h=await x.request();
  assert.ok(x.code());
  assert.equal((await x.call('verify',{code:x.code()})).code,401);
  const signed=await x.call('verify',{code:x.code()},h);
  assert.equal(signed.code,200);
  assert.match(signed.cookies[0],/HttpOnly; Secure; Path=\/; SameSite=Strict/);
  assert.equal((await x.call('verify',{code:x.code()},h)).code,401);
  assert.equal((await x.call('list',null,signed.cookie)).code,200);
  assert.equal((await x.call('logout',{},signed.cookie)).code,200);
  assert.equal((await x.call('list',null,signed.cookie)).code,401);
});
test('codes expire and stop working after five failed attempts',async t=>{
  const x=setup(t), h=await x.request();
  for(let i=0;i<5;i++)await x.call('verify',{code:x.code()==='99999999'?'11111111':'99999999'},h);
  assert.equal((await x.call('verify',{code:x.code()},h)).code,401);
  x.advance(610000);
  const newer=await x.request();
  x.advance(610000);
  assert.equal((await x.call('verify',{code:x.code()},newer)).code,401);
});
test('protects changes against other origins, session expiry and missing authentication',async t=>{
  const x=setup(t),{cookie}=await x.signIn();
  assert.equal((await x.call('approve',{},cookie,'https://example.org')).code,403);
  assert.equal((await x.call('generate',{})).code,401);
  assert.equal((await x.call('generate',{notes:'Some source notes for my next post.'},cookie)).code,200);
  assert.equal((await x.call('generate',{notes:'Some source notes for my next post.'},cookie)).code,409);
  x.advance(43200001);
  assert.equal((await x.call('list',null,cookie)).code,401);
});
test('creates pending slots, prevents duplicates and requires new approval after every edit',async t=>{
  const x=setup(t),{cookie}=await x.signIn(),day='2026-12-28';
  const invoke=(action,input)=>x.call(action,{mode:'none',visual:'none',...input},cookie);
  const draft={day,body:'Initial copy',state:'approved'};
  assert.equal((await invoke('create',{...draft,day:'2026-12-26'})).code,400);
  const {data:{row}}=await invoke('create',draft);
  assert.equal(row.state,'pending');assert.equal(row.topic,'knowledge');assert.equal(row.token_hash,undefined);
  assert.equal((await invoke('create',draft)).code,409);
  assert.equal((await invoke('approve',{id:row.id,version:1,body:'Injected'})).data.row.body,draft.body);
  assert.equal((await invoke('edit',{id:row.id,version:2,body:'Revised'})).data.row.state,'pending');
  assert.equal((await invoke('approve',{id:row.id,version:1})).code,409);
  assert.equal((await invoke('approve',{id:row.id,version:3})).data.row.body,'Revised');
  assert.equal((await invoke('withdraw',{id:row.id,version:4})).data.row.state,'pending');
  assert.equal((await invoke('reject',{id:row.id,version:5})).data.row.state,'rejected');
  assert.equal((await invoke('approve',{id:row.id,version:6})).code,409);
  const future=(await invoke('create',{...draft,day:'2026-12-31'})).data.row;
  assert.equal(future.topic,'news');
  x.advance(86400000*4);
  const renewed=await x.signIn();
  assert.equal((await x.call('approve',{id:future.id,version:1,mode:'none',visual:'none'},renewed.cookie)).code,409);
});

test('manual post types do not alter the Monday and Thursday scheduler keys',async t=>{
  const x=setup(t),{cookie}=await x.signIn();
  const call=(action,input)=>x.call(action,input,cookie);
  const draft={day:'2026-12-28',body:'A career change',topic:'story'};
  assert.equal((await call('create',{...draft,topic:'unknown'})).code,400);
  const {row}=(await call('create',draft)).data;
  assert.equal(row.topic,'story');
  assert.equal(x.sql.prepare('SELECT topic FROM reviews').get().topic,'knowledge');
  const moved=(await call('edit',{...row,day:'2026-12-31',topic:'career'})).data.row;
  assert.equal(moved.topic,'career');
  assert.equal(x.sql.prepare('SELECT topic FROM reviews').get().topic,'news');
  assert.equal((await call('list',{})).data.posts[0].topic,'career');
});
test('custom dates preserve a single approved visual and a move invalidates approval',async t=>{
  const x=setup(t),{cookie}=await x.signIn();
  const call=(action,input)=>x.call(action,input,cookie);
  const first={day:'2026-12-29',body:'How do you use Redis?',topic:'news'};
  const {data:{row}}=await call('create',first);
  assert.equal(row.topic,'news');
  assert.equal(row.deadline,Date.parse('2026-12-29T09:00:00+05:30'));
  const ref={id:row.id,version:1};
  assert.equal((await call('approve',ref)).code,400);
  assert.equal((await call('approve',{...ref,visual:'broken'})).code,400);
  const visual=btoa('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x04\xb0\x00\x00\x02\xf8'+'x'.repeat(210)+'\x00\x00\x00\x00IEND\xaeB\x60\x82');
  assert.equal((await call('approve',{...ref,visual})).data.row.has_visual,1);
  assert.equal((await call('image',{...ref,version:2})).data.visual,visual);
  await call('create',{...first,day:'2026-12-30'});
  assert.equal((await call('edit',{...ref,...first,version:2,day:'2026-12-30'})).code,409);
  const moved=(await call('edit',{...ref,...first,version:2,day:'2027-01-02'})).data.row;
  assert.equal(moved.has_visual,0);
  assert.equal(moved.state,'pending');
  assert.equal(moved.day,'2027-01-02');
  assert.equal((await call('approve',{...ref,visual})).code,409);
});

test('public member routes and the owner admin routes use separate entry points',async t=>{
  const {env,signIn}=setup(t);
  env.STUDIO_PUBLIC_SIGNUP='true';
  env.ASSETS={fetch(req){
    const path=new URL(req.url).pathname;
    assert.ok(['/','/home'].includes(path));
    return new Response(readFileSync(path==='/home'?'home.html':'index.html','utf8'),{headers:{'Content-Type':'text/html'}});
  }};
  const origin='https://studio.adityakr1108.tech';
  const visit=(path,cookie='')=>worker.fetch(new Request(origin+path,{headers:{Cookie:cookie}}),env);
  const root=await visit('/');
  assert.equal(root.status,200);
  assert.match(await root.text(),/From a rough idea to a published post/);
  for(const path of ['/login','/signup']){
    const response=await visit(path);
    assert.equal(response.status,200);
    const html=await response.text();
    assert.match(html,/src="\/beta\.js"/);
    assert.doesNotMatch(html,/src="\/studio\.js"/);
  }
  assert.equal((await visit('/admin')).headers.get('Location'),origin+'/admin/login');
  assert.equal((await visit('/admin','__Host-beta-session='+'a'.repeat(64))).headers.get('Location'),origin+'/admin/login');
  assert.match(await (await visit('/admin/login')).text(),/src="\/studio\.js"/);
  const {cookie}=await signIn();
  assert.equal((await visit('/admin/login',cookie)).headers.get('Location'),origin+'/admin');
  assert.match(await (await visit('/admin',cookie)).text(),/src="\/studio\.js"/);
});
