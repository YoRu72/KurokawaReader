// The uploads of one chapter: which of them are the same upload seen in two places. Different groups, languages and
// editions are always different releases: the reader chooses between them, the app never mixes them. Which one is read
// when nobody chooses is said in one place, releaseOrder.ts, and only handed on here.
import { langTag } from './lang';
import { groupKey } from './releaseMarks';
import type { Release } from './types';

export { groupKey, splitGroups } from './releaseMarks';
export { byLanguage, choicesOf, compareReleases, olderVersions, pick, type Choice, type ReleasePrefs } from './releaseOrder';

const DAY = 86400_000;
const rankAccess = (a: Release['access'] | undefined): number => ({ open: 0, locked: 1, external: 2, gone: 3 })[a ?? 'open'];
/** Known from the whole list: what this extension shows without a group's name is that group's («source|language|edition» → group). */
export type Mirrors = ReadonlyMap<string, string>;
const lineOf = (sourceId: string, r: Pick<Release, 'lang' | 'edition'>): string => `${sourceId}|${langTag(r.lang)}|${r.edition}`;
const carries = (nameless: Release, named: Release, m: Mirrors | undefined): boolean => !!m?.size && nameless.places.some((p) => m.get(lineOf(p.sourceId, nameless)) === groupKey(named.groups));
function sameUpload(a: Release, b: Release, mirrors?: Mirrors): boolean {
  if (a.id === b.id || (a.upstream && a.upstream === b.upstream)) return true;
  // (Two uploads at one source are two uploads: a second try, a longer cut.)
  if (a.places.some((p) => b.places.some((q) => q.sourceId === p.sourceId))) return false;
  if (langTag(a.lang) !== langTag(b.lang) || a.edition !== b.edition || a.covers !== b.covers || (a.version ?? 1) !== (b.version ?? 1)) return false;
  const pages = a.pages && b.pages ? Math.abs(a.pages - b.pages) <= 1 : null, dates = a.at && b.at ? Math.abs(a.at - b.at) <= 2 * DAY : null;
  const g = groupKey(a.groups), h = groupKey(b.groups); if (g !== h) return (!g || !h) && pages !== false && carries(g ? b : a, g ? a : b, mirrors);
  // (No group named: only pages and date together say so.)
  return g ? (pages ?? dates ?? false) : pages === true && dates === true;
}
function join(a: Release, b: Release): Release {
  // (Where it may have to be paid for: said of the upload while that is so everywhere, else of those places.)
  const paidAt = [a, b].flatMap((r) => (r.marks?.includes('paid') ? r.places.map((p) => p.sourceId) : r.paidAt ?? []));
  const places = [...a.places, ...b.places.filter((q) => !a.places.some((p) => p.sourceId === q.sourceId && p.url === q.url))]
    .sort((x, y) => rankAccess(x.access) - rankAccess(y.access) || Number(paidAt.includes(x.sourceId)) - Number(paidAt.includes(y.sourceId)));
  const head = places[0] === b.places[0] ? b : a, other = head === a ? b : a;
  // («Perhaps paid» is said of a place: joined with one that is open it is open. The other marks are the upload's.)
  const marks = [...new Set([...(head.marks ?? []), ...(other.marks ?? [])])].filter((m) => m !== 'paid' || (head.marks?.includes('paid') && (other.access !== 'open' || other.marks?.includes('paid'))));
  const { marks: _, uploader: __, paidAt: ___, ...rest } = head; void _; void __; void ___; const groups = a.groups.length >= b.groups.length ? a.groups : b.groups, uploader = groups.length ? undefined : a.uploader ?? b.uploader;
  return { ...rest, places, groups, ...(a.pages || b.pages ? { pages: head.pages ?? a.pages ?? b.pages } : {}), ...(a.at || b.at ? { at: Math.min(a.at ?? Infinity, b.at ?? Infinity) } : {}), ...(a.title || b.title ? { title: a.title ?? b.title } : {}), ...(a.upstream || b.upstream ? { upstream: a.upstream ?? b.upstream } : {}), ...(marks.length ? { marks } : {}), ...(paidAt.length && !marks.includes('paid') ? { paidAt } : {}), ...(uploader ? { uploader } : {}) };
}
/** The uploads of one chapter with the same one from several places made one, in the order they came. */
export function joinReleases(list: readonly Release[], mirrors?: Mirrors): Release[] {
  const out: Release[] = [];
  for (const r of list) { const i = out.findIndex((x) => sameUpload(x, r, mirrors)); if (i < 0) out.push(r); else out[i] = join(out[i], r); }
  return out;
}
/** Extensions that never say who made it, and whose page counts were one group's in at least three chapters (not all of
 *  them equally long), and no chapter's another: they carry that group's uploads. `chapters`: the uploads of each. (One equal
 *  count says nothing: every translation of the same pages has about as many.) */
export function* mirrorsIn(chapters: Iterable<readonly Release[]>): Generator<void, Mirrors> {
  const seen = new Map<string, Map<string, { yes: Set<number>; hits: number; no: boolean }>>(); let i = 0;
  for (const rs of chapters) {
    if (!(++i & 63)) yield; const lone = rs.filter((r) => r.pages && !r.groups.length); if (!lone.length) continue; const named = rs.filter((r) => r.pages && r.groups.length);
    for (const n of lone) for (const m of named) {
      if (langTag(n.lang) !== langTag(m.lang) || n.edition !== m.edition || n.covers !== m.covers || n.places[0].sourceId === m.places[0].sourceId) continue;
      const line = lineOf(n.places[0].sourceId, n), g = groupKey(m.groups); let of = seen.get(line); if (!of) seen.set(line, of = new Map()); let v = of.get(g); if (!v) of.set(g, v = { yes: new Set(), hits: 0, no: false });
      if (n.pages === m.pages) { v.hits++; v.yes.add(n.pages!); } else v.no = true;
    }
  }
  const out = new Map<string, string>(); for (const [line, of] of seen) { const sure = [...of].filter(([, v]) => v.hits >= 3 && v.yes.size > 1 && !v.no); if (sure.length === 1) out.set(line, sure[0][0]); } return out;
}
