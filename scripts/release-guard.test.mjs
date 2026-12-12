#!/usr/bin/env node
// node scripts/release-guard.test.mjs — which release workflow skips a push (scripts/release-guard.mjs). No network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decide, tagOf } from './release-guard.mjs';

let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra ?? ''))); if (!cond) fails++; };
const d = (app, headMsg, more = {}) => decide({ app, event: 'push', headMsg, version: '1.2.3', ...more });

ok('no marker: both build, as always', d('tools', 'release(tools): 0.28.0').go && d('reader', 'release(tools): 0.28.0').go);
ok('[tools only]: the Reader skips, Tools builds', d('reader', 'release(tools): 0.28.0 [tools only]').go === false && d('tools', 'release(tools): 0.28.0 [tools only]').go === true);
ok('[reader only]: Tools skips, the Reader builds', d('tools', 'release(reader): 0.69.0 [reader only]').go === false && d('reader', 'release(reader): 0.69.0 [reader only]').go === true);
ok('the marker in any letter case', d('reader', 'x [Tools Only]').go === false);
ok('both markers: built as without one', d('tools', '[tools only] [reader only]').go && d('reader', '[tools only] [reader only]').go);
ok('a manual run is always built, whatever the message', decide({ app: 'reader', event: 'workflow_dispatch', headMsg: '[tools only]' }).go === true);
ok('the skip says why, naming the marker', /\[tools only\].*release of Tools/.test(d('reader', 'm [tools only]').why));
// a marker in a commit of the push other than the head: skip only when this version is already published
const push = { pushMsgs: ['chore(tools): release 0.28.0 [tools only]', 'Merge branch work-x'] };
ok('marker below the head: the answer needs the release lookup', d('reader', 'Merge branch work-x', push).lookup === true);
ok('… already published: skips', d('reader', 'Merge branch work-x', { ...push, published: true }).go === false);
ok('… not published (or the lookup failed): builds', d('reader', 'Merge branch work-x', { ...push, published: false }).go === true);
ok('… this app\'s own marker in the push too: builds, no lookup', d('reader', 'm', { pushMsgs: ['[tools only]', '[reader only]'] }).go === true);
ok('tags: tools-v<v>, v<v>', tagOf('tools', '1.2.3') === 'tools-v1.2.3' && tagOf('reader', '1.2.3') === 'v1.2.3');

// the command line: outputs and the summary line; a marker below the head with no token builds (never skips on doubt)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-guard-'));
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'release-guard.mjs');
const cli = (env) => { const out = path.join(dir, 'out.txt'); fs.writeFileSync(out, ''); const r = spawnSync(process.execPath, [SCRIPT, 'reader', '--github-output', out], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '', GITHUB_TOKEN: '', ...env } }); return { code: r.status, out: fs.readFileSync(out, 'utf8'), stdout: r.stdout }; };
let r = cli({ EVENT: 'push', HEAD_MSG: 'release(tools): 0.28.0 [tools only]', PUSH_MSGS: '[]' });
ok('command line: go=false and a SKIPPED line for the Reader on [tools only]', r.code === 0 && /^go=false$/m.test(r.out) && /SKIPPED/.test(r.stdout), r);
r = cli({ EVENT: 'push', HEAD_MSG: 'Merge', PUSH_MSGS: JSON.stringify(['x [tools only]']) });
ok('command line: a marker below the head and no token builds', r.code === 0 && /^go=true$/m.test(r.out), r);
r = cli({ EVENT: 'push', HEAD_MSG: 'release(reader): 0.69.0', PUSH_MSGS: 'not json' });
ok('command line: no marker builds', /^go=true$/m.test(r.out), r);
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
