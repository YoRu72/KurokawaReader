// «Always ask for the source» and «Always ask for the language»: what a chapter is asked about before its first page, the
// rows of that question, and how reading on keeps to the answer. The next chapter comes from the extension he chose; one
// that extension does not have is never taken from another by itself, it is asked about (views/manga/readerAsk.ts draws the
// question, readerBetween.ts puts it on the page between). Pure: no storage, no net.
import { langMatch, langTag } from './lang';
import { changeOf, onward, readsAs, waysToRead, type Around, type Change, type Hole, type Now, type Onward } from './nextUp';
import { groupKey } from './releaseMarks';
import { isWhole, sameLang, type Choice } from './releaseOrder';
import type { MangaPrefs } from './prefs';
import type { ChapterRow, Lang } from './types';
import { uploadsIn, type Spot, type Upload } from './workRows';
import type { ChapterTable } from './chapters';

export interface Asks { source: boolean; lang: boolean }
export const asksOf = (p: Pick<MangaPrefs, 'askSource' | 'askLang'>): Asks => ({ source: p.askSource, lang: p.askLang });
/** The uploads of a chapter in one language, the best first. */
export interface InTongue { lang: Lang; ways: readonly Upload[] }

/* ---------- one extension's own ---------- */
/** The same choice at one extension and nowhere else; null when that extension does not have all of it open. */
export function onlyAt(c: Choice, sourceId: string): Choice | null {
  const releases = c.releases.map((r) => { const places = r.places.filter((p) => p.sourceId === sourceId && (p.access ?? 'open') === 'open'); return places.length ? { ...r, id: `${sourceId}|${places[0].url}`, places } : null; });
  return releases.every((r) => !!r) ? { ...c, releases: releases as Choice['releases'] } : null;
}
/** Of these ways to read a chapter those of one extension. Half of it is no way while it is whole elsewhere. */
export function waysAt(ways: readonly Choice[], sourceId: string): Choice[] {
  const mine = ways.flatMap((c) => onlyAt(c, sourceId) ?? []); return ways.some((c) => c.complete) ? mine.filter((c) => c.complete) : mine;
}
const sourceIds = (ways: readonly Upload[]): Set<string> => new Set(ways.filter((u) => u.access === 'open').flatMap((u) => u.spots.map((s) => s.sourceId)));

/* ---------- whether there is anything to ask ---------- */
/** `yes`: there is something to choose between; `no`: everybody has answered and there is nothing; `wait`: not known yet.
 *  `lang`: the language he would read it in when only the source is asked for. */
export function toAsk(asks: Asks, all: readonly InTongue[], lang: Lang | undefined, done: boolean): 'yes' | 'no' | 'wait' {
  const open = all.filter((x) => sourceIds(x.ways).size), here = asks.lang ? open : open.filter((x) => lang && readsAs(x.lang, lang));
  if (asks.lang && open.length > 1) return 'yes'; if (asks.source && new Set(here.flatMap((x) => [...sourceIds(x.ways)])).size > 1) return 'yes'; return done ? 'no' : 'wait';
}

/* ---------- the rows ---------- */
/** An upload at one extension: what a tap opens. */
export interface AskRow { id: string; upload: Upload; spot: Spot; /** On this device. */ kept: boolean; /** Read here the last time. */ before: boolean }
export const idOf = (s: Spot): string => `${s.sourceId}|${s.choice.releases.map((r) => r.places.find((p) => p.sourceId === s.sourceId)?.url ?? r.id).join('|')}`;
/** Every upload at every extension that has it, each a row: what is on the device first, then the best. */
export function rowsOf(ways: readonly Upload[], o: { kept?: (s: Spot) => boolean; last?: { lang: Lang; groups: readonly string[]; source: string } } = {}): AskRow[] {
  const rows = ways.flatMap((upload) => upload.spots.map((spot): AskRow => ({ id: idOf(spot), upload, spot, kept: !!o.kept?.(spot), before: false }))), l = o.last;
  const at = l ? rows.filter((r) => r.spot.sourceId === l.source && sameLang(r.upload.lang, l.lang) === 2) : [], mine = at.find((r) => groupKey(r.upload.groups) === groupKey(l!.groups)) ?? (at.length === 1 ? at[0] : undefined); if (mine) mine.before = true;
  return [...rows.filter((r) => r.kept), ...rows.filter((r) => !r.kept)];
}
/** What stands already stays where it is, and what came since goes under it: nothing moves under a finger. */
export function standing<T extends { id: string }>(rows: readonly T[], was: readonly string[]): T[] {
  const by = new Map(rows.map((r) => [r.id, r])), old = was.flatMap((id) => by.get(id) ?? []), had = new Set(was); return [...old, ...rows.filter((r) => !had.has(r.id))];
}
/** Of the languages it is in the one he reads: `mine` in their order (`at`: which of them), else the first there is (-1). */
export function tongueOf(langs: readonly Lang[], mine: readonly (Lang | undefined)[]): { lang?: Lang; at: number } {
  const want = [...new Set(mine.filter((m): m is Lang => !!m).map(langTag))];
  for (const [at, m] of want.entries()) { const l = langs.find((x) => langTag(x) === m) ?? langs.find((x) => langMatch(x, m) > 0); if (l) return { lang: l, at }; } return { ...(langs[0] ? { lang: langs[0] } : {}), at: -1 };
}

/** Only the source is asked for: what stands in the list when it shows this language. `his`: the language he reads first (and
 *  what nobody named, while that is the one shown); `rest`: another one, shown because his was not there yet, with those of
 *  his that came later still. By the rule `toAsk` counts by, so that all it counted can be picked. */
export function sharesOf(all: readonly InTongue[], lang: Lang | undefined, mine: readonly (Lang | undefined)[]): { his: InTongue[]; rest: InTongue[] } {
  const want = mine.filter((m): m is Lang => !!m), first = want[0]; if (!lang) return { his: [], rest: [] }; if (!first || sameLang(lang, first)) return { his: all.filter((x) => readsAs(x.lang, lang)), rest: [] };
  const at = want.findIndex((m) => sameLang(lang, m) > 0), nearer = want.slice(1, at < 0 ? undefined : at), his = all.filter((x) => sameLang(x.lang, first) > 0); return { his, rest: all.filter((x) => !his.includes(x) && (readsAs(x.lang, lang) || nearer.some((m) => sameLang(x.lang, m) > 0))) };
}

/* ---------- reading on ---------- */
/** The next chapter is there, but not at the extension he reads from: he is asked. `later`: where that one goes on. */
export interface Lacking { kind: 'source'; row: ChapterRow; ways: Choice[]; from: string; hole: Hole; passed: ChapterRow[]; later?: { row: ChapterRow; ways: Choice[] } }
type Rows = Pick<ChapterTable, 'rows' | 'volumes'>;
/** What comes after (before) the chapter read, from one extension only. An extra or a half number that only others have is
 *  passed over and named (`change.without`), as one that is not in his language is. */
export function onwardAt(t: Rows, now: Now, sourceId: string, a: Around = {}, dir: 1 | -1 = 1): Onward | Lacking {
  const without: ChapterRow[] = []; let first: Lacking | null = null, key = now.key;
  for (;;) {
    const o = onward(t, { ...now, key }, a, dir); if (o.kind !== 'chapter') return first ?? o; const ways = waysAt(o.ways, sourceId);
    if (ways.length) { const change: Change = { ...changeOf(o.row, ways[0], { ...now, sourceId }), ...(without.length ? { without: { source: sourceId, rows: without } } : {}) }; return { ...o, ways, change }; }
    const lacks = (): Lacking => ({ kind: 'source', row: o.row, ways: o.ways, from: sourceId, hole: o.hole, passed: o.passed, ...laterAt(t, o.row, now, sourceId, a, dir) });
    if (isWhole(o.row) || o.row.spans || o.row.key.startsWith('vol:') || without.includes(o.row)) return lacks(); first ??= lacks(); without.push(o.row); key = o.row.key;
  }
}
/** The next chapter after this one that the extension does have. (Its lists are looked at first: that costs nothing.) */
function laterAt(t: Rows, row: ChapterRow, now: Now, sourceId: string, a: Around, dir: 1 | -1): { later?: Lacking['later'] } {
  const i = t.rows.findIndex((r) => r.key === row.key); if (i < 0) return {};
  for (let k = i + dir; k >= 0 && k < t.rows.length; k += dir) {
    const r = t.rows[k]; if (!r.apart !== !row.apart || a.skip?.(r) || !uploadsIn(r).some((x) => readsAs(x.lang, now.lang) && x.places.some((p) => p.sourceId === sourceId))) continue;
    const ways = waysAt(waysToRead(r, t.rows, { ...now, sourceId }, a), sourceId); if (ways.length) return { later: { row: r, ways } };
  }
  return {};
}
