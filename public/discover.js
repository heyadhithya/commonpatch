import {discover} from './github-discovery.js';
import {esc,icon} from './icons.js';
import {availableAt,evidence} from './daily.js';
import {policyNames,policies} from './policies.js';
let term='',policy='',page=1,request;
let lastSearch=0,refreshActive;
export function refreshDiscovery(){refreshActive?.();}
export function tickDiscovery(){
  if(Date.now()-lastSearch>=300000)refreshActive?.();
}
function githubSearch(){
  const names=policies.filter(p=>p.kind===policy && p.repo.toLowerCase().includes(term.toLowerCase())).map(p=>'repo:'+p.repo);
  const scope=term.includes('/')?'repo:'+term:names.length?names.join(' '):term;
  const url=new URL('https://github.com/search');
  url.search=new URLSearchParams({type:'issues',q:'is:issue is:open archived:false is:unlocked no:assignee label:"good first issue","help wanted" '+scope});
  return '<a class="text-link" href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer">Browse GitHub’s issue search ↗</a>';
}
export function discoveryView(main, rows, clear, writeRoute) {
  const params=new URLSearchParams(location.hash.split('?')[1]||'');
  term=(params.get('q')||'').slice(0,80);
  policy=Object.hasOwn(policyNames,params.get('policy'))?params.get('policy'):'';
  page=Math.max(1,Math.min(200,parseInt(params.get('page'),10)||1));
  function syncRoute(){
    const next=new URLSearchParams();
    if(term)next.set('q',term);
    if(policy)next.set('policy',policy);
    if(page>1)next.set('page',page);
    writeRoute('#discover'+(next.size?'?'+next:''));
  }
  main.innerHTML=`<section class="shell desk discovery"><header class="edition"><div><h1>GitHub search</h1><p>Open, unassigned issues in established public repositories.</p></div></header>
  <form class="discovery-form"><label>Project or topic<input name="q" type="search" maxlength="80" placeholder="e.g. maps or electron/electron" value="${esc(term)}"></label><label>AI contribution policy<select name="policy"><option value="">Any policy</option>${Object.entries(policyNames).map(([key,title])=>'<option value="'+key+'" '+(policy===key?'selected':'')+'>'+esc(title)+'</option>').join('')}</select></label><button class="btn btn-dark" type="submit">${icon('search',17)} Search GitHub</button></form>
  <details class="criteria"><summary>How repositories are selected</summary><p>Public, non-fork, active repositories with at least 100 stars, a recognized license and a push in the past year. Topic search samples repositories with beginner issues, ordered by stars. An exact repository search also checks help-wanted labels. Checked policy filters cover projects with linked maintainer guidance.</p></details><div class="discover-results" aria-live="polite"></div></section>`;
  const form=main.querySelector('form');
  const results=main.querySelector('.discover-results');
  async function search(background=false){
    if(!results.isConnected)return;
    lastSearch=Date.now();
    request?.abort();const ctl=new AbortController();request=ctl;
    if(!background)results.innerHTML='<p class="desk-empty">Checking repository activity and open issues…</p>';
    try {
      let r={ok:false,status:503},data={};
      try{
        r=await fetch('./api/discover?'+new URLSearchParams({q:term,policy,page}),{signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(14000)])});
        data=await r.json();
      }catch(e){if(ctl.signal.aborted)throw e;r={ok:false,status:503};}
      if (r.status===400) throw Error(data.error||'Check the project or topic and try again.');
      if (!r.ok || data.source!=='live' || data.cache==='stale' || !Array.isArray(data.issues)) {
        const request=async(path)=>{
          const response=await fetch('https://api.github.com'+path,{signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(5000)]),credentials:'omit',referrerPolicy:'no-referrer'});
          if(!response.ok)throw Object.assign(Error('GitHub search is temporarily unavailable.'),{status:response.status});
          return response.json();
        };
        try {
          const fresh=await discover({term,policy,page},request,Date.now());
          data={...fresh,source:'live',asOf:new Date().toISOString()};
        } catch(e){if(!r.ok || !Array.isArray(data.issues))throw Error('Could not reach GitHub. Check your connection and try again.');}
      }
      if(ctl.signal.aborted||!results.isConnected)return;
      clear();
      const matches=data.issues.filter(i=>availableAt(i,data.asOf));
      const resultRows=matches.map(i=>'<div class="discovered-issue">'+rows(i)+evidence(i)+'</div>').join('');
      results.innerHTML='<header class="desk-heading"><div><h2>Issue matches</h2><p>'+matches.length+' in this sample · '+(data.source==='live'&&data.cache!=='stale'?'Checked':'Last recorded')+' '+esc(new Date(data.asOf).toLocaleString())+'</p></div></header>'+
        (resultRows||'<p class="desk-empty">No matching opportunities in this sample. Try another project or policy.</p>')+
        '<div class="desk-links">'+(page>1?'<button data-step="-1">← Previous repositories</button>':'')+(data.more?'<button data-step="1">Next repositories →</button>':'')+githubSearch()+'</div>';
    }catch(e){if(!ctl.signal.aborted&&results.isConnected)results.innerHTML='<p class="desk-empty">'+esc(e.name==='TimeoutError'?'GitHub took too long to respond.':e.message)+' <button class="text-link" data-retry>Retry search</button></p>'+githubSearch();}
  }
  form.onsubmit=e=>{e.preventDefault();term=form.elements.q.value.trim();policy=form.elements.policy.value;page=1;syncRoute();search();};
  results.onclick=e=>{const step=e.target.closest('[data-step]');if(step){page+=Number(step.dataset.step);syncRoute();search();}else if(e.target.closest('[data-retry]'))search();};
  refreshActive=()=>search(true);
  search();
}
