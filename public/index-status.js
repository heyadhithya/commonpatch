export function describeIndex(board, loading) {
  if (!board.asOf) return loading
    ? { label: 'Checking GitHub…', detail: 'CommonPatch is retrieving the project index.' }
    : { label: 'Index unavailable', detail: 'The index could not be retrieved. Retry when you have a connection.' };
  if (board.cache === 'stale') return {
    label: 'Last successful check',
    detail: 'The latest search could not be verified. The board is showing the most recent available check.'
  };
  if (loading && board.source === 'snapshot' && board.complete) return {
    label: 'Checking for updates…', detail: 'Showing the last complete edition while GitHub is checked.'
  };
  if (board.source === 'snapshot' && board.complete) return {
    label: 'Last complete index',
    detail: 'The latest search could not be verified. This saved edition covers every project at the time shown. CommonPatch will retry automatically.'
  };
  if (board.source === 'snapshot') return {
    label: 'Dated snapshot',
    detail: 'You are viewing a saved edition of the board. Its timestamp shows when these opportunities were checked. Open an issue to check its current status.'
  };
  if (board.partial) return {
    label: 'Partial GitHub index',
    detail: 'GitHub returned a limited set of matches. Counts include only the issues retrieved in this check. More opportunities may exist in the original repositories.'
  };
  return {
    label: 'GitHub sync',
    detail: 'The latest available GitHub search returned these open, unlocked and unassigned issues with invitation labels from their maintainers.'
  };
}

// Compare only successful editions. A rate-limit fallback must never roll the feed back.
export function nextEdition(current,next){
  if(current.asOf && ((current.complete && next.partial && Date.now()-Date.parse(current.asOf)<86400000) || Date.parse(next.asOf)<Date.parse(current.asOf) ||
    (current.source==='live' && next.source!=='live' && Date.parse(next.asOf)===Date.parse(current.asOf)))){
    return {...current,cache:'stale'};
  }
  return next;
}

export function changedIssues(previous,next){
  if(previous.source!=='live'||next.source!=='live'||next.cache==='stale')return [];
  const seen=new Map(previous.issues.map(i=>[i.id.toLowerCase(),Date.parse(i.updatedAt)]));
  return next.issues.filter(i=>{
    const id=i.id.toLowerCase();
    return !seen.has(id)||Date.parse(i.updatedAt)>seen.get(id);
  });
}
