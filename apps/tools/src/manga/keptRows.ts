import { mangaEngine, type EngineSource } from './engine';
import { lasting } from './coverOf';
import { restated } from './keptRule';
import { handLinks } from './library';
import { alwaysOut, isNever, sourcesAllowed } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import { isPrivate, sourcesPrivate } from './private';
import type { MangaQuery } from './query';
import { markedAs, rememberSources, sourcesKnown, type Mark } from './sourceMarks';
import type { Work, WorkFacts } from './types';
import { turnOf } from './whom';
import { buildWorks, keysOfFacts } from './works';

export interface KeptRows { by: string; groups: WorkFacts[][] }
export const asRows = (v: unknown): KeptRows | null => { const x = v as KeptRows | null | undefined; return Array.isArray(x?.groups) ? x! : null; };
export const byNow = (q: MangaQuery): string => { const p = mangaPrefs(); return JSON.stringify([q.readIn.length ? q.readIn : readingLangs(p), p.sources, [...p.off].sort(), alwaysOut()]); };
export function rowsFrom(works: readonly Work[], behind: (w: Work) => readonly WorkFacts[], q: MangaQuery): KeptRows {
  const groups = works.map((w) => behind(w).map(({ relations: _r, books: _b, ...f }): WorkFacts => f)).filter((g) => g.length); if (!isPrivate()) rememberSources(groups.flatMap(sourcesIn).filter((id) => !sourcesPrivate([id]))); return { by: byNow(q), groups };
}
const sourcesIn = (g: readonly WorkFacts[]): string[] => g.flatMap((f) => (f.ref ? [f.ref.sourceId] : []));
const cardOf = (g: readonly WorkFacts[]): Work | undefined => { const w = g.length ? buildWorks(g, handLinks()).works[0] : undefined; return !w || w.ids.al || w.ids.md?.length || w.ids.mb ? w : { ...w, adult: w.adult || g.some((f) => !!f.adult || !!f.adultSite) }; };

export function keepable(k: KeptRows): KeptRows | null {
  const groups = k.groups.map((g) => g.filter((f) => !isPrivate(undefined, f.ref?.sourceId))).filter((g) => { const w = cardOf(g); return !!w && !isPrivate(w) && !isNever(w); });
  return groups.length ? { by: groups.flat().length < k.groups.flat().length ? '' : k.by, groups: groups.map((g) => g.map(({ cover, ...f }): WorkFacts => { const c = lasting(cover); return c ? { ...f, cover: c } : f; })) } : null;
}
export function lookAgain(k: KeptRows): void { if (sourcesKnown()) return; rememberSources(k.groups.flatMap(sourcesIn)); void mangaEngine()?.sources().catch(() => undefined); }
const made = new WeakMap<KeptRows, { of: string; works: Work[] }>();
export function worksIn(k: KeptRows, q: MangaQuery): Work[] {
  const marks = [...new Set(k.groups.flatMap(sourcesIn))].map(markedAs).filter((m): m is Mark => !!m && m !== 'gone'), turn = turnOf(q);
  const may = new Map(sourcesAllowed(marks as EngineSource[], 'browse', q).filter((s) => turn(s) === true).map((s) => [s.id, s.warning])), of = JSON.stringify([...may]), had = made.get(k); if (had?.of === of) return had.works;
  const works = k.groups.flatMap((g) => cardOf(g.flatMap((f) => (!f.ref ? [f] : may.has(f.ref.sourceId) ? [restated(f, may.get(f.ref.sourceId)!)] : []))) ?? []); made.set(k, { of, works }); return works;
}
export function rowsWithout(k: KeptRows, keys: ReadonlySet<string>): KeptRows | null { const groups = k.groups.filter((g) => !g.some((f) => keysOfFacts(f).some((x) => keys.has(x)))); return groups.length === k.groups.length ? null : { by: '', groups }; }
export function rowsBut(k: KeptRows, sources: ReadonlySet<string>): KeptRows | null { const said = (f: WorkFacts): boolean => !!f.ref && sources.has(f.ref.sourceId); return k.groups.some((g) => g.some(said)) ? { by: '', groups: k.groups.map((g) => g.filter((f) => !said(f))).filter((g) => g.length) } : null; }
