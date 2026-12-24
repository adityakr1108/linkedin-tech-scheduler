import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firstAvailableDay,nextMonth} from '../member-dates.js';

test('new posts skip dates occupied by published or draft posts',()=>{
  const posts=[{day:'2026-12-24',status:'published'},{day:'2026-12-25',status:'draft'}];
  assert.equal(firstAvailableDay('2026-12','2026-12-24',posts),'2026-12-26');
  assert.equal(firstAvailableDay('2027-01','2026-12-24',[]),'2027-01-01');
});
test('a full month rolls forward without producing invalid dates',()=>{
  assert.equal(firstAvailableDay('2026-02','2026-02-28',[{day:'2026-02-28'}]),null);
  assert.equal(nextMonth('2026-12'),'2027-01');
  assert.equal(nextMonth('2028-02'),'2028-03');
});
