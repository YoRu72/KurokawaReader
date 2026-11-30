#!/usr/bin/env node
// How a release splits its own test chain over parallel machines (the «Release tests i/n» jobs of release.yml and
// release-tools.yml), when no green full Preflight stands in for it. Plain Node, no dependencies.
//
//   node scripts/release-shards.mjs <tools|reader> [--github-output <file>] [--target-min 15] [--max 8]
//
// The chain is the workflow's RELEASE_CHAIN line (the single source: the shards run its items as written,
// scripts/preflight.mjs --release). The shard count comes from the measured seconds (scripts/preflight.timings.json): enough
// shards that each plans about --target-min minutes, never more than --max (one release takes at most 8 of the account's
// 20 parallel jobs: two apps can release at once and other checks run too). Before it answers it proves the split drops
// nothing: every item of the chain is in exactly one shard. Writes matrix={"include":[{shard,of}…]}, n, planned_min (the
// longest shard) and total_min to --github-output, and prints the plan.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const app = argv.find((a) => a === 'tools' || a === 'reader');
if (!app) { console.error('usage: node scripts/release-shards.mjs <tools|reader> [--github-output <file>] [--target-min 15] [--max 8]'); process.exit(2); }
const TARGET = Number(opt('--target-min', 15)) * 60, MAX = Math.max(1, Number(opt('--max', 8)));

const list = (...extra) => {
  const r = spawnSync(process.execPath, [path.join(HERE, 'preflight.mjs'), app, '--release', '--list', ...extra], { encoding: 'utf8', maxBuffer: 64 << 20 });
  try { return JSON.parse(r.stdout); } catch { console.error(`preflight.mjs --release --list ${extra.join(' ')} failed:\n${r.stdout}\n${r.stderr}`); process.exit(1); }
};
const all = list();
if (!all.tests || !all.tests.length) { console.error(`no release chain for ${app}: ${all.error || 'empty'}`); process.exit(1); }
const total = all.plannedSecTotal;
const n = Math.min(MAX, Math.max(1, Math.ceil(total / TARGET)));

// The proof that nothing is dropped or doubled: the shards' items, together, are the chain's items, each once.
const want = all.tests.map((t) => t.cmd);
const got = []; const byShard = [];
for (let i = 1; i <= n; i++) { const s = list('--shard', `${i}/${n}`); byShard.push(s); got.push(...s.tests.map((t) => t.cmd)); }
const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
const cw = count(want), cg = count(got);
const missing = [...cw.keys()].filter((k) => !cg.has(k)), doubled = [...cg].filter(([k, v]) => v !== (cw.get(k) || 0)).map(([k]) => k);
if (missing.length || doubled.length || got.length !== want.length) {
  console.error(`the split of ${app}'s chain over ${n} shards is wrong: ${missing.length} item(s) in no shard (${missing.slice(0, 5).join('; ')}), ${doubled.length} in more than one (${doubled.slice(0, 5).join('; ')})`);
  process.exit(1);
}
const secs = byShard.map((s) => s.plannedSec); const longest = Math.max(...secs);
console.log(`${app}: ${want.length} chain items, planned ${(total / 60).toFixed(0)} min in all -> ${n} shard(s) (target ${TARGET / 60} min each, at most ${MAX}); longest shard ${(longest / 60).toFixed(1)} min`);
byShard.forEach((s, k) => console.log(`  shard ${k + 1}/${n}: ${s.tests.length} items, ${(s.plannedSec / 60).toFixed(1)} min — ${s.tests.slice().sort((a, b) => b.sec - a.sec).slice(0, 3).map((t) => `${t.label} ${Math.round(t.sec / 60)}m`).join(', ')}${s.tests.length > 3 ? ', …' : ''}`));
console.log(`  every one of the ${want.length} items is in exactly one shard`);
const out = opt('--github-output');
if (out) fs.appendFileSync(out, `matrix=${JSON.stringify({ include: Array.from({ length: n }, (_, k) => ({ shard: k + 1, of: n })) })}\nn=${n}\nplanned_min=${Math.ceil(longest / 60)}\ntotal_min=${Math.round(total / 60)}\n`);
