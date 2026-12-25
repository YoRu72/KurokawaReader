// What this app writes beside each work into a file made for Mihon (mihonExport.ts), in a field that app passes by: the
// work as it is here, so that the same file read back here gives back the very same library, not what the other format has
// room for. A file comes from outside all the same: everything is taken apart and put together again before it is used.
import { openCover } from './backupPlan';
import type { HistWork } from './history';
import { line, obj, packed, strings } from './keep';
import { cleanNote, type KnownChapter, type WorkInfo } from './known';
import type { RawManga } from './mihonBackup';
import { fromRanges, toRanges, type MarksData } from './readMarks';
import type { Addresses } from './seen';
import type { Edition, LibraryEntry, SourceRef, Synopsis, Work, WorkTitle } from './types';

/** A work as a reading record keeps it. */
export const histCard = (w: Work): Work => { const { relations: _r, banner: _b, ...rest } = w; return { ...rest, synopses: [], titles: w.titles.slice(0, 6) }; };
export interface Own {
  v: 1; /** Its key. */ k: string; w: Work; /** In the library, not only read. */ kept?: 1; /** Its categories' names. */ cat?: string[]; at: number; m?: MarksData; last?: LibraryEntry['last'];
  lang?: string; syn?: string; groups?: string[]; prefs?: LibraryEntry['readerPrefs']; al?: LibraryEntry['al'];
  info?: WorkInfo; known?: KnownChapter[]; hist?: HistWork; addr?: Addresses;
}
const text = (x: unknown, max: number): string | undefined => line(x, max) || undefined; const num = (x: unknown, max = 1e15): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? x : undefined);
const one = <T extends string>(x: unknown, all: readonly T[]): T | undefined => (all.includes(x as T) ? x as T : undefined); const list = (x: unknown, max: number): Record<string, unknown>[] => (Array.isArray(x) ? x.slice(0, max).map(obj) : []);
/** Without what is not there. */
const set = <T extends object>(o: T): T => { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined || (Array.isArray(o[k]) && !(o[k] as unknown[]).length && !['titles', 'authors', 'genres', 'synopses', 'editions', 'sourceRefs'].includes(k as string))) delete o[k]; return o; };
/** What policy.ts goes by beside `adult`, whichever of it the app knows. */
export const ratedOf = (w: object): object => { const x = w as Record<string, unknown>; return set({ rating: one(x.rating, ['safe', 'suggestive', 'erotica', 'explicit']), tags: strings(x.tags, 200), young: one(x.young, ['never', 'cast']) }); };
const EDITIONS = ['main', 'colour', 'fan-colour', 'other'] as const;
const partNo = (x: unknown): number | undefined => { const n = num(x, 999); return n && Number.isInteger(n) ? n : undefined; };
export function cleanWork(x: unknown): Work | null {
  const w = obj(x), ids = obj(w.ids), key = text(w.key, 3000); const titles = list(w.titles, 60).flatMap((t): WorkTitle[] => { const s = text(t.text, 500); return s ? [set({ text: s, lang: text(t.lang, 20), kind: t.kind === 'main' ? 'main' as const : 'alt' as const, from: text(t.from, 40) ?? '' })] : []; }); if (!key || !titles.length) return null;
  const refs = list(w.sourceRefs, 60).flatMap((r): SourceRef[] => { const sourceId = String(r.sourceId ?? ''), url = typeof r.url === 'string' ? r.url.slice(0, 2000) : ''; return /^-?\d{1,20}$/.test(sourceId) && url ? [set({ sourceId, url, title: text(r.title, 300), part: partNo(r.part), edition: one(r.edition, EDITIONS) ?? 'main', linkedBy: one(r.linkedBy, ['id', 'title', 'user'] as const) ?? 'title', adult: r.adult === true || undefined, ...(r.mixed === true ? { mixed: true } : {}) })] : []; });
  return set<Work>({
    ...ratedOf(w), key, ids: set({ al: num(ids.al, 1e9), mal: num(ids.mal, 1e9), md: strings(ids.md, 20).filter((m) => /^[0-9a-f-]{36}$/.test(m)), mb: num(ids.mb, 1e9), mu: text(ids.mu, 30), kt: text(ids.kt, 30) }), titles, authors: strings(w.authors, 40).map((a) => line(a, 200)).filter(Boolean), year: num(w.year, 3000), format: one(w.format, ['manga', 'oneshot', 'novel'] as const) ?? 'manga',
    origin: text(w.origin, 20), status: one(w.status, ['ongoing', 'finished', 'hiatus', 'cancelled', 'upcoming'] as const), genres: Array.isArray(w.genres) ? strings(w.genres, 60).map((g) => line(g, 60)).filter(Boolean) : undefined, synopses: list(w.synopses, 30).flatMap((s): Synopsis[] => (typeof s.text === 'string' && s.text ? [{ lang: text(s.lang, 20) ?? 'und', text: cleanNote(s.text), from: text(s.from, 40) ?? '' }] : [])),
    cover: typeof w.cover === 'string' ? openCover(w.cover) : undefined, adult: w.adult === true, adultFrom: strings(w.adultFrom, 20), doujinshi: w.doujinshi === true || undefined, longStrip: w.longStrip === true || undefined, score: num(w.score, 100), popularity: num(w.popularity), resetsPerVolume: w.resetsPerVolume === true || undefined, chapters: num(w.chapters, 1e6), volumes: num(w.volumes, 1e5),
    parts: list(w.parts, 60).flatMap((p) => { const n = partNo(p.n); return n ? [{ n, names: strings(p.names, 4).map((x) => line(x, 200)).filter(Boolean) }] : []; }), editions: list(w.editions, 20).flatMap((e): Edition[] => { const id = one(e.id, EDITIONS); return id ? [set({ id, md: text(e.md, 40), label: text(e.label, 100) })] : []; }), sourceRefs: refs,
  });
}
const cleanMarks = (x: unknown): MarksData => { const m = obj(x); const n = toRanges(fromRanges(m.n)), v = Object.entries(obj(m.v)).slice(0, 2000).map(([k, s]) => [k, toRanges(fromRanges(s))]); return { ...(n ? { n } : {}), ...(v.length ? { v: Object.fromEntries(v) as Record<string, string> } : {}), ...(strings(m.o, 20_000).length ? { o: strings(m.o, 20_000) } : {}), ...(m.r === 1 ? { r: 1 as const } : {}) }; };
export const oursOf = (m: RawManga): { k: string; also: boolean } | null => { if (!m.ours) return null; try { const x = obj(JSON.parse(m.ours)); return x.v === 1 && typeof x.k === 'string' && x.k.length < 3000 ? { k: x.k, also: x.also === 1 } : null; } catch { return null; } };
/** Null: none, damaged, or it only says that it belongs to another entry. */
export function cleanOwn(m: RawManga): Own | null {
  if (!m.ours) return null; let x: Record<string, unknown>; try { x = obj(JSON.parse(m.ours)); } catch { return null; } const w = x.v === 1 && x.also !== 1 ? cleanWork(x.w) : null; if (!w) return null; w.key = typeof x.k === 'string' ? x.k.slice(0, 3000) : w.key;
  const l = obj(x.last), al = obj(x.al), p = obj(x.prefs); const rec = <T>(kind: string, v: unknown): T | undefined => (packed(`${kind}:x`, v) ? v as T : undefined); const hist = x.hist ? rec<HistWork>('hist', { ...obj(x.hist), w: histCard(w) }) : undefined, info = rec<WorkInfo>('info', x.info); if (info?.note) info.note = cleanNote(info.note); if (info?.cover && !openCover(info.cover)) delete info.cover;
  return set<Own>({ v: 1, k: w.key, w, kept: x.kept === 1 ? 1 : undefined, cat: strings(x.cat, 500).map((c) => line(c, 60)).filter(Boolean), at: num(x.at) ?? 0, m: cleanMarks(x.m), last: typeof l.key === 'string' && typeof l.releaseId === 'string' ? { key: l.key.slice(0, 300), releaseId: l.releaseId.slice(0, 3000), page: num(l.page, 1e5) ?? 0, pages: num(l.pages, 1e5) ?? 0, at: num(l.at) ?? 0 } : undefined, lang: text(x.lang, 20), syn: text(x.syn, 20), groups: strings(x.groups, 100), prefs: x.prefs ? set({ mode: num(p.mode, 5), shift: typeof p.shift === 'boolean' ? p.shift : undefined }) : undefined, al: x.al ? set({ id: num(al.id, 1e9), status: text(al.status, 20), progress: num(al.progress, 1e6), progressVolumes: num(al.progressVolumes, 1e5) }) : undefined, info, known: rec('known', x.known), hist, addr: rec('addr', x.addr) });
}
