const savedKey = 'commonpatch:saved:v1';
const maxSaved = 80;
const maxShared = 20;
const referencePattern = /^([a-z\d][a-z\d-]{0,38}\/(?!\.{1,2}#)[\w.-]{1,100})#([1-9]\d{0,8})$/i;

export function validRef(id) {
  return typeof id === 'string' && id.length <= 150 && referencePattern.test(id);
}

function minimalIssue(raw) {
  if (!raw || !validRef(raw.id)) return null;
  const parts = raw.id.match(referencePattern);
  const number = Number(parts[2]);
  const repo = parts[1];
  if (typeof raw.repo !== 'string' || raw.repo.toLowerCase() !== repo.toLowerCase() || Number(raw.number) !== number || !raw.title) return null;
  const result = {id:raw.id, repo, number, url:'https://github.com/'+repo+'/issues/'+number};
  for (const key of ['title','category','project','language','createdAt','updatedAt']) result[key] = String(raw[key] || '').slice(0,1000);
  if (raw.external === true) result.external = true;
  result.labels = (Array.isArray(raw.labels) ? raw.labels : []).filter(l => typeof l === 'string').slice(0,35);
  result.comments = Math.max(0, Number(raw.comments)||0);
  result.assigneeCount = Math.max(0, Number(raw.assigneeCount)||0);
  return result;
}

export function readSaved(storage) {
  try {
    storage ??= globalThis.localStorage;
    const records = JSON.parse(storage.getItem(savedKey) || '[]');
    if (!Array.isArray(records)) return [];
    const seen = new Set();
    return records.map(minimalIssue).filter(issue => {
      if (!issue || seen.has(issue.id.toLowerCase())) return false;
      seen.add(issue.id.toLowerCase());
      return true;
    }).slice(0,maxSaved);
  } catch {return [];}
}

// A detail lookup may resolve a placeholder after the shared list was saved.
export function refreshSavedTitle(issue, storage) {
  try {
    storage ??= globalThis.localStorage;
    const clean = minimalIssue(issue);
    if (!clean) return;
    const records = JSON.parse(storage.getItem(savedKey));
    if (!Array.isArray(records)) return;
    const saved = records.find(item => typeof item?.id === 'string' && item.id.toLowerCase() === clean.id.toLowerCase());
    if (!saved || saved.title === clean.title) return;
    saved.title = clean.title;
    storage.setItem(savedKey, JSON.stringify(records));
  } catch { /* The detail view remains available when storage is read-only. */ }
}

export function toggleSaved(issue,storage) {
  try {storage ??= globalThis.localStorage;} catch {throw new Error('Browser storage is unavailable. You can still browse and open issues.');}
  const clean = minimalIssue(issue);
  if (!clean) throw new Error('This issue reference is invalid.');
  const docs = readSaved(storage);
  const index = docs.findIndex(doc => doc.id.toLowerCase() === clean.id.toLowerCase());
  const adding = index === -1;
  if (adding && docs.length >= maxSaved) throw new Error('Your workbench holds 80 issues. Remove one before adding another.');
  if (adding) docs.unshift(clean); else docs.splice(index,1);
  try {storage.setItem(savedKey,JSON.stringify(docs));}
  catch {throw new Error('Your browser could not save this change. Check site storage permissions.');}
  return adding;
}

// A collection is one bookmark update: either every new issue fits, or none are added.
export function saveCollection(issues, storage) {
  let existing;
  try {
    storage ??= globalThis.localStorage;
    const raw = storage.getItem(savedKey);
    existing = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(existing) || existing.length > maxSaved || existing.some(item => !minimalIssue(item))) throw new Error();
  } catch {
    throw new Error('Your saved workbench could not be read. The collection has not been added.');
  }
  if (!Array.isArray(issues)) throw new Error('This collection is unavailable.');
  const seen = new Set(existing.map(item => item.id.toLowerCase()));
  const additions = [];
  for (const issue of issues) {
    const clean = minimalIssue(issue);
    if (!clean) throw new Error('A collection issue could not be verified. Refresh the shortlist and try again.');
    const ref = clean.id.toLowerCase();
    if (!seen.has(ref)) { seen.add(ref); additions.push(clean); }
  }
  if (!additions.length) return 0;
  const excess = existing.length + additions.length - maxSaved;
  if (excess > 0) throw new Error('Your workbench holds up to 80 issues. Remove ' + excess +
    (excess === 1 ? ' bookmark' : ' bookmarks') + ' to make room for this collection.');
  try { storage.setItem(savedKey, JSON.stringify([...additions, ...existing])); }
  catch { throw new Error('Your browser could not save this collection. Check site storage permissions.'); }
  return additions.length;
}

export function isSaved(id) {
  return readSaved().some(item=>item.id.toLowerCase()===String(id).toLowerCase());
}

export function parseCollection(hash) {
  if (!hash.startsWith('#collection=')) return [];
  try {
    const decoded=decodeURIComponent(hash.slice(12));
    return [...new Set(decoded.split(',').filter(validRef).map(x=>x.toLowerCase()))].slice(0,maxShared);
  } catch {return [];}
}

// Shared URLs outlive the search index. Catalog metadata is enough to reopen the
// detail endpoint without treating the issue as currently open or unassigned.
export function collectionIssue(ref, projects) {
  if (!validRef(ref)) return null;
  const [repo, issueNumber] = ref.split('#');
  const project = projects.find(item => item.repo.toLowerCase() === repo.toLowerCase());
  if (!project) return null;
  return { id: project.repo + '#' + issueNumber, repo: project.repo, number: Number(issueNumber),
    title: project.name + ' issue #' + issueNumber, project: project.name,
    category: project.category, language: project.language, labels: [], offIndex: true };
}

export function collectionLink(ids, base=globalThis.location.href) {
  const list=[...new Set(ids.filter(validRef).map(ref=>ref.toLowerCase()))].slice(0,maxShared);
  const url=new URL(base); url.search=''; url.hash='collection='+encodeURIComponent(list.join(','));
  return url.href;
}

export function starter(issue){
  return issue.labels.some(label=>/good first|first[- ]timer|beginner|starter|newcomer|easy pick/i.test(label));
}

export function filterIssues(issues, {query='',category='',language='',label='',sort='mix'}={}) {
  const input=query.trim().toLowerCase();
  const githubIssue = input.match(/^https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/([1-9]\d*)\/?(?:[?#].*)?$/);
  const reference=githubIssue ? githubIssue[1]+'#'+githubIssue[2] : input;
  const words=reference.split(/\s+/).filter(Boolean);
  const list=issues.filter(item=>{
    if(validRef(reference) && item.id.toLowerCase()!==reference) return false;
    if(category && item.category!==category) return false;
    if(language && item.language!==language) return false;
    if(label==='starter'&&!starter(item))return false;
    if(label==='help'&&!item.labels.some(l=>/^(help wanted|help welcome)$/i.test(l)))return false;
    const hay=[item.id,item.title,item.repo,item.project,item.category,item.language,...item.labels,'#'+item.number].join(' ').toLowerCase();
    return words.every(word=>hay.includes(word));
  });
  list.sort((a,b)=>{
    if(sort==='discussion' && a.comments!==b.comments) return a.comments-b.comments;
    const field=sort==='new'?'createdAt':'updatedAt';
    return String(b[field]).localeCompare(String(a[field]))||a.id.localeCompare(b.id);
  });
  if(sort!=='mix')return list;
  const groups=new Map();
  list.forEach(item=>{if(!groups.has(item.category))groups.set(item.category,[]);groups.get(item.category).push(item);});
  const mixed=[];
  while(mixed.length<list.length) for(const group of groups.values()) if(group.length)mixed.push(group.shift());
  return mixed;
}

export function normalizeBoard(input,projects) {
  if(!input || !Array.isArray(input.issues) || !Array.isArray(projects) || !Number.isFinite(Date.parse(input.asOf))) throw new Error('The issue index is unavailable.');
  const ids=new Set();
  const issues=input.issues.map(raw=>{
    const item=minimalIssue(raw);
    if(!item)return null;
    if(typeof raw.body==='string') item.body=raw.body.slice(0,45000);
    if(raw.state==='open'||raw.state==='closed') item.state=raw.state;
    if(typeof raw.locked==='boolean') item.locked=raw.locked;
    return item;
  }).filter(item=>{
    if(!item||ids.has(item.id.toLowerCase()))return false;
    ids.add(item.id.toLowerCase());return true;
  });
  return {...input,issues,projects};
}

async function fetchJSON(path,signal,force=false) {
  const result=await fetch(path,{signal,cache:force?'no-cache':'default',headers:{Accept:'application/json'}});
  if(!result.ok)throw new Error('HTTP '+result.status);
  return result.json();
}

export async function snapshotBoard(signal) {
  const [snapshot,projects]=await Promise.all([fetchJSON('./data/board.json',signal),fetchJSON('./data/projects.json',signal)]);
  return normalizeBoard({...snapshot,source:'snapshot'},projects);
}
export async function onlineBoard(force=false) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),14000);
  try {
    const raw=await fetchJSON('./api/board',controller.signal,force);
    return normalizeBoard(raw,raw.projects);
  } finally {clearTimeout(timer);}
}
