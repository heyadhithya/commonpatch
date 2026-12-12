import {readFile} from 'node:fs/promises';
let latest,expires=0;
export async function publishedSample(params){
  if (params.get('q') || (params.get('page')||'1')!=='1') return null;
  const policy=params.get('policy')||'';
  if(!['','allowed','prohibited','unknown'].includes(policy))return null;
  if(Date.now()>=expires){
    try{
      const response=await fetch('https://github.com/heyadhithya/commonpatch/releases/download/discovery-feed/discovery.json',{signal:AbortSignal.timeout(3000)});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!Array.isArray(data['']?.issues)||!Number.isFinite(Date.parse(data[''].asOf)))throw Error();
      latest=data;
      expires=Date.now()+300000;
    }catch{
      if(!latest)latest=JSON.parse(await readFile(new URL('../public/data/discovery.json',import.meta.url),'utf8'));
      expires=Date.now()+60000;
    }
  }
  return latest?.[policy]||null;
}

export async function publishedBoard(){
  const response=await fetch('https://github.com/heyadhithya/commonpatch/releases/download/board-feed/board.json',{
    signal:AbortSignal.timeout(2200)
  });
  if(!response.ok)return null;
  const board=await response.json();
  if(board?.complete!==true||board.partial||!Array.isArray(board.issues)||!board.issues.length||
     !Number.isFinite(Date.parse(board.asOf))||Date.parse(board.asOf)>Date.now()+60000)return null;
  return board;
}
