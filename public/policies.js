// Classifications apply to contributions to these exact repositories.
export const policies = [
  {repo:'electron/electron', kind:'allowed', detail:'Review, understand and test your work. Disclose AI-generated code accepted largely as written.', url:'https://github.com/electron/governance/blob/main/policy/ai.md'},
  {repo:'kubernetes/kubernetes', kind:'allowed', detail:'Human contributors must understand their changes, explain them and engage with reviewers. Read the project’s disclosure guidance.', url:'https://www.kubernetes.dev/docs/guide/contributing/#ai-guidance'},
  {repo:'servo/servo', kind:'prohibited', detail:'Submit human-authored code, docs, issues and comments. The project lists exceptions for translation and learning.',url:'https://book.servo.org/policy/ai-usage.html'},
  {repo:'libsdl-org/SDL', kind:'prohibited', detail:'SDL asks contributors to avoid generative AI throughout the contribution, including code and issue comments.', url:'https://github.com/libsdl-org/SDL/blob/main/AGENTS.md'}
];
export const policyNames = {allowed:'AI allowed with conditions', prohibited:'No AI-generated submissions', unknown:'AI policy unverified'};
export function policyFor(repo) {
  return policies.find(item=>item.repo.toLowerCase()===repo.toLowerCase()) ||
    {kind:'unknown', detail:'Check the repository’s contributor guide before using AI.',url:'https://github.com/'+repo+'/contribute'};
}
