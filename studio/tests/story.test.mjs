import test from 'node:test';
import assert from 'node:assert/strict';
import {validStory,readStory,writeStory} from '../story.js';
import {fallbackStory} from '../story-visual.js';

const visual={kind:'comparison',title:'Cache freshness vs. database load',steps:[
  {label:'Long expiry',detail:'Fewer refreshes and a longer stale-data window.'},
  {label:'Short expiry',detail:'Fresher values with more database reads.'}
]};
test('structured draft keeps the separate visual explanation',async()=>{
  const result=await writeStory(async()=>JSON.stringify({body:'A natural explanation.',visual}),{},'Write',{});
  assert.equal(result.body,'A natural explanation.');
  assert.deepEqual(result.visual,visual);
  assert.deepEqual(readStory(JSON.stringify(visual)),visual);
});
test('invalid graphics are discarded and malformed JSON is not published',async()=>{
  assert.equal(validStory({...visual,steps:[{label:'x',detail:'y'}]}),null);
  assert.equal(readStory('{broken'),null);
  await assert.rejects(writeStory(async()=>'{broken',{},'',{}),/Invalid draft/);
  assert.deepEqual(await writeStory(async()=>'SKIP',{},'',{}),{body:'SKIP',visual:null});
});
test('routine graphics support four distinct activities',()=>{
  const schedule={kind:'schedule',title:'Interview prep week',steps:[
    {label:'Coding',detail:'Two focused practice sessions.'},
    {label:'Projects',detail:'Build a backend feature.'},
    {label:'Feedback',detail:'Review mock interview notes.'},
    {label:'Design mock',detail:'Explain a design with a peer.'}
  ]};
  assert.deepEqual(validStory(schedule),schedule);
  assert.equal(validStory({...schedule,kind:'flow'}),null);
});
test('weak visual plans are repaired without rewriting the post',async()=>{
  let calls=0;
  const good={kind:'flow',title:'Safe retry path',steps:[
    {label:'Request key',detail:'Reuse the same key on retry.'},
    {label:'Stored result',detail:'Return the existing outcome.'}
  ]};
  const result=await writeStory(async()=>{
    calls++;
    return calls===1?JSON.stringify({body:'Reuse the request key.',visual:{
      kind:'flow',title:'A very long title that copies the entire introductory paragraph',steps:[
        {label:'Context',detail:'A paragraph copied from the post.'},
        {label:'Mechanism',detail:'Another paragraph copied from the post.'}
      ]}}):JSON.stringify(good);
  },{},'Write',{});
  assert.equal(calls,2);
  assert.equal(result.body,'Reuse the request key.');
  assert.deepEqual(result.visual,good);
});
test('older interview drafts use activities and durations instead of generic cards',()=>{
  const plan=fallbackStory('Prepare for interviews while working.\n\nPractice coding 4 days a week, 45 min each evening.\n\nStudy system design 1 evening a week, 1 hour.\n\nSchedule a 60-minute mock interview.','career');
  assert.equal(plan.kind,'schedule');
  assert.deepEqual(plan.steps.map(s=>s.label),['Coding practice','System design','Mock interview']);
  assert.ok(plan.steps.every(s=>s.detail.length<=45&&!s.detail.includes('…')));
});
test('older cache drafts get a contextual comparison',()=>{
  const plan=fallbackStory('Redis caching reduces reads.\n\nA shorter TTL refreshes data more often.','knowledge');
  assert.equal(plan.kind,'comparison');
  assert.equal(plan.steps.length,2);
});
