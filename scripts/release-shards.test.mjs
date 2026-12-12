#!/usr/bin/env node
// node scripts/release-shards.test.mjs — the release's sharded test chain, without GitHub:
//  1. the real workflows: RELEASE_CHAIN is one line, every item is parsed (env prefixes, sh, node scripts), and for every
//     shard count from 1 to 8 the shards together hold each item exactly once (nothing dropped, nothing doubled);
//     scripts/release-shards.mjs picks at most 8 shards and proves the same;
//  2. a made-up app in a temp folder, run by scripts/preflight.mjs --release: items run as written (an env prefix reaches the
//     test, an «sh tests/…» item runs), a test failing once passes on its retry (FLAKY, «passed on retry»), a test failing twice
//     fails, a noRetry test (the updater) is not retried, a missing dist fails, and --deadline-min turns a test that can no
//     longer start into a FAIL «not run» (never dropped).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const ROOT = path.resolve(HERE, '..');
let fails = 0;
const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : ' ' + JSON.stringify(x ?? '').slice(0, 600))); if (!c) fails++; };

// ---------- 1. the real workflows ----------
// (Each child gets its own TMPDIR: preflight.mjs keeps a per-app run lock in os.tmpdir(), and when this test runs INSIDE a
// preflight of «tools» (step 6d, as on the CI runner) the made-up «tools» app below would find that outer run holding the lock
// and stop at «run lock» with no rows. A private temp folder makes the result the same inside and outside a preflight.)
const childTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-relshards-tmp-'));
const node = (args, cwd = ROOT) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, env: { ...process.env, TMPDIR: childTmp, TMP: childTmp, TEMP: childTmp } });
for (const [app, wf] of [['tools', 'release-tools.yml'], ['reader', 'release.yml']]) {
  const text = fs.readFileSync(path.join(ROOT, '.github/workflows', wf), 'utf8');
  const lines = text.split('\n').filter((l) => /^\s*RELEASE_CHAIN:/.test(l));
  ok(`${wf}: exactly one RELEASE_CHAIN line`, lines.length === 1, lines.length);
  const items = lines[0].replace(/^\s*RELEASE_CHAIN:\s*/, '').split(' && ');
  ok(`${wf}: no other line runs a long chain of node tests (the chain has one home)`, !text.split('\n').some((l) => !/RELEASE_CHAIN:/.test(l) && (l.match(/node tests\//g) || []).length > 15));
  const full = JSON.parse(node(['scripts/preflight.mjs', app, '--release', '--list']).stdout);
  ok(`${app}: --release plans every item of the chain, in order (${items.length})`, full.tests.map((t) => t.cmd).join('\n') === items.join('\n'), { plan: full.tests.length, chain: items.length });
  for (let n = 1; n <= 8; n++) {
    const got = [];
    for (let i = 1; i <= n; i++) got.push(...JSON.parse(node(['scripts/preflight.mjs', app, '--release', '--list', '--shard', `${i}/${n}`]).stdout).tests.map((t) => t.cmd));
    if (got.length !== items.length || [...got].sort().join('\n') !== [...items].sort().join('\n')) ok(`${app}: ${n} shard(s) hold every item exactly once`, false, { got: got.length, want: items.length });
  }
  ok(`${app}: for 1 to 8 shards, the shards hold every item exactly once`, true);
  const r = node(['scripts/release-shards.mjs', app, '--github-output', path.join(os.tmpdir(), `ci1-shards-${app}.txt`)]);
  const outTxt = fs.readFileSync(path.join(os.tmpdir(), `ci1-shards-${app}.txt`), 'utf8'); fs.rmSync(path.join(os.tmpdir(), `ci1-shards-${app}.txt`));
  const n = +(/^n=(\d+)$/m.exec(outTxt) || [])[1];
  ok(`${app}: release-shards.mjs answers 1..8 shards with the proof («exactly one shard»)`, r.status === 0 && n >= 1 && n <= 8 && /exactly one shard/.test(r.stdout), r.stdout + r.stderr);
  ok(`${app}: its matrix has n entries`, JSON.parse(/^matrix=(.*)$/m.exec(outTxt)[1]).include.length === n);
}
const envItem = (fs.readFileSync(path.join(ROOT, '.github/workflows/release-tools.yml'), 'utf8').match(/PATH="\/usr\/bin:\$PATH" KT_REQUIRE_FFMPEG=1 node tests\/captureeditor\.cjs ar/) || [])[0];
ok('tools: the env-prefixed items are kept whole (PATH="/usr/bin:$PATH" KT_REQUIRE_FFMPEG=1 …)', !!envItem);
{ const tl = JSON.parse(node(['scripts/preflight.mjs', 'tools', '--release', '--list']).stdout).tests;
  const ce = tl.find((t) => t.cmd === envItem); const sh = tl.find((t) => t.cmd === 'sh tests/native/gifpack.sh'); const th = tl.find((t) => t.cmd === 'node scripts/themes.mjs --check');
  ok('tools: an env-prefixed item is timed under its test label («captureeditor.cjs ar»)', ce && ce.label === 'captureeditor.cjs ar', ce);
  ok('tools: «sh tests/native/…» and «node scripts/themes.mjs --check» are items too', !!sh && !!th, { sh, th }); }

// ---------- 2. a made-up app, run for real ----------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-relshards-'));
const put = (rel, t) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), t); };
fs.mkdirSync(path.join(dir, 'scripts')); for (const f of ['preflight.mjs', 'preflight-plan.mjs']) fs.copyFileSync(path.join(HERE, f), path.join(dir, 'scripts', f));
put('scripts/preflight.config.json', JSON.stringify({ tools: { noRetry: ['updater.cjs'], timeoutSec: { default: 60 } } }));
put('scripts/preflight.timings.json', JSON.stringify({ defaultSec: 5, tools: {} }));
const mark = path.join(dir, 'marks'); fs.mkdirSync(mark);
const T = 'apps/tools/tests/';
put('apps/tools/package.json', '{"version":"1.0.0"}');
put(T + 'pass.cjs', 'console.log("all passed");');
put(T + 'envseen.cjs', 'if (process.env.KT_X !== "1" || process.argv[2] !== "en") { console.log("FAIL no env"); process.exit(1); } console.log("all passed");');
put(T + 'flaky.cjs', `const f=${JSON.stringify(path.join(mark, 'flaky'))}; const fs=require('fs'); if (!fs.existsSync(f)) { fs.writeFileSync(f,'1'); console.log('FAIL first time'); process.exit(1); } console.log('all passed');`);
put(T + 'broken.cjs', 'console.log("FAIL always"); process.exit(1);');
put(T + 'updater.cjs', `const f=${JSON.stringify(path.join(mark, 'updater'))}; const fs=require('fs'); fs.appendFileSync(f,'x'); console.log('FAIL updater once'); process.exit(1);`);
put(T + 'native/check.sh', 'echo "sh ran"; exit 0\n');
put('apps/tools/dist/index.html', '<!doctype html>');
const chain = 'node tests/pass.cjs && KT_X=1 node tests/envseen.cjs en && node tests/flaky.cjs && node tests/broken.cjs && node tests/updater.cjs && sh tests/native/check.sh';
put('.github/workflows/release-tools.yml', `jobs:\n  web-tests:\n    steps:\n      - env:\n          RELEASE_CHAIN: ${chain}\n        run: node ../../scripts/preflight.mjs tools --release\n`);
const run = (...a) => node(['scripts/preflight.mjs', 'tools', '--release', '--retry', '--json', path.join(dir, 'out.json'), '--logs-dir', path.join(dir, 'logs'), ...a], dir);
let r = run();
const rows = JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8')).results[0].rows; const row = (s) => rows.find((x) => x.label === s) || {};
ok('a run with failures exits 1', r.status === 1, r.stdout.slice(-400));
ok('a passing test passes', row('pass.cjs').status === 'PASS', row('pass.cjs'));
ok('an env prefix of the chain reaches the test (KT_X=1 node tests/envseen.cjs en)', row('envseen.cjs en').status === 'PASS', row('envseen.cjs en'));
ok('a test failing once passes on its retry: FLAKY, «passed on retry»', row('flaky.cjs').status === 'FLAKY' && /passed on retry/.test(row('flaky.cjs').detail), row('flaky.cjs'));
ok('a test failing twice fails, and says so', row('broken.cjs').status === 'FAIL' && /failed twice/.test(row('broken.cjs').detail), row('broken.cjs'));
ok('the updater is not retried (noRetry): FAIL, ran once', row('updater.cjs').status === 'FAIL' && /not retried/.test(row('updater.cjs').detail) && fs.readFileSync(path.join(mark, 'updater'), 'utf8') === 'x', row('updater.cjs'));
ok('an «sh tests/…» item runs', row('sh tests/native/check.sh').status === 'PASS', rows.map((x) => x.label));
ok('the whole output of a failing and a flaky test is kept in the logs folder', fs.existsSync(path.join(dir, 'logs', 'broken.cjs.log')) && fs.existsSync(path.join(dir, 'logs', 'flaky.cjs.log')), fs.existsSync(path.join(dir, 'logs')) && fs.readdirSync(path.join(dir, 'logs')));
ok('no build, tsc or static step runs in --release (only the dist check and the tests)', !rows.some((x) => /^(tsc|i18n|version parity|tools present)/.test(x.step)), rows.map((x) => x.step));
// verdict: one table
const v = node([path.join(HERE, 'preflight-verdict.mjs'), path.join(dir, 'out.json'), '--expect', '[{"app":"tools","shard":1,"of":1}]', '--title', 'Release tests']);
ok('the verdict table shows the FAIL and FLAKY rows and fails', v.status === 1 && /\| tools \| 1\/1 \| FAIL \| test broken\.cjs/.test(v.stdout) && /FLAKY \| test flaky\.cjs/.test(v.stdout), v.stdout);
// the deadline: nothing may start, everything is a FAIL «not run» (not dropped)
r = run('--deadline-min', '0');
const rows2 = JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8')).results[0].rows.filter((x) => x.tests);
ok('--deadline-min: an item that can no longer start is a FAIL «not run», none dropped', r.status === 1 && rows2.length === 6 && rows2.every((x) => x.status === 'FAIL' && /not run/.test(x.detail)), rows2);
// no dist
fs.rmSync(path.join(dir, 'apps/tools/dist'), { recursive: true });
r = run('--only', 'pass');
ok('a missing dist (the build artifact did not arrive) is a FAIL', r.status === 1 && /dist\/index\.html is missing/.test(r.stdout), r.stdout.slice(-300));
// no RELEASE_CHAIN line
put('.github/workflows/release-tools.yml', 'jobs: {}\n');
r = run();
ok('a workflow without RELEASE_CHAIN is a FAIL, not an empty pass', r.status === 1 && /no «RELEASE_CHAIN/.test(r.stdout), r.stdout.slice(-300));
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
