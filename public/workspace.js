import {dailyView, dailySelection, availableAt, checkedIssues, recordStatus, pulse, preferences, setPreferences, checkSaved, externalRef, dailyKey} from './daily.js';
import {discoveryView,tickDiscovery,refreshDiscovery} from './discover.js';
import {categories, icon, esc} from './icons.js';
import {snapshotBoard, onlineBoard, readSaved, refreshSavedTitle, toggleSaved, saveCollection, isSaved, filterIssues, starter, collectionIssue, parseCollection, collectionLink} from './store.js';
import {openIssue, getIssuePlan, stages} from './detail.js';
import {openSession} from './session.js';
import {describeIndex,changedIssues,nextEdition} from './index-status.js';
import {renderGuide, bindGuide} from './guide.js';

const main = document.getElementById('main');
const select = (selector, root=document) => root.querySelector(selector);
const all = (selector, root=document) => [...root.querySelectorAll(selector)];
const defaultFilters = {query:'',category:'',language:'',label:'',sort:'mix'};
const listSize = 10;
let filters = {...defaultFilters};
let page = 'explore';
let limit = listSize;
let benchStage = '';
let savedStages=new Map();
let board = {issues:[],projects:[],source:'snapshot',asOf:null};
let settled = false;
let loading = true;
let loadError = '';
let latestRequest = 0;
let lastAttempt = 0;
const interval = 300000;
let changes = [];
function syncControls(){
  return `<button class="sync-now" type="button" data-action="sync" aria-label="Refresh issue index">${icon('refresh',16)}<span></span></button>`;
}
function syncClock(){
  const control=select('.sync-now');
  if(!control)return;
  control.disabled=loading||!navigator.onLine;
  const minutes=Math.max(1,Math.ceil((lastAttempt+interval-Date.now())/60000));
  control.querySelector('span').textContent=!navigator.onLine?'Offline':loading?'Checking…':'Auto · '+minutes+' min';
  control.setAttribute('aria-label',control.querySelector('span').textContent+' · Refresh issue index');
  control.title='Refresh now. The board checks every five minutes while visible.';
}
let feedLimit=5;
let feedKind='';
let highlight='';
let featured=[];
let routeKey = null;
let toastTimer;
let visibleIssues = new Map();
const observedIssues = new Map();
let sharedRefs = [];
let dialogTrigger = null;
let pendingBoardRefresh = false;
let pendingWorkbenchSync = false;

function toast(message) {
  const box=select('#notice');
  box.textContent=message;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>box.classList.remove('show'),3000);
}
function savedCount() {select('#saved-count').textContent=String(readSaved().length);}
function age(iso) {
  const value=Date.parse(iso);
  if(!Number.isFinite(value))return 'date unavailable';
  const days=Math.max(0,Math.floor((Date.now()-value)/86400000));
  if(!days)return 'today';
  if(days===1)return '1d ago';
  if(days<60)return days+'d ago';
  return new Date(value).toLocaleDateString(undefined,{day:'numeric',month:'short',year:new Date(value).getFullYear()===new Date().getFullYear()?undefined:'numeric'});
}
function checkedTime(iso) {
  if(!iso)return '';
  const d=new Date(iso);
  return Number.isFinite(+d)?d.toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
}
function feedLabel() {
  const {label}=describeIndex(board,loading);
  return board.asOf?label+' · '+checkedTime(board.asOf):label;
}
function syncLabel(){
  syncClock();
  const box=select('#feed-status');
  if(box){box.classList.toggle('snapshot',board.source!=='live'||board.cache==='stale');box.innerHTML='<i aria-hidden="true"></i><span>'+esc(feedLabel())+'</span>'+icon('help',14);}
}
function updateIndexExplanation(){
  const section=select('#index-explanation');
  if(!section)return;
  const info=describeIndex(board,loading);
  const time=board.asOf?'<p>Checked <time datetime="'+esc(board.asOf)+'">'+esc(new Date(board.asOf).toLocaleString(undefined,{dateStyle:'long',timeStyle:'short'}))+'</time>.</p>':'';
  section.innerHTML='<p class="index-source"><strong>'+esc(info.label)+'</strong></p><p>'+esc(info.detail)+'</p>'+time+'<p>CommonPatch checks the catalog every five minutes while this tab is visible. A separate scheduled check saves complete editions twice an hour. The original GitHub issue has the latest discussion and assignment.</p>';
}
function setNav(){
  document.querySelectorAll('[data-nav]').forEach(a=>{
    const on=a.dataset.nav===(page==='collection'?'workbench':page);
    a.classList.toggle('active',on);
    if(on)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  savedCount();
}
function projectIcon(cat,size=23){
  const def=categories[cat]||categories['Civic tech'];
  return '<span class="project-ico tone-'+def.tone+'">'+icon(def.icon,size)+'</span>';
}
function planSummary(plan) {
  return stages[plan.stage] + ' · ' + plan.checks.filter(Boolean).length + '/3 prepared' + (plan.note ? ' · Private note' : '');
}

function renderIssue(issue, planInfo=false) {
  visibleIssues.set(issue.id.toLowerCase(),issue);
  const saved=isSaved(issue.id);
  const label = issue.labels.find(l=>/good first|first[- ]timer|beginner|starter|newcomer/i.test(l)) || issue.labels.find(l=>/help wanted|contribution|help welcome/i.test(l)) || issue.labels[0];
  const labelClass=starter(issue)?'':' help';
  const date=age(issue.updatedAt);
  const plan = planInfo ? getIssuePlan(issue) : null;
  const progress = plan ? '<button class="plan-status" data-plan="'+esc(issue.id)+'">'+icon('check',14)+'<span data-plan-summary="'+esc(issue.id)+'">'+esc(planSummary(plan))+'</span> '+icon('arrow',14)+'</button>' : '';
  const watchBadge=planInfo?'<span class="watch-state" data-watch="'+esc(issue.id)+'">'+esc(pulse(issue))+'</span>':'';
  const statusNote=issue.offIndex?'<span class="check-source">Outside current index</span>':'';
  const updated=issue.updatedAt?'<span class="activity" title="'+esc(checkedTime(issue.updatedAt))+'">'+icon('clock',12)+'Updated '+esc(date)+'</span>':'';
  return '<article class="issue-card">'+projectIcon(issue.category)+'<div class="row-info"><div class="row-meta"><strong>'+esc(issue.project||issue.repo)+'</strong><span aria-hidden="true">/</span><code>#'+issue.number+'</code></div><button type="button" class="issue-open" data-issue="'+esc(issue.id)+'">'+esc(issue.title)+'</button><div class="row-tags">'+(label?'<span class="issue-label'+labelClass+'">'+esc(label)+'</span>':'')+(issue.language?'<span><i class="language-dot" aria-hidden="true"></i>'+esc(issue.language)+'</span>':'')+updated+progress+watchBadge+statusNote+'</div></div><button class="bookmark-btn" data-save="'+esc(issue.id)+'" aria-pressed="'+saved+'" aria-label="'+(saved?'Remove from':'Save to')+' workbench: '+esc(issue.title)+'" title="'+(saved?'Remove from workbench':'Save to workbench')+'">'+icon('bookmark',18)+'</button></article>';
}
function emptyState(ico,title,copy,control=''){
  return '<div class="empty-state">'+icon(ico,30)+'<h3>'+esc(title)+'</h3><p>'+esc(copy)+'</p>'+control+'</div>';
}
function button(action,label,ic='',cls=''){
  return '<button type="button" class="btn '+cls+'" data-action="'+action+'">'+(ic?icon(ic,16):'')+esc(label)+'</button>';
}
function options(pairs,selected) {return pairs.map(([key,label])=>'<option value="'+esc(key)+'" '+(key===selected?'selected':'')+'>'+esc(label)+'</option>').join('');}
function selectField(key,title,pairs){
  return '<div class="filter-control"><label for="filter-'+key+'">'+title+'</label><span class="select-shell"><select id="filter-'+key+'" data-filter="'+key+'">'+options(pairs,filters[key])+'</select>'+icon('chevron',14)+'</span></div>';
}
function filterPanel(){
  const matching=filterIssues(availableIssues(),{...filters,category:''});
  const counts=new Map();
  for(const issue of matching)counts.set(issue.category,1+(counts.get(issue.category)||0));
  const langs=[...new Set([...board.projects.map(p=>p.language),...board.issues.map(i=>i.language),filters.language].filter(Boolean))].sort();
  const causeBtn=(name,label,ic,n)=>'<button type="button" class="cause-btn" data-category="'+esc(name)+'" aria-pressed="'+(filters.category===name)+'">'+icon(ic,17)+'<b>'+esc(label)+'</b><small>'+n+'</small></button>';
  return '<aside class="filter-panel board-filters" aria-label="Issue filters"><div class="filter-heading">Cause</div><div class="cause-list">'+causeBtn('','All causes','grid',matching.length)+Object.entries(categories).map(([cat,def])=>causeBtn(cat,cat,def.icon,counts.get(cat)||0)).join('')+'</div>'+selectField('language','Language',[['','All languages'],...langs.map(l=>[l,l])])+selectField('label','Issue label',[['','All labels'],['starter','Beginner labels'],['help','Help wanted']])+'<button type="button" class="clear-filter" data-action="clear" '+(hasFilter()?'':'disabled')+'>Reset filters</button></aside>';
}
const issueSorts=[['mix','Mix of causes'],['active','Recently updated'],['new','Recently opened'],['discussion','Fewest comments']];
function activeIssueFilters(){
  return [['query',filters.query.trim()],['category',filters.category],['language',filters.language],
    ['label',filters.label==='starter'?'Beginner labels':filters.label==='help'?'Help wanted':'']]
    .filter(([,value])=>value);
}
function hasFilter(){return Boolean(activeIssueFilters().length||filters.sort!=='mix');}
function availableIssues(){return board.issues.filter(issue=>availableAt(issue,board.asOf));}

function explore(){
  main.innerHTML=`<section class="shell board patch-board" id="board" aria-labelledby="board-title">
    <header class="patch-view-head">
      <div><h1 id="board-title" tabindex="-1">Explore issues</h1><p>Find a first contribution to open-source projects serving the public good.</p></div>
      <div class="sync-controls"><button type="button" class="feed-status" id="feed-status" data-action="index-status" title="About the issue index"></button>${syncControls()}</div>
    </header>
    <div class="board-columns"><div id="desktop-filters"></div><div class="result-rail">
      <div class="patch-board-controls">
        <form class="patch-search" role="search" id="board-search">
          <label class="search-box">${icon('search',18)}<input type="search" id="issue-search" maxlength="160" placeholder="Issue, project or URL" aria-label="Search issues" value="${esc(filters.query)}"></label>
          <button type="submit" class="btn btn-dark">Search</button>
        </form>
        <button type="button" class="btn filters-btn" data-action="filters" aria-haspopup="dialog">${icon('filter',16)}<span>Filters</span></button>
      </div>
      <div class="results-toolbar"><span id="result-count" role="status" tabindex="-1"></span><label class="sort-control">${icon('sort',15)}
        <span class="sr-only">Sort issues</span><span class="select-shell"><select data-filter="sort">${options(issueSorts,filters.sort)}</select>${icon('chevron',13)}</span></label></div>
      <div id="active-filters"></div><div id="issue-rows" class="issue-list"></div><div id="load-more" class="more-row"></div>
    </div></div></section>`;
  select('#board-search').onsubmit=e=>{e.preventDefault();select('#result-count').focus();};
  select('#issue-search').oninput=e=>{filters.query=e.target.value;limit=listSize;writeFilterUrl();renderFilters();renderResults();};
  renderFilters();renderResults();syncLabel();
}
function renderFilters(){
  const aside=select('#desktop-filters');
  const mobile=select('#filter-dialog-body');
  for(const target of [aside,mobile]){
    if(!target)continue;
    const active=document.activeElement;
    const restoreReset=target.contains(active)&&active.matches('.clear-filter');
    const markup=filterPanel();
    target.innerHTML=target===mobile?markup.replaceAll('id="filter-','id="mobile-filter-').replaceAll('for="filter-','for="mobile-filter-'):markup;
    if(restoreReset)(target===mobile?select('[data-action="close"].btn',mobile.parentElement):select('#issue-search'))?.focus({preventScroll:true});
  }
  const filterButton=select('.patch-board .filters-btn');
  if(filterButton){
    const count=activeIssueFilters().filter(([key])=>key!=='query').length;
    filterButton.classList.toggle('active',Boolean(count));
    filterButton.lastElementChild.textContent=count?'Filters ('+count+')':'Filters';
  }
}
function renderResults(){
  const rows=select('#issue-rows');if(!rows)return;
  const restoreReset=rows.contains(document.activeElement)&&document.activeElement.dataset.action==='clear';
  visibleIssues=new Map();
  const results=filterIssues(availableIssues(),filters);
  const terms=activeIssueFilters();
  select('#active-filters').innerHTML=terms.map(([key,value])=>'<button type="button" class="filter-token" data-remove-filter="'+key+'" aria-label="Remove filter: '+esc(value)+'"><span>'+esc(value)+'</span>'+icon('close',13)+'</button>').join('');
  select('#result-count').innerHTML=board.asOf?'<strong>'+results.length+'</strong> '+(results.length===1?'indexed issue':'indexed issues'):'';
  if(results.length){
    rows.innerHTML=results.slice(0,limit).map(i=>renderIssue(i)).join('');
  }else if(!board.asOf){
    rows.innerHTML=loading?'<p class="patch-loading" role="status">Loading the issue index…</p>':
      emptyState('signal','Issue index unavailable',loadError||'Unable to retrieve the issue index.',button('refresh','Try again'));
  }else if(hasFilter()){
    rows.innerHTML=emptyState('search','No matching issues','Try a different search or remove a filter.',button('clear','Reset filters'));
  }else{
    rows.innerHTML=emptyState('issue','No issues in this check','Browse the directory to visit projects on GitHub.','<a class="btn" href="#projects">Browse projects</a>');
  }
  if(restoreReset)select('#issue-search').focus({preventScroll:true});
  select('#load-more').innerHTML=results.length>limit?button('more','Show '+Math.min(listSize,results.length-limit)+' more issues','plus')+'<p>Showing '+limit+' of '+results.length+'</p>':'';
}
function projects(){
  const previous=select('#project-finder');
  const focusedField=previous?.contains(document.activeElement)?document.activeElement.name:'';
  const finderValues=previous?new FormData(previous):new FormData();
  const items=[...board.projects].sort((a,b)=>a.name.localeCompare(b.name));
  const counts=new Map();
  for(const issue of availableIssues()){
    const key=issue.repo.toLowerCase();
    counts.set(key,1+(counts.get(key)||0));
  }
  const facet=(key,title,pairs)=>'<label class="directory-facet"><span>'+title+'</span><span class="select-shell"><select name="'+key+'">'+options(pairs,finderValues.get(key)||'')+'</select>'+icon('chevron',13)+'</span></label>';
  const languages=[...new Set(items.map(p=>p.language).filter(Boolean))].sort();
  main.innerHTML=`<section class="shell patch-directory" aria-labelledby="directory-title">
    <header class="patch-view-head">
      <div><h1 id="directory-title">Projects</h1><p>Find repositories to contribute to and follow them in your daily feed.</p></div>
      <div class="sync-controls"><button type="button" class="feed-status" id="feed-status" data-action="index-status" title="About the issue index"></button>${syncControls()}</div>
    </header>
    <form id="project-finder" class="directory-finder" role="search" aria-label="Find projects">
      <label class="search-box">${icon('search',18)}<input name="q" type="search" placeholder="Project, repository or topic" aria-label="Search projects" value="${esc(finderValues.get('q'))}"></label>
      ${facet('cause','Cause',[['','All causes'],...Object.keys(categories).map(cat=>[cat,cat])])}
      ${facet('language','Language',[['','All languages'],...languages.map(l=>[l,l])])}
      ${facet('scope','Daily feed',[['','All projects'],['following','Following']])}
    </form>
    <div class="directory-results"><span id="project-count" role="status" tabindex="-1"></span><button type="button" id="project-reset" class="clear-filter" hidden>Reset finder</button></div>
    <div id="project-list" class="directory-list"></div>
  </section>`;
  const finder=select('#project-finder');
  const list=select('#project-list');
  const reset=select('#project-reset');
  const formControls=['q','cause','language','scope'].map(name=>finder.elements.namedItem(name));
  const render=()=>{
    const [query,cause,language,scope]=formControls.map(field=>field.value);
    const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const following=preferences().following;
    const matches=items.filter(p=>(!cause||p.category===cause)&&(!language||p.language===language)&&
      (!scope||following.includes(p.repo.toLowerCase()))&&words.every(word=>[p.name,p.repo,p.description,p.category,p.language].join(' ').toLowerCase().includes(word)));
    select('#project-count').textContent=board.asOf?matches.length+' '+(matches.length===1?'project':'projects')+(matches.length!==items.length?' of '+items.length:''):'';
    reset.hidden=!(words.length||cause||language||scope);
    if(!matches.length){
      list.innerHTML=!board.asOf?(loading?'<p class="patch-loading" role="status">Loading the project directory…</p>':
        emptyState('signal','Project directory unavailable',loadError||'Unable to retrieve the project catalog.',button('refresh','Try again'))):
        emptyState('search',scope&&!following.length?'No followed projects':'No matching projects',scope&&!following.length?'Choose a project to add it to your daily feed.':'Try a broader search or reset the finder.');
      return;
    }
    list.innerHTML=matches.map(proj=>{
      const key=proj.repo.toLowerCase();
      const count=counts.get(key)||0;
      const repoUrl='https://github.com/'+proj.repo;
      const followed=following.includes(key);
      const guide=typeof proj.contributingUrl==='string'&&proj.contributingUrl.startsWith(repoUrl+'/')?
        '<a href="'+esc(proj.contributingUrl)+'" target="_blank" rel="noopener noreferrer" aria-label="Contributing guide for '+esc(proj.name)+'">Contributing guide '+icon('external',13)+'</a>':'';
      return '<article class="directory-row"><div class="directory-identity">'+projectIcon(proj.category)+'<div><h2>'+esc(proj.name)+'</h2><a class="directory-repo" href="'+esc(repoUrl)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(proj.repo)+' repository on GitHub">'+esc(proj.repo)+' '+icon('external',12)+'</a></div></div><div class="directory-detail"><div class="directory-meta"><span>'+esc(proj.category)+'</span>'+(proj.language?'<span>'+esc(proj.language)+'</span>':'')+'</div><p>'+esc(proj.description)+'</p><div class="directory-guide">'+guide+'</div></div><div class="directory-actions">'+
        (count?'<a class="btn" href="#explore?'+new URLSearchParams({query:proj.repo})+'" aria-label="Browse '+count+' '+(count===1?'issue':'issues')+' for '+esc(proj.name)+'">'+count+' '+(count===1?'issue':'issues')+'</a>':'<span class="directory-zero">0 indexed issues</span>')+
        '<button type="button" class="btn directory-follow" data-follow-repo="'+esc(key)+'" aria-label="'+(followed?'Following ':'Follow ')+esc(proj.name)+'" aria-pressed="'+followed+'">'+icon(followed?'check':'plus',15)+(followed?'Following':'Follow')+'</button></div></article>';
    }).join('');
  };
  finder.onsubmit=e=>{e.preventDefault();select('#project-count').focus();};
  finder.oninput=render;
  reset.onclick=()=>{for(const field of formControls)field.value='';render();formControls[0].focus();};
  list.onclick=e=>{
    const toggle=e.target.closest('[data-follow-repo]');
    if(!toggle)return;
    const key=toggle.dataset.followRepo;
    const following=preferences().following;
    try{
      const next=following.includes(key)?following.filter(repo=>repo!==key):[...following,key];
      setPreferences({following:next,reviewed:0});
      render();
      (select('[data-follow-repo="'+CSS.escape(key)+'"]',list)||select('#project-count')).focus({preventScroll:true});
      toast(next.includes(key)?'Added to your daily feed.':'Removed from your followed projects.');
    }catch{toast('Browser storage could not save this preference.');}
  };
  render();syncLabel();
  if(focusedField)finder.elements.namedItem(focusedField)?.focus({preventScroll:true});
}
function syncCollectionAction(saved) {
  const slot = select('#collection-action', main);
  if (page !== 'collection' || !slot) return;
  const known = new Set((saved || readSaved()).map(item => item.id.toLowerCase()));
  const hasUnsaved = [...visibleIssues.keys()].some(id => !known.has(id));
  const mode = hasUnsaved ? 'save' : visibleIssues.size ? 'open' : 'empty';
  if (slot.dataset.mode === mode) return;
  const restore = slot.contains(document.activeElement);
  slot.dataset.mode = mode;
  slot.hidden = mode === 'empty';
  slot.innerHTML = mode === 'save' ? button('save-collection','Save collection to workbench','bookmark','btn-dark') :
    mode === 'open' ? '<a class="btn btn-dark" href="#workbench">'+icon('bookmark',16)+'Open workbench</a>' : '';
  if (restore) slot.firstElementChild?.focus({preventScroll:true});
}

function workbench(){
  visibleIssues=new Map();
  const saved=readSaved();
  const indexed=new Map(board.issues.map(i=>[i.id.toLowerCase(),i]));
  const savedById=new Map(saved.map(item=>[item.id.toLowerCase(),item]));
  const resolveItem=ref=>indexed.get(ref)||observedIssues.get(ref)||(savedById.has(ref)?{...savedById.get(ref),offIndex:true}:(collectionIssue(ref,board.projects)||externalRef(ref)));
  const items=page==='collection'?sharedRefs.map(resolveItem).filter(Boolean):saved.map(item=>resolveItem(item.id.toLowerCase()));
  const known=new Set(items.map(i=>i.id.toLowerCase()));
  const missing=page==='collection'?sharedRefs.filter(id=>!known.has(id)):[];
  const collection=page==='collection';
  savedStages=new Map(collection?[]:items.map(item=>[item.id.toLowerCase(),getIssuePlan(item).stage]));
  const listed=collection||!benchStage?items:items.filter(item=>savedStages.get(item.id.toLowerCase())===benchStage);
  const tabs=!collection && saved.length ? '<div class="stage-tabs" role="group" aria-label="Filter saved issues by progress">'+
    Object.entries({'':'All saved',...stages}).map(([key,label])=>{
      const count=key?[...savedStages.values()].filter(stage=>stage===key).length:items.length;
      return '<button data-stage="'+key+'" aria-pressed="'+(key===benchStage)+'">'+label+' <span>'+count+'</span></button>';
    }).join('')+'</div>' : '';
  const awaitingCatalog = collection && missing.length && loading && !board.asOf;
  const extra=awaitingCatalog?'<p class="collection-note" role="status">Loading the project catalog…</p>':missing.length?'<div class="collection-note">'+missing.length+' '+(missing.length===1?'issue is':'issues are')+' outside the current catalog. Check the original on GitHub.<ul>'+missing.map(id=>{const [repo,num]=id.split('#');return '<li><a class="text-link" href="https://github.com/'+esc(repo)+'/issues/'+num+'" target="_blank" rel="noopener noreferrer">'+esc(id)+' ↗</a></li>';}).join('')+'</ul></div>':'';
  main.innerHTML='<div class="shell info-page"><header class="page-heading"><h1>'+(collection?'Shared collection':'Your workbench')+'</h1><p>'+(collection?'Save these public issues to your workbench, where you can keep a private contribution plan for each one.':'Track saved issues and continue your plans. Notes and progress stay in this browser.')+'</p></header><div class="bench-tools">'+(collection?'<span id="collection-action" hidden></span>'+(items.length?button('session','Plan a session','clock'):''):'')+(saved.length&&!collection?button('session','Plan a patch session','clock','btn-dark')+button('share','Share shortlist','share'):'')+'<a class="btn" href="#explore">'+icon('compass',16)+'Explore issues</a></div>'+extra+tabs+'<div class="issue-list work-list">'+(listed.length?listed.map(i=>renderIssue(i,!collection)).join(''):items.length?emptyState('bookmark','No issues at this stage','Change an issue’s status in its contribution plan.'):missing.length?'':emptyState('bookmark',collection?'No valid issues in this link':'Your workbench is empty',collection?'Ask the sender to copy the collection link again.':'Bookmark an issue on the board. Open it here to keep a private note, prepare a question, and plan your first contribution.'))+'</div></div>';
  if(collection)syncCollectionAction(saved);
}
function syncWatch(){
  if(page==='today' && !select('dialog[open]') && all('.lead-title[data-issue],.desk .issue-open').some(el=>{
    const item=visibleIssues.get(el.dataset.issue.toLowerCase());return item && !availableAt(item,board.asOf);
  }))daily();
  for(const el of all('[data-watch]')){
    const item=visibleIssues.get(el.dataset.watch.toLowerCase());
    if(item)el.textContent=pulse(item);
  }
}
function daily(){
  const active=main.contains(document.activeElement)?document.activeElement:null;
  const card=cardFocus(active);
  const key=active?.dataset.action?'action':active?.dataset.feed!==undefined?'feed':'';
  const selection=dailySelection(board,preferences(),highlight,feedKind);
  featured=selection.picks;
  if(highlight!==selection.lead?.id)highlight='';
  visibleIssues=new Map();
  main.innerHTML=dailyView({sync:syncControls(),changes,board,saved:readSaved(),renderIssue,register:i=>visibleIssues.set(i.id.toLowerCase(),i),feedLabel,loading,feedLimit,selection,kind:feedKind});
  syncClock();
  if(card)focusTarget(card)?.focus({preventScroll:true});
  else if(key)select('[data-'+key+'="'+CSS.escape(active.dataset[key])+'"]',main)?.focus({preventScroll:true});
}
function drawView(){
  setNav();
  if(page==='today')daily();
  else if(page==='discover')discoveryView(main,renderIssue,()=>visibleIssues.clear(),hash=>{
    history.replaceState(null,'',location.pathname+location.search+hash);routeKey=hash;
  });
  else if(page==='explore') explore();
  else if(page==='projects')projects();
  else if(page==='guide'){main.innerHTML=renderGuide();bindGuide(main);}
  else workbench();
  if(page==='today'||page==='workbench')checkSaved(readSaved(),syncWatch);
}
function updateBoardView(){
  updateIndexExplanation();
  select('.quick-find')?.closest('dialog')?.dispatchEvent(new Event('indexchange'));
  if(select('.cpd-dialog[open]')){pendingBoardRefresh=true;return;}
  if(page==='today')daily();
  else if(page==='explore'){renderFilters();renderResults();syncLabel();}
  else if(page==='projects')projects();
  else if(page==='collection'||page==='workbench')workbench();
}
async function refresh(force=false){
  lastAttempt=Date.now();const token=++latestRequest;loading=true;loadError='';syncClock();
  if(!board.asOf) snapshotBoard().then(data=>{if(token===latestRequest&&!settled){board=data;updateBoardView();}}).catch(()=>{});
  try {
    const next=await onlineBoard(force);
    if(token!==latestRequest)return;
    const edition=nextEdition(board,next);
    if(edition.source==='live'&&edition.cache!=='stale'&&edition.asOf!==board.asOf){
      changes=changedIssues(board,edition);
    }
    board=edition;
  }catch {
    if(token!==latestRequest)return;
    if(!board.asOf){try{board=await snapshotBoard();}catch{loadError='The server and the dated index could not be reached. Check your connection and try again.';}}
    else if(board.source==='live')board={...board,cache:'stale'};
  }finally{
    if(token===latestRequest){settled=true;loading=false;updateBoardView();if(force)toast(feedLabel());}
  }
}
function writeFilterUrl(){
  const params=new URLSearchParams();
  for(const [key,val] of Object.entries(filters)) if(val&&val!==defaultFilters[key])params.set(key,val);
  const hash='#explore'+(params.size?'?'+params:'');
  history.replaceState(null,'',location.pathname+location.search+hash);routeKey=hash;
}
function route(){
  const hash=location.hash||'#today';
  if(hash==='#main'){history.replaceState(null,'',location.pathname+location.search+'#explore');route();main.focus();return;}
  if(hash===routeKey)return;
  const [view,qs='']=hash.slice(1).split('?');
  page=hash.startsWith('#collection=')?'collection':['today','discover','projects','guide','workbench'].includes(view)?view:'explore';
  if(page==='explore'){
    const params=new URLSearchParams(qs);
    filters={...defaultFilters};
    for(const key of Object.keys(filters)){const val=params.get(key);if(val)filters[key]=val.slice(0,160);}
    if(filters.category&&!Object.hasOwn(categories,filters.category))filters.category='';
    if(!['mix','active','new','discussion'].includes(filters.sort))filters.sort='mix';
    if(!['','starter','help'].includes(filters.label))filters.label='';
  }
  if(page==='collection')sharedRefs=parseCollection(hash);
  limit=listSize;routeKey=hash;
  document.title=({today:'The Daily Patch',discover:'GitHub discovery',explore:'Open source for the public good',guide:'Field guide',projects:'Project directory',workbench:'Your workbench',collection:'Shared collection'})[page]+' — CommonPatch';
  drawView();window.scrollTo(0,0);
  if(page!=='workbench')benchStage='';
}
function patchBookmarks(issue, saved) {
  const id = issue.id.toLowerCase();
  for (const button of all('[data-save]', main)) {
    if (button.dataset.save.toLowerCase() !== id) continue;
    button.setAttribute('aria-pressed', String(saved));
    const label=button.classList.contains('save-lead')&&saved ? 'Saved to' : saved ? 'Remove from' : 'Save to';
    button.setAttribute('aria-label', label + ' workbench: ' + issue.title);
    button.title = saved ? 'Remove from workbench' : 'Save to workbench';
  }
}

function updatePlanSummary(issue, plan) {
  if (page !== 'workbench') return;
  if (benchStage && plan.stage !== benchStage) pendingWorkbenchSync = true;
  const summary = all('[data-plan-summary]', main).find(node => node.dataset.planSummary.toLowerCase() === issue.id.toLowerCase());
  const text = planSummary(plan);
  if (summary && summary.textContent !== text) summary.textContent = text;
  const id=issue.id.toLowerCase();
  if(!savedStages.has(id)||savedStages.get(id)===plan.stage)return;
  savedStages.set(id,plan.stage);
  for(const tab of all('[data-stage]',main)){
    const stage=tab.dataset.stage;
    const count=stage?[...savedStages.values()].filter(value=>value===stage).length:savedStages.size;
    select('span',tab).textContent=String(count);
  }
}

function cardFocus(trigger) {
  const kind = trigger?.dataset?.issue ? 'issue' : trigger?.dataset?.save ? 'save' : trigger?.dataset?.plan ? 'plan' : '';
  if (!kind) return null;
  return { kind, id: trigger.dataset[kind].toLowerCase(), index: all('[data-' + kind + ']', main).indexOf(trigger), route: routeKey, trigger };
}

function focusTarget(context) {
  if (!context) return null;
  if (context.route !== routeKey) return main;
  if (context.trigger.isConnected) return context.trigger;
  const cards = all('[data-' + context.kind + ']', main);
  return cards.find(node => node.dataset[context.kind].toLowerCase() === context.id) ||
    cards[Math.max(0, Math.min(context.index, cards.length - 1))] ||
    select('.bench-tools a[href="#explore"]', main) || select('#board-title', main) || main;
}

function syncWorkbenchMembership() {
  if (page !== 'workbench') return;
  if (select('.cpd-dialog[open]')) { pendingWorkbenchSync = true; return; }
  const saved = readSaved().filter(item => !benchStage || getIssuePlan(item).stage === benchStage);
  const shown = all('.work-list [data-issue]', main);
  if (shown.length === saved.length && shown.every((node, i) => node.dataset.issue.toLowerCase() === saved[i].id.toLowerCase())) return;
  const focus = cardFocus(document.activeElement);
  workbench();
  if (focus) focusTarget(focus)?.focus({ preventScroll: true });
}

function finishIssue(context) {
  const refresh = pendingBoardRefresh, sync = pendingWorkbenchSync;
  pendingBoardRefresh = false;
  pendingWorkbenchSync = false;
  if (refresh && page==='discover')refreshDiscovery();
  else if (refresh) updateBoardView();
  else if (sync) syncWorkbenchMembership();
  return focusTarget(context);
}

function saveIssue(issue){
  try{
    const added = toggleSaved(issue);
    savedCount();
    if(page==='today'){if(select('.cpd-dialog[open]'))pendingBoardRefresh=true;else daily();checkSaved(readSaved(),syncWatch);}
    patchBookmarks(issue, added);
    syncCollectionAction();
    syncWorkbenchMembership();
    toast(added ? 'Saved to your workbench.' : 'Removed from your workbench.');
    return added;
  } catch(error){toast(error.message);throw error;}
}

function setFilter(key,value){
  filters[key]=value;limit=listSize;
  writeFilterUrl();renderFilters();renderResults();
  const restored=key==='category'?'[data-category="'+CSS.escape(value)+'"]':'[data-filter="'+key+'"]';
  const inDialog=select('#utility-dialog[open]');
  (inDialog||main).querySelector(restored)?.focus({preventScroll:true});
}
function utilityDialog(title,html){
  const prev=select('#utility-dialog');if(prev)prev.remove();
  dialogTrigger=document.activeElement;
  const dlg=document.createElement('dialog');dlg.id='utility-dialog';dlg.className='native-dialog';
  dlg.setAttribute('aria-labelledby','util-title');
  dlg.innerHTML='<div class="dialog-heading"><h2 id="util-title">'+esc(title)+'</h2><button data-action="close" aria-label="Close">'+icon('close',19)+'</button></div>'+html;
  document.body.append(dlg);dlg.showModal();
  dlg.addEventListener('close',()=>{dlg.remove();if(dialogTrigger?.isConnected)dialogTrigger.focus({preventScroll:true});},{once:true});
  dlg.onclick=e=>{if(e.target===dlg){const b=dlg.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dlg.close();}};
  return dlg;
}
function findIssues(){
  const search=select('#issue-search');
  if(search){search.focus();search.select();return;}
  const dlg=utilityDialog('Find issues','<form class="quick-find"><label for="quick-query">Search titles, projects, languages or issue links</label><div><input type="search" id="quick-query" enterkeyhint="search" maxlength="160" autocomplete="off" placeholder="Try Python or accessibility"><button class="btn btn-dark">Search</button></div></form><p id="match-count" role="status"></p><div id="quick-matches"></div>');
  const input=select('#quick-query',dlg);
  const update=()=>{
    const query=input.value.trim();
    const rows=filterIssues(board.issues.filter(i=>availableAt(i,board.asOf)),{query});
    select('#match-count',dlg).textContent=!board.asOf?feedLabel():query?
      rows.length+' matching '+(rows.length===1?'issue':'issues'):'From the issue board';
    select('#quick-matches',dlg).innerHTML=rows.slice(0,4).map(item=>
      '<a href="#explore?query='+encodeURIComponent(item.id)+'"><small>'+esc(item.project)+' #'+item.number+'</small>'+esc(item.title)+'</a>').join('')+
      (!rows.length?'<a href="#explore">Browse all issues</a>':'');
  };
  input.addEventListener('input',update);
  select('form',dlg).onsubmit=e=>{
    e.preventDefault();
    const query=input.value.trim();
    dlg.close();
    location.hash='explore'+(query?'?query='+encodeURIComponent(query):'');
  };
  dlg.addEventListener('indexchange',update);
  input.focus();update();
}
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||select('dialog[open]'))return;
  if(e.target.isContentEditable||e.target.closest('input,select,textarea'))return;
  if(e.key==='/'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
    e.preventDefault();findIssues();
  }
});
async function shareList(){
  const saved=readSaved();if(!saved.length)return;
  const link=collectionLink(saved.map(i=>i.id));
  const limitNote=saved.length>20?' The link includes the first 20 saved issues.':'';
  const dlg=utilityDialog('Share your shortlist','<p>Anyone with this link can see the public issue references. Your draft notes and checklist stay on this device.'+limitNote+'</p><label class="sr-only" for="share-url">Public collection link</label><input id="share-url" class="share-field" readonly value="'+esc(link)+'">'+button('copy-link','Copy collection link','share','btn-dark')+'<p id="share-state" role="status"></p>');
  select('#share-url',dlg).select();
}
async function command(name){
  if((name==='next-pick'||name==='previous-pick') && featured.length){
    const current=Math.max(0,featured.findIndex(issue=>issue.id===highlight));
    highlight=featured[(current+(name==='next-pick'?1:-1)+featured.length)%featured.length].id;
    daily();
  }
  if(name==='find')findIssues();
  if(name==='feed-more'){const old=feedLimit;feedLimit+=6;daily();all('.desk .issue-open')[old]?.focus({preventScroll:true});}
  if(name==='follow'){
    const prefs=preferences();
    const dlg=utilityDialog('Follow projects','<p>Choose which projects appear in your daily issue feed. An empty selection shows the whole catalog.</p><fieldset class="follow-list"><legend class="sr-only">Projects to follow</legend>'+board.projects.map(p=>'<label><input type="checkbox" name="follow" value="'+esc(p.repo.toLowerCase())+'" '+(prefs.following.includes(p.repo.toLowerCase())?'checked':'')+'>'+esc(p.name)+'</label>').join('')+'</fieldset>'+button('save-follows','Save projects','check','btn-dark'));
    dlg.querySelector('input')?.focus();
  }
  if(['save-follows','review','reset-review'].includes(name)){
    const dlg=select('#utility-dialog');
    try{
      const fields=name==='save-follows'?{following:all('input[name=follow]:checked',dlg).map(el=>el.value),reviewed:0}:{reviewed:name==='review'?Date.parse(board.asOf):0};
      setPreferences(fields);feedLimit=5;feedKind='';highlight='';dlg?.close();daily();
      select('[data-action=follow]')?.focus({preventScroll:true});
    }catch{toast('Browser storage could not save this preference.');}
  }
  if(name==='filters'){utilityDialog('Filter opportunities','<div id="filter-dialog-body"></div>'+button('close','Show results','check','btn-dark'));renderFilters();}
  if(name==='close'){select('#utility-dialog')?.close();}
  if(name==='clear'){filters={...defaultFilters};limit=listSize;writeFilterUrl();if(select('#issue-search'))select('#issue-search').value='';if(select('[data-filter=sort]'))select('[data-filter=sort]').value='mix';renderFilters();renderResults();}
  if(name==='more'){const old=limit;limit+=listSize;renderResults();all('.issue-open')[old]?.focus({preventScroll:true});}
  if(name==='save-collection' && page==='collection'){
    try {
      const issues=[...visibleIssues.values()];
      const added=saveCollection(issues);
      savedCount();
      for(const issue of issues)patchBookmarks(issue,true);
      syncCollectionAction();
      toast(added ? added+' '+(added===1?'issue added':'issues added')+' to your workbench.' : 'This collection is already in your workbench.');
    } catch(error){toast(error.message);}
  }
  if(name==='share')await shareList();
  if(name==='session')openSession(page==='collection' ? [...visibleIssues.values()] : readSaved(),{makeLink:ids=>collectionLink(ids)});
  if(name==='copy-link'){
    const input=select('#share-url');
    try{await navigator.clipboard.writeText(input.value);select('#share-state').textContent='Collection link copied.';}
    catch{input.focus();input.select();select('#share-state').textContent='Link selected. Use your device’s Copy command.';}
  }
  if(name==='index-status'){
    utilityDialog('About this index','<div id="index-explanation"></div>'+button('recheck-index','Refresh index','refresh','btn-dark'));
    updateIndexExplanation();
  }
  if(name==='recheck-index'){
    const action=select('[data-action="recheck-index"]');
    if(action)action.disabled=true;
    await refresh(true);
    if(action?.isConnected){action.disabled=false;action.focus();}
  }
  if(name==='updates'){
    utilityDialog('New and updated issues','<div class="update-list">'+changes.map(issue=>
      '<a href="'+esc(issue.url)+'" target="_blank" rel="noopener noreferrer"><small>'+esc(issue.repo)+' #'+issue.number+'</small>'+esc(issue.title)+' ↗</a>').join('')+'</div>');
  }
  if(name==='refresh'||name==='sync')await refresh(true);
}
document.addEventListener('click',e=>{
  if(e.target.closest('.skip-link')){e.preventDefault();main.focus();return;}
  const el=e.target.closest('button');
  if(!el)return;
  const d=el.dataset;
  if(d.issue||d.plan){
    const item=visibleIssues.get((d.issue||d.plan).toLowerCase());
    const focus = cardFocus(el);
    if(item)openIssue(item,{
      projects:board.projects,
      onIssueRead:(issue,data)=>{
        if(data.source==='live' && data.cache!=='stale'){
          const key=issue.id.toLowerCase();
          checkedIssues.set(key,recordStatus(checkedIssues.get(key),issue,data.asOf));
          if(!availableAt(issue,board.asOf)||page==='today'||page==='workbench')pendingBoardRefresh=true;
        }
        if (!item.offIndex) return;
        refreshSavedTitle(issue);
        observedIssues.set(item.id.toLowerCase(), {...issue, offIndex:true});
        pendingBoardRefresh = true;
      },
      onClose:()=>finishIssue(focus),
      isSaved:item=>isSaved(typeof item==='string'?item:item.id),
      toggleSaved:saveIssue,
      onPlanChange:(issue,plan)=>{
        updatePlanSummary(issue,plan);
        if(isSaved(issue.id))return true;
        if(plan.stage === 'preparing' && !plan.note && !plan.approach && !plan.checks.some(Boolean))return false;
        try{return saveIssue(issue);}catch{return false;}
      },
      initialFocus:el,openPlan:Boolean(d.plan),
      source:item.offIndex?'saved':item.external?'live':board.source,
      asOf:item.offIndex?null:board.asOf,
      cache:item.offIndex?null:board.cache
    });
  }else if(d.save){const issue=visibleIssues.get(d.save.toLowerCase());if(issue)try{saveIssue(issue);}catch{}}
  else if(d.feed!==undefined){feedKind=d.feed;feedLimit=5;daily();}
  else if(d.stage!==undefined){benchStage=d.stage;workbench();select('[data-stage="'+CSS.escape(benchStage)+'"]')?.focus({preventScroll:true});}
  else if(d.removeFilter){
    if(d.removeFilter==='query')select('#issue-search').value='';
    setFilter(d.removeFilter,'');
    select('#board-title')?.focus({preventScroll:true});
  }
  else if(d.category!==undefined)setFilter('category',d.category);
  else if(d.project){location.hash='explore?query='+encodeURIComponent(d.project);}
  else if(d.action)command(d.action);
});
document.addEventListener('change',e=>{if(e.target.dataset.filter)setFilter(e.target.dataset.filter,e.target.value);});
window.addEventListener('hashchange',()=>{select('.cps-dialog[open]')?.close();select('#utility-dialog[open]')?.close();select('.cpd-dialog[open]')?.close();route();});
window.addEventListener('storage',e=>{
  if(page==='projects' && (e.key===dailyKey||e.key===null))projects();
  if(page==='today' && (e.key===dailyKey || e.key==='commonpatch:saved:v1' || e.key===null))updateBoardView();
  if(e.key==='commonpatch:saved:v1'||e.key===null){
    savedCount();
    const savedIds = new Set(readSaved().map(issue => issue.id.toLowerCase()));
    for(const item of visibleIssues.values())patchBookmarks(item,savedIds.has(item.id.toLowerCase()));
    syncCollectionAction();
    syncWorkbenchMembership();
  }
  if(page==='workbench'&&benchStage)syncWorkbenchMembership();
  if(page==='workbench'&&(e.key===null||e.key?.startsWith('commonpatch-plan-v1:'))){
    const id=e.key?.slice('commonpatch-plan-v1:'.length);
    for(const issue of visibleIssues.values())if(!id||issue.id.toLowerCase()===id)updatePlanSummary(issue,getIssuePlan(issue));
  }
});
function tick(){
  if(document.hidden)return;
  if(page==='discover')tickDiscovery();
  syncClock();
  if(navigator.onLine && !loading && Date.now()-lastAttempt>=interval)refresh();
  if(page==='today'||page==='workbench')checkSaved(readSaved(),syncWatch);
}
document.addEventListener('visibilitychange',tick);
window.addEventListener('offline',syncClock);
window.addEventListener('online',()=>{lastAttempt=0;if(!document.hidden)refresh(true);});
setInterval(tick,60000);
route();refresh();
