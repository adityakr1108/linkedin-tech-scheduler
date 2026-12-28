import assert from 'node:assert/strict';
import {test} from 'node:test';
import {findResumePassage} from '../resume-edit.js';

test('resume edits target a unique exact passage in the current draft',()=>{
  const quote='Built an inventory API across\nthree services.';
  const text='Aditya Kumar\n\n'+quote+'\n\nReviewed deployments.';
  const range=findResumePassage(text,quote);
  assert.equal(text.slice(range.start,range.end),quote);
  assert.equal(findResumePassage(text.replace('three','four'),quote),null);
  assert.equal(findResumePassage(text+'\n'+quote,quote),null);
  assert.equal(findResumePassage(text,''),null);
});
