export type Day = number;
const DAY = 864e5;
export const dayOf = (ms: number): Day => { const d = new Date(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
export const dayStart = (day: Day): number => { const d = new Date(day * DAY); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime(); };
export const ymd = (day: Day): { y: number; m: number; d: number } => { const x = new Date(day * DAY); return { y: x.getUTCFullYear(), m: x.getUTCMonth(), d: x.getUTCDate() }; };
export const dayAt = (y: number, m: number, d: number): Day => Math.round(Date.UTC(y, m, d) / DAY);
const mod = (a: number, n: number): number => ((a % n) + n) % n;
export const weekday = (day: Day): number => mod(day + 3, 7);
const monthStart = (day: Day, ahead = 0): Day => { const { y, m } = ymd(day); return dayAt(y, m + ahead, 1); };
const monthEnd = (first: Day): Day => monthStart(first, 1) - 1;

export type Pattern =
  | { kind: 'every'; days: number; on: Day }
  | { kind: 'weekdays'; days: number[] }
  | { kind: 'batches'; every: number; on: Day; length: number }
  | { kind: 'month-days'; days: number[] }
  | { kind: 'month-weekday'; week: number; weekday: number };

function inMonth(p: Extract<Pattern, { kind: 'month-days' | 'month-weekday' }>, first: Day): Day[] {
  const end = monthEnd(first);
  if (p.kind === 'month-days') return [...new Set(p.days.map((d) => Math.min(first + d - 1, end)))].sort((a, b) => a - b);
  return [p.week === -1 ? end - mod(weekday(end) - p.weekday, 7) : first + mod(p.weekday - weekday(first), 7) + (p.week - 1) * 7];
}
export function after(p: Pattern, day: Day): Day {
  if (p.kind === 'every') return day + p.days - mod(day - p.on, p.days);
  if (p.kind === 'weekdays') { let d = day + 1; while (!p.days.includes(weekday(d))) d++; return d; }
  if (p.kind === 'batches') { const at = mod(day - p.on, p.every); return day + (at + 1 < p.length ? 1 : p.every - at); }
  for (let m = 0; ; m++) { const hit = inMonth(p, monthStart(day, m)).find((d) => d > day); if (hit !== undefined) return hit; }
}
export function before(p: Pattern, day: Day): Day {
  if (p.kind === 'every') return day - mod(day - p.on - 1, p.days) - 1;
  if (p.kind === 'weekdays') { let d = day - 1; while (!p.days.includes(weekday(d))) d--; return d; }
  if (p.kind === 'batches') { const d = day - 1; return d - Math.max(0, mod(d - p.on, p.every) - p.length + 1); }
  for (let m = 0; ; m--) { const hit = inMonth(p, monthStart(day, m)).reverse().find((d) => d < day); if (hit !== undefined) return hit; }
}
function nearest(p: Pattern, day: Day): Day {
  if (p.kind === 'weekdays') return day;
  const b = before(p, day + 1), a = after(p, day - 1); return day - b <= a - day ? b : a;
}

const COVER = 0.8, TOLERANCE = 3;
const median = (xs: readonly number[]): number => [...xs].sort((a, b) => a - b)[(xs.length - 1) >> 1];
const tally = (xs: readonly number[]): [number, number][] => { const n = new Map<number, number>(); for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1); return [...n.entries()].sort((a, b) => b[1] - a[1]); };
const common = (xs: readonly number[]): number | undefined => { const [k, n] = tally(xs)[0]; return n >= xs.length * COVER ? k : undefined; };
const gapsOf = (newestFirst: readonly Day[]): number[] => newestFirst.slice(1).map((d, i) => newestFirst[i] - d);

function detect(days: readonly Day[], history: readonly Day[], gap: number): Pattern | null {
  if (days.length < 4) return null;
  const b = batches(history); if (b) return b;
  const dates = days.map((d) => ymd(d).d);
  if (gap >= 26 && gap <= 35) {
    if (Math.max(...dates) - Math.min(...dates) <= TOLERANCE) return { kind: 'month-days', days: [median(dates)] };
    if (dates.every((d) => d >= 28)) return { kind: 'month-days', days: [31] };
    const wd = common(days.map(weekday)); if (wd === undefined) return null;
    const week = common(dates.map((d) => Math.floor((d - 1) / 7) + 1)); if (week !== undefined && week < 5) return { kind: 'month-weekday', week, weekday: wd };
    return days.filter((d) => d + 7 > monthEnd(monthStart(d))).length >= days.length * COVER ? { kind: 'month-weekday', week: -1, weekday: wd } : null;
  }
  if (gap >= 12 && gap <= 18) {
    const xs = [...dates].sort((a, z) => a - z); let split = 1; for (let i = 2; i < xs.length; i++) if (xs[i] - xs[i - 1] > xs[split] - xs[split - 1]) split = i;
    const halves = [xs.slice(0, split), xs.slice(split)]; if (halves.some((h) => h.length < 2 || h[h.length - 1] - h[0] > TOLERANCE)) return null;
    return { kind: 'month-days', days: halves.map(median) };
  }
  const wds: number[] = []; let covered = 0;
  for (const [wd, n] of tally(days.map(weekday))) { if (covered >= days.length * COVER) break; wds.push(wd); covered += n; }
  if (wds.length < 2 || wds.length > 3 || covered < days.length * COVER || gap > Math.floor(7 / wds.length) + 1) return null;
  return { kind: 'weekdays', days: wds.sort((a, z) => a - z) };
}
function batches(history: readonly Day[]): Pattern | null {
  const runs: Day[][] = []; for (const d of history.slice(0, 40).reverse()) { const run = runs[runs.length - 1]; if (run && d - run[run.length - 1] <= 2) run.push(d); else runs.push([d]); }
  const recent = runs.slice(-6); if (recent.length < 3 || recent.filter((r) => r.length > 1).length * 2 < recent.length) return null;
  const gaps = recent.slice(1).map((r, i) => r[0] - recent[i][0]); const every = median(gaps), length = median(recent.map((r) => r[r.length - 1] - r[0] + 1));
  if (every < length * 2 || gaps.some((g) => Math.abs(g - every) > Math.floor(every / 4))) return null;
  return { kind: 'batches', every, on: recent[recent.length - 1][0], length };
}

export const MAX_WAIT = 28;
const DEFAULT_EVERY = 7, HIATUS = 4;
export interface Schedule {
  every: number;
  last?: Day;
  pattern: Pattern;
  late: number;
  own: boolean;
  breaks: number[];
  guess: boolean;
}
export interface Dated { at?: number; seen: number }

export function ownSchedule(every: number, last: Day): Schedule { return { every, last, pattern: { kind: 'every', days: every, on: last }, late: 0, own: true, breaks: [], guess: false }; }
export function scheduleOf(chapters: readonly Dated[], today: Day): Schedule {
  const days = (xs: number[]): Day[] => [...new Set(xs.map(dayOf))].filter((d) => d <= today + 1).sort((a, b) => b - a);
  const out = days(chapters.filter((c) => c.at).map((c) => c.at!)), found = days(chapters.map((c) => c.seen));
  const history = out.length >= 3 ? out : found.length >= 3 ? found : null;
  if (!history) { const last = out[0] ?? found[0]; return { every: DEFAULT_EVERY, ...(last !== undefined ? { last } : {}), pattern: { kind: 'every', days: DEFAULT_EVERY, on: last ?? today }, late: 0, own: false, breaks: [], guess: true }; }
  const recent = history.slice(0, chapters.length <= 8 ? 3 : 10); const gaps = gapsOf(recent).sort((a, b) => a - b); const gap = median(gaps);
  const p = detect(recent, history, gap); const every = Math.min(MAX_WAIT, Math.max(1, p?.kind === 'batches' ? p.every : gap));
  return {
    every, last: recent[0], pattern: p ?? { kind: 'every', days: every, on: phase(recent.slice(0, 5), every) },
    late: Math.min(Math.max(0, gaps[gaps.length - 1] - every), every >> 1), own: false, guess: false,
    breaks: gapsOf(history).filter((g) => g > every * HIATUS),
  };
}
function phase(days: readonly Day[], every: number): Day {
  const off = (a: Day, b: Day): number => { const x = mod(b - a, every); return Math.min(x, every - x); }; const sum = (d: Day): number => days.reduce((n, x) => n + off(d, x), 0);
  const best = days.reduce((a, d) => (sum(d) < sum(a) ? d : a)); return days.filter((d) => off(best, d) === 0).length * 5 >= days.length * 3 ? best : days[0];
}
export function onBreak(s: Schedule, today: Day): boolean {
  const since = today - (s.last ?? today); return !s.own && since > s.every * HIATUS && !s.breaks.some((b) => Math.abs(since - b) <= s.every);
}
const capped = (d: Day, today: Day): Day => Math.min(d, today + MAX_WAIT);
export function nextCheck(s: Schedule, today: Day): Day {
  const anchor = s.last ?? today, since = today - anchor;
  if (onBreak(s, today)) {
    let wait = s.every; while (wait < MAX_WAIT && since > wait * HIATUS) wait *= 2; wait = Math.min(wait, MAX_WAIT);
    const next = anchor + Math.ceil(since / wait) * wait; const ends = s.breaks.map((b) => anchor + b - s.every).filter((d) => d > today); return Math.min(next, ...ends);
  }
  const due = after(s.pattern, nearest(s.pattern, anchor)); if (today >= due && today <= due + s.late) return today;
  let d = due; while (d < today) d = after(s.pattern, d); return capped(d, today);
}
export function nextAfterRelease(s: Schedule, today: Day): Day {
  let d = after(s.pattern, nearest(s.pattern, Math.min(s.last ?? today, today))); while (d < today || (d === today && s.last === today)) d = after(s.pattern, d); return capped(d, today);
}

export interface Expected { next: number; every: number; own: boolean; pattern: Pattern; guess: boolean; paused: boolean }
export function expectNext(chapters: readonly Dated[], o: { now: number; own?: number; expected?: number; found?: boolean; changedAt?: number }): Expected {
  const today = dayOf(o.now); const s = o.own ? ownSchedule(o.own, o.found || !o.changedAt ? today : dayOf(o.changedAt)) : scheduleOf(chapters, today);
  const was = o.expected ? dayOf(o.expected) : undefined;
  const waiting = was !== undefined && Math.abs(was - today) <= 1 && (s.last === undefined || s.last < was);
  const next = o.found ? nextAfterRelease(s, today) : waiting ? was! : nextCheck(s, today);
  return { next: dayStart(next), every: s.every, own: s.own, pattern: s.pattern, guess: s.guess, paused: onBreak(s, today) && !o.found };
}
export const notYet = (next: number | undefined, now: number): boolean => next !== undefined && dayOf(next) > dayOf(now) + 1;

export interface ComingRow { key: string; categories: readonly string[]; next?: number; paused?: boolean; over?: boolean; guess?: boolean; top?: number }
export interface ComingItem<R> { row: R; chapter?: number }
export interface Coming<R> { days: { day: Day; at: number; items: ComingItem<R>[] }[]; count: Map<Day, number>; paused: R[] }
export function coming<R extends ComingRow>(rows: readonly R[], o: { now: number; cats?: InOut }): Coming<R> {
  const today = dayOf(o.now); const by = new Map<Day, ComingItem<R>[]>(); const paused: R[] = [];
  for (const r of rows) {
    if (r.next === undefined || r.over || !inCategories(r.categories, o.cats)) continue; if (r.paused) { paused.push(r); continue; }
    const d = dayOf(r.next); if (d < today) continue;
    const item: ComingItem<R> = { row: r, ...(r.top !== undefined && r.top >= 1 ? { chapter: Math.floor(r.top) + 1 } : {}) }; const l = by.get(d); if (l) l.push(item); else by.set(d, [item]);
  }
  const days = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([day, items]) => ({ day, at: dayStart(day), items }));
  return { days, count: new Map(days.map((d) => [d.day, d.items.length])), paused };
}

export interface InOut { in: readonly string[]; out: readonly string[] }
export const liveCats = (f: InOut, ids: readonly string[]): InOut => { const here = new Set(['', ...ids]); return { in: f.in.filter((c) => here.has(c)), out: f.out.filter((c) => here.has(c)) }; };
export function inCategories(cats: readonly string[], f: InOut | undefined): boolean {
  if (!f || (!f.in.length && !f.out.length)) return true; const mine = cats.length ? cats : [''];
  return (!f.in.length || mine.some((c) => f.in.includes(c))) && !mine.some((c) => f.out.includes(c));
}
