#!/usr/bin/env node
// node scripts/find-green-preflight.test.mjs — find-green-preflight.mjs on a made-up git repository (a base commit, a work branch
// and its merge) and a made-up GitHub API. No network, nothing of the real repository touched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findGreen, fullAppsOf, signature, versionless } from './find-green-preflight.mjs';

let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra ?? ''))); if (!cond) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-green-'));
const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'utf8' }); if (r.status !== 0) throw new Error(a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
const put = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
git('init', '-q', '-b', 'main');
put('apps/reader/a.txt', '1'); put('apps/tools/t.txt', '1'); put('shared/s.txt', '1'); put('repo/r.txt', '1'); put('.github/actions/x/action.yml', '1'); put('.github/workflows/release.yml', 'chain 1'); put('.github/workflows/release-tools.yml', 'chain 1');
git('add', '-A'); git('commit', '-qm', 'base'); const base = git('rev-parse', 'HEAD');
git('checkout', '-q', '-b', 'work-x'); put('apps/reader/a.txt', '2'); git('add', '-A'); git('commit', '-qm', 'work'); const work = git('rev-parse', 'HEAD');
git('checkout', '-q', 'main'); put('apps/tools/t.txt', '2'); git('add', '-A'); git('commit', '-qm', 'main moves on (tools only)'); const main1 = git('rev-parse', 'HEAD');
git('merge', '-q', '--no-ff', '-m', 'merge', 'work-x'); const merge = git('rev-parse', 'HEAD');
git('checkout', '-q', '-b', 'work-y', base); put('.github/workflows/release.yml', 'chain 2'); git('add', '-A'); git('commit', '-qm', 'chain changed'); const chain2 = git('rev-parse', 'HEAD');

// a made-up API: path (as called) -> response
const mkApi = (runs, jobs, { throws } = {}) => async (p) => {
  if (throws) throw new Error('HTTP 500');
  let m;
  if ((m = p.match(/runs\?head_sha=(\w+)/))) return { workflow_runs: runs.filter((r) => r.head_sha === m[1]) };
  if (/runs\?status=completed&per_page=100&page=1/.test(p)) return { workflow_runs: runs };
  if ((m = p.match(/runs\/(\d+)\/jobs/))) return { jobs: jobs[m[1]] || [] };
  return {};
};
const run = (id, sha, extra = {}) => ({ id, head_sha: sha, conclusion: 'success', created_at: '2026-11-26T10:00:00Z', html_url: `https://x/runs/${id}`, ...extra });
const verdict = (name, conclusion = 'success') => [{ name: 'Plan', conclusion: 'success' }, { name, conclusion }];

ok('signature differs when the app files differ, equals for the merge and its branch head', signature('reader', work, dir) !== signature('reader', base, dir) && signature('reader', merge, dir) === signature('reader', work, dir));
ok('the tools signature of the merge is not the branch head\'s (main changed tools)', signature('tools', merge, dir) !== signature('tools', work, dir));
ok('fullAppsOf reads the verdict job name', JSON.stringify(fullAppsOf('Preflight verdict [full: reader,tools]')) === '["reader","tools"]' && JSON.stringify(fullAppsOf('Preflight verdict [full: none]')) === '["none"]' && fullAppsOf('Preflight reader 1/4') === null);

let r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, work)], { 1: verdict('Preflight verdict [full: reader,tools]') }) });
ok('a green full run on the merge\'s second parent stands in', r.found && r.run_id === 1 && r.sha === work, r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, work)], { 1: verdict('Preflight verdict [full: reader]', 'failure') }) });
ok('a failed verdict does not', !r.found && /verdict failure/.test(r.reason), r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, work)], { 1: verdict('Preflight verdict [full: none]') }) });
ok('a quick run does not', !r.found && /not a full run/.test(r.reason), r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, work)], { 1: verdict('Preflight verdict [full: tools]') }) });
ok('a full run of the other app does not', !r.found, r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, base)], { 1: verdict('Preflight verdict [full: reader,tools]') }) });
ok('a green run on other files does not', !r.found && /other files/.test(r.reason), r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, chain2)], { 1: verdict('Preflight verdict [full: reader,tools]') }) });
ok('a green run with another release chain does not', !r.found, r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, work, { conclusion: 'cancelled' })], { 1: verdict('Preflight verdict [full: reader]') }) });
ok('a cancelled run is ignored', !r.found, r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, work)], { 1: [{ name: 'Preflight (reader)', conclusion: 'success' }] }) });
ok('an old Preflight without a verdict job does not', !r.found && /no verdict job/.test(r.reason), r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([], {}) });
ok('no run at all does not', !r.found, r);
r = await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([run(1, 'f'.repeat(40))], { 1: verdict('Preflight verdict [full: reader]') }), fetchCommit: () => false });
ok('a run on a commit that cannot be fetched does not', !r.found && /not available/.test(r.reason), r);
r = await findGreen({ app: 'reader', sha: 'e'.repeat(40), cwd: dir, api: mkApi([], {}) });
ok('an unknown released commit does not', !r.found, r);
let threw = false; try { await findGreen({ app: 'reader', sha: merge, cwd: dir, api: mkApi([], {}, { throws: true }) }); } catch { threw = true; }
ok('an API error reaches the caller (the command line turns it into found=false)', threw);
// the command line, with no token: found=false and exit 0
const cli = spawnSync(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname), 'find-green-preflight.mjs'), 'reader', '--github-output', path.join(dir, 'out.txt')], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_TOKEN: '', GH_TOKEN: '', GITHUB_REPOSITORY: '' } });
ok('the command line without a token says found=false and exits 0', cli.status === 0 && /found=false/.test(fs.readFileSync(path.join(dir, 'out.txt'), 'utf8')), cli);
// notes written after the green run: the app's docs/ folder is not part of the signature, any other change of the app is
git('checkout', '-q', '-b', 'work-z', work); put('apps/reader/docs/notes/v1.md', 'notes'); git('add', '-A'); git('commit', '-qm', 'notes'); const notes = git('rev-parse', 'HEAD');
put('apps/reader/docsx.txt', '1'); git('add', '-A'); git('commit', '-qm', 'not docs'); const notDocs = git('rev-parse', 'HEAD');
ok('the app\'s docs/ folder does not change the signature, another file of the app does', signature('reader', notes, dir) === signature('reader', work, dir) && signature('reader', notDocs, dir) !== signature('reader', work, dir));
r = await findGreen({ app: 'reader', sha: notes, cwd: dir, api: mkApi([run(1, work)], { 1: verdict('Preflight verdict [full: reader]') }) });
ok('a green full run before the notes were written stands in', r.found && r.sha === work, r);
// a release's version bump: only the «version» value of apps/<app>/package.json and apps/<app>/desktop/package.json may differ
const pj = (v, extra = '') => `{\n  "name": "kurokawa-tools",\n  "version": "${v}",\n  "private": true${extra}\n}\n`;
git('checkout', '-q', '-b', 'work-v', base); put('apps/tools/package.json', pj('1.0.0')); put('apps/tools/desktop/package.json', pj('1.0.0')); put('apps/tools/desktop/x.cjs', '1'); git('add', '-A'); git('commit', '-qm', 'tools work'); const tw = git('rev-parse', 'HEAD');
const variant = (name, files) => { git('checkout', '-q', '-B', 'work-v-' + name, tw); for (const [f, t] of Object.entries(files)) put(f, t); git('add', '-A'); git('commit', '-qm', name); return git('rev-parse', 'HEAD'); };
const bumped = variant('bump', { 'apps/tools/package.json': pj('1.1.0'), 'apps/tools/desktop/package.json': pj('1.1.0') });
ok('a version-only bump of both package.json files keeps the signature', signature('tools', bumped, dir) === signature('tools', tw, dir));
r = await findGreen({ app: 'tools', sha: bumped, cwd: dir, api: mkApi([run(7, tw)], { 7: verdict('Preflight verdict [full: tools]') }) });
ok('a green full run before the version bump stands in', r.found && r.sha === tw && r.run_id === 7, r);
const otherField = variant('field', { 'apps/tools/package.json': pj('1.1.0', ',\n  "x": 1') });
const otherDesk = variant('desk', { 'apps/tools/desktop/package.json': pj('1.0.0', ',\n  "x": 1') });
const space = variant('space', { 'apps/tools/package.json': pj('1.1.0').replace('"private": true', '"private":  true') });
const deskFile = variant('deskfile', { 'apps/tools/package.json': pj('1.1.0'), 'apps/tools/desktop/package.json': pj('1.1.0'), 'apps/tools/desktop/x.cjs': '2' });
const nested = variant('nested', { 'apps/tools/package.json': '{\n  "engines": {\n    "version": "9"\n  },\n  "version": "1.0.0"\n}\n' });
const nested2 = variant('nested2', { 'apps/tools/package.json': '{\n  "engines": {\n    "version": "8"\n  },\n  "version": "1.0.0"\n}\n' });
ok('any other change of package.json (a field, a space) does not keep it', signature('tools', otherField, dir) !== signature('tools', tw, dir) && signature('tools', space, dir) !== signature('tools', tw, dir));
ok('any other change of desktop/package.json or of another desktop file does not keep it', signature('tools', otherDesk, dir) !== signature('tools', tw, dir) && signature('tools', deskFile, dir) !== signature('tools', tw, dir));
ok('a nested «version» before the top-level one is not taken for it (raw text compared)', signature('tools', nested, dir) !== signature('tools', nested2, dir));
r = await findGreen({ app: 'tools', sha: otherField, cwd: dir, api: mkApi([run(8, tw)], { 8: verdict('Preflight verdict [full: tools]') }) });
ok('so a green run before another package.json change does not stand in', !r.found && /other files/.test(r.reason), r);
ok('versionless: the top-level version only, valid JSON only', versionless(pj('2.0.0')) === pj('*') && versionless('{"version": "1"') === '{"version": "1"' && versionless('{ "a": 1 }') === '{ "a": 1 }');
void main1;
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
