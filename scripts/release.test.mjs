#!/usr/bin/env node
// node scripts/release.test.mjs — the pure parts of scripts/release.mjs: its arguments, the commit and merge messages, the
// repository from a remote, and what the wait does after each look. No git, no network.
import { afterLook, commitMessage, mergeCommand, parseArgs, repoOf } from './release.mjs';

let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra ?? ''))); if (!cond) fails++; };

let a = parseArgs(['tools', '0.28.0']);
ok('arguments: app and version; a dry run, notes not yet ok, by default', a.app === 'tools' && a.version === '0.28.0' && !a.write && !a.notesOk && a.waitMin === 60 && !a.errors.length, a);
a = parseArgs(['reader', '1.2.3', '--notes-ok', '--write', '--branch', 'ccr-x', '--wait-min', '30']);
ok('arguments: --notes-ok --write --branch --wait-min', a.write && a.notesOk && a.branch === 'ccr-x' && a.waitMin === 30, a);
ok('arguments: a missing app or a version that is not x.y.z is an error', parseArgs(['0.28.0']).errors.length === 1 && parseArgs(['tools', '0.28']).errors.length === 1);
ok('the commit asks for the full run', commitMessage('tools', '0.28.0') === 'chore(tools): release 0.28.0 [full]');
let m = mergeCommand({ app: 'tools', version: '0.28.0', branch: 'work-tools-028', otherReleases: false });
ok('the merge: --no-ff, the release message with «[tools only]», then the push to main', m === 'git fetch origin main work-tools-028 && git checkout -B main origin/main && git merge --no-ff -m "release(tools): 0.28.0 [tools only]" origin/work-tools-028 && git push origin main', m);
m = mergeCommand({ app: 'reader', version: '0.69.0', branch: 'b', otherReleases: true });
ok('the merge leaves the marker out when the branch releases the other app too', /-m "release\(reader\): 0\.69\.0" /.test(m) && !/only/.test(m), m);
ok('the repository from a remote', repoOf('https://github.com/YoRu72/KurokawaReader') === 'YoRu72/KurokawaReader' && repoOf('git@github.com:o/r.git') === 'o/r' && repoOf('http://proxy@127.0.0.1:1234/git/o/r') === 'o/r' && repoOf('') === null);

const verdict = (conclusion) => ({ name: 'Preflight verdict [full: tools]', conclusion });
let r = afterLook({ green: { found: true, reason: 'run 7', run_url: 'u' }, headRuns: [], waitedMin: 0, waitMin: 60 });
ok('wait: a green run (an earlier one of the same files too) ends it at once, ok', r.done && r.ok && /run 7/.test(r.say), r);
r = afterLook({ green: { found: false, reason: 'none' }, headRuns: [{ id: 1, status: 'completed', verdict: verdict('failure'), html_url: 'h' }], waitedMin: 3, waitMin: 60 });
ok('wait: a failed Preflight of this commit ends it, not ok', r.done && !r.ok && /failed/.test(r.say), r);
r = afterLook({ green: { found: false, reason: 'none' }, headRuns: [{ id: 1, status: 'in_progress' }], waitedMin: 3, waitMin: 60 });
ok('wait: a running Preflight: look again', !r.done && /running/.test(r.say), r);
r = afterLook({ green: { found: false, reason: 'none' }, headRuns: [], waitedMin: 6, waitMin: 60 });
ok('wait: no run after 5 minutes says why it may be missing', !r.done && /\[full\]/.test(r.say), r);
r = afterLook({ green: { found: false, reason: 'none' }, headRuns: [{ id: 1, status: 'in_progress' }], waitedMin: 61, waitMin: 60 });
ok('wait: past --wait-min it ends, not ok', r.done && !r.ok, r);
r = afterLook({ green: { found: false, reason: 'none' }, headRuns: [{ id: 1, status: 'completed', verdict: verdict('success') }], waitedMin: 0, waitMin: 0 });
ok('dry run (--wait-min 0): one look, then it ends', r.done && !r.ok, r);
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
