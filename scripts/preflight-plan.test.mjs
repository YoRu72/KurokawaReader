#!/usr/bin/env node
// node scripts/preflight-plan.test.mjs — the shard counts of scripts/preflight-plan.mjs on made-up plans, and the command line
// on the repository's own plan (scripts/preflight.mjs --list). No network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planRun, planShards, shardCount, shardSecs, MAX_SHARDS } from './preflight-plan.mjs';

let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra ?? ''))); if (!cond) fails++; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const tests = (secs) => secs.map((sec) => ({ sec }));
const even = (n, sec) => Array.from({ length: n }, () => sec);

// the split itself: greedy, longest first, stable, bin 1 starts with the static steps
const b = planShards([{ idx: 0, sec: 5 }, { idx: 1, sec: 9 }, { idx: 2, sec: 4 }, { idx: 3, sec: 1 }], 2, 3);
ok('planShards: longest first, bin 1 carries the static load, plan order kept inside a bin', JSON.stringify(b.map((x) => x.items.map((i) => i.idx))) === '[[0,2],[1,3]]' && b[0].sec === 12 && b[1].sec === 10, b);
ok('shardSecs sums each bin', JSON.stringify(shardSecs([5, 9, 4, 1], 2, 3)) === '[12,10]');

// Tools, full: one shard per 12 planned minutes, at least 4, at most 16
let c = shardCount({ app: 'tools', secs: even(40, 60) });          // 40 min
ok('tools full, 40 planned minutes: the minimum, 4', c.n === 4, c);
c = shardCount({ app: 'tools', secs: even(120, 60) });             // 120 min: 10 by the rule, evenly spread
ok('tools full, 120 planned minutes of equal tests: 10', c.n === 10, c);
c = shardCount({ app: 'tools', secs: even(600, 60) });             // 600 min
ok('tools full, 600 planned minutes: capped at 16', c.n === 16, c);
// a long test sets a floor: past it more machines buy nothing
c = shardCount({ app: 'tools', secs: [1140, ...even(210, 60)] });  // 19 min + 210 min: the rule says 16, 13 are as fast
ok('tools full with a 19-minute test: the fewest shards that are as fast (fewer than 16)', c.n < 16 && Math.max(...c.secs) <= Math.max(...shardSecs([1140, ...even(210, 60)], 16)) + 30, c);
// the Reader's rule is unchanged: one per 25 minutes, 4 to 8, no trimming
c = shardCount({ app: 'reader', secs: even(114, 60) });
ok('reader full, 114 planned minutes: 5 (as before)', c.n === 5, c);
c = shardCount({ app: 'reader', secs: even(400, 60) });
ok('reader full, 400 planned minutes: capped at 8 (as before)', c.n === 8, c);

// both apps: Reader first by its rule, Tools takes what is left of 16
let r = planRun([{ app: 'tools', tests: tests(even(236, 60)), staticSec: 20 }, { app: 'reader', tests: tests(even(114, 60)), staticSec: 15 }], { otherJobs: 5 });
const n = (app) => r.include.filter((x) => x.app === app).length;
ok('all: reader 5 + tools 11 = 16 shards', n('reader') === 5 && n('tools') === MAX_SHARDS - 5 && r.include.length === MAX_SHARDS, r.lines);
ok('all: 16 shards + 5 other jobs say that 1 job waits in the queue', r.lines.some((l) => /21 jobs want to start at once.*1 wait in the queue/.test(l)), r.lines);
ok('all: the matrix numbers every shard i/n', r.include.filter((x) => x.app === 'tools').every((x, i) => x.shard === i + 1 && x.of === 11));
r = planRun([{ app: 'tools', tests: tests(even(236, 60)), staticSec: 20 }], { otherJobs: 3 });
ok('tools alone: no queue line when 20 or fewer jobs start', !r.lines.some((l) => /queue/.test(l)) && !r.error, r.lines);

r = planRun([{ app: 'tools', tests: [], staticSec: 0 }]);
ok('an app whose list failed still gets its minimum (4 on a full run)', r.include.length === 4 && !r.error, r);

// the command line on the repository's own plan
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-plan-'));
const list = spawnSync(process.execPath, [path.join(HERE, 'preflight.mjs'), 'tools', '--list'], { encoding: 'utf8', maxBuffer: 64 << 20 });
fs.writeFileSync(path.join(tmp, 'list-tools.json'), list.stdout);
let cli = spawnSync(process.execPath, [path.join(HERE, 'preflight-plan.mjs'), '--limit-min', '75', '--other-jobs', '3', path.join(tmp, 'list-tools.json')], { encoding: 'utf8' });
let out = {}; try { out = JSON.parse(cli.stdout); } catch {}
ok('the command line plans the real Tools run within 4..16 shards and exits 0', cli.status === 0 && out.include && out.include.length >= 4 && out.include.length <= 16, cli.stdout.slice(0, 300) + cli.stderr);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
