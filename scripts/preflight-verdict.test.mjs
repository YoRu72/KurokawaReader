#!/usr/bin/env node
// node scripts/preflight-verdict.test.mjs — scripts/preflight-verdict.mjs on made-up shard results and drive results.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'preflight-verdict.mjs');
let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra ?? ''))); if (!cond) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-verdict-'));
const shard = (i, n, rows) => fs.writeFileSync(path.join(dir, `pf-${i}.json`), JSON.stringify({ shard: { i, n }, results: [{ app: 'tools', rows }] }));
const verdict = (args) => { const r = spawnSync(process.execPath, [SCRIPT, dir, ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const W = 'Windows drive (mpv in the real app)', A = 'Android drive (mpv in the real app)';
const expect = JSON.stringify([{ app: 'tools', shard: 1, of: 2 }, { app: 'tools', shard: 2, of: 2 }]);
shard(1, 2, [{ step: 'build', status: 'PASS' }]); shard(2, 2, [{ step: 'test x.cjs', status: 'PASS' }]);

let r = verdict(['--expect', expect, '--jobs', JSON.stringify({ [W]: 'skipped', [A]: 'skipped' })]);
ok('every shard passed, the drives were not asked for: passed', r.code === 0 && /passed/.test(r.out) && !/drive/.test(r.out), r);
r = verdict(['--expect', expect, '--jobs', JSON.stringify({ [W]: 'success', [A]: 'skipped' })]);
ok('a drive that ran and passed: passed, and named as ran', r.code === 0 && /Windows drive.*ran and passed/.test(r.out) && !/Android drive/.test(r.out), r);
r = verdict(['--expect', expect, '--jobs', JSON.stringify({ [W]: 'failure', [A]: 'skipped' })]);
ok('a failed Windows drive fails the verdict and names it', r.code === 1 && /\| FAIL \| Windows drive \(mpv in the real app\) \| the job failed/.test(r.out), r);
r = verdict(['--expect', expect, '--jobs', JSON.stringify({ [W]: 'skipped', [A]: 'cancelled' })]);
ok('a cancelled Android drive fails the verdict and names it', r.code === 1 && /Android drive \(mpv in the real app\) \| the job was cancelled/.test(r.out), r);
r = verdict(['--expect', expect]);
ok('without --jobs: as before (the shards only)', r.code === 0, r);
r = verdict(['--expect', expect, '--jobs', JSON.stringify({ [W]: 'success', [A]: 'success' })]);
ok('both drives passed: both named', r.code === 0 && /Windows drive.*ran and passed/.test(r.out) && /Android drive.*ran and passed/.test(r.out), r);
fs.rmSync(path.join(dir, 'pf-2.json'));
r = verdict(['--expect', expect, '--jobs', JSON.stringify({ [W]: 'success' })]);
ok('a shard that left no result still fails, whatever the drives did', r.code === 1 && /left no result/.test(r.out), r);
fs.rmSync(path.join(dir, 'pf-1.json'));
r = verdict(['--expect', '[]', '--jobs', JSON.stringify({ [W]: 'skipped', [A]: 'failure' })]);
ok('a drive-only run (no app): the failed drive is the verdict', r.code === 1 && /Android drive/.test(r.out), r);
r = verdict(['--expect', '[]', '--jobs', JSON.stringify({ [W]: 'skipped', [A]: 'success' })]);
ok('a drive-only run whose drive passed: passed', r.code === 0, r);
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
