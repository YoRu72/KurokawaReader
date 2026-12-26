import type { AskState } from './chapterFeed';
import { buildChaptersLater, oneshot, rowOf, type ChapterTable, type SourceList } from './chapters';
import type { EngineErrorKind } from './engine';
import type { MangaJob } from './jobsNative';
import { langMatch } from './lang';
import type { ChapterKey, ChapterRow, Lang, Release, Work } from './types';

const isOpen = (x: { access?: Release['access'] }): boolean => (x.access ?? 'open') === 'open';
const whole = (key: ChapterKey): ChapterKey => key.split('#', 1)[0];

export function keptRows(jobs: readonly MangaJob[]): ChapterRow[] {
  const ready = jobs.filter((j) => j.stage === 'ready'), rows = new Map<ChapterKey, ChapterRow>();
  const row = (j: MangaJob, i: number): ChapterRow => ({ key: j.chapterKey, number: j.info.number, ...(j.info.part ? { part: j.info.part } : {}), ...(j.info.volume ? { volume: j.info.volume } : {}), ...(j.info.title ? { title: j.info.title } : {}), releases: [{ ...j.release, access: 'open' }], order: j.info.number ?? (j.chapterKey.startsWith('vol:') && Number(j.info.volume) || 1e6 + i) });
  ready.forEach((j, i) => {
    const r = row(j, i), key = whole(j.chapterKey), had = rows.get(key); if (key === j.chapterKey) { if (had) had.releases.push(...r.releases); else rows.set(key, r); return; }
    const at = had ?? { key, number: r.number, ...(r.volume ? { volume: r.volume } : {}), releases: [], order: r.order }; rows.set(key, at); const p = (at.parts ??= []), same = p.find((x) => x.key === r.key);
    if (same) same.releases.push(...r.releases); else { p.push(r); p.sort((a, b) => (a.part ?? 0) - (b.part ?? 0)); }
  });
  return [...rows.values()];
}
export function withKept(t: ChapterTable, extra: readonly ChapterRow[]): ChapterTable {
  if (!extra.length) return t; const mine = new Map(extra.map((r) => [r.key, r])), has = new Set([...t.rows, ...t.volumes].map((r) => r.key)), add = extra.filter((r) => !has.has(r.key));
  let changed = false; const open = (r: ChapterRow): ChapterRow => { const k = mine.get(r.key)?.releases.filter((x) => !r.releases.some((y) => y.access === 'open' && y.lang === x.lang)) ?? []; if (!k.length) return r; changed = true; const ids = new Set(k.map((x) => x.id)); return { ...r, releases: [...r.releases.filter((x) => !ids.has(x.id)), ...k] }; };
  const rows = t.rows.map(open), volumes = t.volumes.map(open); if (!add.length && !changed) return t;
  const isVol = (r: ChapterRow): boolean => r.key.startsWith('vol:'), sort = (l: ChapterRow[]): ChapterRow[] => l.sort((a, b) => a.order - b.order || (a.number ?? 0) - (b.number ?? 0));
  return { ...t, volumes: sort([...volumes, ...add.filter(isVol)]), rows: sort([...rows, ...add.filter((r) => !isVol(r))]) };
}
function listed(t: ChapterTable, key: ChapterKey, lang?: Lang): boolean {
  const r = rowOf(t, key); if (!r) return false; const of = (x: ChapterRow): Release[] => [...x.releases, ...(x.parts ?? []).flatMap(of)];
  return of(r).some((x) => x.access !== 'gone' && (!lang || langMatch(x.lang, lang) > 0));
}
export const allSaid = (f: { done: boolean; of: number; sources: readonly { state: AskState; off: boolean; why?: EngineErrorKind }[] } | null | undefined, online = navigator.onLine !== false): boolean =>
  online && !!f?.done && f.of > 0 && f.sources.every((s) => s.off || (!s.why && (s.state === 'ok' || s.state === 'none')));

export class KeptIn {
  private from: ChapterTable | null = null; private sig = ''; private out: ChapterTable | null = null; private jobs: readonly MangaJob[] = [];
  over(t: ChapterTable, jobs: readonly MangaJob[], barred?: ReadonlySet<string>): ChapterTable {
    const ready = jobs.filter((j) => j.stage === 'ready' && !(barred?.size && j.release.places.every((p) => barred.has(p.sourceId)))), sig = ready.map((j) => j.id).join('\n'); if (this.out && t === this.from && sig === this.sig) return this.out;
    this.from = t; this.sig = sig; this.jobs = ready; return (this.out = withKept(t, keptRows(ready)));
  }
  only(key: ChapterKey, lang?: Lang): boolean {
    return !!this.from && this.jobs.some((j) => whole(j.chapterKey) === key && (!lang || langMatch(j.release.lang, lang) > 0)) && !listed(this.from, key, lang);
  }
}

export async function stillListed<J extends Pick<MangaJob, 'chapterKey' | 'release' | 'next'>>(jobs: readonly J[], lists: readonly SourceList[], w?: Partial<Pick<Work, 'format' | 'ids' | 'resetsPerVolume'>>): Promise<J[]> {
  if (!jobs.length || !lists.length) return []; const at = new Set(lists.flatMap((l) => l.chapters.filter(isOpen).map((c) => `${l.sourceId}|${c.url}`)));
  const there = new Set(jobs.filter((j) => [j.release, ...j.next].some((r) => r.places.some((p) => at.has(`${p.sourceId}|${p.url}`))))); if (there.size === jobs.length) return [...jobs];
  const t = await buildChaptersLater({ lists, ...(w?.resetsPerVolume ? { resets: true } : {}), ...(w?.format && w.ids ? { oneshot: oneshot({ format: w.format, ids: w.ids }) } : {}) });
  const by = new Map<ChapterKey, ChapterRow>(); for (const r of t ? [...t.volumes, ...t.rows] : []) { by.set(r.key, r); for (const p of r.parts ?? []) by.set(p.key, r); }
  return jobs.filter((j) => { if (there.has(j)) return true; const r = by.get(j.chapterKey); return !!r && [...r.releases, ...(r.parts ?? []).flatMap((p) => p.releases)].some((x) => isOpen(x) && langMatch(x.lang, j.release.lang) > 0); });
}
export async function mayGo(w: Pick<Work, 'key' | 'ids' | 'sourceRefs'> & Partial<Work>, jobs: readonly MangaJob[]): Promise<MangaJob[]> {
  const [{ listsNow }, { infoOf }] = await Promise.all([import('./chapterFeed'), import('./known')]); const marks = new Set((await infoOf(w.key)).marks ?? []); const free = jobs.filter((j) => !marks.has(whole(j.chapterKey)) && !marks.has(j.chapterKey)); if (!free.length) return [];
  return stillListed(free, await listsNow(w), w);
}
