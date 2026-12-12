#!/usr/bin/env node
// How many machines (shards) a Preflight run gives each app, and the split itself. Plain Node, no dependencies.
//
//   node scripts/preflight-plan.mjs [--quick] [--limit-min <m>] [--other-jobs <n>] <list.json>...
//
// Each <list.json> is the output of «node scripts/preflight.mjs <app> --list [--quick …]» (no --shard): the planned tests
// with their measured seconds (scripts/preflight.timings.json) and the static steps shard 1 carries. Prints JSON:
// {include: [{app, shard, of}], lines: [what was chosen and why], error: <text, when a shard cannot fit>} and exits 1 when
// a shard's planned time does not fit in the job's time limit (--limit-min, the shard job's timeout-minutes), so the run
// stops at its Plan with the reason instead of a shard being cancelled at its limit.
//
// The rule (docs/RELEASING.md «shards»):
//   · Tools: one shard per 12 planned minutes, 4 to 16 on a full run; Reader (unchanged): one per 25, 4 to 8.
//   · A quick run: one per 12 planned minutes, 1 up to the same caps.
//   · Then the fewest shards that are no slower: the longest test sets a floor (Tools' gesturewalk.cjs, ~19 minutes), so more
//     machines past that point only add their fixed cost (~1 minute each of set-up and install) and use up the 20 jobs
//     GitHub runs at once for this account. The smallest count whose longest shard is within SLACK_SEC of the rule's is used
//     (not for the Reader's full run, whose rule stays as it was).
//   · Both apps in one run: Reader + Tools shards stay at or under MAX_SHARDS (Tools takes what the Reader leaves).
// Tests: scripts/preflight-plan.test.mjs.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const RULES = {
  tools: { targetSec: 720, min: 4, max: 16, trim: true },
  reader: { targetSec: 1500, min: 4, max: 8, trim: false },
};
export const QUICK_TARGET_SEC = 720;
export const MAX_SHARDS = 16;      // Reader + Tools shards of one run
export const MAX_JOBS = 20;        // jobs GitHub runs at once for this account
export const SLACK_SEC = 30;       // fewer shards whose longest is within this of the rule's are taken as no slower (each shard costs ~1 min of set-up besides)
export const OVERHEAD_SEC = 120;   // what a shard job spends besides its planned tests, for the time-limit check

// Greedy, longest first: items [{idx, sec, ...}] into n bins, each bin starting at its own load (bin 1 carries the static
// steps). Stable: the same items give the same bins (ties go to the lower index / the lower bin); inside a bin the plan order
// is kept. scripts/preflight.mjs --shard i/n splits with this same function, so the plan here is the split the shards run.
export function planShards(items, n, firstLoad = 0) {
  const bins = Array.from({ length: n }, (_, k) => ({ items: [], sec: k === 0 ? firstLoad : 0 }));
  for (const it of [...items].sort((a, b) => b.sec - a.sec || a.idx - b.idx)) { let best = bins[0]; for (const b of bins) if (b.sec < best.sec) best = b; best.items.push(it); best.sec += it.sec; }
  for (const b of bins) b.items.sort((a, b2) => a.idx - b2.idx);
  return bins;
}

// The planned seconds of each shard of an n-way split of these test seconds.
export const shardSecs = (secs, n, staticSec = 0) => planShards(secs.map((sec, idx) => ({ idx, sec })), n, staticSec).map((b) => Math.round(b.sec));

// The shard count of one app: {n, secs (per shard), why}.
export function shardCount({ app, secs, staticSec = 0, quick = false, cap = Infinity }) {
  const rule = RULES[app];
  const target = quick ? QUICK_TARGET_SEC : rule.targetSec;
  const min = quick ? 1 : rule.min;
  const max = Math.max(1, Math.min(rule.max, cap));
  const total = staticSec + secs.reduce((a, b) => a + b, 0);
  if (quick) { const q = total > QUICK_TARGET_SEC ? 2 : 1; return { n: q, secs: shardSecs(secs, q, staticSec), why: `quick: planned ${(total / 60).toFixed(0)} min, 2 shards above 12, else 1` }; }
  const byRule = Math.max(Math.min(min, max), Math.min(max, Math.ceil(total / target)));
  let n = byRule;
  const longestAt = (k) => Math.max(...shardSecs(secs, k, staticSec));
  if (rule.trim || quick) { const want = longestAt(byRule); for (let k = Math.min(min, max); k < byRule; k++) if (longestAt(k) <= want + SLACK_SEC) { n = k; break; } }
  const why = `planned ${(total / 60).toFixed(0)} min; one shard per ${target / 60} planned min${quick ? '' : `, ${rule.min} to ${rule.max}`}${cap < rule.max ? ` (at most ${cap} here)` : ''} gives ${byRule}` + (n < byRule ? `; ${n} are as fast (the longest shard ${(longestAt(n) / 60).toFixed(1)} min, against ${(longestAt(byRule) / 60).toFixed(1)} with ${byRule})` : '');
  return { n, secs: shardSecs(secs, n, staticSec), why };
}

// The whole run: lists = [{app, tests: [{sec}], staticSec}] (preflight.mjs --list output). The Reader is planned first (its
// rule is unchanged), Tools takes what is left of MAX_SHARDS.
export function planRun(lists, { quick = false, limitMin = 75, otherJobs = 0 } = {}) {
  const include = []; const lines = []; const errors = [];
  const order = [...lists].sort((a, b) => (a.app === 'reader' ? -1 : 0) - (b.app === 'reader' ? -1 : 0));
  let used = 0;
  for (const l of order) {
    const secs = (l.tests || []).map((t) => t.sec || 0);
    const cap = lists.length > 1 && l.app === 'tools' ? MAX_SHARDS - used : Infinity;
    const c = shardCount({ app: l.app, secs, staticSec: l.staticSec || 0, quick, cap });
    used += c.n;
    for (let i = 1; i <= c.n; i++) include.push({ app: l.app, shard: i, of: c.n });
    const top = Math.max(...c.secs);
    lines.push(`${l.app}: ${c.n} shard(s), the longest planned ${(top / 60).toFixed(1)} min (${c.why})`);
  }
  const atOnce = include.length + otherJobs;
  if (atOnce > MAX_JOBS) lines.push(`${atOnce} jobs want to start at once (${include.length} shards and ${otherJobs} other); GitHub runs ${MAX_JOBS} at a time for this account, so ${atOnce - MAX_JOBS} wait in the queue for a free machine`);
  const error = errors.length ? `planned beyond the shard job's ${limitMin}-minute limit (with ~${OVERHEAD_SEC / 60} min of set-up): shard ${errors.join(', ')}. Split the longest test (scripts/preflight.config.json «parts»), or raise the job's timeout-minutes and --limit-min together` : '';
  return { include, lines, ...(error ? { error } : {}) };
}

// ---------- command line ----------
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const argv = process.argv.slice(2); const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const files = argv.filter((a, i) => !a.startsWith('--') && !['--limit-min', '--other-jobs'].includes(argv[i - 1]));
  if (!files.length) { console.error('usage: node scripts/preflight-plan.mjs [--quick] [--limit-min <m>] [--other-jobs <n>] <list.json>...'); process.exit(2); }
  const lists = files.map((f) => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return Array.isArray(j) ? j : [j]; } catch { return []; } }).flat().filter((l) => RULES[l.app]);
  // (an app whose --list failed still gets its minimum, as before: the shards then say what is wrong)
  for (const f of files) { const app = /tools/.test(f) ? 'tools' : /reader/.test(f) ? 'reader' : null; if (app && !lists.some((l) => l.app === app)) lists.push({ app, tests: [], staticSec: 0 }); }
  const res = planRun(lists, { quick: argv.includes('--quick'), limitMin: Number(opt('--limit-min') || 75), otherJobs: Number(opt('--other-jobs') || 0) });
  console.log(JSON.stringify(res));
  process.exit(res.error ? 1 : 0);
}
