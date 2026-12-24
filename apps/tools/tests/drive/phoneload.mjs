// What the whole phone bears while something is done in the app: not how fast a page is, but what every process of it uses
// of the processor and the memory, second by second. The «load» part of the manga drive (mangaandroid.mjs) measures with it,
// loadcompare.mjs lays two runs side by side. phoneload.sh, run on the phone, writes the figures down; everything that reads
// a text of the phone's (/proc, dumpsys, logcat) is a function of its own here, tried in phoneload.test.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PKG, adb, adbRaw, sh, sleep } from './droid.mjs';
import { KINDS } from './mangasite.mjs';
import { silenceWords } from './silence.mjs';

/** Whose time it is. (`page`: the web view's own process, where the app's page runs.) */
export const ROLES = { app: 'the app', page: 'its page', engine: 'the engine', system: 'system_server', screen: 'surfaceflinger' };
export const roleOf = (name, pkg = PKG) => (name === pkg ? 'app' : name === `${pkg}:manga` ? 'engine' : name === 'system_server' ? 'system' : /(^|\/)surfaceflinger$/.test(name) ? 'screen' : /webview.*:sandboxed_process/.test(name) ? 'page' : null);
const r1 = (n) => Math.round(n * 10) / 10, sum = (l) => l.reduce((a, b) => a + b, 0);

/* ---------- /proc ---------- */
/** A line of /proc/<pid>/stat, or of one of its threads: processor time and start in ticks. (The name may hold anything.) */
export function statLine(line) {
  const a = line.indexOf('('), b = line.lastIndexOf(')'); if (a < 0 || b < a) return null; const f = line.slice(b + 2).trim().split(/\s+/); if (f.length < 20) return null;
  return { pid: parseInt(line, 10), name: line.slice(a + 1, b), used: +f[11] + +f[12], threads: +f[17], began: +f[19] };
}
/** The first line of /proc/stat: ticks of all processors together, and those in which one of them worked. (Time that was taken
 *  from the emulator by its own machine is neither.) */
export function cpuLine(line) { const [user, nice, system, idle, wait = 0, irq = 0, soft = 0] = line.replace(/^cpu\s+/, '').split(/\s+/).map(Number); const busy = user + nice + system + irq + soft; return { busy, all: busy + idle + wait }; }
/** What phoneload.sh wrote, second by second. */
export function seconds(text, pkg = PKG) {
  const out = [], role = new Map(); let now = null, threads = false;
  for (const line of text.split('\n')) {
    if (/^\d+ \(/.test(line)) { const s = threads && now && statLine(line); if (s) now.tasks.push(s); continue; }
    const [k, v] = [line[0], line.slice(2).trim()]; threads = false;
    if (k === 'N') { const [, pid, name] = /^(\d+) (.*)$/.exec(v) ?? []; const r = name && roleOf(name.trim(), pkg); if (r) role.set(+pid, r); }
    else if (k === 'T') out.push((now = { at: +v, cpu: null, free: 0, procs: [], tasks: null }));
    else if (!now) continue;
    else if (k === 'C') now.cpu = cpuLine(v); else if (k === 'M') now.free = +v / 1024;
    else if (k === 'P') { const s = statLine(v.slice(v.indexOf(' ') + 1)); if (s && role.has(s.pid)) now.procs.push({ ...s, role: role.get(s.pid) }); }
    else if (k === 'K') { now.tasks = []; threads = true; }
  }
  return out.filter((s) => s.cpu); // (The last one may be cut off in the middle.)
}
/** A thread's name without its number: the twenty of one pool are one line. */
export const threadName = (n) => n.replace(/\d+/g, '#').trim() || '?';
/** Between two moments of the phone's clock (seconds since it started). Percentages are of one processor, the machine's of all. */
export function used(ticks, from = 0, to = Infinity, { hz = 100, cores = 4 } = {}) {
  const l = ticks.filter((t) => t.at >= from && t.at <= to), every = { t: [], machine: [], free: [], ...Object.fromEntries(Object.keys(ROLES).map((r) => [r, []])) }, spent = Object.fromEntries(Object.keys(ROLES).map((r) => [r, 0])), threads = {}; let secs = 0;
  for (const t of l) for (const r of Object.keys(ROLES)) { const mine = t.procs.filter((p) => p.role === r); if (mine.length) { const n = sum(mine.map((p) => p.threads)), h = (threads[r] ??= { start: n, most: n, end: n }); h.most = Math.max(h.most, n); h.end = n; } }
  /** What each used since the one before; one that was not seen then counts from its own start, unless it is older than that. */
  const since = (was, now, before) => { const had = new Map(was.map((x) => [x.pid, x])); return now.map((x) => { const y = had.get(x.pid); return [x, y && y.began === x.began ? Math.max(0, x.used - y.used) : x.began / hz > before - 5 ? x.used : 0]; }); };
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], dt = b.at - a.at; if (dt <= 0) continue; secs += dt; every.t.push(r1(b.at - l[0].at)); every.free.push(Math.round(b.free)); every.machine.push(Math.round((100 * (b.cpu.busy - a.cpu.busy)) / Math.max(1, b.cpu.all - a.cpu.all)));
    const now = Object.fromEntries(Object.keys(ROLES).map((r) => [r, 0])); for (const [p, n] of since(a.procs, b.procs, a.at)) now[p.role] += n / hz; for (const r of Object.keys(ROLES)) { spent[r] += now[r]; every[r].push(Math.round((100 * now[r]) / dt)); }
  }
  const names = new Map(), snaps = l.filter((t) => t.tasks); for (let i = 1; i < snaps.length; i++) for (const [t, n] of since(snaps[i - 1].tasks, snaps[i].tasks, snaps[i - 1].at)) if (n) names.set(threadName(t.name), (names.get(threadName(t.name)) ?? 0) + n / hz);
  const first = l[0], last = l.at(-1), most = (x) => (x.length ? Math.max(...x) : 0);
  return {
    secs: r1(secs), cpu: Object.fromEntries(Object.keys(ROLES).map((r) => [r, { s: Math.round(spent[r] * 100) / 100, part: secs ? r1((100 * spent[r]) / secs) : 0, most: most(every[r]) }])),
    machine: { part: first && last !== first ? r1((100 * (last.cpu.busy - first.cpu.busy)) / Math.max(1, last.cpu.all - first.cpu.all)) : 0, most: most(every.machine), cores }, threads,
    free: { start: Math.round(first?.free ?? 0), least: l.length ? Math.round(Math.min(...l.map((t) => t.free))) : 0, end: Math.round(last?.free ?? 0) },
    top: [...names].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, s]) => ({ name, s: Math.round(s * 100) / 100 })), every,
  };
}

/* ---------- dumpsys, logcat ---------- */
/** `dumpsys gfxinfo <package>`: the frames of its window since the last reset. */
export function frames(text) {
  const n = (re) => { const m = re.exec(text); return m ? +m[1] : null; }; const all = n(/Total frames rendered: (\d+)/); if (all === null) return null;
  return { n: all, late: n(/Janky frames: (\d+)/) ?? 0, p50: n(/50th percentile: (\d+)ms/), p90: n(/90th percentile: (\d+)ms/), p99: n(/99th percentile: (\d+)ms/), missed: n(/Number Missed Vsync: (\d+)/), slow: n(/Number Slow UI thread: (\d+)/) };
}
/** Its PSS in MB, out of `smaps_rollup` or `dumpsys meminfo`; 0: neither. */
export function pss(text) { const m = /^Pss:\s+(\d+) kB/m.exec(text) ?? /TOTAL(?: PSS)?:?\s+(\d+)/.exec(text); return m ? Math.round(+m[1] / 1024) : 0; }
const ms = (n, unit) => +n / (unit === 'us' ? 1000 : unit === 'ns' ? 1e6 : 1) * (unit === 's' ? 1000 : 1);
/** `logcat -v threadtime`: what was collected, which classes were looked at, and whom the phone ended for want of memory.
 *  `who`: pid → role. (Android says of a collection only when it was slow or asked for: the number is not of all.) */
export function log(text, who = new Map()) {
  const gc = {}, classes = { n: 0, ms: 0, of: {} }, killed = []; let compiled = 0;
  for (const line of text.split('\n')) {
    const m = /^\S+ \S+\s+(\d+)\s+\d+ [VDIWEF] (.*?)\s*: (.*)$/.exec(line); if (!m) continue; const [, pid, tag, says] = m, role = who.get(+pid);
    if (/^(lowmemorykiller|lmkd)$/.test(tag) && /^Kill(ing)? /.test(says)) { killed.push(says.slice(0, 160)); continue; }
    if (tag === 'ActivityManager' && /^Killing .*(empty|cached|too many|low[- ]?mem|excessive)/i.test(says)) { killed.push(says.slice(0, 160)); continue; }
    if (/dex2oat/.test(tag) && /took/.test(says)) compiled++;
    if (!role) continue;
    const g = /\bGC freed .*?paused (.*?) total ([\d.]+)(ns|us|ms|s)\b/.exec(says);
    if (g) { const at = (gc[role] ??= { n: 0, ms: 0, paused: 0 }); at.n++; at.ms = r1(at.ms + ms(g[2], g[3])); at.paused = r1(at.paused + sum([...g[1].matchAll(/([\d.]+)(ns|us|ms|s)\b/g)].map((x) => ms(x[1], x[2])))); continue; }
    if (/Verification of |failed lock verification|VerifyError|Rejecting re-init|ClassLoaderContext|Opening an oat file|DexFile|Loading .*\.(dex|apk|jar)|dex location|InMemoryDex/i.test(says)) { classes.n++; classes.of[role] = (classes.of[role] ?? 0) + 1; const t = /took ([\d.]+)(ns|us|ms|s)\b/.exec(says); if (t) classes.ms = r1(classes.ms + ms(t[1], t[2])); }
  }
  return { gc, classes, killed, compiled };
}

/* ---------- on the phone ---------- */
const FLAG = '/data/local/tmp/kt-load-on', PROGRAM = '/data/local/tmp/kt-load.sh', here = path.dirname(fileURLToPath(import.meta.url));
let root = null; const su = () => (root ??= sh('su 0 id -u 2>/dev/null') === '0' ? 'su 0 ' : '');
const uptime = () => parseFloat(sh('cat /proc/uptime'));
/** The app without a network but for this machine's own addresses, so that nothing real is asked anything: every other try is
 *  refused at once. Where the phone does not let itself be told, all of it is taken off the network, and the app knows.
 *  Answers how, and what brings it back. */
export function alone() {
  const uid = new RegExp(`package:${PKG.replace(/\./g, '\\.')} uid:(\\d+)`).exec(sh(`pm list packages -U ${PKG}`))?.[1], rule = `OUTPUT -m owner --uid-owner ${uid} ! -o lo -j REJECT`, tables = ['iptables', 'ip6tables'];
  const drop = () => { for (const t of tables) while (sh(`su 0 ${t} -w -D ${rule} >/dev/null 2>&1 && echo gone`) === 'gone'); };
  if (uid && su()) { drop(); if (tables.every((t) => sh(`su 0 ${t} -w -I ${rule.replace('OUTPUT', 'OUTPUT 1')} 2>&1; su 0 ${t} -w -C ${rule} 2>/dev/null && echo held`).endsWith('held'))) return { how: 'refused', tries: () => sum(tables.map((t) => +(sh(`su 0 ${t} -w -L OUTPUT -v -n -x | grep -w ${uid} | grep REJECT`).trim().split(/\s+/)[0] || 0))), back: drop }; drop(); }
  sh('svc wifi disable; svc data disable'); return { how: 'offline', tries: () => null, back: () => sh('svc wifi enable; svc data enable') };
}

export class PhoneLoad {
  constructor(out) { this.out = out; this.file = path.join(out, 'phoneload.txt'); this.phases = []; this.cores = +sh('nproc') || 1; this.hz = +sh('getconf CLK_TCK') || 100; }
  start() {
    adb('push', path.join(here, 'phoneload.sh'), PROGRAM); sh(`touch ${FLAG}`);
    // (Straight into the file: this program waits for adb now and then, and the phone would wait for it.)
    const f = fs.openSync(this.file, 'w'); this.run = spawn('adb', ['shell', `${su()}sh ${PROGRAM} ${FLAG} ${PKG}`], { stdio: ['ignore', f, f] }); fs.closeSync(f);
  }
  stop() { sh(`rm -f ${FLAG}`); this.run?.kill(); }
  ticks() { return seconds(fs.readFileSync(this.file, 'utf8')); }
  /** The memory of each of them now. */
  memory(last) { const out = {}; for (const p of last?.procs ?? []) if (['app', 'page', 'engine'].includes(p.role)) out[p.role] = (out[p.role] ?? 0) + (pss(su() ? sh(`su 0 cat /proc/${p.pid}/smaps_rollup 2>/dev/null`) : '') || pss(sh(`dumpsys meminfo ${p.pid}`, 30000))); return out; }
  /** So long nothing is touched: how many frames the app draws all the same. (A page that stands still needs none.) */
  async idle(secs = 20) { const n = () => frames(sh(`dumpsys gfxinfo ${PKG}`, 30000))?.n ?? 0, t0 = uptime(), a = n(); await sleep(secs * 1000); const b = n(), t = uptime() - t0; this.calm = { secs: r1(t), n: Math.max(0, b - a), fps: r1(Math.max(0, b - a) / t) }; }
  /** From here on nothing should happen any more: rest() counts from it. */
  leave() { this.gone = { up: uptime(), at: Date.now() }; }
  /** One phase: what `fn` does (it may answer with words), measured. What goes wrong in it is thrown once the figures are kept. */
  async phase(key, name, fn, { asked = () => null } = {}) {
    const before = this.memory(this.ticks().at(-1)), began = Date.now(), stamp = sh("date +'%m-%d %H:%M:%S.000'"); sh(`dumpsys gfxinfo ${PKG} reset`, 30000);
    this.calm = this.gone = this.silence = null; const from = uptime(); let wrong = null, words = ''; try { words = (await fn()) || ''; } catch (e) { wrong = e; } await sleep(1100); const to = uptime();
    const frame = frames(sh(`dumpsys gfxinfo ${PKG}`, 30000)), ticks = this.ticks(), who = new Map(ticks.filter((t) => t.at >= from - 5).flatMap((t) => t.procs.map((p) => [p.pid, p.role]))), says = log(adb('logcat', '-d', '-v', 'threadtime', '-T', stamp), who);
    const after = this.memory(ticks.at(-1)), p = { key, name, ...used(ticks, from, to, this), pss: Object.fromEntries([...new Set([...Object.keys(before), ...Object.keys(after)])].map((r) => [r, [before[r] ?? 0, after[r] ?? 0]])), frames: frame, ...says, asked: asked(began), idle: this.calm, ...(this.gone ? { gone: r1(this.gone.up - from) } : {}), ...(this.silence ? { silence: this.silence } : {}), words, ...(wrong ? { wrong: String(wrong.message ?? wrong).split('\n')[0] } : {}) };
    this.phases.push(p); if (wrong) throw wrong; return p;
  }
}

/* ---------- in words ---------- */
/** How much of a processor the engine used in a phase, its first seconds left out: what was under way may come to its end. */
export function still(p, role = 'engine', after = 10) { const l = p.every[role].filter((_, i) => p.every.t[i] > after); return l.length ? r1(sum(l) / l.length) : 0; }
/** Whether all was at rest from `after` seconds on, once Manga had been left in this phase. `apks`: files of extensions that were fetched after that. */
export function rest(p, apks, most = 3, after = 10) { const from = (p.gone ?? 0) + after, engine = still(p, 'engine', from), page = still(p, 'page', from); return { engine, page, apks, after, most, ok: p.every.t.some((t) => t > from) && engine <= most && page <= most && !apks }; }
export const restWords = (r) => `from ${r.after} s after Manga was left the engine used ${r.engine}% of a processor and the page ${r.page}% (at most ${r.most}% each), and ${r.apks || 'no'} APK${r.apks === 1 ? ' was' : 's were'} fetched`;
const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ');
const cpu = (p, r) => `${p.cpu[r].part}% (${p.cpu[r].most})`, two = (l) => (l ? `${l[0]}→${l[1]}` : '–');
export function table(run) {
  const rows = run.phases.map((p) => [`${p.name}${p.wrong ? ' — **broke off**' : ''}`, p.secs, `**${p.machine.part}%** (${p.machine.most})`, ...Object.keys(ROLES).map((r) => cpu(p, r)), ['app', 'page', 'engine'].map((r) => p.threads[r]?.most ?? '–').join(' / '), ['app', 'page', 'engine'].map((r) => two(p.pss[r])).join(' / '), p.free.least,
    p.frames?.n ? `${p.frames.n}, ${Math.round((100 * p.frames.late) / p.frames.n)}% late, 9 of 10 in ${p.frames.p90} ms` : '–', p.idle?.secs ? p.idle.fps : '–', ['app', 'engine'].map((r) => (p.gc[r] ? `${p.gc[r].n} (${Math.round(p.gc[r].ms)} ms)` : 0)).join(' / '), `${p.classes.n}${p.classes.ms ? ` (${Math.round(p.classes.ms)} ms)` : ''}`, p.killed.length, p.asked ? `${p.asked.site} / ${p.asked.repo}` : '–']);
  const head = ['Phase', 's', `Whole phone (${run.cores} processors)`, ...Object.values(ROLES), 'Threads, most: app / page / engine', 'Memory MB: app / page / engine', 'Least free MB', 'Frames', 'Frames a second while nothing is touched', 'Slow collections: app / engine', 'Classes looked at', 'Ended for memory', 'Asked: site / repository'];
  // (A run of before that was not counted by kind has no second table.)
  const kinds = Object.keys(KINDS).filter((k) => k !== 'foreign'), told = run.phases.filter((p) => p.asked?.langs), foreign = told.reduce((n, p) => n + p.asked.foreign, 0), asks = ['Phase', 'APKs fetched', 'in languages', 'Questions to a site: in languages', ...kinds.slice(1).map((k) => KINDS[k])];
  const what = told.length ? ['#### What was asked', '', `The extensions’ files come from the repository, all else from their sites. A person reads English here; ${run.listed} of the extensions are of other languages.${foreign ? ` **${foreign} of the files were refused:** this repository was made without files for those that are only listed, each names one that is another’s; fetched and looked at it is all the same, which costs too.` : ''}`, '', `| ${asks.join(' | ')} |`, `|${asks.map(() => '---').join('|')}|`,
    ...told.map((p) => `| ${[p.name, `${p.asked.apk}${p.asked.foreign ? ` (${p.asked.foreign} refused)` : ''}`, p.asked.langs.apk, p.asked.langs.site ?? '–', ...kinds.slice(1).map((k) => p.asked[k])].map(cell).join(' | ')} |`), ''] : [];
  const calm = run.rest ? [`**When nothing should happen: ${run.rest.ok ? 'at rest' : 'not at rest'}.** ${cell(restWords(run.rest))[0].toUpperCase()}${cell(restWords(run.rest)).slice(1)}.`, ''] : [];
  const deaf = run.phases.filter((p) => p.silence).flatMap((p) => [`**How long the app does not answer: ${(p.silence.longest / 1000).toFixed(1)} s.** ${cell(p.name)}: ${cell(silenceWords(p.silence))}.`, '']);
  return [`#### What the phone bears${run.released ? ' — the released build' : ''}`, '', `Percent of one processor, on average (in the busiest second); the whole phone's of all ${run.cores} together. ${run.sources} test sources, ${run.works} works in the library, the network ${run.net === 'refused' ? 'refused to the app but for the test’s own site' : 'off'}.`, '',
    `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`), '', ...deaf, ...calm, ...what, '| Phase | The engine’s busiest threads (seconds of processor time) |', '|---|---|', ...run.phases.map((p) => `| ${cell(p.name)} | ${cell(p.top.filter((t) => t.s >= 0.05).map((t) => `${t.name} ${t.s}`).join(', ') || '–')} |`), ''].join('\n');
}
