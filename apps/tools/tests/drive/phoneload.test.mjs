// Whether phoneload.mjs reads the phone's texts right, without a phone: node tests/drive/phoneload.test.mjs. The texts have
// the shape Android 14 gives them; phoneload.sh itself runs here where there is a /proc.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { change, compare } from './loadcompare.mjs';
import { cpuLine, frames, log, pss, roleOf, seconds, statLine, still, table, threadName, used } from './phoneload.mjs';

const ok = (what) => console.log(`ok  ${what}`); const P = 'app.kurokawa.tools';
const stat = (pid, name, ticks, threads = 20, began = 100) => `${pid} (${name}) S 322 322 0 0 -1 1077936448 31011 0 12 0 ${Math.ceil(ticks / 2)} ${Math.floor(ticks / 2)} 0 0 20 0 ${threads} 0 ${began} 15900000000 41000 18446744073709551615 0 0 0`;

{ const s = statLine(stat(4021, 'a (b) c) d', 77, 41, 9)); assert.deepEqual([s.pid, s.name, s.used, s.threads, s.began], [4021, 'a (b) c) d', 77, 41, 9]); assert.equal(statLine('4021 (cut o'), null); ok('a stat line, whatever the name'); }
{ assert.deepEqual(cpuLine('cpu  100 5 45 800 20 10 10 30 0 0'), { busy: 170, all: 990 }); ok('the machine’s own line'); }
{
  assert.deepEqual([P, `${P}:manga`, 'system_server', '/system/bin/surfaceflinger', 'com.google.android.webview:sandboxed_process0:org.chromium.content.app.SandboxedProcessService0:0', 'com.google.android.webview:webview_service', `${P}.other`].map((n) => roleOf(n)), ['app', 'engine', 'system', 'screen', 'page', null, null]); ok('whose process it is');
}
{
  const N = [`N 10 ${P}`, 'N 11 com.google.android.webview:sandboxed_process0:org.chromium.content.app.SandboxedProcessService0:0', 'N 12 system_server']; const tick = (i, engine = '') => [`T ${1000 + i}.00`, `C cpu  ${i * 200} 0 0 ${i * 200} 0 0 0 0 0 0`, `M ${2048000 - i * 10240}`, `P 10 ${stat(10, 'kurokawa.tools', i * 50)}`, `P 11 ${stat(11, 'ocessService0:0', i * 100, 15)}`, `P 12 ${stat(12, 'system_server', 90000 + i * 10, 210)}`, engine].filter(Boolean).join('\n');
  const thread = (id, name, n, began) => stat(id, name, n, 60, began); const born = 100250; // (2.5 s after the first second)
  const e3 = [`P 20 ${stat(20, 'ols:manga', 40, 30, born)}`, 'K 20', thread(20, 'ols:manga', 10, born), thread(21, 'source 48080000', 30, born)].join('\n'), e5 = [`P 20 ${stat(20, 'ols:manga', 240, 60, born)}`, 'K 20', thread(20, 'ols:manga', 20, born), thread(22, 'source 48080001', 190, born + 100), thread(23, 'manga server', 0, born)].join('\n');
  const text = [...N, tick(0), tick(1), tick(2), `N 20 ${P}:manga`, tick(3, e3), tick(4, `P 20 ${stat(20, 'ols:manga', 140, 50, born)}`), tick(5, e5), 'T 1006.00'].join('\n'); const t = seconds(text); assert.equal(t.length, 6);
  const u = used(t, 1000, 1005, { hz: 100, cores: 4 }); assert.equal(u.secs, 5); assert.deepEqual([u.cpu.app, u.cpu.page.part, u.cpu.system.part], [{ s: 2.5, part: 50, most: 50 }, 100, 10]); assert.equal(u.cpu.engine.s, 2.4); assert.deepEqual(u.every.engine, [0, 0, 40, 100, 100]); assert.equal(u.machine.part, 50);
  assert.deepEqual(u.threads.engine, { start: 30, most: 60, end: 60 }); assert.deepEqual(u.top, [{ name: 'source #', s: 1.9 }, { name: 'ols:manga', s: 0.1 }]); assert.deepEqual(u.free, { start: 2000, least: 1950, end: 1950 }); ok('seconds, processes that come later, threads by name');
  assert.equal(used(t, 1001, 1003).cpu.app.s, 1); assert.equal(used([], 0, 1).machine.part, 0); assert.equal(still({ every: u.every }, 'engine', 3), 100); assert.equal(threadName('OkHttp 127.0.0.1:48080'), 'OkHttp #.#.#.#:#'); ok('a part of them, and none');
}
{
  const g = frames(`Applications Graphics Acceleration Info:\nUptime: 120 Realtime: 120\n\n** Graphics info for pid 4021 [${P}] **\n\nStats since: 118s\nTotal frames rendered: 412\nJanky frames: 57 (13.83%)\nJanky frames (legacy): 201 (48.79%)\n50th percentile: 9ms\n90th percentile: 22ms\n95th percentile: 34ms\n99th percentile: 77ms\nNumber Missed Vsync: 12\nNumber High input latency: 300\nNumber Slow UI thread: 8\n\nView hierarchy:\n  Total frames rendered: 9\n`);
  assert.deepEqual(g, { n: 412, late: 57, p50: 9, p90: 22, p99: 77, missed: 12, slow: 8 }); assert.equal(frames(`No process found for: ${P}`), null); ok('gfxinfo');
}
{ assert.equal(pss('55d0-7ffd ---p 00000000 00:00 0 [rollup]\nRss:  300000 kB\nPss:  204800 kB\nPss_Anon: 1 kB\n'), 200); assert.equal(pss('App Summary\n   TOTAL PSS:   102400            TOTAL RSS:   200000'), 100); assert.equal(pss('No process found'), 0); ok('memory'); }
{
  const l = log([
    '12-24 10:00:01.123  4021  4033 I kurokawa.tools: Background concurrent mark compact GC freed 9180KB AllocSpace bytes, 12(1240KB) LOS objects, 49% free, 14MB/28MB, paused 1.5ms,2.500ms total 120.5ms',
    '12-24 10:00:02.123  4100  4110 I a.tools:manga: Background young concurrent copying GC freed 3404KB AllocSpace bytes, 1(20KB) LOS objects, 44% free, 10MB/19MB, paused 500us,100us total 1.2s', '12-24 10:00:02.200  9999  9999 I other.app: Explicit concurrent copying GC freed 1KB AllocSpace bytes, 0(0B) LOS objects, 49% free, 1MB/2MB, paused 1ms total 20ms',
    '12-24 10:00:03.000  4100  4120 W a.tools:manga: Verification of void one.example.shelf.Shelf.read() took 130.250ms (12.00 bytecodes/s)', '12-24 10:00:03.100  4100  4120 I a.tools:manga: Class one.example.Big failed lock verification and will run slower.',
    "12-24 10:00:04.000   310   310 I lowmemorykiller: Kill 'com.android.chrome' (5120), uid 10123, oom_score_adj 935 to free 81234kB rss, 1234kB swap; reason: device is low on swap", '12-24 10:00:04.100   600   640 I ActivityManager: Killing 5333:com.android.vending/u0a40 (adj 975): empty #17', '12-24 10:00:04.200   600   640 I ActivityManager: Killing 5334:com.x/u0a41 (adj 0): from pid 1', '--------- beginning of system', '',
  ].join('\n'), new Map([[4021, 'app'], [4100, 'engine']]));
  assert.deepEqual(l.gc, { app: { n: 1, ms: 120.5, paused: 4 }, engine: { n: 1, ms: 1200, paused: 0.6 } }); assert.deepEqual(l.classes, { n: 2, ms: 130.3, of: { engine: 2 } }); assert.equal(l.killed.length, 2); ok('logcat: collections, classes, who was ended');
}
{
  const u = used(seconds(['N 10 ' + P, ...[0, 1, 2].map((i) => `T ${i}\nC cpu  ${i * 10} 0 0 ${i * 90} 0 0 0 0\nM 1024000\nP 10 ${stat(10, 'x', i * 10, 20, 0)}`)].join('\n')), 0, 9); const phase = { key: 'a', name: 'one | two', ...u, pss: { app: [100, 120] }, frames: null, gc: {}, classes: { n: 0, ms: 0, of: {} }, killed: [], asked: { site: 3, repo: 0 } };
  const run = { app: '0.28.0', at: 'today', released: true, net: 'refused', cores: 4, sources: 30, works: 300, listed: 1200, phases: [phase] }, md = table(run).split('\n'); assert.equal(md[4].split('|').length, md[6].split('|').length); assert.ok(md[6].includes('100→120'));
  const c = compare(run, { ...run, sources: 2, phases: [{ ...phase, cpu: { ...phase.cpu, app: { s: 0, part: 20, most: 20 } } }, { ...phase, key: 'b', name: 'new' }] }); assert.ok(c.includes('test sources: 30 and 2') && c.includes('**10 → 20 (+100%)**') && c.includes('not in both')); assert.equal(change(100, 40), '100 → 40 (−60%)'); assert.equal(change(500, 100, true), '**500 → 100 (−80%)**'); assert.equal(change(null, 3), '– → 3'); ok('the table, and two of them side by side');
}
if (fs.existsSync('/proc/self/task')) {
  // (A `ps` as the phone's own answers; the engine is this very program, with something to do.)
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ktload-')), flag = path.join(d, 'on'), out = path.join(d, 'out'); fs.writeFileSync(flag, ''); fs.writeFileSync(path.join(d, 'ps'), `#!/bin/sh\nprintf '  PID NAME\\n    1 init\\n ${process.pid} ${P}:manga\\n'\n`, { mode: 0o755 }); const f = fs.openSync(out, 'w');
  const p = spawn('sh', [path.join(path.dirname(fileURLToPath(import.meta.url)), 'phoneload.sh'), flag, P], { env: { ...process.env, PATH: `${d}:${process.env.PATH}` }, stdio: ['ignore', f, 'inherit'] }), ended = new Promise((r) => p.on('exit', r));
  for (const end = Date.now() + 3600; Date.now() < end;) { for (let i = 0, x = 0; i < 2e6; i++) x += i; await new Promise((r) => setTimeout(r, 5)); } fs.rmSync(flag); await ended; const t = seconds(fs.readFileSync(out, 'utf8')), u = used(t); fs.rmSync(d, { recursive: true });
  assert.ok(t.length >= 3 && t[0].free > 0 && t[0].tasks?.length, 'seconds were written'); assert.ok(u.cpu.engine.s > 0 && u.machine.most > 0 && u.top.length && u.threads.engine.most > 1, JSON.stringify(u.cpu)); ok(`phoneload.sh in this machine’s shell: ${t.length} seconds, ${u.cpu.engine.part}% of a processor`);
}
