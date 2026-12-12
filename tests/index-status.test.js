import test from 'node:test';
import assert from 'node:assert/strict';
import { describeIndex } from '../public/index-status.js';

test('a failed retry keeps the last successful time distinct from the launch snapshot', () => {
  const asOf = '2026-11-26T10:00:00Z';
  assert.equal(describeIndex({asOf,source:'snapshot',cache:'stale'},false).label,'Last successful check');
  assert.equal(describeIndex({asOf,source:'snapshot',cache:'hit'},false).label,'Dated snapshot');
});

test('bounded GitHub results expose coverage without claiming that all issues are shown', () => {
  const description = describeIndex({asOf:'2026-11-26T10:00:00Z',source:'live',partial:true},false);
  assert.equal(description.label,'Partial GitHub index');
  assert.match(description.detail,/only the issues retrieved/);
});

test('initial loading is distinct from an unavailable index', () => {
  assert.equal(describeIndex({},true).label,'Checking GitHub…');
  assert.equal(describeIndex({},false).label,'Index unavailable');
});

import { changedIssues, nextEdition } from '../public/index-status.js';
test('a refresh keeps the newest edition and distinguishes changes from a cold start',()=>{
  const old={asOf:'2026-12-01',source:'live',issues:[{id:'a',updatedAt:'2026-12-01'},{id:'b',updatedAt:'2026-12-01'}]};
  const next={asOf:'2026-12-02',source:'live',issues:[old.issues[0],{id:'B',updatedAt:'2026-12-02'},{id:'c',updatedAt:'2026-12-02'}]};
  assert.deepEqual(changedIssues(old,next).map(i=>i.id),['B','c']);
  assert.deepEqual(changedIssues({...old,source:'snapshot'},next),[]);
  assert.deepEqual(nextEdition(next,old),{...next,cache:'stale'});
  assert.equal(nextEdition(old,next),next);
});
