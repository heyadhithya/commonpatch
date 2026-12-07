import {writeFile} from 'node:fs/promises';
import {discover} from '../public/github-discovery.js';
const asOf=new Date().toISOString();
const samples={};
const replies=new Map();
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(path){
  if(replies.has(path))return replies.get(path);
  const headers={Accept:'application/vnd.github+json','User-Agent':'CommonPatch-daily-feed'};
  if(process.env.GH_TOKEN)headers.Authorization='Bearer '+process.env.GH_TOKEN;
  for(let attempt=0;attempt<3;attempt++){
    const response=await fetch('https://api.github.com'+path,{headers,redirect:'error',signal:AbortSignal.timeout(18000)});
    if(response.ok){
      const data=await response.json();
      replies.set(path,data);
      if(path.startsWith('/search/'))await delay(2100);
      return data;
    }
    const detail=(await response.json().catch(()=>({}))).message||'';
    if(attempt===2 || ![429,403].includes(response.status))throw Object.assign(Error('GitHub '+response.status+' '+detail),{status:response.status});
    const seconds=Number(response.headers.get('retry-after'))||65;
    console.warn('GitHub search paused. Retrying in '+seconds+' seconds.');
    await delay(Math.min(120,Math.max(5,seconds))*1000);
  }
}
for(const policy of ['','allowed','prohibited','unknown']){
  const result=await discover({term:'',policy,page:1},request,Date.parse(asOf));
  samples[policy]={...result,source:'snapshot',cache:'stale',asOf};
}
await writeFile(process.argv[2],JSON.stringify(samples));
