// The chapters of one work as its page shows them: how far each language goes, one row for an upload that several
// extensions carry (many of them never say whose it is), the list by volume with its holes, where reading goes on, and
// which release opens when nobody is asked. Plain data in and out.
import { chapterGap } from './chapterNumber';
import type { ChapterTable } from './chapters';
import { langMatch, langTag } from './lang';
import type { ReadMarks } from './readMarks';
import { choicesOf, groupKey, type Choice } from './releases';
import type { ChapterKey, ChapterRow, EditionId, Lang, Release } from './types';
import type { FilterId, ListView } from './workStore';

/** Every upload of a chapter, its parts' too. */
export const uploadsIn = (r: ChapterRow): Release[] => [...r.releases, ...(r.parts ?? []).flatMap((p) => p.releases)];
const there = (r: Release): boolean => r.access !== 'gone';

/** Rows at the end whose number says nothing about how far the work goes: past the length of a finished one, or half a
 *  chapter with no whole one anywhere near it (an extension's own counting). Listed, but no hole is seen before them. */
export function strays(t: Pick<ChapterTable, 'rows' | 'resets'>, w: { status?: string; chapters?: number } = {}): ReadonlySet<ChapterKey> {
  const out = new Set<ChapterKey>(); if (t.resets) return out; const ns = t.rows.filter((r) => r.number !== null && !r.extra); const total = w.status === 'finished' && w.chapters ? w.chapters : Infinity;
  for (let i = ns.length - 1; i > 0; i--) { const n = ns[i].number!, before = Math.floor(ns[i - 1].number!); if ((n > total + 1 && before < n - 1) || (!Number.isInteger(n) && n - before > 10)) { for (const r of ns.slice(i)) out.add(r.key); continue; } if (n <= total && Number.isInteger(n)) break; } return out;
}

/* ---------- how far each language goes ---------- */
export interface LangSpan { lang: Lang; /** Chapters in it, whole volumes' files when there is nothing else. */ count: number; first?: number; last?: number; /** Whole chapters between the first and the last that nobody has in it. */ missing: number; /** The numbers are volumes: chapters begin again in each, or only volumes are offered. */ volumes: boolean }
export function langSpans(t: ChapterTable, mine: readonly Lang[] = [], off: ReadonlySet<ChapterKey> = new Set()): LangSpan[] {
  const by = new Map<Lang, ChapterRow[]>(); const only = !t.rows.length;
  for (const r of only ? t.volumes : t.rows) for (const l of new Set(uploadsIn(r).filter(there).map((x) => langTag(x.lang)))) { const had = by.get(l); if (had) had.push(r); else by.set(l, [r]); }
  const at = (l: Lang): number => { const i = mine.findIndex((m) => langMatch(l, m) > 0); return i < 0 ? 999 : i; };
  return [...by].map(([lang, rows]): LangSpan => {
    const vols = only || t.resets; const ns = [...new Set(rows.filter((r) => rows.length === 1 || !off.has(r.key)).map((r) => (vols ? Number(r.volume) : r.number)).filter((n): n is number => typeof n === 'number' && Number.isFinite(n)))].sort((a, b) => a - b);
    const whole = new Set(ns.map(Math.floor)); const first = ns[0], last = ns[ns.length - 1];
    return { lang, count: rows.filter((r) => !off.has(r.key)).length || rows.length, volumes: vols, missing: ns.length ? Math.max(0, Math.floor(last) - Math.max(1, Math.floor(first)) + 1 - [...whole].filter((n) => n >= Math.max(1, Math.floor(first))).length) : 0, ...(ns.length ? { first, last } : {}) };
  }).sort((a, b) => at(a.lang) - at(b.lang) || b.count - a.count || (a.lang < b.lang ? -1 : 1));
}

/* ---------- which uploads are one ---------- */
/** An extension that never names a group, and whose page counts were the same as one group's wherever both could be
 *  compared: it carries that group's uploads. Keyed «source|language». */
export type Mirrors = ReadonlyMap<string, string>;
export function mirrorsOf(t: Pick<ChapterTable, 'rows'>): Mirrors {
  const votes = new Map<string, Map<string, number>>(); const against = new Set<string>();
  for (const r of t.rows) {
    const named = r.releases.filter((x) => x.pages && groupKey(x.groups)); if (!named.length) continue;
    for (const x of r.releases) {
      if (!x.pages || groupKey(x.groups)) continue; const near = named.filter((n) => langTag(n.lang) === langTag(x.lang) && n.edition === x.edition); if (!near.length) continue;
      const hits = new Set(near.filter((n) => n.pages === x.pages).map((n) => groupKey(n.groups)));
      for (const p of x.places) { const k = `${p.sourceId}|${langTag(x.lang)}`; if (hits.size !== 1) { if (!hits.size) against.add(k); continue; } const g = [...hits][0], m = votes.get(k) ?? new Map<string, number>(); m.set(g, (m.get(g) ?? 0) + 1); votes.set(k, m); }
    }
  }
  return new Map([...votes].filter(([k, m]) => !against.has(k) && m.size === 1).map(([k, m]) => [k, [...m.keys()][0]]));
}

export interface Spot { sourceId: string; releaseId: string; /** Reads it from there. */ choice: Choice }
/** One upload, and every extension it can be read from. */
export interface Upload { key: string; lang: Lang; groups: string[]; edition: EditionId; pages?: number; at?: number; version?: number; covers: Release['covers']; parts: number; complete: boolean; access: Release['access']; spots: Spot[]; /** The page counts say it is the same one everywhere. */ same: boolean; title?: string }

/** The same choice with one extension's own place first (it is the one tried first). */
export function fromSource(c: Choice, sourceId: string): Choice {
  return { ...c, releases: c.releases.map((r) => { const i = r.places.findIndex((p) => p.sourceId === sourceId); if (i < 0) return r; const p = r.places[i]; return { ...r, id: `${p.sourceId}|${p.url}`, places: [p, ...r.places.filter((x) => x !== p)] }; }) };
}
function uploadOf(c: Choice): Upload {
  const ids = [...new Set(c.releases[0].places.map((p) => p.sourceId))].filter((id) => c.releases.every((r) => r.places.some((p) => p.sourceId === id)));
  const spots = (ids.length ? ids : [c.releases[0].places[0].sourceId]).map((sourceId): Spot => { const choice = fromSource(c, sourceId); return { sourceId, choice, releaseId: choice.releases[0].id }; });
  const r = c.releases[0]; const at = Math.min(...c.releases.map((x) => x.at ?? Infinity));
  return { key: c.releases[0].id, lang: langTag(c.lang), groups: c.groups, edition: c.edition, covers: c.covers, parts: c.releases.length, complete: c.complete, access: c.access, spots, same: spots.length > 1, ...(c.pages ? { pages: c.pages } : {}), ...(Number.isFinite(at) ? { at } : {}), ...(r.version && r.version > 1 ? { version: r.version } : {}), ...(r.title ? { title: r.title } : {}) };
}
const joined = (a: Upload, b: Upload, sure: boolean): Upload => ({ ...a, spots: [...a.spots, ...b.spots.filter((s) => !a.spots.some((x) => x.sourceId === s.sourceId))], same: sure && (a.spots.length < 2 || a.same), ...(a.pages || b.pages ? { pages: a.pages ?? b.pages } : {}), ...(a.at || b.at ? { at: a.at ?? b.at } : {}) });
/** The uploads of a chapter, the best first as `rank` puts them, each once. One without a group's name joins the group
 *  with as many pages (when only one has), or the one its extension is known to carry; what is left is one row too:
 *  nobody says whose it is. */
export function uploadsOf(ranked: readonly Choice[], mirrors: Mirrors = new Map()): Upload[] {
  const all = ranked.map(uploadOf), out: Upload[] = all.filter((u) => u.groups.length); const kin = (a: Upload, b: Upload): boolean => a.lang === b.lang && a.edition === b.edition && a.covers === b.covers;
  const lone: Upload[] = [];
  for (const u of all) {
    if (u.groups.length) continue; const near = out.filter((n) => n.groups.length && kin(n, u));
    const same = u.pages ? near.filter((n) => n.pages === u.pages) : []; const via = u.pages && near.some((n) => n.pages) ? [] : near.filter((n) => u.spots.some((s) => mirrors.get(`${s.sourceId}|${u.lang}`) === groupKey(n.groups)));
    const hit = same.length === 1 ? same[0] : !same.length && via.length === 1 ? via[0] : null;
    if (hit) { const i = out.indexOf(hit); out[i] = joined(hit, u, same.length === 1); continue; }
    lone.push(u);
  }
  for (const u of lone) {
    const near = out.filter((n) => !n.groups.length && kin(n, u) && !n.spots.some((s) => u.spots.some((x) => x.sourceId === s.sourceId))); const hit = near.find((n) => n.pages && n.pages === u.pages) ?? (u.pages ? near.find((n) => !n.pages) : near[0]);
    if (hit) out[out.indexOf(hit)] = joined(hit, u, !!hit.pages && hit.pages === u.pages); else out.push(u);
  }
  // (In the order they came: the best of an upload's places is its place.)
  const at = (u: Upload): number => Math.min(...u.spots.map((s) => all.findIndex((x) => x.spots.some((y) => y.releaseId === s.releaseId)))); return out.sort((a, b) => at(a) - at(b));
}

/* ---------- the one opened without asking ---------- */
export interface Taste {
  lang?: Lang; languages: readonly Lang[]; edition?: EditionId;
  /** «Always this group», the last one said first; what was read last; how many chapters each group has here. */
  groups?: readonly string[]; last?: { lang: Lang; groups: readonly string[]; source: string }; most?: ReadonlyMap<string, number>;
  /** Extensions put first for this work, then the usual order. */
  first?: readonly string[]; order?: readonly string[];
}
/** How many chapters each group has in each language: «language|group». */
export function groupCounts(t: Pick<ChapterTable, 'rows'>): Map<string, number> { const n = new Map<string, number>(); for (const r of t.rows) for (const k of new Set(uploadsIn(r).filter((x) => x.groups.length).map((x) => `${langTag(x.lang)}|${groupKey(x.groups)}`))) n.set(k, (n.get(k) ?? 0) + 1); return n; }
const OPEN: Record<Release['access'], number> = { open: 0, locked: 1, external: 2, gone: 3 };
/** The ways to read a chapter, the best first: what opens here, the group he always takes, the group and the extension he
 *  read last, his order of extensions, the group with most of this work, whole before split, a page count that is not
 *  odd, the newest version, the extension that answers best. */
export function ranked(row: ChapterRow, o: Taste, withOlder = false): Choice[] {
  const list = choicesOf(row, { edition: o.edition, groups: o.groups }, withOlder); const want = o.edition ?? 'main';
  const pages = list.map((c) => c.pages).filter((n): n is number => !!n).sort((a, b) => a - b), usual = pages[Math.floor(pages.length / 2)] ?? 0;
  const mine = (o.groups ?? []).map((g) => groupKey([g])), last = o.last ? groupKey(o.last.groups) : '';
  const rank = (ids: readonly string[] | undefined, c: Choice): number => { const at = c.releases[0].places.map((p) => (ids ?? []).indexOf(p.sourceId)).filter((i) => i >= 0); return at.length ? Math.min(...at) : 9999; };
  const score = (c: Choice): number[] => {
    const keys = c.groups.map((g) => groupKey([g])); const g = groupKey(c.groups); const i = mine.findIndex((m) => keys.includes(m));
    return [Number(c.edition !== want), OPEN[c.access], i < 0 ? 9999 : i, Number(!(last && g === last)), Number(!(o.last && c.releases[0].places.some((p) => p.sourceId === o.last!.source))), rank(o.first, c), Number(!c.complete), -(o.most?.get(`${langTag(c.lang)}|${g}`) ?? 0), Number(!!usual && !!c.pages && c.pages < usual * 0.6), -(c.releases[0].version ?? 1), rank(o.order, c)];
  };
  return list.map((c, i) => ({ c, s: score(c), i })).sort((a, b) => { for (let k = 0; k < a.s.length; k++) if (a.s[k] !== b.s[k]) return a.s[k] - b.s[k]; return a.i - b.i; }).map((x) => x.c);
}
/** The one to open; null: the chapter is not there in any language he reads, so he is asked. */
export function smartPick(row: ChapterRow, o: Taste): Choice | null {
  const all = ranked(row, o).filter((c) => c.access === 'open');
  for (const l of o.lang ? [o.lang] : o.languages) for (const near of [2, 1]) { const hit = all.find((c) => langMatch(c.lang, l) === near); if (hit) { const p = o.last && hit.releases[0].places.some((x) => x.sourceId === o.last!.source) ? o.last.source : o.first?.find((id) => hit.releases[0].places.some((x) => x.sourceId === id)); return p ? fromSource(hit, p) : hit; } }
  return null;
}

/* ---------- groups left out ---------- */
/** The chapters without the uploads of these groups (one made together with another stays). */
export function withoutGroups(t: ChapterTable, out: readonly string[]): ChapterTable {
  if (!out.length) return t; const gone = new Set(out.map((g) => groupKey([g]))); const keep = (r: Release): boolean => !r.groups.length || !r.groups.every((g) => gone.has(groupKey([g])));
  const cut = (r: ChapterRow): ChapterRow | null => { const releases = r.releases.filter(keep), parts = r.parts?.map(cut).filter((p): p is ChapterRow => !!p); if (!releases.length && !parts?.length) return uploadsIn(r).length ? null : r; const { parts: _, ...rest } = r; void _; return { ...rest, releases, ...(parts?.length ? { parts } : {}) }; };
  const all = (rows: ChapterRow[]): ChapterRow[] => rows.map(cut).filter((r): r is ChapterRow => !!r); return { ...t, rows: all(t.rows), volumes: all(t.volumes) };
}
/** Every group of the work with the languages it writes in and how many chapters it has. */
export function groupsOf(t: Pick<ChapterTable, 'rows'>): { name: string; langs: Lang[]; n: number }[] {
  const by = new Map<string, { name: string; langs: Set<Lang>; n: number }>();
  for (const r of t.rows) { const seen = new Set<string>(); for (const x of uploadsIn(r)) for (const g of x.groups) { const k = groupKey([g]), e = by.get(k) ?? { name: g, langs: new Set<Lang>(), n: 0 }; e.langs.add(langTag(x.lang)); if (!seen.has(k)) { seen.add(k); e.n++; } by.set(k, e); } }
  return [...by.values()].map((e) => ({ name: e.name, langs: [...e.langs], n: e.n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

/* ---------- the list ---------- */
export type Item =
  | { kind: 'volume'; key: string; volume?: string; n: number; read: number }
  /** Chapters missing here; `elsewhere`: another language has some of them. */
  | { kind: 'gap'; key: string; from: number; to: number; elsewhere: boolean }
  | { kind: 'row'; key: ChapterKey; row: ChapterRow };
export interface ListIn { view: ListView; marks: ReadMarks; marked: ReadonlySet<ChapterKey>; downloaded: (key: ChapterKey) => boolean; lang?: Lang; /** Where a chapter stands in the extensions' own lists. */ place?: (r: ChapterRow) => number; strays?: ReadonlySet<ChapterKey> }
export const inLang = (r: ChapterRow, l: Lang | undefined): boolean => !l || uploadsIn(r).some((x) => there(x) && langMatch(x.lang, l) === 2);
/** The rows shown, in their order, under their volumes; between two of them the chapters nobody has. */
export function listItems(t: ChapterTable, o: ListIn): { items: Item[]; shown: number; all: number } {
  const v = o.view, only = !t.rows.length, files = only ? [] : t.volumes; const base = (only ? t.volumes : t.rows).filter((r) => inLang(r, o.lang));
  const state: Record<FilterId, (r: ChapterRow) => boolean> = { unread: (r) => !o.marks.isRead(r), downloaded: (r) => o.downloaded(r.key), marked: (r) => o.marked.has(r.key) };
  const wanted = (r: ChapterRow): boolean => (Object.entries(v.filter) as [FilterId, 1 | -1][]).every(([f, w]) => state[f](r) === (w === 1));
  const rows = base.filter(wanted); const filtered = rows.length !== base.length; const newest = (r: ChapterRow): number => Math.max(0, ...uploadsIn(r).filter((x) => !o.lang || langMatch(x.lang, o.lang) === 2).map((x) => x.at ?? 0));
  if (v.by !== 'number') {
    const val = new Map(rows.map((r) => [r, v.by === 'date' ? newest(r) : (o.place?.(r) ?? r.order)])); const l = [...rows].sort((a, b) => val.get(a)! - val.get(b)! || a.order - b.order); if (!v.up) l.reverse();
    return { items: l.map((row) => ({ kind: 'row', key: row.key, row })), shown: l.length, all: base.length };
  }
  const items: Item[] = []; const vols = new Set(rows.map((r) => r.volume).filter(Boolean)); const headed = !only && vols.size > 0;
  const heads = new Map<string, Extract<Item, { kind: 'volume' }>>(); let last: ChapterRow | undefined; let head: string | null = null; let again = 0;
  const open = (volume: string | undefined): void => {
    const id = volume ?? ''; if (!headed || head === id) return; head = id;
    const h: Extract<Item, { kind: 'volume' }> = { kind: 'volume', key: `head:${id}${heads.has(id) ? `~${++again}` : ''}`, n: 0, read: 0, ...(volume ? { volume } : {}) }; heads.set(id, h); items.push(h);
    for (const f of files) if (volume && f.volume === volume && inLang(f, o.lang) && wanted(f)) items.push({ kind: 'row', key: f.key, row: f });
  };
  const run = v.up ? rows : [...rows].reverse();
  const plain = (r: ChapterRow): boolean => r.number !== null && !r.extra && !o.strays?.has(r.key); const whole = t.rows.filter(plain).map((r) => Math.floor(r.number!)); const holes = !filtered && !t.resets && !only;
  const gap = (from: number, to: number): Item => ({ kind: 'gap', key: `gap:${from}`, from, to, elsewhere: !!o.lang && whole.some((x) => x >= from && x <= to) });
  // (In one language the list may begin late or stop early: that is said too.)
  const mine = rows.filter(plain).map((r) => Math.floor(r.number!)); const lo0 = Math.min(...mine), hi0 = Math.max(...mine), lo1 = Math.max(1, Math.min(...whole)), hi1 = Math.max(...whole);
  const early = holes && o.lang && mine.length && lo0 > lo1 ? gap(lo1, lo0 - 1) : null, late = holes && o.lang && mine.length && hi1 > hi0 ? gap(hi0 + 1, hi1) : null;
  if (v.up ? early : late) items.push((v.up ? early : late)!);
  for (const row of run) {
    if (last && holes && row.number !== null && last.number !== null && !o.strays?.has(row.key) && !o.strays?.has(last.key)) {
      const [hi, lo] = v.up ? [row.number, last.number] : [last.number, row.number]; const n = chapterGap(hi, lo);
      if (n > 0 && lo >= 0) items.push(gap(Math.floor(lo) + 1, Math.floor(lo) + n));
    }
    open(row.volume); if (headed) { const h = heads.get(row.volume ?? '')!; h.n++; if (o.marks.isRead(row)) h.read++; }
    items.push({ kind: 'row', key: row.key, row }); if (row.number !== null) last = row;
  }
  if (v.up ? late : early) items.push((v.up ? late : early)!);
  // (Whole volumes that hold nothing listed here.)
  const loose = files.filter((f) => !heads.has(f.volume ?? '-') && inLang(f, o.lang) && wanted(f)); if (loose.length) { const l: Item[] = (v.up ? loose : [...loose].reverse()).map((row) => ({ kind: 'row', key: row.key, row })); if (v.up) items.push(...l); else items.unshift(...l); }
  return { items, shown: rows.length, all: base.length };
}
/** Where to go for a chapter's number: its row, else the nearest one before it. */
export function findNumber(items: readonly Item[], n: number): number {
  let best = -1, far = Infinity; items.forEach((it, i) => { if (it.kind !== 'row' || it.row.number === null) return; const d = n - it.row.number, x = d < 0 ? 1e6 - d : d; if (x < far) { far = x; best = i; } }); return best;
}
/** The rows from one to another as they are listed, both included. */
export function between(items: readonly Item[], a: ChapterKey, b: ChapterKey): ChapterRow[] { const i = items.findIndex((x) => x.key === a), j = items.findIndex((x) => x.key === b); if (i < 0 || j < 0) return []; return items.slice(Math.min(i, j), Math.max(i, j) + 1).flatMap((x) => (x.kind === 'row' ? [x.row] : [])); }

/* ---------- where reading goes on ---------- */
export interface Onward { how: 'start' | 'continue' | 'again'; row: ChapterRow; page?: number; pages?: number; releaseId?: string }
/** What the main button opens: the chapter he is in, else the first one not read after the last he finished, else the
 *  work's first chapter — whatever languages that one has. `again`: everything there is was read. */
export function onward(t: ChapterTable, m: ReadMarks, at: { key: ChapterKey; page: number; pages: number; releaseId: string; done: boolean } | null): Onward | null {
  const rows = (t.rows.length ? t.rows : t.volumes).filter((r) => uploadsIn(r).some(there)); if (!rows.length) return null; const main = rows.filter((r) => !r.extra);
  const i = at ? rows.findIndex((r) => r.key === at.key || r.parts?.some((p) => p.key === at.key)) : -1;
  if (at && i >= 0 && !at.done) return { how: 'continue', row: rows[i], page: at.page, pages: at.pages, releaseId: at.releaseId };
  const list = main.length ? main : rows; const top = i >= 0 ? rows[i].order : Math.max(-Infinity, ...list.filter((r) => m.isRead(r)).map((r) => r.order));
  if (top === -Infinity) return { how: 'start', row: list[0] };
  const next = list.find((r) => r.order > top && !m.isRead(r)) ?? list.find((r) => !m.isRead(r)); return next ? { how: 'continue', row: next } : { how: 'again', row: list[0] };
}

/* ---------- a one-shot ---------- */
/** One chapter and nothing more to come: no list is shown. */
export const isSingle = (w: { format: string; chapters?: number; status?: string }, t: ChapterTable): boolean => { const n = t.rows.length + t.volumes.length; return n === 1 && (w.format === 'oneshot' || (w.status === 'finished' && w.chapters === 1)); };
