import { langMatch, langTag, UNKNOWN } from './lang';
import { groupKey, marked, sharesGroup } from './releaseMarks';
import type { ChapterRow, EditionId, Lang, Release } from './types';

export interface Choice { lang: Lang; groups: string[]; edition: EditionId; releases: Release[]; covers: Release['covers']; complete: boolean; access: Release['access']; pages?: number }
export interface Reading { lang?: Lang; groups: readonly string[]; source?: string }
export type Chosen = { group: string } | { source: string };
export interface ReleasePrefs {
  lang?: Lang; languages?: readonly Lang[];
  edition?: EditionId;
  uncensored?: boolean;
  groups?: readonly string[];
  sources?: readonly string[];
}
export interface Taste extends ReleasePrefs {
  chosen?: readonly Chosen[];
  home?: Reading; before?: Reading;
  first?: readonly string[];
  out?: readonly string[];
  waiting?: ReadonlySet<string>;
  trouble?: (sourceId: string) => number;
  speed?: (sourceId: string) => number;
  official?: ReadonlySet<string>;
  rows?: readonly ChapterRow[];
}
export const STEPS = ['opens', 'language', 'proven', 'edition', 'answers', 'whole', 'chosen', 'home', 'before', 'first', 'official', 'farthest', 'version', 'quicker'] as const;
export type Step = typeof STEPS[number];

const ACCESS: Record<Release['access'], number> = { open: 0, locked: 2, external: 3, gone: 4 }, AHEAD = 20, ODD = 0.6;
export const sameLang = (a: Lang, b: Lang): 0 | 1 | 2 => (langTag(a) === langTag(b) ? 2 : langMatch(a, b));
export const isWhole = (r: ChapterRow): boolean => r.number !== null && Number.isInteger(r.number) && !r.extra;
const isOpen = (p: Release['places'][number]): boolean => (p.access ?? 'open') === 'open';
type Place = Release['places'][number];
export const ledTo = (t: Pick<Taste, 'chosen'>, source?: string): ((p: Place) => boolean) => (p) => !p.doubt || p.sourceId === source || !!t.chosen?.some((x) => 'source' in x && x.source === p.sourceId);
export function provenOf(r: Release, ok: (p: Place) => boolean = (p) => !p.doubt): Release | null {
  if (r.places.every(ok)) return r; const places = r.places.filter(ok); return !places.length || (r.places.some(isOpen) && !places.some(isOpen)) ? null : { ...r, id: `${places[0].sourceId}|${places[0].url}`, places };
}
export const provenWays = (ways: readonly Choice[], ok?: (p: Place) => boolean): Choice[] => ways.flatMap((c) => { const rs = c.releases.map((r) => provenOf(r, ok)); return rs.includes(null) ? [] : rs.every((r, i) => r === c.releases[i]) ? [c] : [{ ...c, releases: rs as Release[] }]; });
const sourcesOf = (c: Pick<Choice, 'releases'>): string[] => c.releases.flatMap((r) => r.places.map((p) => p.sourceId));
const middle = (xs: number[]): number => (xs.length ? xs.sort((a, b) => a - b)[xs.length >> 1] : 0);
const byRank = (a: readonly number[], b: readonly number[]): number => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; };

class Lines {
  private wholes: ChapterRow[] = []; private next = new Map<ChapterRow, number>(); private who = new Map<string, Set<string>[]>(); private lengths = new Map<string, Map<string, number>>();
  constructor(rows: readonly ChapterRow[]) { for (const r of rows) { this.next.set(r, this.wholes.length + (isWhole(r) ? 1 : 0)); if (isWhole(r)) this.wholes.push(r); } }
  private at(i: number, lang: Lang, edition: EditionId): Set<string> {
    const k = `${lang}|${edition}`; let all = this.who.get(k); if (!all) this.who.set(k, all = []); if (all[i]) return all[i]; const s = new Set<string>(), r = this.wholes[i];
    for (const x of r.parts ? [...r.releases, ...r.parts.flatMap((p) => p.releases)] : r.releases) if (x.access === 'open' && langTag(x.lang) === lang && x.edition === edition) { for (const g of x.groups) s.add(groupKey([g])); for (const p of x.places) if (isOpen(p)) s.add(`@${p.sourceId}`); }
    return (all[i] = s);
  }
  reach(row: ChapterRow, c: Choice): number {
    const from = this.next.get(row); if (from === undefined) return 0; const lang = langTag(c.lang); let best = 0;
    for (const k of linesOf(c)) { let n = 0; while (n < AHEAD && from + n < this.wholes.length && this.at(from + n, lang, c.edition).has(k)) n++; best = Math.max(best, n); } return best;
  }
  usual(c: Choice): number {
    const l = `${langTag(c.lang)}|${c.edition}`; let of = this.lengths.get(l);
    if (!of) { const all = new Map<string, number[]>(); for (const r of this.wholes) for (const x of r.releases) if (x.pages && langTag(x.lang) === langTag(c.lang) && x.edition === c.edition) for (const k of linesOf({ groups: x.groups, releases: [x] })) { const a = all.get(k); if (a) a.push(x.pages); else all.set(k, [x.pages]); } this.lengths.set(l, of = new Map([...all].map(([k, xs]) => [k, xs.length > 2 ? middle(xs) : 0]))); }
    return Math.max(0, ...linesOf(c).map((k) => of!.get(k) ?? 0));
  }
}
const linesOf = (c: Pick<Choice, 'groups' | 'releases'>): string[] => (c.groups.length ? c.groups.map((g) => groupKey([g])) : [...new Set(sourcesOf(c).map((s) => `@${s}`))]);
const LINES = new WeakMap<readonly ChapterRow[], Lines>();
const linesIn = (rows: readonly ChapterRow[] | undefined): Lines | null => { if (!rows) return null; let l = LINES.get(rows); if (!l) LINES.set(rows, l = new Lines(rows)); return l; };

const wanted = (t: ReleasePrefs): readonly Lang[] => (t.lang ? [t.lang] : t.languages ?? []);
function langRank(l: Lang, want: readonly Lang[]): number {
  if (!want.length) return 0; for (const [i, w] of want.entries()) { const s = sameLang(l, w); if (s) return i * 2 + 2 - s; } return want.length * 2 + (langTag(l) === UNKNOWN ? 0 : 1);
}
const reads = (l: Lang, want: readonly Lang[]): boolean => want.length > 0 && langRank(l, want) <= want.length * 2;
function near(c: Choice, r: Reading | undefined): number {
  if (!r) return 3; const at = !!r.source && sourcesOf(c).includes(r.source); if (r.groups.length && sharesGroup(c.groups, r.groups)) return at ? 0 : 1; return at ? (r.groups.length ? 2 : 0) : 3;
}
const empty = (r: Reading | undefined): boolean => !r || (!r.groups.length && !r.source);
const rankIn = (ids: readonly string[], has: readonly string[]): number => { let best = ids.length; for (const s of has) { const i = ids.indexOf(s); if (i >= 0 && i < best) best = i; } return best; };

interface Ground { t: Taste; row?: ChapterRow; want: readonly Lang[]; chosen: readonly Chosen[]; order: readonly string[]; fresh: boolean; lines: Lines | null; usual: number; ok: (p: Place) => boolean }
function groundOf(t: Taste, row?: ChapterRow, all: readonly Choice[] = []): Ground {
  const pages = all.filter((c) => c.access === 'open' && c.covers === 'whole' && c.pages).map((c) => c.pages!);
  return { t, row, want: wanted(t), chosen: [...(t.chosen ?? []), ...(t.groups ?? []).map((group) => ({ group }))], order: [...new Set([...(t.first ?? []), ...(t.sources ?? [])])], fresh: empty(t.home) && empty(t.before), lines: linesIn(t.rows), usual: pages.length > 1 ? middle(pages) : 0, ok: ledTo(t, t.before?.source) };
}
function weigh(c: Choice, g: Ground): number[][] {
  const { t } = g, at = sourcesOf(c); const is = (x: Chosen): boolean => ('group' in x ? sharesGroup(c.groups, [x.group]) : at.includes(x.source));
  const i = g.chosen.findIndex(is), chosen = i < 0 ? g.chosen.length : i, home = near(c, t.home), before = near(c, t.before), mine = i >= 0 || home < 3;
  const ill = (s: string): boolean => (t.waiting?.has(s) ?? false) || (t.trouble?.(s) ?? 0) >= 2, short = g.usual > 0 && !!c.pages && c.pages < g.usual * ODD;
  const scrap = short && g.usual > 0 && !!g.lines && c.pages! < g.lines.usual(c) * ODD, machine = !mine && c.releases.some((r) => marked(r, 'machine'));
  const publisher = at.some((s) => t.official?.has(s)) || c.releases.some((r) => marked(r, 'publisher'));
  return [
    [ACCESS[c.access] || Number(c.releases.some((r) => marked(r, 'paid')))],
    [langRank(c.lang, g.want)],
    [Number(c.releases.some((r) => !r.places.some(g.ok)))],
    [Number(!!t.uncensored && !c.releases.some((r) => marked(r, 'uncensored'))), Number(c.edition !== (t.edition ?? 'main'))],
    [Number(c.releases.some((r) => { const p = r.places.filter(isOpen); return (p.length ? p : r.places).every((x) => ill(x.sourceId)); }))],
    [!c.complete ? 2 : scrap || machine ? 1 : 0],
    [chosen], [home], [before], [rankIn(g.order, at)],
    [!g.fresh ? 0 : publisher ? 0 : c.releases.some((r) => marked(r, 'official')) ? 1 : 2],
    [g.lines && g.row ? -g.lines.reach(g.row, c) : 0],
    [-Math.max(...c.releases.map((r) => r.version ?? 1))],
    [Number(c.covers === 'part'), Number(short), Math.min(...at.map((s) => t.trouble?.(s) ?? 0)), Math.min(...at.map((s) => t.speed?.(s) ?? 0)), -Math.max(...c.releases.map((r) => r.at ?? 0))],
  ];
}
const compare = (a: readonly number[][], b: readonly number[][]): number => { for (let k = 0; k < a.length; k++) { const d = byRank(a[k], b[k]); if (d) return d; } return 0; };
const stepBetween = (a: readonly number[][], b: readonly number[][]): Step | undefined => STEPS[a.findIndex((x, k) => byRank(x, b[k]) !== 0)];

const whose = (r: Release): string => groupKey(r.groups) || `@${r.places[0]?.sourceId ?? ''}`;
export function olderVersions(list: readonly Release[]): Set<string> {
  if (!list.some((r) => (r.version ?? 1) > 1)) return new Set();
  const best = new Map<string, number>(); const k = (r: Release): string => [langTag(r.lang), whose(r), r.edition, r.covers].join('|');
  for (const r of list) best.set(k(r), Math.max(best.get(k(r)) ?? 1, r.version ?? 1));
  return new Set(list.filter((r) => (r.version ?? 1) < (best.get(k(r)) ?? 1)).map((r) => r.id));
}
const single = (r: Release): Choice => ({ lang: r.lang, groups: r.groups, edition: r.edition, releases: [r], covers: r.covers, complete: r.covers === 'whole', access: r.access, ...(r.pages ? { pages: r.pages } : {}) });
export function leftOut(out: readonly string[] | undefined): (r: Release) => boolean {
  if (!out?.length) return () => false; const gone = new Set(out.map((g) => groupKey([g]))); return (r) => (r.groups.length ? r.groups.every((g) => gone.has(groupKey([g]))) : !!r.uploader && gone.has(groupKey([r.uploader])));
}
function waysOf(row: ChapterRow, t: Taste, withOlder: boolean): Choice[] {
  const drop = withOlder ? new Set<string>() : olderVersions(row.parts ? [...row.releases, ...row.parts.flatMap((x) => x.releases)] : row.releases), out = leftOut(t.out); const keep = (r: Release): boolean => !drop.has(r.id) && !out(r);
  const all: Choice[] = row.releases.filter(keep).map((r) => ({ ...single(r), covers: 'whole', complete: true })); if (!row.parts?.length) return all;
  const runs = new Map<string, Map<number, Release>>(), g = groundOf(t);
  for (const part of row.parts) for (const r of part.releases) {
    if (!keep(r)) continue; const k = [langTag(r.lang), whose(r), r.edition].join('|'); const run = runs.get(k) ?? new Map<number, Release>(); runs.set(k, run);
    const cur = run.get(part.part ?? 0); if (!cur || compare(weigh(single(r), g), weigh(single(cur), g)) < 0) run.set(part.part ?? 0, r);
  }
  for (const run of runs.values()) {
    const rs = [...run.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]); const worst = rs.reduce((w, r) => (ACCESS[r.access] > ACCESS[w] ? r.access : w), 'open' as Release['access']);
    const pages = rs.every((r) => r.pages) ? rs.reduce((n, r) => n + (r.pages ?? 0), 0) : undefined;
    all.push({ lang: rs[0].lang, groups: rs[0].groups, edition: rs[0].edition, releases: rs, covers: 'part', complete: rs.length === row.parts.length && row.parts.length > 1, access: worst, ...(pages ? { pages } : {}) });
  }
  return all;
}
interface Weighed { c: Choice; w: number[][] }
function weighed(row: ChapterRow, t: Taste, withOlder = false, only?: (c: Choice) => boolean): Weighed[] {
  const all = waysOf(row, t, withOlder), list = only ? all.filter(only) : all; if (!list.length) return []; const g = groundOf(t, row, list);
  return list.map((c, i) => ({ c, i, w: weigh(c, g) })).sort((a, b) => compare(a.w, b.w) || a.i - b.i);
}
export const orderWays = (row: ChapterRow, t: Taste = {}, withOlder = false, only?: (c: Choice) => boolean): Choice[] => weighed(row, t, withOlder, only).map((x) => x.c);
export const choicesOf = (row: ChapterRow, p: Taste = {}, withOlder = false): Choice[] => orderWays(row, p, withOlder);
export function compareReleases(a: Release, b: Release, p: Taste = {}): number { const x = single(a), y = single(b), g = groundOf(p, undefined, [x, y]); return compare(weigh(x, g), weigh(y, g)); }
const forHim = (t: Taste): ((c: Choice) => boolean) => { const want = wanted(t); return (c) => c.access === 'open' && reads(c.lang, want); };

export function orderPlaces(r: Release, t: Taste = {}): Release['places'] {
  const chosen = (t.chosen ?? []).flatMap((x) => ('source' in x ? [x.source] : [])), order = [...(t.first ?? []), ...(t.sources ?? [])]; const rank = (l: readonly string[], s: string): number => { const i = l.indexOf(s); return i < 0 ? l.length : i; };
  const all = r.places.filter(isOpen), sure = all.filter(ledTo(t, t.before?.source)), open = sure.length ? sure : all; if (open.length < 2) return open;
  const w = (s: string): number[] => { const ill = t.trouble?.(s) ?? 0; return [Number(r.paidAt?.includes(s) ?? false), Number((t.waiting?.has(s) ?? false) || ill >= 2), rank(chosen, s), Number(s !== t.home?.source), Number(s !== t.before?.source), ill, rank(order, s), t.speed?.(s) ?? 0]; };
  return open.map((p, i) => ({ p, w: [...w(p.sourceId), i] })).sort((a, b) => byRank(a.w, b.w)).map((x) => x.p);
}
export function placed(r: Release, t: Taste): Release { const p = orderPlaces(r, t); return p.length && p[0] !== r.places[0] ? { ...r, id: `${p[0].sourceId}|${p[0].url}`, places: [...p, ...r.places.filter((x) => !p.includes(x))] } : r; }
export function orderReleases(row: ChapterRow, t: Taste): { list: Release[]; why: Step[] } {
  const all = weighed(row, t, false, forHim(t)); const said = new Set(all.slice(1).map((x) => stepBetween(all[0].w, x.w)));
  return { list: all.flatMap((x) => x.c.releases.map((r) => placed(r, t))), why: STEPS.filter((s) => said.has(s)) };
}
export function pick(row: ChapterRow, t: Taste): Choice | null {
  const c = weighed(row, t, false, forHim(t))[0]?.c; return c ? { ...c, releases: c.releases.map((r) => placed(r, t)) } : null;
}

export function byLanguage(row: ChapterRow, languages: readonly Lang[] = []): { lang: Lang; count: number }[] {
  const n = new Map<Lang, number>(); for (const c of waysOf(row, {}, false)) { const l = langTag(c.lang); n.set(l, (n.get(l) ?? 0) + 1); }
  const at = (l: Lang): number => { const i = languages.findIndex((x) => sameLang(l, x) > 0); return i < 0 ? 999 : i; };
  return [...n.entries()].map(([lang, count]) => ({ lang, count })).sort((a, b) => at(a.lang) - at(b.lang) || Number(a.lang === UNKNOWN) - Number(b.lang === UNKNOWN) || b.count - a.count || (a.lang < b.lang ? -1 : 1));
}

export function homeAfter(home: Reading | undefined, read: Reading, o: { byHand?: boolean; lately?: readonly ChapterRow[] } = {}): Reading {
  if (o.byHand || !home || empty(home)) return read; if (near({ groups: [...read.groups], releases: [{ places: [{ sourceId: read.source ?? '' }] }] } as unknown as Choice, home) < 3) return home;
  const last = o.lately?.slice(-3) ?? []; const had = (r: ChapterRow): boolean => waysOf(r, {}, false).some((c) => c.access === 'open' && (!home.lang || sameLang(c.lang, home.lang) > 0) && near(c, home) < 3);
  return last.length === 3 && !last.some(had) ? read : home;
}
