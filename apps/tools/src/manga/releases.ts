// The uploads of one chapter: which of them are the same upload seen in two places, which one to read when nobody
// chooses, and what comes after it. Different groups, languages and editions are always different releases: the reader
// chooses between them, the app never mixes them.
import { langMatch, langTag, UNKNOWN } from './lang';
import { chapterGap } from './chapterNumber';
import { normTitle } from './titles';
import type { ChapterRow, EditionId, Lang, Release } from './types';

/* ---------- groups ---------- */
const NO_GROUP = new Set(['no group', 'no group scan', 'no group scans', 'unknown', 'none', 'n/a', 'anonymous', 'null'].map(normTitle));
/** The groups a source's text names («A & B», «A, B»). */
export function splitGroups(s: string | undefined | null): string[] {
  const out: string[] = []; const seen = new Set<string>();
  for (const p of (s ?? '').split(/\s*[,;|\n]\s*|\s+[&+/]\s+/)) { const name = p.trim(), k = normTitle(name); if (!k || NO_GROUP.has(k) || seen.has(k)) continue; seen.add(k); out.push(name); }
  return out;
}
const groupNames = new Map<string, string>();
function oneGroup(g: string): string {
  let k = groupNames.get(g); if (k === undefined) { const n = normTitle(g); k = n.replace(/(?:scanlations?|scans?|translations?|team|fansub|تيم|فريق)$/u, '') || n; if (groupNames.size > 4000) groupNames.clear(); groupNames.set(g, k); }
  return k;
}
/** A set of groups as compared: in no order, «X» and «X Scans» one name. Empty when no group is named. */
export const groupKey = (groups: readonly string[]): string => [...new Set(groups.map(oneGroup))].sort().join('+');
const sharesGroup = (a: readonly string[], b: readonly string[]): boolean => { const x = new Set(a.map(oneGroup)); return b.some((g) => x.has(oneGroup(g))); };

/* ---------- the same upload in two places ---------- */
const DAY = 86400_000;
const rankAccess = (a: Release['access'] | undefined): number => ({ open: 0, locked: 1, external: 2, gone: 3 })[a ?? 'open'];
function sameUpload(a: Release, b: Release): boolean {
  if (a.id === b.id || (a.upstream && a.upstream === b.upstream)) return true;
  // (Two uploads at one source are two uploads: a second try, a longer cut.)
  if (a.places.some((p) => b.places.some((q) => q.sourceId === p.sourceId))) return false;
  if (langTag(a.lang) !== langTag(b.lang) || a.edition !== b.edition || a.covers !== b.covers || (a.version ?? 1) !== (b.version ?? 1)) return false;
  const pages = a.pages && b.pages ? Math.abs(a.pages - b.pages) <= 1 : null, dates = a.at && b.at ? Math.abs(a.at - b.at) <= 2 * DAY : null;
  const g = groupKey(a.groups); if (g !== groupKey(b.groups)) return false;
  // (No group named: only pages and date together say so.)
  return g ? (pages ?? dates ?? false) : pages === true && dates === true;
}
function join(a: Release, b: Release): Release {
  const places = [...a.places, ...b.places.filter((q) => !a.places.some((p) => p.sourceId === q.sourceId && p.url === q.url))]
    .sort((x, y) => rankAccess(x.access) - rankAccess(y.access));
  const head = rankAccess(b.access) < rankAccess(a.access) ? b : a;
  return { ...head, places, groups: a.groups.length >= b.groups.length ? a.groups : b.groups, ...(a.pages || b.pages ? { pages: head.pages ?? a.pages ?? b.pages } : {}), ...(a.at || b.at ? { at: Math.min(a.at ?? Infinity, b.at ?? Infinity) } : {}), ...(a.title || b.title ? { title: a.title ?? b.title } : {}), ...(a.upstream || b.upstream ? { upstream: a.upstream ?? b.upstream } : {}) };
}
/** The uploads of one chapter with the same one from several places made one, in the order they came. */
export function joinReleases(list: readonly Release[]): Release[] {
  const out: Release[] = [];
  for (const r of list) { const i = out.findIndex((x) => sameUpload(x, r)); if (i < 0) out.push(r); else out[i] = join(out[i], r); }
  return out;
}

/* ---------- choosing ---------- */
export interface ReleasePrefs {
  /** The language to read in; without one, the languages of `languages` in order. */
  lang?: Lang; languages?: readonly Lang[];
  /** Groups chosen before for this work. */
  groups?: readonly string[];
  /** The user's order of sources, first the best. */
  sources?: readonly string[];
  edition?: EditionId;
}
/** What the reader picks: a whole chapter, or the parts one group cut it into, read one after another. */
export interface Choice { lang: Lang; groups: string[]; edition: EditionId; releases: Release[]; covers: Release['covers']; /** Nothing of the chapter is missing. */ complete: boolean; access: Release['access']; pages?: number }

const whose = (r: Release): string => groupKey(r.groups) || `@${r.places[0]?.sourceId ?? ''}`;
const sourceRank = (r: Release, order: readonly string[] | undefined): number => { if (!order?.length) return 0; const i = r.places.map((p) => order.indexOf(p.sourceId)).filter((x) => x >= 0); return i.length ? Math.min(...i) : order.length; };
/** Superseded by a newer version of the same group: kept, shown under «older». */
export function olderVersions(list: readonly Release[]): Set<string> {
  const best = new Map<string, number>(); const k = (r: Release): string => [langTag(r.lang), whose(r), r.edition, r.covers].join('|');
  for (const r of list) best.set(k(r), Math.max(best.get(k(r)) ?? 1, r.version ?? 1));
  return new Set(list.filter((r) => (r.version ?? 1) < (best.get(k(r)) ?? 1)).map((r) => r.id));
}
/** Which of two to read first: what opens here, a group chosen before, the user's sources, the newest version, more
 *  pages, the newest date. */
export function compareReleases(a: Release, b: Release, p: ReleasePrefs = {}): number {
  const want = p.edition ?? 'main', mine = (r: Release): number => (p.groups?.length && sharesGroup(r.groups, p.groups) ? 0 : 1);
  return Number(a.edition !== want) - Number(b.edition !== want) || rankAccess(a.access) - rankAccess(b.access) || mine(a) - mine(b) || sourceRank(a, p.sources) - sourceRank(b, p.sources)
    || (b.version ?? 1) - (a.version ?? 1) || (b.pages ?? 0) - (a.pages ?? 0) || (b.at ?? 0) - (a.at ?? 0);
}
/** Every way to read a chapter, the best first; the versions replaced are left out unless asked for. */
export function choicesOf(row: ChapterRow, p: ReleasePrefs = {}, withOlder = false): Choice[] {
  const drop = withOlder ? new Set<string>() : olderVersions([...row.releases, ...(row.parts ?? []).flatMap((x) => x.releases)]);
  const out: Choice[] = row.releases.filter((r) => !drop.has(r.id)).map((r) => ({ lang: r.lang, groups: r.groups, edition: r.edition, releases: [r], covers: 'whole', complete: true, access: r.access, ...(r.pages ? { pages: r.pages } : {}) }));
  const runs = new Map<string, Map<number, Release>>();
  for (const part of row.parts ?? []) for (const r of part.releases) {
    if (drop.has(r.id)) continue;
    const k = [langTag(r.lang), whose(r), r.edition].join('|'); const run = runs.get(k) ?? new Map<number, Release>(); runs.set(k, run);
    const cur = run.get(part.part ?? 0); if (!cur || compareReleases(r, cur, p) < 0) run.set(part.part ?? 0, r);
  }
  const all = (row.parts ?? []).length;
  for (const run of runs.values()) {
    const rs = [...run.entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]); const worst = rs.reduce((w, r) => (rankAccess(r.access) > rankAccess(w) ? r.access : w), 'open' as Release['access']);
    const pages = rs.every((r) => r.pages) ? rs.reduce((n, r) => n + (r.pages ?? 0), 0) : undefined;
    out.push({ lang: rs[0].lang, groups: rs[0].groups, edition: rs[0].edition, releases: rs, covers: 'part', complete: rs.length === all && all > 1, access: worst, ...(pages ? { pages } : {}) });
  }
  // (Half a chapter comes after a whole one, whoever made it.)
  const want = p.edition ?? 'main';
  return out.sort((a, b) => Number(a.edition !== want) - Number(b.edition !== want) || rankAccess(a.access) - rankAccess(b.access) || Number(!a.complete) - Number(!b.complete)
    || compareReleases({ ...a.releases[0], access: a.access, pages: a.pages }, { ...b.releases[0], access: b.access, pages: b.pages }, p));
}
/** The languages a chapter can be read in with how many ways each: the reader's own first, then the fullest. */
export function byLanguage(row: ChapterRow, languages: readonly Lang[] = []): { lang: Lang; count: number }[] {
  const n = new Map<Lang, number>(); for (const c of choicesOf(row)) { const l = langTag(c.lang); n.set(l, (n.get(l) ?? 0) + 1); }
  const at = (l: Lang): number => { const i = languages.findIndex((x) => langMatch(l, x) > 0); return i < 0 ? 999 : i; };
  return [...n.entries()].map(([lang, count]) => ({ lang, count })).sort((a, b) => at(a.lang) - at(b.lang) || Number(a.lang === UNKNOWN) - Number(b.lang === UNKNOWN) || b.count - a.count || (a.lang < b.lang ? -1 : 1));
}
/** The one to read without asking: the best in the language wanted, else in the first of the reader's languages the
 *  chapter has; null when it has none of them. Only what opens here. */
export function pick(row: ChapterRow, p: ReleasePrefs): Choice | null {
  const all = choicesOf(row, p).filter((c) => c.access === 'open');
  for (const want of p.lang ? [p.lang] : p.languages ?? []) for (const near of [2, 1]) { const hit = all.find((c) => langMatch(c.lang, want) === near); if (hit) return hit; }
  return null;
}

export interface NextChapter { row: ChapterRow; /** Null: there is a next chapter, but not in this language; the reader is asked. */ choice: Choice | null; sameGroup: boolean; /** Whole chapters missing in between. */ gap: number }
/** What follows a chapter (dir -1: what comes before it) for someone reading `now`: the same group in the same language,
 *  else the best in that language. `rows` in reading order. */
export function stepFrom(rows: readonly ChapterRow[], key: string, now: Pick<Choice, 'lang' | 'groups' | 'edition'>, p: ReleasePrefs = {}, dir: 1 | -1 = 1): NextChapter | null {
  const i = rows.findIndex((r) => r.key === key || r.parts?.some((x) => x.key === key)); if (i < 0) return null;
  for (let k = i + dir; k >= 0 && k < rows.length; k += dir) {
    const row = rows[k]; const some = choicesOf(row).some((c) => c.access !== 'gone'); if (!some) continue;
    const prefs: ReleasePrefs = { ...p, lang: now.lang, edition: now.edition, groups: now.groups.length ? now.groups : p.groups };
    const choice = pick(row, prefs); const same = !!choice && (groupKey(choice.groups) === groupKey(now.groups) || sharesGroup(choice.groups, now.groups));
    const [hi, lo] = dir > 0 ? [row, rows[i]] : [rows[i], row];
    const sameVolume = !/^v/.test(hi.key) || hi.volume === lo.volume;
    return { row, choice, sameGroup: same, gap: sameVolume ? Math.max(0, chapterGap(hi.number, lo.number)) : 0 };
  }
  return null;
}
