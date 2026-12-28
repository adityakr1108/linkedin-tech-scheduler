import assert from 'node:assert/strict';
import {test} from 'node:test';
import {findResumePassage} from '../resume-edit.js';
import {parseResumeReview} from '../resume-review.js';
import {resumeBlocks,resumeDocumentText,resumeHighlights,replaceResumePassage} from '../resume-document.js';
import {createResumeDocx} from '../resume-export.js';
import JSZip from 'jszip';

test('resume edits target a unique exact passage in the current draft',()=>{
  const quote='Built an inventory API across\nthree services.';
  const text='Aditya Kumar\n\n'+quote+'\n\nReviewed deployments.';
  const range=findResumePassage(text,quote);
  assert.equal(text.slice(range.start,range.end),quote);
  assert.equal(findResumePassage(text.replace('three','four'),quote),null);
  assert.equal(findResumePassage(text+'\n'+quote,quote),null);
  assert.equal(findResumePassage(text,''),null);
});

test('resume review retains supported findings when other evidence is unusable',()=>{
  const text='Built a Go service\nfor inventory updates.';
  const report=parseResumeReview(JSON.stringify({
    ratings:['4','3','3','3','4','2'],
    assessments:[{reason:'Invented',quote:'Led ten engineers',nextStep:'Describe the team'}],
    findings:[{heading:'Explain the result',quote:'Built a Go service for inventory updates.',
      issue:'The result is unclear.',why:'The result helps describe impact.',fix:'Explain the outcome.',
      rewrite:'Built a Go service for inventory updates.'}]
  }),text);
  assert.equal(report.score,80);
  assert.equal(report.breakdown[0].quote,'');
  assert.equal(report.findings[0].quote,text);
  assert.ok(findResumePassage(text,report.findings[0].quote));
  assert.equal(report.strengths.length,0);
});

test('resume review does not show or apply invented evidence',()=>{
  const report=parseResumeReview(JSON.stringify({
    ratings:[4,3,3,3,4,2],
    findings:[{heading:'Invented',quote:'Led ten engineers',issue:'Scope unclear',why:'Scope matters',
      fix:'Name team size',rewrite:'Led ten engineers'}]
  }),'Built a Go service.');
  assert.equal(report.findings.length,2);
  assert.ok(report.findings.every(item=>!item.quote&&!item.rewrite));
  assert.throws(()=>parseResumeReview('{"ratings":[7]}','Built a Go service.'));
});

test('resume documents keep headings, mark passages across lines and export edited text',async()=>{
  const blocks=resumeBlocks('Sample Engineer\nExperience\n• Built an API across\nthree services.\nEducation\nB.Tech');
  const quote='Built an API across\nthree services.';
  const ranges=resumeHighlights(blocks,[{quote}]);
  assert.equal(ranges[2].length,1);
  assert.equal(ranges[3].length,1);
  assert.equal(blocks[1].type,'heading');
  const replacement=replaceResumePassage(blocks,findResumePassage(resumeDocumentText(blocks),quote),'Delivered an API for R&D.');
  assert.equal(resumeDocumentText(replacement),'Sample Engineer\nExperience\n• Delivered an API for R&D.\nEducation\nB.Tech');
  const doc=await JSZip.loadAsync(await createResumeDocx(replacement));
  const document=await doc.file('word/document.xml').async('string');
  assert.match(document,/Delivered an API for R&amp;D\./);
  assert.match(document,/<w:outlineLvl w:val="0"\/>/);
  assert.doesNotMatch(document,/three services/);
});
