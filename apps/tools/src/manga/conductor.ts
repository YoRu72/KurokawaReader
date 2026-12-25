// The one line every question to an extension stands in. Who asks says for whom (a lane); when it begins, how long it may
// take, who shares its answer and what is learned of the source from its end is decided here, once for everybody:
//   · What the reader tapped goes first: places are kept free for it. Nothing that runs is called off for it.
//   · Never more than two questions at one site, one of the app's own; one that rests is not asked, but by a tap.
//   · The clock starts when the engine begins with it, not when it is asked for. After ten seconds its place goes to the
//     next one; an answer that comes later is still taken.
//   · The same question, asked by several or again within a minute, is asked once.
//   · While the reader's hands are at work (hands.ts) only his taps begin.
//   · One question, one report to the book (sourceHealth.ts). An engine that ended is nobody's fault: what ran is asked
//     once more when it is back.
// It does not choose whom to ask and knows no works. The engine itself holds the pace of each site (core/kt-manga, Places).
import { onStrain, quietly, room as bearable, tellDoors } from './asks';
import { EngineError, type EngineErrorKind, type EngineSource, type MangaEngine } from './engine';
import { moving, whenStill } from './hands';
import { CLOCK, LANES, places, SITE, type Device, type Lane, type Places } from './pace';
import { letIn, mayAsk, note, siteOfSource, type Ask, type Rest } from './sourceHealth';
import { sourcesTold } from './sourceMarks';
import { isPhone } from '../player/prefs';

export type { Lane } from './pace';
export interface LaneOptions {
  /** Reading in private: nobody hears the answers, nothing is kept of them, and nothing is asked but what was tapped. */ private?: boolean;
  /** «Try again»: no answer of before will do. */ fresh?: boolean;
  /** The reader asked for just these sources: one that rests is asked all the same. (`open` always is.) */ tap?: boolean;
  /** In `later`, in this order: new chapters, what the screen left, filling in. */ kind?: 'updates' | 'left' | 'fill';
}
export interface ConductOptions { /** The same engine without its ears, for private lanes. */ quiet?: MangaEngine; }

/* ---------- what is conducted: all that goes to a site ---------- */
type Name = 'search' | 'popular' | 'latest' | 'filters' | 'details' | 'chapters' | 'pages' | 'cover' | 'moved' | 'newest';
/** `at`: how many arguments before the signal; `keep`: for a minute. Not a page list (its addresses run out), not a filter
 *  list (many are half there at first and asked for again). An address of a cover is only signed: no site hears of it. */
const ASKS: Record<Name, { at: number; ask: Ask | null; ms: number; keep: boolean }> = {
  search: { at: 4, ask: 'list', ms: CLOCK.list, keep: true }, popular: { at: 2, ask: 'list', ms: CLOCK.list, keep: true }, latest: { at: 2, ask: 'list', ms: CLOCK.list, keep: true }, filters: { at: 1, ask: 'list', ms: CLOCK.list, keep: false },
  details: { at: 2, ask: 'work', ms: CLOCK.list, keep: true }, chapters: { at: 2, ask: 'work', ms: CLOCK.chapters, keep: true }, pages: { at: 2, ask: 'pages', ms: CLOCK.pages, keep: false }, cover: { at: 2, ask: null, ms: CLOCK.list, keep: false },
  moved: { at: 3, ask: 'work', ms: CLOCK.chapters, keep: false }, newest: { at: 2, ask: 'list', ms: CLOCK.list, keep: false },
};
const conducted = (k: PropertyKey): k is Name => typeof k === 'string' && Object.hasOwn(ASKS, k);
const KINDS = { updates: 0, left: 1, fill: 2 } as const;

interface Asker { lane: number; kind: number; tap: boolean; private: boolean; ok(v: unknown): void; no(e: unknown): void; off?: () => void }
interface Question {
  key: string; name: Name; id: string; args: unknown[]; /** What is known of the work or the chapter already: goes with the question, and makes it no other one. */ word?: unknown; engine: MangaEngine; quiet: MangaEngine; private: boolean; n: number; askers: Set<Asker>;
  /** Of its askers: the first lane, the first kind, and whether one has tapped. */ lane: number; kind: number; tap: boolean;
  /** While it runs. */ site?: string; from?: number; first?: boolean; over?: boolean; stop?: AbortController; timer?: ReturnType<typeof setTimeout>;
  /** It ran when the engine ended, and is asked a second time. */ again?: boolean;
}
let waiting: Question[] = [], count = 0, sorted = true; const running = new Set<Question>(); const open = new Map<string, Question>();
const answers = new Map<string, { at: number; v: unknown }>();
const table = new Map<string, EngineSource>(), used = new Set<string>();
/** When the app last began something of its own at a site. */ const lately = new Map<string, number>();
let ports = 0, device: Device | null = null, tapped = -Infinity, wakeUp: ReturnType<typeof setTimeout> | undefined; let opening = 0;

/** After somebody joined or left. */
function rank(q: Question): void { const l = [...q.askers]; q.lane = Math.min(3, ...l.map((a) => a.lane)); q.kind = Math.min(2, ...l.map((a) => a.kind)); q.tap = l.some((a) => a.tap); sorted = false; }
/** (Of the page, not of the day: it cannot be put back.) */ const clock = (): number => performance.now();
/** (Worked out once: the line is looked through at every answer, and can be thousands long.) */ const stands = new Map<string, string>();
const siteFor = (id: string): string => { let at = stands.get(id); if (at === undefined) { const s = table.get(id); if (!s) return `own:${id}`; stands.set(id, (at = siteOfSource(s))); } return at; };
const versionOf = (id: string): string => { const s = table.get(id); return s ? `${s.pkg}@${s.version}` : id; };
const room = (): Places => places({ ...(device ??= { phone: isPhone(), short: ((globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory ?? 8) <= 2 }), ports });
const stopped = (): DOMException => new DOMException('stopped', 'AbortError');
/** The engine itself is not there, or no longer. (`crashed` alone is an extension that broke; the shell says `ended`.) */
export const engineGone = (e: unknown): boolean => { const x = e as Partial<EngineError> | null; return x?.name === 'EngineError' && (x.kind === 'no-engine' || (x.detail as { ended?: boolean } | undefined)?.ended === true); };

/* ---------- the line ---------- */
/** Is a chapter being opened? Then nothing of the app's own begins. */
const busyOpening = (): boolean => { if (opening > 0) return true; for (const l of [running, waiting]) for (const q of l) if (q.name === 'pages' && !q.lane) return true; return false; };
/** (Not in the middle of something: a screen that asks fifty things, or takes fifty back, does so in one breath, and only
 *  then is it seen who goes first.) */
let due = false; function pump(): void { if (!due) { due = true; queueMicrotask(() => { due = false; next(); }); } }
function next(): void {
  covers(); if (back || !waiting.length) return; const now = clock(), P = room(); clearTimeout(wakeUp); wakeUp = undefined;
  if (!sorted) { waiting.sort((a, b) => a.lane - b.lane || (a.lane === 3 ? a.kind - b.kind : 0) || a.n - b.n); sorted = true; }
  /** Places in use, by lane; connections in use, a tap's and all others; questions at a site. */
  const n = [0, 0, 0, 0], at = new Map<string, number>(); let taps = 0, wires = ports ? 0 : pictures; for (const q of running) { if (!q.over) n[q.lane]++; if (q.lane) wires++; else taps++; if (ASKS[q.name].ask) at.set(q.site!, (at.get(q.site!) ?? 0) + 1); }
  const alone = !n[0] && waiting[0].lane > 0 && now - tapped >= CLOCK.after, most = LANES.map((l) => (alone ? P.alone : P.most)[l]), rest = P.all - (alone ? 0 : P.kept); if (busyOpening()) most[3] = 0; else if (P.all > most[3]) most[3] = Math.min(most[3], bearable(device ?? undefined).later);
  const held = waiting.some((q) => q.lane) && moving(); if (held) whenStill(pump);
  /** (What the reader will want in a moment is not kept waiting by a long search: one place is its own.) */
  const own = !n[2] && waiting.some((q) => q.lane === 2) ? 1 : 0;
  // (Places that were lent to a search are not taken back from it: a tap has as many of its own beside them, until they are free.)
  const full = (l: number): boolean => { const others = n[1] + n[2] + n[3]; return l ? n[l] >= most[l] || others >= rest - (l === 1 ? own : 0) || n[0] + others >= P.all : n[0] >= P.kept && n[0] + others >= P.all; };
  let soon = Infinity;
  for (const q of [...waiting]) {
    const l = q.lane; if (l && held) break; if (full(l)) { if (l === 3) break; continue; } const ask = ASKS[q.name].ask, site = siteFor(q.id);
    if (ask) {
      // (Where there is no place now it is not looked at more closely.)
      const wait = l === 3 ? (lately.get(site) ?? -Infinity) + SITE.gap - now : 0; if (wait > 0) soon = Math.min(soon, wait); if (l && (wait > 0 || (at.get(site) ?? 0) >= (l === 3 ? SITE.later : SITE.lists))) continue;
      const s = table.get(q.id), may = s ? mayAsk(s, ask, q.tap ? 'tap' : 'work') : 'yes'; if (typeof may === 'object') { drop(q); end(q, rests(may)); continue; }
      // (A tap does not wait behind two answers at its site when one of them is beyond its time.)
      if ((at.get(site) ?? 0) >= (may === 'probe' || l === 3 ? SITE.later : SITE.lists)) { const late = l ? undefined : spare(now, site); if (!late) continue; if (late.lane) wires--; else taps--; at.set(site, at.get(site)! - 1); tooLate(late); }
    }
    // (Two connections are never taken by anything but a tap. One that only waits for a late answer is given up for the next.)
    if (l ? wires >= P.wires - 2 || wires + taps >= P.wires : wires + taps >= P.wires) { const late = spare(now); if (!late) break; if (late.lane) wires--; else taps--; if (ASKS[late.name].ask) at.set(late.site!, at.get(late.site!)! - 1); tooLate(late); }
    if (ask) { at.set(site, (at.get(site) ?? 0) + 1); if (l === 3) lately.set(site, now); } n[l]++; if (l) wires++; else taps++; drop(q); begin(q, site, now);
  }
  if (!alone && waiting.length && waiting[0].lane && !n[0]) soon = Math.min(soon, Math.max(1, tapped + CLOCK.after - now)); if (soon < Infinity) wakeUp = setTimeout(pump, soon);
}
/** The one that has waited longest beyond its time; one that is still being loaded only when it has had twice as long. */
function spare(now: number, site?: string): Question | undefined { const l = [...running].filter((q) => q.over && (site === undefined || (q.site === site && !!ASKS[q.name].ask)) && (!q.first || now - q.from! >= CLOCK.least)); return l.sort((a, b) => Number(a.first) - Number(b.first) || a.from! - b.from!)[0]; }
const rests = (r: Rest): EngineError => new EngineError(r.why, 'left alone for now', { retryAfter: Math.ceil((r.until - Date.now()) / 1000), ...(r.url ? { url: r.url } : {}) });
function drop(q: Question): void { const i = waiting.indexOf(q); if (i >= 0) waiting.splice(i, 1); }
function begin(q: Question, site: string, now: number): void {
  const a = ASKS[q.name], v = versionOf(q.id), stop = new AbortController(), run = (): boolean => running.has(q) && q.stop === stop;
  // (Private when only private readers are left who wait for it.)
  Object.assign(q, { private: [...q.askers].every((a) => a.private), site, from: now, first: !!a.ask && !used.has(v), over: false, stop }); running.add(q); if (!q.lane) tapped = now;
  const tick = (): void => { if (!run()) return; const last = q.first ? CLOCK.first : Math.max(a.ms, CLOCK.welcome), gone = clock() - q.from!; if (gone >= last) { tooLate(q); pump(); } else if (gone >= a.ms) { q.timer = setTimeout(tick, last - gone); if (!q.over) { q.over = true; pump(); } } else q.timer = setTimeout(tick, a.ms - gone); };
  q.timer = setTimeout(tick, a.ms);
  // (An engine that can tell says when the extension is loaded and the question begins: the clock starts then.)
  stop.signal.addEventListener('began', () => { if (!run()) return; q.from = clock(); q.first = false; used.add(v); clearTimeout(q.timer); q.timer = setTimeout(tick, a.ms); });
  const e = q.private ? q.quiet : q.engine; let p: Promise<unknown>; try { p = Promise.resolve(quietly(q.lane === 3, () => (e[q.name] as (...x: unknown[]) => unknown).apply(e, q.name === 'filters' ? q.args : [...q.args, stop.signal, ...(q.word === undefined ? [] : [q.word])]))); } catch (x) { p = Promise.reject(x); }
  p.then((answer) => { if (!run()) return; const ms = clock() - q.from!, l = (answer as { items?: unknown[] } | null)?.items ?? answer; used.add(v); report(q, { how: 'ok', ms, ...(Array.isArray(l) ? { hits: l.length } : {}) }); leave(q); if (a.keep && !q.private) keep(q.key, answer); end(q, null, answer); pump(); }, (x: unknown) => {
    if (!run()) return; const ms = clock() - q.from!, d = (x as Partial<EngineError> | null)?.detail as { about?: 'package' | 'site'; retryAfter?: number; url?: string } | undefined; leave(q);
    if (engineGone(x)) { if (q.again || (x as EngineError).kind === 'no-engine') end(q, x); else { q.again = true; waiting.push(q); sorted = false; revive(q.engine); } pump(); return; }
    // (What is not the engine's word is a fault of the app's own: nobody's. A site at rest is said before the extension is loaded.)
    if ((x as { name?: string } | null)?.name === 'EngineError') { const how = (x as EngineError).kind; report(q, { how, ms, about: d?.about, retryAfter: d?.retryAfter, url: d?.url }); if (d?.about !== 'package' && how !== 'limited') used.add(v); } end(q, x); pump();
  });
}
/** It has had its time, and more. */
function tooLate(q: Question): void { const ms = clock() - q.from!; report(q, { how: 'network', ms }); used.add(versionOf(q.id)); const s = q.stop!; leave(q); end(q, new EngineError('network', 'no answer in time')); s.abort(stopped()); }
/** (That it has no list of what is new says nothing of its search. A list of filters is the extension's own, no site is asked for it.) */
function report(q: Question, r: { how: 'ok' | EngineErrorKind; ms: number; hits?: number; about?: 'package' | 'site'; retryAfter?: number; url?: string }): void {
  const ask = ASKS[q.name].ask, s = table.get(q.id); if (!ask || !s || (q.name === 'filters' && r.how === 'ok') || ((q.name === 'latest' || q.name === 'newest') && r.how === 'unsupported')) return; note(s, { ...r, ask, first: q.first, private: q.private });
}
function leave(q: Question): void { running.delete(q); clearTimeout(q.timer); if (!q.lane) tapped = clock(); }
function end(q: Question, fault: unknown, answer?: unknown): void { if (open.get(q.key) === q) open.delete(q.key); const l = [...q.askers]; q.askers.clear(); for (const a of l) { a.off?.(); if (fault) a.no(fault); else a.ok(answer); } }

/* ---------- an engine that ended ---------- */
let back: Promise<void> | null = null;
/** Starts it again, once for everybody who waits. What it says when it cannot is told to all of them. */
function revive(e: MangaEngine): void {
  if (back) return; let t: ReturnType<typeof setTimeout> | undefined; const late = new Promise<never>((_, no) => { t = setTimeout(() => no(new EngineError('crashed', 'the engine does not come back')), CLOCK.back); });
  const p = back = Promise.race([Promise.resolve().then(() => e.start()), late]).then(() => undefined, (x: unknown) => { const l = waiting; waiting = []; if (back === p) back = null; for (const q of l) end(q, x); }).finally(() => { clearTimeout(t); if (back === p) back = null; pump(); });
}

/* ---------- answers for a minute ---------- */
let sweeping: ReturnType<typeof setTimeout> | undefined; const MOST = 200;
function keep(key: string, v: unknown): void { answers.delete(key); answers.set(key, { at: clock(), v }); for (const k of answers.keys()) { if (answers.size <= MOST) break; answers.delete(k); } sweeping ??= setTimeout(sweep, CLOCK.keep); }
function sweep(): void { sweeping = undefined; const now = clock(); for (const [k, a] of answers) if (now - a.at >= CLOCK.keep) answers.delete(k); if (answers.size) sweeping = setTimeout(sweep, CLOCK.keep); }
/** After something that changes what they say: a source's settings, a sign-in, the 18+ switch. */
export function forgetKept(id?: string): void { for (const k of answers.keys()) if (id === undefined || k.startsWith(`${id}|`)) answers.delete(k); }

/* ---------- what the callers get ---------- */
/** Which sources there are, as the engine said it last: where each stands, and in which version. */
export function learn(list: readonly EngineSource[]): void { table.clear(); stands.clear(); for (const s of list) table.set(s.id, s); sourcesTold(list); }
let looked = -Infinity;
function lookUp(e: MangaEngine): void { const now = clock(); if (now - looked < 30_000) return; looked = now; void Promise.resolve().then(() => e.sources()).then(learn, () => undefined); }
function put(e: MangaEngine, quiet: MangaEngine, lane: Lane, o: LaneOptions, name: Name, given: unknown[]): Promise<unknown> {
  const { at, ask } = ASKS[name], l = LANES.indexOf(lane), signal = given.find((x): x is AbortSignal => x instanceof AbortSignal), args = Array.from({ length: at }, (_, i) => (given[i] instanceof AbortSignal ? undefined : given[i])), id = String(args[0]);
  if (signal?.aborted) return Promise.reject(signal.reason ?? stopped()); if (o.private && lane === 'later') return Promise.reject(stopped());
  if (ask && !table.has(id)) lookUp(quiet); const key = `${id}|${name}|${JSON.stringify(args.slice(1))}`;
  if (!o.fresh) { const a = answers.get(key); if (a && clock() - a.at < CLOCK.keep) return Promise.resolve(a.v); }
  return new Promise((ok, no) => {
    const me: Asker = { lane: l, kind: KINDS[o.kind ?? 'fill'], tap: l === 0 || !!o.tap, private: !!o.private, ok, no }; let q = open.get(key); if (q && o.fresh && q.over) q = undefined;
    // (A question that only private readers asked is heard by nobody. One who joins it later has asked it himself.)
    if (q && (q.engine !== e || (q.private && !o.private))) q = undefined;
    if (!q) { q = { key, name, id, args, engine: e, quiet, private: !!o.private, n: ++count, askers: new Set(), lane: l, kind: 0, tap: false }; open.set(key, q); waiting.push(q); } const mine = q; mine.word ??= name === 'filters' ? undefined : given[at + 1]; mine.askers.add(me); rank(mine);
    if (signal) { const gone = (): void => { mine.askers.delete(me); no(signal.reason ?? stopped()); if (mine.askers.size) rank(mine); else callOff(mine); pump(); }; signal.addEventListener('abort', gone, { once: true }); me.off = () => signal.removeEventListener('abort', gone); }
    pump();
  });
}
/** Its last asker has gone. */
function callOff(q: Question): void { if (open.get(q.key) === q) open.delete(q.key); drop(q); if (!running.delete(q)) return; clearTimeout(q.timer); q.stop?.abort(stopped()); }

/** The engine, by lane. What does not go to a site (starting, repositories, settings, a site's page) goes straight through. */
export function conduct(e: MangaEngine, c: ConductOptions = {}): (lane?: Lane, o?: LaneOptions) => MangaEngine {
  const made = new Map<string, MangaEngine>(), quiet = c.quiet ?? e; /* (Another engine: its own answers.) */ forgetKept();
  return (lane = 'later', o = {}) => {
    const k = `${lane}|${o.private ? 1 : 0}${o.fresh ? 1 : 0}${o.tap ? 1 : 0}|${o.kind ?? ''}`; const had = made.get(k); if (had) return had; const base = o.private ? quiet : e, own = new Map<PropertyKey, unknown>();
    const by = new Proxy(base, { get(t, name) {
      if (own.has(name)) return own.get(name); const from = Reflect.get(t, name, t) as unknown; if (typeof from !== 'function') return from; const run = from as (...a: unknown[]) => unknown;
      const f = conducted(name) ? (...a: unknown[]) => put(e, quiet, lane, o, name, a) : (...a: unknown[]): unknown => { const p = run.apply(t, a); if (p instanceof Promise) p.then((v) => after(name, a, v), () => undefined); return p; }; own.set(name, f); return f;
    } }); made.set(k, by); return by;
  };
}
/** What goes straight through and changes what is known here: told by the lanes, and by the engine's ears for whoever names no lane. */
export const MINDED: ReadonlySet<PropertyKey> = new Set<keyof MangaEngine>(['sources', 'setPref', 'forgetSite', 'openPage']);
export function after(name: PropertyKey, a: readonly unknown[], v: unknown): void {
  if (name === 'sources') learn(v as EngineSource[]); else if (name === 'setPref') forgetKept(String(a[0])); else if (name === 'forgetSite') forgetKept();
  else if (name === 'openPage' && (v as { passed?: boolean } | undefined)?.passed) { const s = table.get(String(a[0])); if (s) letIn(s); pump(); }
}

/* ---------- told from outside, and looked at ---------- */
onStrain(() => pump());
/** How many doors for questions the engine has opened (`GET /health`); 0: it does not say. */
export function tellPorts(n: number): void { if (ports === n) return; ports = n; tellDoors(n); pump(); }
/** Tests, and a shell that knows the device better. */
export function tellDevice(d: Device | null): void { device = d; pump(); }
/** A chapter opens: until its first page is there nothing of the app's own begins, and no cover while there is one door for
 *  everything. Answers what ends it; half a minute does so too. */
export function chapterOpens(): () => void { opening++; let on = true; const done = (): void => { if (!on) return; on = false; clearTimeout(t); opening--; pump(); }; const t = setTimeout(done, CLOCK.welcome); return done; }
export interface Load { running: Record<Lane, number>; waiting: Record<Lane, number>; /** Their place was given on, their answer is still welcome. */ late: number; places: Places }
export function load(): Load {
  const by = (l: Iterable<Question>): Record<Lane, number> => { const r = { open: 0, seen: 0, next: 0, later: 0 }; for (const q of l) r[LANES[q.lane]]++; return r; };
  return { running: by([...running].filter((q) => !q.over)), waiting: by(waiting), late: [...running].filter((q) => q.over).length, places: room() };
}

/* ---------- pictures of covers ---------- */
let pictures = 0; const queue: (() => void)[] = [];
/** A place for one picture of a cover that comes through the engine. Answers what gives it back, once it is there or not;
 *  half a minute does so too. */
export function coverTurn(signal?: AbortSignal): Promise<() => void> {
  return new Promise((ok, no) => {
    if (signal?.aborted) { no(signal.reason ?? stopped()); return; }
    const gone = (): void => { const i = queue.indexOf(go); if (i >= 0) queue.splice(i, 1); no(signal!.reason ?? stopped()); };
    const go = (): void => { signal?.removeEventListener('abort', gone); pictures++; let on = true; const done = (): void => { if (!on) return; on = false; clearTimeout(t); pictures--; pump(); }; const t = setTimeout(done, CLOCK.welcome); ok(done); };
    signal?.addEventListener('abort', gone, { once: true }); queue.push(go); covers();
  });
}
/** (With one door for everything they are sent over the connections of the questions: two of those stay free for a tap.) */
function covers(): void { if (!queue.length) return; const P = room(); let most = busyOpening() ? P.reading : P.covers; if (!ports) { let n = 0; for (const q of running) if (q.lane) n++; most = Math.min(most, P.wires - 2 - n); } while (queue.length && pictures < most) queue.shift()!(); }
