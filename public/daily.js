import {esc,icon} from './icons.js';
import {validRef,filterIssues} from './store.js';
import {policyNames,policyFor} from './policies.js';

export const dailyKey='commonpatch:daily:v1';
function readDaily(){
  try {return JSON.parse(localStorage.getItem(dailyKey))||{};} catch {return {};}
}
export function preferences(){
  const data=readDaily();
  return {following:Array.isArray(data.following)?data.following.filter(x=>typeof x==='string'):[],
    reviewed:Number(data.reviewed)||0};
}
export function setPreferences(fields){
  localStorage.setItem(dailyKey,JSON.stringify({...preferences(),...fields}));
}
export function watchState(issue){
  if(issue.state==='closed')return 'Closed';
  if(issue.locked)return 'Locked';
  if(issue.assigneeCount>0)return 'Assigned';
  return 'Open · unassigned';
}
const rotations=new Map();
const watchKey='commonpatch:watch:v1';
function readWatch(){
  try{return new Map(JSON.parse(localStorage.getItem(watchKey)||'[]').filter(([k,v])=>validRef(k)&&typeof v?.label==='string'&&Number.isFinite(Date.parse(v.at))).slice(0,80));}
  catch{return new Map();}
}
export const checkedIssues=readWatch();
export function recordStatus(previous,issue,at){
  const label=watchState(issue);
  const change = previous?.label && previous.label!==label
    ? {from:previous.label,to:label,at}:previous?.change;
  return {label,at,change};
}
let checking=false;
export async function checkSaved(saved,onUpdate){
  if(checking || document.hidden || !saved.length)return;
  const now=Date.now();
  const due=saved.filter(i=>now-(rotations.get(i.id)||0)>300000).sort((a,b)=>(rotations.get(a.id)||0)-(rotations.get(b.id)||0)).slice(0,3);
  if(!due.length)return;
  checking=true;
  try {
    await Promise.all(due.map(async item=>{
      rotations.set(item.id,now);
      const params=new URLSearchParams({repo:item.repo,number:item.number,mode:'status',scope:'github'});
      try {
        const r=await fetch('./api/issue?'+params,{signal:AbortSignal.timeout(12000)});
        if(!r.ok)throw Error();
        const data=await r.json();
        if(data.source!=='live'||data.cache==='stale'||data.issue?.repo?.toLowerCase()!==item.repo.toLowerCase()||data.issue.number!==item.number)throw Error();
        const id=item.id.toLowerCase();
        checkedIssues.set(id,recordStatus(checkedIssues.get(id),data.issue,data.asOf));
      }catch{const old=checkedIssues.get(item.id.toLowerCase());checkedIssues.set(item.id.toLowerCase(),{...old,stale:true});}
    }));
  }finally{
    const ids=new Set(saved.map(i=>i.id.toLowerCase()));
    for(const id of checkedIssues.keys())if(!ids.has(id))checkedIssues.delete(id);
    try{localStorage.setItem(watchKey,JSON.stringify([...checkedIssues]));}catch{}
    checking=false;onUpdate();
  }
}
export function availableAt(issue,asOf){
  const checked=checkedIssues.get(issue.id.toLowerCase());
  return !checked?.label || checked.label==='Open · unassigned' || Date.parse(checked.at)<Date.parse(asOf);
}
export function pulse(issue){
  const read=checkedIssues.get(issue.id.toLowerCase());
  if(!read?.label)return read?'Status unavailable':'Awaiting check';
  const recent=read.change && Date.now()-Date.parse(read.change.at)<86400000;
  const status=recent?read.change.from+' → '+read.label:read.label;
  return (read.stale || Date.now()-Date.parse(read.at)>300000?'Last seen · ':'')+status;
}
export function dailyFeed(issues,prefs){
  return issues.filter(i=>!prefs.following.length || prefs.following.includes(i.repo.toLowerCase()))
    .filter(i=>!(prefs.reviewed && Date.parse(i.updatedAt)<=prefs.reviewed))
    .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)||a.id.localeCompare(b.id));
}
const dateFormat=new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric'});
const labels={'':'All issues',starter:'Good first issue',help:'Help wanted'};

// The spotlight follows the latest work from up to five distinct projects.
// A pick stays put across background refreshes while it is still available.
export function dailySelection(board,prefs,highlight='',kind=''){
  const feed=dailyFeed(board.issues.filter(i=>availableAt(i,board.asOf)),prefs);
  const picks=[];
  for(const issue of feed){
    if(!picks.some(p=>p.repo===issue.repo))picks.push(issue);
    if(picks.length===5)break;
  }
  const lead=picks.find(i=>i.id===highlight)||picks[0];
  const rest=feed.filter(i=>i!==lead);
  const matches={'':rest,starter:filterIssues(rest,{label:'starter',sort:'active'}),help:filterIssues(rest,{label:'help',sort:'active'})};
  return {lead,picks,rows:matches[kind]||rest,counts:Object.fromEntries(Object.keys(labels).map(key=>[key,matches[key].length]))};
}

function feature({lead,picks},saved,board,loading,prefs){
  const index=picks.indexOf(lead);
  const pager=picks.length>1?`<div class="lead-pager" role="group" aria-label="Featured issues">
    <button data-action="previous-pick" aria-label="Previous featured issue">${icon('chevron',17)}</button>
    <span>${index+1} / ${picks.length}</span>
    <button data-action="next-pick" aria-label="Next featured issue">${icon('chevron',17)}</button></div>`:'';
  const art=`<div class="desk-map"><img src="./art/atlas.webp" width="1350" height="675" fetchpriority="high" alt="">${pager}</div>`;
  if(!lead){
    const unavailable=!board.asOf;
    const title=unavailable?(loading?'Opening the index…':'Index unavailable'):prefs.reviewed?'You’re all caught up.':'No open issues in this feed.';
    const action=unavailable?(loading?'':'<button class="btn btn-dark" data-action="refresh">Try again</button>'):
      prefs.reviewed?'<button class="btn btn-dark" data-action="reset-review">Show earlier issues</button>':'<a class="btn btn-dark" href="#explore">Explore all issues</a>';
    return `<section class="desk-lead"><div class="lead-story" role="status"><p class="lead-title">${title}</p>${action}</div>${art}</section>`;
  }
  const savedHere=saved.some(i=>i.id.toLowerCase()===lead.id.toLowerCase());
  const meta=[lead.category,lead.language,lead.comments!=null?lead.comments+(lead.comments===1?' comment':' comments'):''].filter(Boolean);
  return `<section class="desk-lead" aria-label="Featured issue"><div class="lead-story">
    <div class="lead-info" aria-live="polite" aria-atomic="true">
      <div class="lead-label">${icon('issue',17)} <strong>${esc(lead.project||lead.repo)}</strong> <span>#${esc(lead.number)}</span></div>
      <button class="lead-title" data-issue="${esc(lead.id)}">${esc(lead.title)}</button>
      <div class="lead-meta">${meta.map(label=>'<span>'+esc(label)+'</span>').join('')}</div>
    </div>
    <div class="lead-actions"><button class="btn btn-dark" data-issue="${esc(lead.id)}">Inspect issue ${icon('arrow',16)}</button>
    <button class="btn save-lead" data-save="${esc(lead.id)}" aria-pressed="${savedHere}" aria-label="${savedHere?'Saved to':'Save to'} workbench: ${esc(lead.title)}">${icon('bookmark',17)} ${savedHere?'Saved':'Save'}</button></div>
  </div>${art}</section>`;
}

export function dailyView({sync='',changes=[],board,saved,renderIssue,register,feedLabel,loading,feedLimit,selection,kind=''}){
  const prefs=preferences();
  const {lead,rows,counts}=selection;
  if(lead)register(lead);
  const savedRows=saved.slice(0,4).map(item=>{
    const indexed=board.issues.find(i=>i.id.toLowerCase()===item.id.toLowerCase());
    register(indexed||{...item,offIndex:true});
    return '<button class="watch-row" data-issue="'+esc(item.id)+'"><span>'+esc(item.title)+'</span><small data-watch="'+esc(item.id)+'">'+esc(pulse(item))+'</small></button>';
  }).join('');
  const following=prefs.following.length;
  const scopes=Object.entries(labels).map(([key,label])=>`<button data-feed="${key}" aria-pressed="${kind===key}">${label}<span>${counts[key]}</span></button>`).join('');
  const empty=kind?'No matches in your feed. <button class="text-link" data-feed="">Show all issues</button>':
    loading&&!board.asOf?'Checking the board…':!board.asOf?'Check your connection and try again.':
    following?'No more updates from these projects.':'You’ve reached the end of this feed.';
  const review=lead && board.source==='live' && board.cache!=='stale' && !kind?'<button data-action="review">Mark feed reviewed</button>':'';
  return `<div class="desk shell">
    <header class="edition"><div><h1>The Daily Patch</h1><p>${esc(dateFormat.format(new Date()))}</p></div>
      <div class="sync-controls"><button class="desk-source" data-action="index-status">${icon('signal',16)}${esc(feedLabel())}${icon('help',15)}</button>${sync}</div>
    </header>
    ${changes.length?'<button class="update-link" data-action="updates">'+icon('signal',17)+changes.length+' new or updated in the last index check '+icon('arrow',16)+'</button>':''}
    ${feature(selection,saved,board,loading,prefs)}
    <nav class="catalog-strip" aria-label="Browse the index">
      <a href="#explore">${icon('issue',17)} <strong>${board.asOf?board.issues.length:'…'}</strong> indexed issues</a>
      <a href="#projects">${icon('layers',17)} <strong>${board.asOf?board.projects.length:'…'}</strong> projects</a>
      <button data-action="find">${icon('search',17)} Search issues <kbd>/</kbd></button>
    </nav>
    <div class="desk-columns"><section class="feed-content">
      <header class="desk-heading"><h2>${prefs.reviewed?'Since your review':'Issue feed'}</h2>
        <button class="btn" data-action="follow" ${board.projects.length?'':'disabled'}>${icon('filter',15)}${following?'Following '+following:'Follow projects'}</button></header>
      <div class="feed-tabs" role="group" aria-label="Filter issue feed">${scopes}</div>
      <div class="issue-list">${rows.slice(0,feedLimit).map(i=>renderIssue(i)).join('')||'<p class="desk-empty">'+empty+'</p>'}</div>
      <div class="desk-links">${rows.length>feedLimit?'<button class="btn" data-action="feed-more">More issues ↓</button>':''}
        <a class="text-link" href="#explore">Browse all issues ${icon('arrow',14)}</a>${review}
        ${prefs.reviewed&&lead?'<button data-action="reset-review">Show earlier issues</button>':''}</div>
    </section>
    <aside class="daily-rail"><section><header class="desk-heading"><h2>Watching</h2><a class="text-link" href="#workbench">Workbench ${icon('arrow',14)}</a></header>
      ${savedRows||'<p class="desk-empty">Save an issue to track assignments, closures and reopenings here.</p>'}</section>
      <section class="cause-picker"><h2>Browse by cause</h2>
        ${[...new Set(board.projects.map(p=>p.category))].sort().map(c=>`<a href="#explore?category=${encodeURIComponent(c)}"><span>${esc(c)}</span><b>${board.issues.filter(i=>i.category===c&&availableAt(i,board.asOf)).length}</b>${icon('arrow',15)}</a>`).join('')}
        <a class="text-link" href="./causes.html">Project guides ${icon('book',16)}</a></section>
      <section class="discovery-link"><h2>${icon('compass',21)} Find a project</h2><p>Search GitHub by topic, repository or AI contribution policy.</p>
        <a class="text-link" href="#discover">Search GitHub ${icon('arrow',15)}</a></section>
      <a class="guide-link" href="#guide">${icon('book',18)} First contribution guide ${icon('arrow',15)}</a>
    </aside></div></div>`;
}

export function externalRef(ref){
  if(!validRef(ref))return null;
  const [repo,n]=ref.split('#');
  return {id:ref,repo,number:Number(n),project:repo.split('/')[1],title:repo+' #'+n,labels:[],external:true,offIndex:true};
}
export function evidence(issue){
  const policy=policyFor(issue.repo);
  return '<div class="repo-evidence"><a href="https://github.com/'+esc(issue.repo)+'" target="_blank" rel="noopener noreferrer">'+esc(issue.repo)+'</a><span>'+esc(new Intl.NumberFormat().format(issue.stars))+' stars</span><span>'+esc(issue.license)+'</span><span>Last push '+esc(new Date(issue.pushedAt).toLocaleDateString())+'</span><a href="'+esc(policy.url)+'" target="_blank" rel="noopener noreferrer">'+esc(policyNames[policy.kind])+' ↗</a></div>';
}
