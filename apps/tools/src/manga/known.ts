// What the library remembers of each work beside its entry: a small record (counts, dates, the reader's own choices for
// it), read for the whole shelf at once, and the list of its known chapters, read only when a work is opened or checked.
// Counts are of the chapters in the language the work is read in.
import type { Bell } from './bell';
import { keep, line, type Keep, type LibraryChange, type Op } from './keep';
import { langMatch, langTag, UNKNOWN } from './lang';
import { ReadMarks } from './readMarks';
import type { ChapterKey, ChapterRow, Lang, LibraryEntry, Release } from './types';
import { lagsOf } from './watch';

export interface WorkInfo {
  /** Chapters in the language it is read in, and how many of them are left to read. */
  total?: number; unread?: number; lang?: Lang;
  /** Its highest chapter number there. */
  top?: number;
  /** When its newest chapter came out, when something new was last found, when it was last asked for. */
  newestAt?: number; foundAt?: number; checkedAt?: number;
  /** The next chapter is expected from this day on; `paused`: on a break, only asked again then. */
  next?: number; every?: number; paused?: boolean; /** Too few dates to tell: a week is only a guess. */ guess?: boolean;
  /** The reader's own interval in days. */
  own?: number;
  /** What is told of it, where he chose (bell.ts); and its highest chapter that is official, for who waits for those. */
  bell?: Bell; offTop?: number;
  marks?: ChapterKey[]; note?: string; cover?: string; groupsOut?: string[];
  /** Where it is tracked elsewhere, as a backup said it: the service's number and its own, how far, of how many, score, state. */
  tracks?: Tracked[];
  /** When a source was last looked through for more parts of it. */
  looked?: Record<string, number>;
  /** What each source had when it was last asked: tells which to ask first. `lag`: hours it is behind the first (watch.ts). */
  from?: Record<string, { n: number; top?: number; at: number; fails?: number; lag?: number; /** Its publisher's own site. */ p?: 1; /** The mark of its list as it was then, and of what it was read with (updates.ts `lens`). */ h?: string }>;
}
export interface Tracked { s: number; id: string; p?: number; t?: number; v?: number; st?: number }
/** A chapter as it was first found: its number, volume, languages, date there and first seen here; `x` an extra, `p` the
 *  parts it was cut into, `a` of a list that counts another way (chapters.ts `apart`): the same story once more. */
export interface KnownChapter { k: ChapterKey; n?: number; v?: string; x?: 1; a?: 1; p?: ChapterKey[]; l: Lang[]; at?: number; f: number }
export const infoKey = (work: string): string => `info:${work}`;
export const knownKey = (work: string): string => `known:${work}`;

export const infos = (k: Keep = keep()): Promise<Map<string, WorkInfo>> => k.many<WorkInfo>('info:');
export const infoOf = async (work: string, k: Keep = keep()): Promise<WorkInfo> => (await k.get<WorkInfo>(infoKey(work))) ?? {};
export const knownOf = async (work: string, k: Keep = keep()): Promise<KnownChapter[]> => (await k.get<KnownChapter[]>(knownKey(work))) ?? [];
/** One or more fields changed; one set to `undefined` is taken away. */
export function editInfo(work: string, patch: Partial<WorkInfo> | ((i: WorkInfo) => Partial<WorkInfo>), k: Keep = keep()): Promise<WorkInfo> {
  return k.change<WorkInfo>(infoKey(work), (old) => tidy({ ...old, ...(typeof patch === 'function' ? patch(old ?? {}) : patch) })).then((x) => x ?? {});
}
export function tidy(i: WorkInfo): WorkInfo { const out = { ...i }; for (const f of Object.keys(out) as (keyof WorkInfo)[]) { const v = out[f]; if (v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length)) delete out[f]; } return out; }

/* ---------- notes ---------- */
export const NOTE_MAX = 10_000;
export const cleanNote = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, NOTE_MAX);
/** The reader's note on a work, on this device only. Lines are kept; empty takes it away. */
export const setNote = (work: string, text: string, k?: Keep): Promise<WorkInfo> => editInfo(work, { note: cleanNote(text) || undefined }, k);
/** Its own cover, chosen by the reader: an address, or the key of a kept picture. */
export const setCover = (work: string, cover: string | null, k?: Keep): Promise<WorkInfo> => editInfo(work, { cover: cover ? line(cover, 2000) : undefined }, k).then((i) => { tellCover(work); return i; });
/** Whoever shows covers is told that this work has another one now: chosen, or brought along by a joining. */
export function tellCover(work: string): void { try { window.dispatchEvent(new CustomEvent('kt-manga-cover', { detail: work })); } catch { /* no page */ } }
/** Days between two checks; null: worked out from its chapters. */
export const setOwnInterval = (work: string, days: number | null, k?: Keep): Promise<WorkInfo> => editInfo(work, { own: days ? Math.min(28, Math.max(1, Math.round(days))) : undefined, next: undefined }, k);
export const toggleMark = (work: string, key: ChapterKey, on?: boolean, k?: Keep): Promise<WorkInfo> => editInfo(work, (i) => { const has = (i.marks ?? []).includes(key); return { marks: (on ?? !has) ? [...(i.marks ?? []).filter((x) => x !== key), key] : (i.marks ?? []).filter((x) => x !== key) }; }, k);

/* ---------- chapters ---------- */
/** Nobody said which language it is in (sites for all languages, a backup of a site that is not here). */
export const unsaid = (langs: readonly Lang[]): boolean => langs.every((l) => langTag(l) === UNKNOWN);
export const readsIn = (langs: readonly Lang[], lang: Lang | undefined): boolean => !lang || langTag(lang) === UNKNOWN || langs.some((l) => langMatch(l, lang) > 0);
/** The chapters in this language; where none says it is, those that say nothing: such a work is read as it is. */
export function chaptersIn(known: readonly KnownChapter[], lang: Lang | undefined): KnownChapter[] { const said = known.filter((c) => readsIn(c.l, lang)); return said.length ? said : known.filter((c) => unsaid(c.l)); }
const joinLangs = (a: readonly Lang[], b: readonly Lang[]): Lang[] => { const all = [...new Set([...a, ...b])], said = all.filter((l) => langTag(l) !== UNKNOWN); return said.length ? said : all; };
/** The rows of a work as chapters to remember. Whole volumes count only where there are no chapters at all; what only an
 *  extension has that may have another work of the same name is not remembered (samePlace.ts). */
export function toKnown(rows: readonly ChapterRow[], volumes: readonly ChapterRow[], now: number, groupsOut: readonly string[] = []): KnownChapter[] {
  const out: KnownChapter[] = []; const left = new Set(groupsOut), list = rows.length ? rows : volumes, proven = (x: Release): boolean => x.places.some((p) => !p.doubt), sure = list.some((r) => r.releases.some(proven));
  for (const r of list) {
    const all = [...r.releases, ...(r.parts ?? []).flatMap((p) => p.releases)].filter((x) => x.access !== 'gone' && (!sure || proven(x)) && !(left.size && x.groups.length && x.groups.every((g) => left.has(g)))); if (!all.length) continue;
    const dates = all.map((x) => x.at ?? 0).filter((t) => t > 0);
    out.push({ k: r.key, ...(r.number !== null ? { n: r.number } : {}), ...(r.volume ? { v: r.volume } : {}), ...(r.extra ? { x: 1 as const } : {}), ...(r.apart ? { a: 1 as const } : {}), ...(r.parts?.length ? { p: r.parts.map((x) => x.key) } : {}), l: [...new Set(all.map((x) => x.lang))], ...(dates.length ? { at: Math.min(...dates) } : {}), f: now });
  }
  return out;
}
/** What is known now: a chapter keeps the day it was first found; one no source has any more stays only if it was read,
 *  marked, or if not every source could be asked (`whole` false). */
export function joinKnown(old: readonly KnownChapter[], now: readonly KnownChapter[], whole: boolean, keepKeys: ReadonlySet<ChapterKey> = new Set()): KnownChapter[] {
  const was = new Map(old.map((c) => [c.k, c])); const out = now.map((c) => { const w = was.get(c.k); if (!w) return c; was.delete(c.k); return { ...c, f: w.f, l: whole && !unsaid(c.l) ? c.l : joinLangs(w.l, c.l), ...(w.at && (!c.at || w.at < c.at) ? { at: w.at } : {}) }; });
  const rest = [...was.values()].filter((c) => !whole || keepKeys.has(c.k)); if (!rest.length) return out;
  return [...out, ...rest].sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || 0);
}
/** The marks a work's keys stand for (library.ts keeps them; a chapter cut in parts, a volume read whole count alike). */
export function marksIn(keys: readonly ChapterKey[]): ReadMarks { const m = new ReadMarks(); for (const k of keys) m.put(k); return m; }
export const isRead = (c: KnownChapter, m: ReadMarks): boolean => m.isRead({ key: c.k, number: c.n ?? null, releases: [], order: 0, ...(c.v ? { volume: c.v } : {}), ...(c.p ? { parts: c.p.map((key) => ({ key, number: null, releases: [], order: 0 })) } : {}) });
/** The chapters that are counted, as on the work's page: numbered ones, no extras, none twice; all of them where none has a number. */
export function countable(known: readonly KnownChapter[], lang: Lang | undefined): KnownChapter[] { const mine = chaptersIn(known, lang); const main = mine.filter((c) => c.n !== undefined && !c.x && !c.a); return main.length ? main : mine; }
/** The counts of a work, for the shelf. */
export function counted(known: readonly KnownChapter[], m: ReadMarks, lang: Lang | undefined): Pick<WorkInfo, 'total' | 'unread' | 'top' | 'newestAt' | 'lang'> {
  let unread = 0, top = -Infinity, newest = 0; const list = countable(known, lang);
  for (const c of list) { if (!isRead(c, m)) unread++; if (c.n !== undefined && c.n > top) top = c.n; const t = c.at ?? c.f; if (t > newest) newest = t; }
  return { total: list.length, unread, top: top > -Infinity ? top : undefined, newestAt: newest || undefined, lang };
}
/** Counted again after something was read, or its language changed. `rows`: its chapters as they were just listed. Without a
 *  language said it stays the one it was counted in; and of a work none of whose chapters is known yet nothing is said. */
export async function recount(entry: Pick<LibraryEntry, 'workKey' | 'readKeys'>, lang: Lang | undefined, k: Keep = keep(), rows?: { rows: readonly ChapterRow[]; volumes: readonly ChapterRow[] }): Promise<WorkInfo> {
  let known = await knownOf(entry.workKey, k); if (!lang || (!known.length && !rows)) { const i = await infoOf(entry.workKey, k); if (!known.length && !rows) return i; lang ??= i.lang; }
  let from: WorkInfo['from']; if (rows) {
    const now = Date.now(), i = await infoOf(entry.workKey, k); known = joinKnown(known, toKnown(rows.rows, rows.volumes, now, i.groupsOut), false); await k.set(knownKey(entry.workKey), known);
    // (All its sources were asked for its page: how far each one is, and how long behind the first — so the check knows whom to ask.)
    const lags = lagsOf(rows.rows), here = new Map<string, { n: number; top?: number }>(); for (const r of rows.rows) for (const id of new Set(r.releases.filter((x) => readsIn([x.lang], lang)).flatMap((x) => x.places.map((p) => p.sourceId)))) { const h = here.get(id) ?? { n: 0 }; h.n++; if (r.number !== null) h.top = Math.max(h.top ?? -Infinity, r.number); here.set(id, h); }
    from = { ...i.from }; for (const [id, h] of here) { const lag = lags.get(id) ?? from[id]?.lag; from[id] = { ...h, at: now, ...(lag !== undefined ? { lag } : {}) }; }
  }
  return editInfo(entry.workKey, { ...counted(known, marksIn(entry.readKeys), lang), ...(from ? { from, checkedAt: Date.now() } : {}) }, k);
}

/** What was learned of the work from a place that has another one: the chapters it lists (`its`, by number) past the last one any
 *  other place has (`top`) are not known any more, nor told already. What was read or marked stays. */
export async function unlearn(entry: Pick<LibraryEntry, 'workKey' | 'readKeys'>, lang: Lang | undefined, its: (n: number) => boolean, top: number, k: Keep = keep()): Promise<void> {
  const key = entry.workKey, out = (n: number | undefined): boolean => n !== undefined && n > top && its(n), read = marksIn(entry.readKeys), marks = new Set((await infoOf(key, k)).marks ?? []), known = await knownOf(key, k), left = known.filter((c) => !out(c.n) || isRead(c, read) || marks.has(c.k));
  if (left.length === known.length) return; await k.set(knownKey(key), left); await k.change<Record<ChapterKey, unknown>>(`told:${key}`, (t) => t && Object.fromEntries(Object.entries(t).filter(([c]) => !out(Number(/^n:(\d+(?:\.\d+)?)/.exec(c)?.[1] ?? NaN))))); await recount(entry, lang, k);
}

/** Many chapters marked at once, from the library: all in the language it is read in, those up to a number, or some. */
export function marking(key: string, known: readonly KnownChapter[], lang: Lang | undefined, read: boolean, which: { keys?: readonly ChapterKey[]; upTo?: number } = {}): LibraryChange {
  if (!read && !which.keys && which.upTo === undefined) return { key, unread: 'all', last: null };
  const hit = which.keys ? [...which.keys] : chaptersIn(known, lang).filter((c) => which.upTo === undefined || (c.n !== undefined && c.n <= which.upTo)).map((c) => c.k);
  return read ? { key, read: hit } : { key, unread: hit };
}

/** A work taken out of the library: its counts and chapters go, its history stays until the reader clears it. */
export const forget = (works: readonly string[], k: Keep = keep()): Promise<void> => k.write(works.flatMap((w): Op[] => [[infoKey(w), undefined], [knownKey(w), undefined], [`told:${w}`, undefined], [`due:${w}`, undefined]]));
