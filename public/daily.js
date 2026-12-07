import {esc,icon} from './icons.js';
import {validRef} from './store.js';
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
export function dailyView({board,saved,renderIssue,register,feedLabel,loading,feedLimit}){
  const prefs=preferences();
  const rows=dailyFeed(board.issues.filter(i=>availableAt(i,board.asOf)),prefs);
  const lead=rows[0];
  if(lead)register(lead);
  const line=lead?'<button class="lead-title" data-issue="'+esc(lead.id)+'">'+esc(lead.title)+'</button>':'<p class="lead-title">'+(!board.asOf?(loading?'Opening the index…':'Index unavailable'):'All caught up.')+'</p>';
  const brief=lead?'<span class="lead-meta">'+esc(lead.project)+' <span>/</span> #'+lead.number+'</span>':'';
  const savedRows=saved.slice(0,4).map(item=>{
    const indexed=board.issues.find(i=>i.id.toLowerCase()===item.id.toLowerCase());
    register(indexed||{...item,offIndex:true});
    return '<button class="watch-row" data-issue="'+esc(item.id)+'"><span>'+esc(item.title)+'</span><small data-watch="'+esc(item.id)+'">'+esc(pulse(item))+'</small></button>';
  }).join('');
  const scope=prefs.following.length?prefs.following.length+' followed project'+(prefs.following.length===1?'':'s'):'All catalog projects';
  return `<div class="desk shell"><header class="edition"><div><h1>The Daily <em>Patch.</em></h1><p>${esc(dateFormat.format(new Date()))}</p></div><button class="desk-source" data-action="index-status">${icon('signal',15)}${esc(feedLabel())}</button></header>
  <div class="desk-lead"><div class="lead-story"><span class="lead-label">${icon('pin',15)} Latest in your feed</span>${brief}${line}
  ${lead?'<button class="lead-action" data-issue="'+esc(lead.id)+'">Inspect issue <span aria-hidden="true">↗</span></button>':'<a class="lead-action" href="#explore">Explore issues ↗</a>'}</div><figure class="desk-map"><img src="./art/hero.svg" width="570" height="300" alt=""><figcaption>CommonPatch field atlas <span>Public-interest software</span></figcaption></figure></div>
  <div class="desk-columns ${saved.length?'has-watch':''}"><section><header class="desk-heading"><div><h2>Issue feed</h2><p>${esc(scope)}${prefs.reviewed?' · Since last review':''}</p></div><button class="btn" data-action="follow">${icon('filter',15)} Projects</button></header>
  <div class="issue-list">${rows.slice(1,feedLimit+1).map(i=>renderIssue(i)).join('')||'<p class="desk-empty">'+(loading&&!board.asOf?'Checking the board…':lead?'You’ve reached the latest update.':'No further updates in this feed.')+'</p>'}</div>
  <div class="desk-links">${rows.length>feedLimit+1?'<button data-action="feed-more">More updates ↓</button>':''}<a class="text-link" href="#explore">Full opportunity board ↗</a>${rows.length&&board.source==='live'&&board.cache!=='stale'?'<button data-action="review">Mark feed reviewed</button>':prefs.reviewed?'<button data-action="reset-review">Show earlier issues</button>':''}</div></section>
  <aside class="daily-rail"><section><header class="desk-heading"><h2>Watching</h2><a class="text-link" href="#workbench">Workbench ↗</a></header>
  ${savedRows||'<p class="desk-empty">Save an issue to watch for assignments, closures and reopenings here.</p>'}</section>
  <section class="discovery-link"><div>${icon('compass',24)}<h2>GitHub discovery</h2></div><p>Find open issues by repository, topic and AI contribution policy.</p><a class="text-link" href="#discover">Search repositories ↗</a></section></aside></div></div>`;
}

export function externalRef(ref){
  if(!validRef(ref))return null;
  const [repo,n]=ref.split('#');
  return {id:ref,repo,number:Number(n),project:repo.split('/')[1],title:repo+' #'+n,labels:[],external:true,offIndex:true};
}
export function evidence(issue){
  const policy=policyFor(issue.repo);
  return '<div class="repo-evidence"><a href="https://github.com/'+esc(issue.repo)+'" target="_blank" rel="noopener noreferrer">'+esc(issue.repo)+'</a><span>★ '+esc(new Intl.NumberFormat().format(issue.stars))+'</span><span>'+esc(issue.license)+'</span><span>Last push '+esc(new Date(issue.pushedAt).toLocaleDateString())+'</span><a href="'+esc(policy.url)+'" target="_blank" rel="noopener noreferrer">'+esc(policyNames[policy.kind])+' ↗</a></div>';
}
