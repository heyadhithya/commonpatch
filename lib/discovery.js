import { policies } from '../public/policies.js';

export const repoPattern = /^[a-z\d][a-z\d-]{0,38}\/(?!\.{1,2}$)[\w.-]{1,100}$/i;
export function established(repo, cutoff) {
  return repo && repoPattern.test(repo.full_name) && repo.private === false && repo.archived === false &&
    repo.disabled === false && repo.fork === false && repo.stargazers_count >= 100 &&
    Date.parse(repo.pushed_at) >= cutoff && repo.license?.spdx_id && !['NOASSERTION','NONE'].includes(repo.license.spdx_id);
}

export async function discover({term,policy,page}, request, now) {
  const cutoff = now - 365 * 86400000;
  const exact = repoPattern.test(term);
  const limited = policy === 'allowed' || policy === 'prohibited';
  let repos, more = false;
  if (exact || limited) {
    const names = exact ? [term] : policies.filter(p=>p.kind===policy && p.repo.toLowerCase().includes(term.toLowerCase())).map(p=>p.repo);
    repos = await Promise.all(names.map(async name => {
      try {return await request('/repos/'+name,'core');} catch(e){if(e.status===404)return null;throw e;}
    }));
  } else {
    const params = new URLSearchParams({q:[term,'archived:false fork:false stars:>=100 good-first-issues:>0','pushed:>='+new Date(cutoff).toISOString().slice(0,10)].join(' ').trim(),sort:'stars',order:'desc',per_page:'5',page:String(page)});
    const data = await request('/search/repositories?'+params,'search');
    repos = data.items;
    more = page*5 < Math.min(data.total_count,1000);
  }
  const projects = repos.filter(r=>established(r,cutoff)).filter(r=>{
    const rule = policies.find(p=>p.repo.toLowerCase()===r.full_name.toLowerCase());
    return !policy || (rule?.kind||'unknown')===policy;
  }).map(r=>({repo:r.full_name,name:r.name,stars:r.stargazers_count,license:r.license.spdx_id,language:r.language||'',pushedAt:r.pushed_at}));
  const issues=[];
  // Keep issue-search queries below GitHub's 256-character limit.
  const scopes=[];
  for(const project of projects){
    const term='repo:'+project.repo;
    const last=scopes.length-1;
    if(last>=0 && scopes[last].length+term.length<164) scopes[last]+=' '+term;
    else scopes.push(term);
  }
  for (const scope of scopes) {
    const params=new URLSearchParams({q:'is:issue is:open is:unlocked no:assignee '+scope+' label:"good first issue","help wanted","E-easy","E-less-easy"',sort:'updated',order:'desc',per_page:'40'});
    const data=await request('/search/issues?'+params,'search');
    for(const row of data.items){
      const project=projects.find(p=>row.repository_url?.toLowerCase()==='https://api.github.com/repos/'+p.repo.toLowerCase());
      if(!project || row.pull_request || row.state!=='open' || row.locked!==false || !Array.isArray(row.assignees) || row.assignees.length || row.assignee || !Number.isSafeInteger(row.number) || row.number<=0 || !row.title)continue;
      const labels=(row.labels||[]).map(l=>l.name||l);
      if(!labels.some(l=>['good first issue','help wanted','e-easy','e-less-easy'].includes(String(l).toLowerCase())))continue;
      issues.push({...project,project:project.name,id:project.repo+'#'+row.number,number:row.number,title:row.title,labels,comments:row.comments,updatedAt:row.updated_at,createdAt:row.created_at,state:'open',locked:false,assigneeCount:0,external:true,url:'https://github.com/'+project.repo+'/issues/'+row.number});
    }
  }
  return {issues:issues.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),projects,more};
}
