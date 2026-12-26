import type { Bell } from './bell';
import { keep, line, type Keep, type LibraryChange, type Op } from './keep';
import { langMatch, langTag, UNKNOWN } from './lang';
import { ReadMarks } from './readMarks';
import type { ChapterKey, ChapterRow, Lang, LibraryEntry, Release } from './types';
import { lagsOf } from './watch';

export interface WorkInfo {
  total?: number; unread?: number; lang?: Lang;
  top?: number;
  newestAt?: number; foundAt?: number; checkedAt?: number;
  next?: number; every?: number; paused?: boolean; guess?: boolean;
  own?: number;
  bell?: Bell; offTop?: number;
  marks?: ChapterKey[]; note?: string; cover?: string; groupsOut?: string[];
  tracks?: Tracked[];
  looked?: Record<string, number>;
  from?: Record<string, { n: number; top?: number; at: number; fails?: number; lag?: number; p?: 1; h?: string }>;
}
export interface Tracked { s: number; id: string; p?: number; t?: number; v?: number; st?: number }
export interface KnownChapter { k: ChapterKey; n?: number; v?: string; x?: 1; a?: 1; p?: ChapterKey[]; l: Lang[]; at?: number; f: number }
export const infoKey = (work: string): string => `info:${work}`;
export const knownKey = (work: string): string => `known:${work}`;

export const infos = (k: Keep = keep()): Promise<Map<string, WorkInfo>> => k.many<WorkInfo>('info:');
export const infoOf = async (work: string, k: Keep = keep()): Promise<WorkInfo> => (await k.get<WorkInfo>(infoKey(work))) ?? {};
export const knownOf = async (work: string, k: Keep = keep()): Promise<KnownChapter[]> => (await k.get<KnownChapter[]>(knownKey(work))) ?? [];
export function editInfo(work: string, patch: Partial<WorkInfo> | ((i: WorkInfo) => Partial<WorkInfo>), k: Keep = keep()): Promise<WorkInfo> {
  return k.change<WorkInfo>(infoKey(work), (old) => tidy({ ...old, ...(typeof patch === 'function' ? patch(old ?? {}) : patch) })).then((x) => x ?? {});
}
export function tidy(i: WorkInfo): WorkInfo { const out = { ...i }; for (const f of Object.keys(out) as (keyof WorkInfo)[]) { const v = out[f]; if (v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length)) delete out[f]; } return out; }

export const NOTE_MAX = 10_000;
export const cleanNote = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, NOTE_MAX);
export const setNote = (work: string, text: string, k?: Keep): Promise<WorkInfo> => editInfo(work, { note: cleanNote(text) || undefined }, k);
export const setCover = (work: string, cover: string | null, k?: Keep): Promise<WorkInfo> => editInfo(work, { cover: cover ? line(cover, 2000) : undefined }, k).then((i) => { tellCover(work); return i; });
export function tellCover(work: string): void { try { window.dispatchEvent(new CustomEvent('kt-manga-cover', { detail: work })); } catch { } }
export const setOwnInterval = (work: string, days: number | null, k?: Keep): Promise<WorkInfo> => editInfo(work, { own: days ? Math.min(28, Math.max(1, Math.round(days))) : undefined, next: undefined }, k);
export const toggleMark = (work: string, key: ChapterKey, on?: boolean, k?: Keep): Promise<WorkInfo> => editInfo(work, (i) => { const has = (i.marks ?? []).includes(key); return { marks: (on ?? !has) ? [...(i.marks ?? []).filter((x) => x !== key), key] : (i.marks ?? []).filter((x) => x !== key) }; }, k);

export const unsaid = (langs: readonly Lang[]): boolean => langs.every((l) => langTag(l) === UNKNOWN);
export const readsIn = (langs: readonly Lang[], lang: Lang | undefined): boolean => !lang || langTag(lang) === UNKNOWN || langs.some((l) => langMatch(l, lang) > 0);
export function chaptersIn(known: readonly KnownChapter[], lang: Lang | undefined): KnownChapter[] { const said = known.filter((c) => readsIn(c.l, lang)); return said.length ? said : known.filter((c) => unsaid(c.l)); }
const joinLangs = (a: readonly Lang[], b: readonly Lang[]): Lang[] => { const all = [...new Set([...a, ...b])], said = all.filter((l) => langTag(l) !== UNKNOWN); return said.length ? said : all; };
export function toKnown(rows: readonly ChapterRow[], volumes: readonly ChapterRow[], now: number, groupsOut: readonly string[] = []): KnownChapter[] {
  const out: KnownChapter[] = []; const left = new Set(groupsOut), list = rows.length ? rows : volumes, proven = (x: Release): boolean => x.places.some((p) => !p.doubt), sure = list.some((r) => r.releases.some(proven));
  for (const r of list) {
    const all = [...r.releases, ...(r.parts ?? []).flatMap((p) => p.releases)].filter((x) => x.access !== 'gone' && (!sure || proven(x)) && !(left.size && x.groups.length && x.groups.every((g) => left.has(g)))); if (!all.length) continue;
    const dates = all.map((x) => x.at ?? 0).filter((t) => t > 0);
    out.push({ k: r.key, ...(r.number !== null ? { n: r.number } : {}), ...(r.volume ? { v: r.volume } : {}), ...(r.extra ? { x: 1 as const } : {}), ...(r.apart ? { a: 1 as const } : {}), ...(r.parts?.length ? { p: r.parts.map((x) => x.key) } : {}), l: [...new Set(all.map((x) => x.lang))], ...(dates.length ? { at: Math.min(...dates) } : {}), f: now });
  }
  return out;
}
export function joinKnown(old: readonly KnownChapter[], now: readonly KnownChapter[], whole: boolean, keepKeys: ReadonlySet<ChapterKey> = new Set()): KnownChapter[] {
  const was = new Map(old.map((c) => [c.k, c])); const out = now.map((c) => { const w = was.get(c.k); if (!w) return c; was.delete(c.k); return { ...c, f: w.f, l: whole && !unsaid(c.l) ? c.l : joinLangs(w.l, c.l), ...(w.at && (!c.at || w.at < c.at) ? { at: w.at } : {}) }; });
  const rest = [...was.values()].filter((c) => !whole || keepKeys.has(c.k)); if (!rest.length) return out;
  return [...out, ...rest].sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || 0);
}
export function marksIn(keys: readonly ChapterKey[]): ReadMarks { const m = new ReadMarks(); for (const k of keys) m.put(k); return m; }
export const isRead = (c: KnownChapter, m: ReadMarks): boolean => m.isRead({ key: c.k, number: c.n ?? null, releases: [], order: 0, ...(c.v ? { volume: c.v } : {}), ...(c.p ? { parts: c.p.map((key) => ({ key, number: null, releases: [], order: 0 })) } : {}) });
export function countable(known: readonly KnownChapter[], lang: Lang | undefined): KnownChapter[] { const mine = chaptersIn(known, lang); const main = mine.filter((c) => c.n !== undefined && !c.x && !c.a); return main.length ? main : mine; }
export function counted(known: readonly KnownChapter[], m: ReadMarks, lang: Lang | undefined): Pick<WorkInfo, 'total' | 'unread' | 'top' | 'newestAt' | 'lang'> {
  let unread = 0, top = -Infinity, newest = 0; const list = countable(known, lang);
  for (const c of list) { if (!isRead(c, m)) unread++; if (c.n !== undefined && c.n > top) top = c.n; const t = c.at ?? c.f; if (t > newest) newest = t; }
  return { total: list.length, unread, top: top > -Infinity ? top : undefined, newestAt: newest || undefined, lang };
}
export async function recount(entry: Pick<LibraryEntry, 'workKey' | 'readKeys'>, lang: Lang | undefined, k: Keep = keep(), rows?: { rows: readonly ChapterRow[]; volumes: readonly ChapterRow[] }): Promise<WorkInfo> {
  let known = await knownOf(entry.workKey, k); if (!lang || (!known.length && !rows)) { const i = await infoOf(entry.workKey, k); if (!known.length && !rows) return i; lang ??= i.lang; }
  let from: WorkInfo['from']; if (rows) {
    const now = Date.now(), i = await infoOf(entry.workKey, k); known = joinKnown(known, toKnown(rows.rows, rows.volumes, now, i.groupsOut), false); await k.set(knownKey(entry.workKey), known);
    const lags = lagsOf(rows.rows), here = new Map<string, { n: number; top?: number }>(); for (const r of rows.rows) for (const id of new Set(r.releases.filter((x) => readsIn([x.lang], lang)).flatMap((x) => x.places.map((p) => p.sourceId)))) { const h = here.get(id) ?? { n: 0 }; h.n++; if (r.number !== null) h.top = Math.max(h.top ?? -Infinity, r.number); here.set(id, h); }
    from = { ...i.from }; for (const [id, h] of here) { const lag = lags.get(id) ?? from[id]?.lag; from[id] = { ...h, at: now, ...(lag !== undefined ? { lag } : {}) }; }
  }
  return editInfo(entry.workKey, { ...counted(known, marksIn(entry.readKeys), lang), ...(from ? { from, checkedAt: Date.now() } : {}) }, k);
}

export async function unlearn(entry: Pick<LibraryEntry, 'workKey' | 'readKeys'>, lang: Lang | undefined, its: (n: number) => boolean, top: number, k: Keep = keep()): Promise<void> {
  const key = entry.workKey, out = (n: number | undefined): boolean => n !== undefined && n > top && its(n), read = marksIn(entry.readKeys), marks = new Set((await infoOf(key, k)).marks ?? []), known = await knownOf(key, k), left = known.filter((c) => !out(c.n) || isRead(c, read) || marks.has(c.k));
  if (left.length === known.length) return; await k.set(knownKey(key), left); await k.change<Record<ChapterKey, unknown>>(`told:${key}`, (t) => t && Object.fromEntries(Object.entries(t).filter(([c]) => !out(Number(/^n:(\d+(?:\.\d+)?)/.exec(c)?.[1] ?? NaN))))); await recount(entry, lang, k);
}

export function marking(key: string, known: readonly KnownChapter[], lang: Lang | undefined, read: boolean, which: { keys?: readonly ChapterKey[]; upTo?: number } = {}): LibraryChange {
  if (!read && !which.keys && which.upTo === undefined) return { key, unread: 'all', last: null };
  const hit = which.keys ? [...which.keys] : chaptersIn(known, lang).filter((c) => which.upTo === undefined || (c.n !== undefined && c.n <= which.upTo)).map((c) => c.k);
  return read ? { key, read: hit } : { key, unread: hit };
}

export const forget = (works: readonly string[], k: Keep = keep()): Promise<void> => k.write(works.flatMap((w): Op[] => [[infoKey(w), undefined], [knownKey(w), undefined], [`told:${w}`, undefined], [`due:${w}`, undefined]]));
