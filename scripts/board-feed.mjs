import {readFile,writeFile} from 'node:fs/promises';
import {createService} from '../lib/board-service.js';

const projects=JSON.parse(await readFile(new URL('../public/data/projects.json',import.meta.url)));
async function fetchImpl(url,options){
  if(url.origin!=='https://api.github.com'||url.pathname!=='/search/issues')throw Error('Unexpected board endpoint');
  if(process.env.GH_TOKEN)options.headers.Authorization='Bearer '+process.env.GH_TOKEN;
  return fetch(url,options);
}
const board=await createService({projects,fetchImpl}).getBoard();
if(!board.complete||board.source!=='live'||!board.issues.length)throw Error('Incomplete check. Keeping the last complete board.');
const {asOf,issues}=board;
await writeFile(process.argv[2],JSON.stringify({asOf,source:'snapshot',complete:true,issues})+'\n');
console.log('Checked',projects.length,'projects and indexed',issues.length,'issues at',asOf);
