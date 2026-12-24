import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formatPost,plainPost,instructions} from '../post.js';

test('separates the lead, question and tags without changing the copy',()=>{
  const draft='What if Redis restarts? Suppose the cart lives in Redis. Would you restore it? #Redis #Backend';
  const formatted='What if Redis restarts?\n\nSuppose the cart lives in Redis.\n\nWould you restore it?\n\n#Redis #Backend';
  assert.equal(formatPost(draft),formatted);
  assert.equal(formatPost(formatted),formatted);
});
test('keeps steps together and preserves version numbers, link fragments and numbering',()=>{
  const source='Source: https://example.com/path?q=2.1#testing';
  const draft='Try v2.1\n- Check the cache.\n* Restart.\n\n1. Measure again.\n2. Compare.\n'+source;
  assert.equal(formatPost(draft),'Try v2.1\n\n• Check the cache.\n• Restart.\n\n1. Measure again.\n2. Compare.\n\n'+source);
});
test('uses the selected style with a topic-specific lead',()=>{
  assert.match(instructions('brief','news'),/55–90 words/);
  assert.match(instructions('steps','knowledge'),/three actionable steps/);
  assert.match(instructions('unknown','knowledge'),/practical checks/);
  assert.match(instructions('guide','news'),/specific change/);
});
test('infers audience and intent without imposing an engineering voice on every post',()=>{
  const prompt=instructions('auto','career');
  assert.match(prompt,/selected post type together with their topic/);
  assert.match(prompt,/audience, goal, key takeaway, angle and desired depth/);
  assert.match(prompt,/Career advice/);
  assert.doesNotMatch(instructions('auto','story'),/Teach one concept|thoughtful engineer/);
});
test('converts generated Markdown schedules and emphasis to LinkedIn text',()=>{
  const input='**Weekly template**\n\n\\| Day \\| Activity \\|\n\\|-----|----------|\n\\| Mon | **Coding** |\n\\| Sat | Mock interview |';
  const text=plainPost(input);
  assert.match(text,/Weekly template/);
  assert.match(text,/• Mon — Coding/);
  assert.match(text,/• Sat — Mock interview/);
  assert.doesNotMatch(text,/\\|\*\*|\|/);
  assert.equal(formatPost('• **Coding practice** – Solve a problem.'),'• Coding practice – Solve a problem.');
});
test('preserves ordinary pipes and links in prose',()=>{
  assert.equal(plainPost('Use a | b in the example.'),'Use a | b in the example.');
  assert.equal(plainPost('Read [the guide](https://example.com/a).'),'Read the guide (https://example.com/a).');
});
test('makes a prose interview routine easier to scan',()=>{
  const text='Interview prep takes time.\n\nStart with coding practice.\n\nReserve evenings for projects.\n\nAllocate time for feedback.\n\nFinally, schedule a mock.';
  assert.match(formatPost(text),/• Start with coding practice\.\n• Reserve evenings for projects\.\n• Allocate time for feedback\.\n• Finally, schedule a mock\./);
});
