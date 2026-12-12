#!/usr/bin/env node
// node scripts/wait-artifact.test.mjs — wait-artifact.mjs against a made-up run: when it goes on, when it gives up.
import { waitArtifact, jobMatches } from './wait-artifact.mjs';
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : ' ' + JSON.stringify(x ?? ''))); if (!c) fails++; };

// A run whose state follows the poll count: script(i) -> { artifacts, jobs } or throws.
function fake(script) {
  let i = 0, t = 0; const calls = [];
  const api = async (p) => { calls.push(p); const s = script(i); if (s instanceof Error) throw s; return p.includes('/artifacts') ? { artifacts: s.artifacts || [] } : { jobs: s.jobs || [] }; };
  return { calls, opts: { api, run: 7, attempt: 1, name: 'tauri-tools-win-build', job: 'Windows build', intervalMs: 15000, timeoutMs: 10 * 60000, sleep: async (ms) => { t += ms; i++; }, now: () => t } };
}
const art = [{ name: 'tauri-tools-win-build', expired: false }];
const running = [{ name: 'Tauri check (Tools) / Windows build', status: 'in_progress' }, { name: 'Tauri check (Reader) / Windows', status: 'completed', conclusion: 'success' }];

let f = fake((i) => (i < 3 ? { jobs: running } : { artifacts: art, jobs: running }));
let r = await waitArtifact(f.opts);
ok('goes on once the artifact is there (4th look)', r.found === true && f.calls.filter((c) => c.includes('/artifacts')).length === 4, r);
ok('asks for this run and this artifact', f.calls[0] === '/actions/runs/7/artifacts?name=tauri-tools-win-build&per_page=100' && f.calls[1] === '/actions/runs/7/attempts/1/jobs?per_page=100', f.calls.slice(0, 2));

f = fake((i) => ({ jobs: i < 2 ? running : [{ name: 'Tauri check (Tools) / Windows build', status: 'completed', conclusion: 'failure' }] }));
r = await waitArtifact(f.opts);
ok('stops at once when the build job ended without it', r.found === false && /ended \(failure\)/.test(r.reason) && f.calls.length <= 8, r);

f = fake(() => ({ jobs: [{ name: 'Windows build', status: 'completed', conclusion: 'success' }], artifacts: [{ name: 'tauri-tools-win-build', expired: true }] }));
r = await waitArtifact(f.opts);
ok('an expired artifact of the same name does not count (standalone job name)', r.found === false, r);

f = fake((i) => (i === 0 ? new Error('HTTP 502') : { artifacts: art }));
r = await waitArtifact(f.opts);
ok('an API error is retried', r.found === true, r);

f = fake(() => ({ jobs: running }));
r = await waitArtifact(f.opts);
ok('gives up at the time limit', r.found === false && /after 10 minutes/.test(r.reason), r);

f = fake(() => ({ jobs: [{ name: 'Tauri check (Reader) / Windows', status: 'completed', conclusion: 'failure' }] }));
r = await waitArtifact(f.opts);
ok('another app\'s finished Windows job is not this build', r.found === false && /time|after/.test(r.reason), r);

ok('job names: alone and called', jobMatches('Windows build', 'Windows build') && jobMatches('Tauri check (Tools) / Windows build', 'Windows build') && !jobMatches('Windows build 2', 'Windows build') && !jobMatches('Tauri check (Reader) / Windows', 'Windows build'));
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
