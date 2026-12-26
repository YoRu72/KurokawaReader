import { chapterGap } from './chapterNumber';
import type { ChapterTable } from './chapters';
import { langTag, UNKNOWN } from './lang';
import { sharesGroup } from './releaseMarks';
import { choicesOf, isWhole, ledTo, orderPlaces, orderWays, provenWays, sameLang, type Choice, type Reading, type Taste } from './releaseOrder';
import type { ChapterKey, ChapterRow, EditionId, Lang, Release } from './types';

export interface Now {
  key: ChapterKey;
  lang: Lang;
  groups: readonly string[];
  edition: EditionId;
  sourceId?: string;
}
export interface Around extends Taste {
  skip?: (row: ChapterRow) => boolean;
  fallback?: Lang;
}

export const readsAs = (l: Lang, lang: Lang): boolean => sameLang(l, lang) > 0 || langTag(l) === UNKNOWN;
const readIn = (now: Pick<Now, 'lang' | 'groups' | 'sourceId'>): Reading => ({ lang: now.lang, groups: now.groups, ...(now.sourceId ? { source: now.sourceId } : {}) });
export function waysToRead(row: ChapterRow, rows: readonly ChapterRow[], now: Pick<Now, 'lang' | 'groups' | 'edition' | 'sourceId'>, a: Around = {}): Choice[] {
  return orderWays(row, { ...a, lang: now.lang, edition: now.edition, before: readIn(now), rows }, false, (c) => c.access === 'open' && readsAs(c.lang, now.lang));
}
const waysOn = (row: ChapterRow, rows: readonly ChapterRow[], now: Pick<Now, 'lang' | 'groups' | 'edition' | 'sourceId'>, a: Around): Choice[] => provenWays(waysToRead(row, rows, now, a), ledTo(a, now.sourceId));
export const placesInOrder = (r: Release, now: Pick<Now, 'sourceId'>, a: Around = {}): Release['places'] => orderPlaces(r, { ...a, before: { groups: [], ...(now.sourceId ? { source: now.sourceId } : {}) } });

export interface Change { source?: { from: string; to: string; lacks: boolean }; groups?: boolean; edition?: EditionId; lang?: Lang; without?: { source: string; rows: ChapterRow[] } }
export interface InLang { lang: Lang; count: number; best: Choice }
export type Hole = [number, number] | null;
export type Onward =
  | { kind: 'chapter'; row: ChapterRow; ways: Choice[]; hole: Hole; passed: ChapterRow[]; change: Change }
  | { kind: 'language'; row: ChapterRow; langs: InLang[]; hole: Hole; later?: { row: ChapterRow; ways: Choice[] }; outside: Choice[] }
  | { kind: 'unsure'; row: ChapterRow; ways: Choice[]; from: string; at: string; hole: Hole; later?: { row: ChapterRow; ways: Choice[] } }
  | { kind: 'end' };

const hole = (hi: ChapterRow, lo: ChapterRow): Hole => {
  const from = lo.number ?? lo.spans?.[1], to = hi.number ?? hi.spans?.[0]; if (/^(?:x:)?v[^/]+\//.test(hi.key) && hi.volume !== lo.volume) return null;
  return from !== undefined && to !== undefined && chapterGap(to, from) > 0 ? [Math.floor(from) + 1, Math.floor(to) - 1] : null;
};
export function changeOf(row: ChapterRow, c: Choice, now: Now): Change {
  const at = c.releases[0]?.places ?? [], to = at.find((p) => p.sourceId === now.sourceId)?.sourceId ?? at[0]?.sourceId;
  const has = [...row.releases, ...(row.parts ?? []).flatMap((p) => p.releases)].some((r) => sameLang(r.lang, now.lang) && r.places.some((p) => p.sourceId === now.sourceId && (p.access ?? 'open') === 'open'));
  return { ...(now.sourceId && to && to !== now.sourceId ? { source: { from: now.sourceId, to, lacks: !has } } : {}), ...(now.groups.length && !sharesGroup(c.groups, now.groups) ? { groups: true } : {}), ...(c.edition !== now.edition ? { edition: c.edition } : {}), ...(sameLang(c.lang, now.lang) || langTag(c.lang) === UNKNOWN ? {} : { lang: c.lang }) };
}
export function langsOf(row: ChapterRow, rows: readonly ChapterRow[], now: Now, a: Around = {}): InLang[] {
  const by = new Map<Lang, number>(); for (const c of provenWays(choicesOf(row), ledTo(a, now.sourceId))) if (c.access === 'open') by.set(langTag(c.lang), (by.get(langTag(c.lang)) ?? 0) + 1);
  const mine = (l: Lang): number => { const i = (a.languages ?? []).findIndex((x) => sameLang(l, x)); return i < 0 ? 99 : i; };
  return [...by].map(([lang, count]) => ({ lang, count, best: waysOn(row, rows, { ...now, lang }, a)[0] })).filter((x) => !!x.best).sort((x, y) => mine(x.lang) - mine(y.lang) || y.count - x.count || (x.lang < y.lang ? -1 : 1));
}

type Rows = Pick<ChapterTable, 'rows' | 'volumes'>;
export function onward(t: Rows, now: Now, a: Around = {}, dir: 1 | -1 = 1): Onward {
  const v = t.volumes.findIndex((r) => r.key === now.key); if (v >= 0) return fromVolume(t, v, now, a, dir);
  const { rows } = t, i = rows.findIndex((r) => r.key === now.key || r.parts?.some((p) => p.key === now.key)); if (i < 0) return { kind: 'end' };
  return walk(t, i + dir, rows[i], now, a, dir);
}
const sameCount = (a: ChapterRow, b: ChapterRow): boolean => !/^(?:x:)?v[^/]+\//.test(a.key) || a.volume === b.volume;
const holds = (pack: ChapterRow, r: ChapterRow): boolean => !!pack.spans && r.number !== null && sameCount(pack, r) && r.number >= pack.spans[0] && Math.floor(r.number) <= pack.spans[1];
function walk(t: Rows, from: number, last: ChapterRow, now: Now, a: Around, dir: 1 | -1): Onward {
  const { rows } = t, passed: ChapterRow[] = []; const gap = (r: ChapterRow): Hole => (dir > 0 ? hole(r, last) : hole(last, r)); const packs = rows.filter((r) => r.spans);
  const open = (r: ChapterRow, ways: Choice[]): Onward => ({ kind: 'chapter', row: r, ways, hole: gap(r), passed, change: changeOf(r, ways[0], now) });
  const ways = (r: ChapterRow, lang?: Lang): Choice[] => waysOn(r, rows, lang ? { ...now, lang } : now, a);
  const meets = (r: ChapterRow, lang?: Lang): boolean => {
    if (!r.apart !== !last.apart || a.skip?.(r)) return false; if (holds(last, r)) return false; if (last.spans && r.number === null && sameCount(last, r) && dir > 0 && r.order <= last.order + last.spans[1] - last.spans[0]) return false; if (!r.spans) return true;
    return !holds(r, last) && !rows.some((x) => x !== r && !x.spans && holds(r, x) && x.number === (dir > 0 ? r.spans![0] : r.spans![1]) && ways(x, lang).length > 0);
  };
  for (let k = from; k >= 0 && k < rows.length; k += dir) {
    const r = rows[k]; if (!meets(r)) continue;
    const mine = ways(r); if (mine.length) return open(r, mine);
    const all = provenWays(choicesOf(r).filter((c) => c.access !== 'gone'), ledTo(a, now.sourceId)), doubtful = isWhole(r) ? waysToRead(r, rows, now, a) : []; if (!all.length && !doubtful.length) continue;
    if (isWhole(r)) { const pack = packs.find((x) => !x.apart === !r.apart && holds(x, r) && !holds(x, last) && x !== last && ways(x).length > 0); if (pack) return open(pack, ways(pack)); }
    const other = a.fallback && !sameLang(a.fallback, now.lang) ? ways(r, a.fallback) : [];
    if (other.length) return open(r, other);
    const after = (): { later?: { row: ChapterRow; ways: Choice[] } } => { for (let j = k + dir; j >= 0 && j < rows.length; j += dir) { if (!meets(rows[j])) continue; const w = ways(rows[j]); if (w.length) return { later: { row: rows[j], ways: w } }; } return {}; };
    if (doubtful.length) { const p = placesInOrder(doubtful[0].releases[0], now, a)[0], from = p.sourceId; return { kind: 'unsure', row: r, ways: provenWays(doubtful, (x) => x.sourceId === from), from, at: p.doubt!, hole: gap(r), ...after() }; }
    if (r.spans && rows.some((x) => holds(r, x))) continue;
    if (!isWhole(r)) { passed.push(r); continue; }
    const vol = t.volumes.find((x) => x.spans && r.number! >= x.spans[0] && r.number! <= x.spans[1] && waysOn(x, t.volumes, now, a).length); if (vol) return open(vol, waysOn(vol, t.volumes, now, a));
    return { kind: 'language', row: r, langs: langsOf(r, rows, now, a), hole: gap(r), outside: all.filter((c) => c.access !== 'open'), ...after() };
  }
  return { kind: 'end' };
}
function fromVolume(t: Rows, i: number, now: Now, a: Around, dir: 1 | -1): Onward {
  const v = t.volumes[i], n = Number(v.volume); const next = t.volumes[i + dir];
  if (next && Math.abs(Number(next.volume) - n) <= 1) { const w = waysOn(next, t.volumes, now, a); if (w.length) return { kind: 'chapter', row: next, ways: w, hole: null, passed: [], change: changeOf(next, w[0], now) }; }
  const after = (r: ChapterRow): boolean => { const at = r.number ?? r.spans?.[dir > 0 ? 0 : 1]; return !r.apart && (v.spans && at !== undefined ? (dir > 0 ? at >= Math.floor(v.spans[1]) + 1 : at < v.spans[0]) : dir > 0 ? Number(r.volume) > n : Number(r.volume) < n); };
  const at = dir > 0 ? t.rows.findIndex(after) : t.rows.reduce((k, r, j) => (after(r) ? j : k), -1); if (at < 0) return { kind: 'end' };
  return walk(t, at, { ...v, key: t.rows[at].key, volume: t.rows[at].volume, number: v.spans ? v.spans[dir > 0 ? 1 : 0] : null }, now, a, dir);
}

export const AHEAD = 0.7;
export const lookAhead = (page: number, pages: number): boolean => pages > 0 && ((page + 1) / pages >= AHEAD || pages - page <= 3);
export const FIRST_AT = 0.9;
export const firstAhead = (page: number, pages: number): boolean => pages > 0 && ((page + 1) / pages >= FIRST_AT || pages - page <= 2);

export function expectedAt(rows: readonly ChapterRow[], lang: Lang, today = Date.now()): number | undefined {
  const DAY = 86_400_000; const at = rows.filter(isWhole).map((r) => Math.min(...r.releases.filter((x) => sameLang(x.lang, lang) && x.at).map((x) => x.at!))).filter(Number.isFinite).slice(-9);
  const by = at.slice(1).map((x, i) => x - at[i]).filter((x) => x > DAY / 2).sort((x, y) => x - y); if (by.length < 3) return undefined;
  const step = by[by.length >> 1], last = Math.max(...at); if (step > 120 * DAY || today - last > Math.max(4 * step, 60 * DAY)) return undefined;
  let next = last + step; while (next < today) next += step; return next;
}
