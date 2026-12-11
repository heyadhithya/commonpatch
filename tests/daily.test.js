import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyFeed,dailySelection,dailyView,checkedIssues,recordStatus,externalRef} from '../public/daily.js';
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

const preferences={following:[],reviewed:0};
const sampleBoard={asOf:'2026-12-09T12:00:00Z',projects:[],source:'snapshot',issues:[
  {repo:'a/Map',id:'a/Map#20',number:20,title:'Map <badge>',project:'A & B',updatedAt:'2026-12-08',labels:['good first issue']},
  {repo:'a/Map',id:'a/Map#15',number:15,title:'Marker',updatedAt:'2026-12-04',labels:['help welcome']},
  {repo:'b/Weather',id:'b/Weather#3',number:3,title:'Rain',updatedAt:'2026-12-06',labels:['starter','help wanted']},
  {repo:'c/Trails',id:'c/Trails#9',number:9,title:'Trail',updatedAt:'2026-12-03',labels:['easy pick']},
]};

test('spotlights different projects and removes exactly the highlighted issue from the feed',()=>{
  const first=dailySelection(sampleBoard,preferences);
  assert.deepEqual(first.picks.map(i=>i.id),['a/Map#20','b/Weather#3','c/Trails#9']);
  assert.deepEqual(first.counts,{'':3,starter:2,help:2});
  const next=dailySelection(sampleBoard,preferences,'b/Weather#3','starter');
  assert.equal(next.lead.title,'Rain');
  assert.deepEqual(next.rows.map(i=>i.id),['a/Map#20','c/Trails#9']);
  assert.deepEqual(next.counts,{'':3,starter:2,help:1});
  assert.equal(dailySelection(sampleBoard,preferences,'removed').lead,first.lead);
});
test('a new assignment is excluded from both the spotlight and filter counts',()=>{
  const key='a/map#20';
  checkedIssues.set(key,{label:'Assigned',at:'2026-12-10'});
  try{
    const selected=dailySelection(sampleBoard,preferences,'a/Map#20','help');
    assert.equal(selected.lead.id,'b/Weather#3');
    assert.deepEqual(selected.rows.map(i=>i.id),['a/Map#15']);
    assert.equal(selected.counts[''],2);
    const followed=dailySelection(sampleBoard,{following:['a/map'],reviewed:0});
    assert.equal(followed.lead.id,'a/Map#15');
    assert.equal(followed.picks.length,1);
    assert.equal(followed.rows.length,0);
    assert.equal(dailySelection(sampleBoard,{following:[],reviewed:Date.parse(sampleBoard.asOf)}).lead,undefined);
  } finally{checkedIssues.delete(key);}
});
test('today escapes project and issue text and never offers review for a snapshot or filtered subset',()=>{
  const html=(board,kind='')=>dailyView({board,saved:[],renderIssue:()=>'',register:()=>{},feedLabel:()=>board.source,loading:false,feedLimit:5,
    selection:dailySelection(board,preferences,'',kind),kind});
  const snapshot=html(sampleBoard);
  assert.match(snapshot,/Map &lt;badge&gt;/);
  assert.match(snapshot,/A &amp; B/);
  assert.doesNotMatch(snapshot,/data-action="review"/);
  const live={...sampleBoard,source:'live'};
  assert.match(html(live),/data-action="review"/);
  assert.doesNotMatch(html(live,'starter'),/data-action="review"/);
  assert.doesNotMatch(html({...live,cache:'stale'}),/data-action="review"/);
  assert.match(html({...live,issues:[],asOf:null}),/Try again/);
});
