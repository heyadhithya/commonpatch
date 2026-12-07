import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyFeed,recordStatus,externalRef} from '../public/daily.js';
import {policyFor} from '../public/policies.js';
import {established,discover} from '../public/github-discovery.js';

test('daily feed respects selected projects and the review boundary',()=>{
  const issues=[{repo:'Org/Map',id:'x',updatedAt:'2026-12-01'},{repo:'Org/Map',id:'y',updatedAt:'2026-12-04'},{repo:'Org/Climate',id:'z',updatedAt:'2026-12-03'}];
  assert.deepEqual(dailyFeed(issues,{following:['org/map'],reviewed:Date.parse('2026-12-01')}).map(i=>i.id),['y']);
  assert.deepEqual(dailyFeed(issues,{following:[],reviewed:0}).map(i=>i.id),['y','z','x']);
});
test('watch records verified close, reopen and assignment transitions',()=>{
  let state=recordStatus(null,{state:'open',assigneeCount:0},'2026-12-01');
  assert.equal(state.change,undefined);
  state=recordStatus(state,{state:'closed'},'2026-12-02');
  assert.equal(state.change.from,'Open · unassigned');assert.equal(state.label,'Closed');
  state=recordStatus(state,{state:'open',assigneeCount:1},'2026-12-03');
  assert.equal(state.change.from,'Closed');assert.equal(state.label,'Assigned');
  assert.deepEqual(recordStatus(state,{state:'open',assigneeCount:1},'2026-12-04').change,state.change);
});
const repo={full_name:'owner/demo',name:'demo',private:false,fork:false,archived:false,disabled:false,stargazers_count:300,license:{spdx_id:'MIT'},pushed_at:'2026-12-05'};
test('repository evidence excludes stale, unlicensed, archived and low-star projects',()=>{
  for(const patch of [{archived:true},{fork:true},{private:true},{disabled:true},{stargazers_count:99},{pushed_at:'2023-01-01'},{license:{spdx_id:'NOASSERTION'}},{full_name:'owner/..'}])
    assert.ok(!established({...repo,...patch},Date.parse('2025-12-08')));
  assert.ok(established(repo,Date.parse('2025-12-08')));
});
test('discovery excludes closed, locked, assigned and out-of-scope issue results',async()=>{
  const row={repository_url:'https://api.github.com/repos/owner/demo',title:'Fix controls',number:12,state:'open',locked:false,assignees:[],labels:[{name:'help wanted'}],updated_at:'2026-12-06'};
  const request=async path=>path.startsWith('/search/repositories')?{items:[repo],total_count:7}:{items:[row,{...row,state:'closed'},{...row,locked:true},{...row,assignee:{}},{...row,pull_request:{}},{...row,labels:[]},{...row,repository_url:'https://api.github.com/repos/a/b'}]};
  const result=await discover({term:'maps',policy:'',page:1},request,Date.parse('2026-12-08'));
  assert.deepEqual(result.issues.map(i=>i.id),['owner/demo#12']);assert.ok(result.more);
});
test('AI policy defaults to unknown and public references require a valid issue number',()=>{
  assert.equal(policyFor('libsdl-org/SDL').kind,'prohibited');assert.equal(policyFor('electron/electron').kind,'allowed');
  assert.equal(policyFor('other/SDL').kind,'unknown');
  assert.equal(externalRef('other/repo#0'),null);assert.equal(externalRef('other/repo#3').external,true);
});
