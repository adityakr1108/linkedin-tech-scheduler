import test from 'node:test';
import assert from 'node:assert/strict';
import {complete,MODEL,GROQ_MODEL} from '../writer.js';

test('Workers AI is primary, including a deliberate SKIP',async t=>{
  const fetchMock=t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected fallback')});
  const env={GROQ_API_KEY:'test',AI:{run:async(model,req)=>{
    assert.equal(model,MODEL);
    assert.match(req.messages[1].content,/facts/);
    return {response:'SKIP'};
  }}};
  assert.equal(await complete(env,'Write',{notes:'facts'}),'SKIP');
  assert.equal(fetchMock.mock.callCount(),0);
});

test('Groq receives the request only when Workers AI fails',async t=>{
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.redirect,'manual');
    assert.equal(options.headers.Authorization,'Bearer test');
    const body=JSON.parse(options.body);
    assert.equal(body.model,GROQ_MODEL);
    assert.match(body.messages[1].content,/facts/);
    return Response.json({choices:[{message:{content:'Fallback draft'},finish_reason:'stop'}]});
  });
  const env={GROQ_API_KEY:'test',AI:{run:async()=>{throw Error('Unavailable')}}};
  assert.equal(await complete(env,'Write',{notes:'facts'}),'Fallback draft');
});

test('missing or failed fallback fails closed',async t=>{
  const AI={run:async()=>({status:'incomplete',response:'partial'})};
  await assert.rejects(complete({AI},'Write',{}),/unavailable/);
  t.mock.method(globalThis,'fetch',async()=>new Response('',{status:429}));
  await assert.rejects(complete({AI,GROQ_API_KEY:'test'},'Write',{}),/unavailable/);
});
