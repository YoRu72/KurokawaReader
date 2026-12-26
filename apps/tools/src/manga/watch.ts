import { press } from './bell';
import type { EngineSource } from './engine';
import type { WorkInfo } from './known';
import { langMatch, langTag, UNKNOWN } from './lang';
import { inParts } from './partPlace';
import { oneGiven, placeKey, speaksFor, type Ground } from './samePlace';
import type { ChapterRow, Lang, LibraryEntry, SourceRef, Work } from './types';
import type { Wish } from './updates';
import { setsOf } from './workStore';

export const DAY = 864e5, HOUR = 36e5;
export const HOW = {
  order: 5, gone: 2, first: 10, kept: 60,
  pages: { phone: 3, computer: 6 }, list: 3, bad: 3, badRest: 7,
  looks: 3, shown: 2, doubt: 30,
  again: { runs: 14, rests: 60 }, just: 3,
  slower: 24, late: 2,
  hot: 14,
  slice: { phone: 200, computer: 400 }, site: 60,
  silent: 60,
  ahead: 10,
  joined: 5,
} as const;

export interface Candidate { key: string; work: Work; entry?: LibraryEntry; info: WorkInfo; wishes: Wish[] }
export interface Asking {
  sources: ReadonlyMap<string, EngineSource>; off?: readonly string[]; order?: readonly string[];
  rests?: Readonly<Record<string, number>>; now: number; most?: number;
  pace?: (s: EngineSource) => number; site?: (id: string) => string;
}
export const PER_WORK = 3; export const PARTS_MOST = 24;
export const entriesOf = (w: Pick<Work, 'sourceRefs'>, ref: SourceRef): SourceRef[] => {
  if (!ref.part) return [ref]; const seen = new Set<string>(); return w.sourceRefs.filter((r) => r.sourceId === ref.sourceId && !seen.has(r.url) && !!seen.add(r.url)).sort((a, b) => (b.part ?? 1e6) - (a.part ?? 1e6)).slice(0, PARTS_MOST);
};

export function isOver(w: Pick<Work, 'status' | 'chapters' | 'format'>, i: Pick<WorkInfo, 'top' | 'total' | 'newestAt'>, now: number): boolean {
  if (w.status !== 'finished' && w.status !== 'cancelled') return false; if (w.chapters && w.status === 'finished') return (i.top ?? 0) >= w.chapters; return !!i.total && now - (i.newestAt ?? 0) > 120 * DAY;
}
export type Group = 'hot' | 'runs' | 'rests' | 'over';
export function groupOf(c: Candidate, now: number): Group {
  if (c.wishes.length) return 'hot'; if ((c.work.format === 'oneshot' && c.info.total) || isOver(c.work, c.info, now)) return 'over';
  if (c.info.paused || c.work.status === 'finished' || c.work.status === 'cancelled' || c.work.status === 'hiatus') return 'rests';
  return !c.info.unread && c.entry?.last && now - c.entry.last.at < HOW.hot * DAY ? 'hot' : 'runs';
}

export function groundOf(c: Pick<Candidate, 'work' | 'entry'> & { info: WorkInfo & { odd?: string[] } }, able: (id: string) => boolean = () => true): Ground {
  const odd = c.info.odd ?? [], from = c.info.from ?? {}; let by: string | undefined, read = false; return { odd, by: () => {
    if (read) return by; read = true; const all = c.work.sourceRefs.filter((r) => !odd.includes(placeKey(r))), up = all.filter((r) => able(r.sourceId) && (from[r.sourceId]?.fails ?? 0) < 3), of = up.length ? up : all, s = setsOf(c.work);
    const his = [s.hand, s.home?.source, c.entry?.last?.releaseId.split('|', 1)[0]].flatMap((id) => of.find((r) => r.sourceId === id) ?? [])[0], top = (r: SourceRef): number => from[r.sourceId]?.top ?? -1; const r = his ?? of.reduce<SourceRef | undefined>((a, b) => (a && top(a) >= top(b) ? a : b), undefined); return (by = r && placeKey(r)); } };
}
export function placesOf(c: Pick<Candidate, 'work' | 'entry' | 'info'>, langs: readonly Lang[], o: Asking): { ref: SourceRef; score: number }[] {
  const from = c.info.from ?? {}; const best = Math.max(0, ...Object.values(from).map((f) => f.top ?? 0)), first = Math.min(...Object.values(from).map((f) => f.lag ?? Infinity)); const last = c.entry?.last?.releaseId.split('|', 1)[0]; const rank = new Map((o.order ?? []).map((id, i) => [id, i]));
  const seen = new Set<string>(), g = oneGiven(c.work) ? {} : groundOf(c, (id) => !!o.sources.get(id)?.supported && !o.off?.includes(id)); const list = c.work.sourceRefs.filter((r) => { const k = `${r.sourceId}|${r.url}`; const s = o.sources.get(r.sourceId); if (seen.has(k) || !s?.supported || o.off?.includes(r.sourceId) || (o.rests?.[r.sourceId] ?? 0) > o.now || (r.sure === false && speaksFor(c.work, r, g) === 'no')) return false; seen.add(k); return true; });
  const speaks = (r: SourceRef): boolean => { const l = o.sources.get(r.sourceId)!.lang; return l === 'all' || l === 'multi' || l === '' || langs.some((x) => langMatch(l, x) > 0); };
  const own = list.filter(speaks); const slow = (f: NonNullable<WorkInfo['from']>[string]): boolean => f.lag !== undefined && f.lag - first > HOW.slower;
  const score = (r: SourceRef): number => { const f = from[r.sourceId]; return (r.sourceId === last && !(f && slow(f)) ? 8 : 0) + (f ? (f.n ? 2 : -4) + (best && f.top === best ? 3 : 0) - (slow(f) ? 4 : 0) - Math.min(6, 2 * (f.fails ?? 0)) : 4) + (r.edition === 'main' ? 1 : 0) + (c.info.bell === 'official' && press(o.sources.get(r.sourceId)) ? 9 : 0); };
  const pace = (r: SourceRef): number => o.pace?.(o.sources.get(r.sourceId)!) ?? 0;
  let good = own.length ? own : list; if (inParts(c.work)) { const had = new Set<string>(); good = [...good].sort((a, b) => (b.part ?? 0) - (a.part ?? 0)).filter((r) => !had.has(r.sourceId) && !!had.add(r.sourceId)); }
  return good.map((ref) => ({ ref, score: score(ref) })).sort((a, b) => b.score - a.score || (rank.get(a.ref.sourceId) ?? 1e6) - (rank.get(b.ref.sourceId) ?? 1e6) || (from[a.ref.sourceId]?.lag ?? 0) - (from[b.ref.sourceId]?.lag ?? 0) || pace(a.ref) - pace(b.ref));
}
export const pickSources = (c: Pick<Candidate, 'work' | 'entry' | 'info'>, langs: readonly Lang[], o: Asking): SourceRef[] => placesOf(c, langs, o).slice(0, o.most ?? PER_WORK).map((x) => x.ref);

export function watchers(works: readonly { c: Candidate; langs: readonly Lang[] }[], o: Asking): Map<string, SourceRef[]> {
  const out = new Map<string, SourceRef[]>(), open = new Map<string, { ref: SourceRef; score: number }[]>(), has = new Map<string, Set<string>>();
  const put = (key: string, ref: SourceRef, all: readonly { ref: SourceRef }[]): void => { const site = (r: SourceRef): string => o.site?.(r.sourceId) ?? r.sourceId, rest = all.map((x) => x.ref).filter((r) => r !== ref); out.set(key, [ref, ...rest.filter((r) => site(r) !== site(ref)), ...rest.filter((r) => site(r) === site(ref))].slice(0, PER_WORK)); };
  const taken = new Map<string, number>();
  for (const { c, langs } of works) {
    const all = placesOf(c, langs, o); if (!all.length) continue; const top = all.filter((x) => all[0].score - x.score < 1);
    if (top.length === 1) { put(c.key, top[0].ref, all); taken.set(top[0].ref.sourceId, (taken.get(top[0].ref.sourceId) ?? 0) + 1); continue; }
    open.set(c.key, all); for (const x of top) { const s = has.get(x.ref.sourceId); if (s) s.add(c.key); else has.set(x.ref.sourceId, new Set([c.key])); }
  }
  while (open.size) {
    let best = '', n = -1; for (const [id, s] of has) { const x = s.size ? s.size + (taken.get(id) ?? 0) : -1; if (x > n) { n = x; best = id; } } const mine = has.get(best); if (!mine?.size) break; has.delete(best);
    for (const key of mine) { const all = open.get(key); if (!all) continue; put(key, all.find((x) => x.ref.sourceId === best)!.ref, all); open.delete(key); for (const s of has.values()) s.delete(key); }
  }
  return out;
}

export function lagsOf(rows: readonly ChapterRow[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const r of rows.slice(-10)) {
    const at = new Map<string, Map<string, number>>(); for (const x of r.releases) { const lang = langTag(x.lang); if (!x.at || lang === UNKNOWN) continue; const m = at.get(lang) ?? new Map<string, number>(); at.set(lang, m); for (const p of x.places) m.set(p.sourceId, Math.min(m.get(p.sourceId) ?? Infinity, x.at)); }
    for (const m of at.values()) { if (m.size < 2) continue; const first = Math.min(...m.values()); for (const [id, t] of m) by.set(id, [...(by.get(id) ?? []), (t - first) / HOUR]); }
  }
  return new Map([...by].filter(([, l]) => l.length >= 3).map(([id, l]) => [id, Math.round(l.sort((a, b) => a - b)[l.length >> 1])]));
}
