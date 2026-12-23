// The manga library of a profile: the works kept and their categories; which chapters are read and where reading stopped
// — of every work, kept in the library or not —; what was chosen for a work (language, group, the reader's mode); and the
// works the user joined or split by hand. A work is found by any key it ever had, so nothing is lost when a catalogue
// answers later and gives it a better one.
import { getSettings } from '../settings';
import { pk, type ProfileKey } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import { db, uid } from '../db';
import type { ChapterTable } from './chapters';
import { ReadMarks, type MarksData } from './readMarks';
import { keysOf, type HandLinks } from './works';
import type { ChapterKey, ChapterRow, Lang, LibraryEntry, Work } from './types';

export interface MangaCategory { id: string; name: string }
type Choices = Partial<Pick<LibraryEntry, 'lang' | 'synopsisLang' | 'preferredGroups' | 'readerPrefs'>>;
/** `applied`: how much of the list's progress has been marked read here already. */
export type AlSnapshot = NonNullable<LibraryEntry['al']> & { applied?: number; appliedVolumes?: number };
interface Kept { w: Work; cat?: string[]; at: number; al?: AlSnapshot }
interface Lib { v: 1; cats: MangaCategory[]; e: Record<string, Kept> }
interface Read { m?: MarksData; c?: Choices; at: number; /** The work itself, when it is not in the library. */ w?: Work }
export interface Place { key: ChapterKey; releaseId: string; page: number; pages: number; at: number; title?: string }
interface Spot { k: ChapterKey; r: string; p: number; n: number; at: number; t?: string; /** Finished. */ d?: 1; /** Finished, and nothing comes after it. */ e?: 1; /** Taken off «continue reading». */ h?: 1 }

/* ---------- the stores ---------- */
const OTHERS = 400; // (works read without being in the library: the ones not opened for longest are let go past this)
function load<T extends object>(key: ProfileKey, empty: T): T {
  const k = pk(key); let raw: string | null = null; try { raw = localStorage.getItem(k); if (!raw) return empty; const v = JSON.parse(raw) as T; if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* below */ }
  // (Not readable: put aside before anything is written over it.)
  if (raw) try { if (!localStorage.getItem(`${k}.broken`)) localStorage.setItem(`${k}.broken`, raw); } catch { /* full */ }
  return empty;
}
const save = (key: ProfileKey, v: object): boolean => { const ok = setItemWithRecovery(pk(key), JSON.stringify(v)); try { window.dispatchEvent(new CustomEvent('kt-manga-lib', { detail: { store: key, ok } })); } catch { /* no page */ } return ok; };
const lib = (): Lib => { const l = load<Partial<Lib>>('kt.manga.lib', {}); const e = l.e && typeof l.e === 'object' ? l.e : {}; for (const k of Object.keys(e)) if (!e[k]?.w?.key || !Array.isArray(e[k].w.titles)) delete e[k]; return { v: 1, cats: Array.isArray(l.cats) ? l.cats.filter((c) => c?.id && typeof c.name === 'string') : [], e }; };
const reads = (): Record<string, Read> => load<Record<string, Read>>('kt.manga.read', {});
const places = (): Record<string, Spot> => load<Record<string, Spot>>('kt.manga.place', {});
const saveReads = (r: Record<string, Read>): boolean => { const e = lib().e, loose = Object.keys(r).filter((k) => !e[k]); if (loose.length > OTHERS) for (const k of loose.sort((a, b) => r[a].at - r[b].at).slice(0, loose.length - OTHERS)) delete r[k]; return save('kt.manga.read', r); };

/** What is kept of a work in the page's own storage: enough to list, find and open it; the rest is in the database. */
function slim(w: Work, names = 14): Work {
  const main = w.titles.filter((t) => t.kind === 'main'), titles = [...main, ...w.titles.filter((t) => t.kind !== 'main')].slice(0, Math.max(names, 3)); const { relations: _r, banner: _b, ...rest } = w;
  const local = /^(?:https?:\/\/(?:127\.0\.0\.1|localhost)[:/]|blob:|data:)/.test(w.cover ?? ''); if (local) delete rest.cover;
  return { ...rest, titles, synopses: [], ...(w.genres ? { genres: w.genres.slice(0, 12) } : {}) };
}
const FULL = 'mgl:work:';
const keepFull = (w: Work): void => { void db.setMeta(FULL + w.key, w).catch(() => undefined); };
/** Everything known of a work of the library, as it was when last opened: its page offline. */
export async function fullWork(key: string): Promise<Work | null> { const w = await db.getMeta<Work>(FULL + key).catch(() => undefined); return w?.key ? w : (lib().e[key]?.w ?? null); }

/* ---------- one work, whatever key it had ---------- */
/** Two works AniList itself tells apart are never taken for one, whatever else they share. */
const mayBe = (a: Work | undefined, w: Work): boolean => !a?.ids?.al || !w.ids.al || a.ids.al === w.ids.al;
function keysHeld(w: Work): string[] {
  const l = lib().e, r = reads(), p = places(), mine = new Set(keysOf(w)); const out = new Set<string>();
  for (const k of mine) if ((l[k] || r[k] || p[k]) && mayBe(l[k]?.w ?? r[k]?.w, w)) out.add(k);
  for (const [k, x] of [...Object.entries(l), ...Object.entries(r)]) { const o = x.w; if (o?.key && !out.has(k) && mayBe(o, w) && keysOf(o).some((y) => mine.has(y))) out.add(k); }
  return [...out];
}
/** Everything kept of this work brought under its key of now; what was kept under several is joined. */
function settle(w: Work): string {
  const held = keysHeld(w).filter((k) => k !== w.key); if (!held.length) return w.key;
  const L = lib(), R = reads(), P = places(); let inL = false, inR = false, inP = false;
  for (const k of held) {
    const e = L.e[k], had = L.e[w.key]; if (e) { inL = true; delete L.e[k]; L.e[w.key] = had ? { ...e, ...had, cat: [...new Set([...(had.cat ?? []), ...(e.cat ?? [])])], at: Math.min(had.at, e.at), al: had.al ?? e.al } : e; L.e[w.key].w = slim(w); void import('./covers').then((m) => m.moveCover(k, w.key)).catch(() => undefined); }
    const r = R[k], old = R[w.key]; if (r) { inR = true; delete R[k]; if (!old) R[w.key] = r; else { const m = new ReadMarks(old.m); m.join(new ReadMarks(r.m)); R[w.key] = { ...r, ...old, m: m.data(), c: { ...r.c, ...old.c }, at: Math.max(r.at, old.at) }; } }
    const s = P[k], now = P[w.key]; if (s) { inP = true; delete P[k]; if (!now || now.at < s.at) P[w.key] = s; }
  }
  if (inL) { if (R[w.key]?.w && L.e[w.key]) { delete R[w.key].w; inR = true; } save('kt.manga.lib', L); keepFull(w); } if (inR) saveReads(R); if (inP) save('kt.manga.place', P);
  return w.key;
}
const place = (s: Spot | undefined): Place | undefined => (s?.k ? { key: s.k, releaseId: s.r, page: s.p, pages: s.n, at: s.at, ...(s.t ? { title: s.t } : {}) } : undefined);
function entry(k: string, e: Kept, r: Read | undefined, s: Spot | undefined): LibraryEntry {
  const last = place(s); return { workKey: k, work: e.w, category: e.cat ?? [], preferredGroups: r?.c?.preferredGroups ?? [], ...(r?.c?.lang ? { lang: r.c.lang } : {}), ...(r?.c?.synopsisLang ? { synopsisLang: r.c.synopsisLang } : {}), ...(r?.c?.readerPrefs ? { readerPrefs: r.c.readerPrefs } : {}), readKeys: new ReadMarks(r?.m).keys(), ...(last ? { last } : {}), ...(e.al ? { al: e.al } : {}), addedAt: e.at };
}

/* ---------- the library ---------- */
export type LibrarySort = 'read' | 'added' | 'title';
/** The works kept: of one category (`''`: in none), sorted. */
export function mangaLibrary(o: { category?: string; sort?: LibrarySort } = {}): LibraryEntry[] {
  const L = lib(), R = reads(), P = places(), ids = new Set(L.cats.map((c) => c.id));
  const all = Object.entries(L.e).map(([k, e]) => entry(k, e, R[k], P[k])).filter((e) => { const c = e.category.filter((x) => ids.has(x)); e.category = c; return o.category === undefined || (o.category ? c.includes(o.category) : !c.length); }); const name = (e: LibraryEntry): string => e.work.titles[0]?.text ?? '';
  return all.sort((a, b) => (o.sort === 'title' ? name(a).localeCompare(name(b)) : o.sort === 'added' ? b.addedAt - a.addedAt : Math.max(b.last?.at ?? 0, b.addedAt) - Math.max(a.last?.at ?? 0, a.addedAt)) || b.addedAt - a.addedAt);
}
export function libraryEntry(w: Work | string): LibraryEntry | null { const k = typeof w === 'string' ? w : settle(w); const e = lib().e[k]; return e ? entry(k, e, reads()[k], places()[k]) : null; }
export function addToLibrary(w: Work, category: string[] = []): LibraryEntry {
  const k = settle(w), L = lib(), R = reads(); L.e[k] = { ...L.e[k], w: slim(w), at: L.e[k]?.at ?? Date.now(), ...(category.length ? { cat: [...new Set([...(L.e[k]?.cat ?? []), ...category])] } : {}) };
  save('kt.manga.lib', L); if (R[k]?.w) { delete R[k].w; saveReads(R); } keepFull(w); if (w.cover) void import('./covers').then((m) => m.keepCover(k, w.cover!)).catch(() => undefined);
  return entry(k, L.e[k], R[k], places()[k]);
}
/** Taken out of the library; what was read stays. Answers how to put it back as it was. */
export function removeFromLibrary(w: Work | string): () => void {
  const k = typeof w === 'string' ? w : settle(w), L = lib(), e = L.e[k]; if (!e) return () => undefined; delete L.e[k]; save('kt.manga.lib', L);
  const R = reads(); if (R[k] || places()[k]) { R[k] = { ...(R[k] ?? { at: Date.now() }), w: slim(e.w, 3) }; saveReads(R); }
  const gone = setTimeout(() => { if (!lib().e[k]) { void import('./covers').then((m) => m.dropCover(k)).catch(() => undefined); void db.deleteMeta(FULL + k).catch(() => undefined); } }, 60_000); (gone as unknown as { unref?: () => void }).unref?.();
  return () => { clearTimeout(gone); const N = lib(); N.e[k] = e; save('kt.manga.lib', N); const r = reads(); if (r[k]?.w) { delete r[k].w; saveReads(r); } };
}
/** Newer facts of a work he keeps or reads: its card here follows, under its best key. */
export function refreshWork(w: Work): void {
  const k = settle(w), L = lib(), e = L.e[k]; if (e) { const next = slim(w); if (!next.cover && e.w.cover) next.cover = e.w.cover; if (JSON.stringify(next) !== JSON.stringify(e.w)) { e.w = next; save('kt.manga.lib', L); } keepFull(w); return; }
  const R = reads(); if (R[k]?.w) { const next = slim(w, 3); if (JSON.stringify(next) !== JSON.stringify(R[k].w)) { R[k].w = next; saveReads(R); } }
}
export function setAlSnapshot(w: Work | string, al: AlSnapshot | null): void { const k = typeof w === 'string' ? w : settle(w), L = lib(), e = L.e[k]; if (!e) return; if (al) e.al = al; else delete e.al; save('kt.manga.lib', L); }

/* ---------- categories ---------- */
export const categories = (): MangaCategory[] => lib().cats;
export function addCategory(name: string): MangaCategory | null { const n = name.replace(/\s+/g, ' ').trim().slice(0, 60); if (!n) return null; const L = lib(); const had = L.cats.find((c) => c.name.toLowerCase() === n.toLowerCase()); if (had) return had; const c = { id: uid(), name: n }; L.cats.push(c); save('kt.manga.lib', L); return c; }
export function renameCategory(id: string, name: string): boolean { const n = name.replace(/\s+/g, ' ').trim().slice(0, 60), L = lib(), c = L.cats.find((x) => x.id === id); if (!c || !n || L.cats.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) return false; c.name = n; return save('kt.manga.lib', L); }
/** The category goes, its works stay in the library. */
export function removeCategory(id: string): void { const L = lib(); L.cats = L.cats.filter((c) => c.id !== id); for (const e of Object.values(L.e)) if (e.cat?.includes(id)) e.cat = e.cat.filter((x) => x !== id); save('kt.manga.lib', L); }
export function orderCategories(ids: string[]): void { const L = lib(), at = (c: MangaCategory): number => { const i = ids.indexOf(c.id); return i < 0 ? 1e6 : i; }; L.cats.sort((a, b) => at(a) - at(b)); save('kt.manga.lib', L); }
export function setCategories(works: readonly (Work | string)[], ids: string[]): void { const keys = works.map((w) => (typeof w === 'string' ? w : settle(w))), L = lib(); for (const k of keys) if (L.e[k]) L.e[k].cat = [...new Set(ids)].filter((i) => L.cats.some((c) => c.id === i)); save('kt.manga.lib', L); }

/* ---------- what was chosen for a work ---------- */
const record = (R: Record<string, Read>, k: string, w: Work): Read => (R[k] ??= { at: Date.now(), ...(lib().e[k] ? {} : { w: slim(w, 3) }) });
export const choicesFor = (w: Work): Choices => reads()[settle(w)]?.c ?? {};
export function choose(w: Work, c: Choices): void { const k = settle(w), R = reads(), r = record(R, k, w); const next = { ...r.c, ...c }; for (const x of Object.keys(next) as (keyof Choices)[]) if (next[x] === undefined || (Array.isArray(next[x]) && !(next[x] as unknown[]).length)) delete next[x]; r.c = next; saveReads(R); }
/** «Always this group here»: before the others from now on, the last one said first. */
export function preferGroup(w: Work, group: string, on = true): void { const had = (choicesFor(w).preferredGroups ?? []).filter((g) => g !== group); choose(w, { preferredGroups: on ? [group, ...had] : had }); }
export const chooseLang = (w: Work, lang: Lang | undefined): void => choose(w, { lang });

/* ---------- reading ---------- */
/** (Private reading: nothing of it is noted. What he marks himself still is.) */
export const noNotes = (): boolean => getSettings().incognito === true;
export const marksOf = (w: Work): ReadMarks => new ReadMarks(reads()[settle(w)]?.m);
function changeMarks(w: Work, f: (m: ReadMarks) => void): ReadMarks { const k = settle(w), R = reads(), r = record(R, k, w), m = new ReadMarks(r.m); f(m); r.m = m.data(); r.at = Date.now(); saveReads(R); return m; }
/** The marks beside the chapters as they are listed now (see ReadMarks.follow). */
export function marksFor(w: Work, t: ChapterTable): ReadMarks { const m = marksOf(w); if (m.size && m.follow(t)) changeMarks(w, (x) => x.follow(t)); return m; }
export const setRead = (w: Work, rows: readonly ChapterRow[], on: boolean, t: ChapterTable): ReadMarks => changeMarks(w, (m) => { m.follow(t); m.mark(rows, on, t); });
/** Marked by number, before any list of its chapters is there (AniList's progress). */
export const markNumbers = (w: Work, from: number, to: number, volumes?: [number, number]): ReadMarks => changeMarks(w, (m) => { for (let n = Math.max(1, from); n <= to && n - from < 20_000; n++) m.put(`n:${n}`); if (volumes) for (let v = Math.max(1, volumes[0]); v <= volumes[1] && v < 2000; v++) m.put(`vol:${v}`); });
export function placeOf(w: Work): (Place & { done: boolean }) | null { const s = places()[settle(w)], p = place(s); return p ? { ...p, done: s.d === 1 } : null; }
function putSpot(w: Work, s: Spot): void { const k = settle(w), P = places(); P[k] = s; const R = reads(), e = lib().e; if (!e[k] && !R[k]?.w) { record(R, k, w).w = slim(w, 3); R[k].at = Date.now(); saveReads(R); } for (const x of Object.keys(P)) if (!e[x] && !R[x] && x !== k) delete P[x]; save('kt.manga.place', P); }
/** Where he is in a chapter (pages from 0). Nothing is noted in private reading. */
export function savePlace(w: Work, row: Pick<ChapterRow, 'key' | 'title'>, o: { releaseId: string; page: number; pages: number }): void {
  if (noNotes() || !(o.pages > 0)) return; putSpot(w, { k: row.key, r: o.releaseId, p: Math.max(0, Math.min(o.pages - 1, Math.floor(o.page))), n: o.pages, at: Date.now(), ...(row.title ? { t: row.title.slice(0, 80) } : {}) });
}
/** A chapter read to its end: marked, and the next one is where reading goes on. `last`: nothing comes after it. */
export function finishChapter(w: Work, row: ChapterRow, t: ChapterTable, o: { releaseId: string; pages: number; last?: boolean }): ReadMarks | null {
  if (noNotes()) return null; const m = setRead(w, [row], true, t);
  putSpot(w, { k: row.key, r: o.releaseId, p: Math.max(0, o.pages - 1), n: Math.max(1, o.pages), at: Date.now(), d: 1, ...(row.title ? { t: row.title.slice(0, 80) } : {}), ...(o.last && w.status === 'finished' ? { e: 1 as const } : {}) }); return m;
}
export interface Reading { workKey: string; work: Work; place: Place; /** That chapter is finished: the next one is opened. */ done: boolean; inLibrary: boolean }
/** What he is reading, the last opened first. What is finished whole, or was taken off the row, is left out. */
export function continueReading(o: { limit?: number; adult?: boolean; all?: boolean } = {}): Reading[] {
  const L = lib().e, R = reads(), out: Reading[] = [];
  for (const [k, s] of Object.entries(places()).sort((a, b) => b[1].at - a[1].at)) { const w = L[k]?.w ?? R[k]?.w, p = place(s); if (!w || !p || (!o.all && (s.e || s.h)) || (w.adult && !o.adult)) continue; out.push({ workKey: k, work: w, place: p, done: s.d === 1, inLibrary: !!L[k] }); if (out.length >= (o.limit ?? 30)) break; }
  return out;
}
/** Off «continue reading» until it is opened again; what was read stays. */
export function hideReading(key: string): void { const P = places(); if (P[key]) { P[key].h = 1; save('kt.manga.place', P); } }
/** Everything noted of reading a work forgotten. */
export function forgetReading(w: Work | string): void { const k = typeof w === 'string' ? w : settle(w), R = reads(), P = places(); if (R[k]) { const c = R[k].c; if (c && lib().e[k]) R[k] = { c, at: R[k].at }; else delete R[k]; saveReads(R); } if (P[k]) { delete P[k]; save('kt.manga.place', P); } }

/* ---------- joined and split by hand ---------- */
const pairs = (v: unknown): [string, string][] => (Array.isArray(v) ? v.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string')) : []);
export function handLinks(): HandLinks { const h = load<Partial<HandLinks>>('kt.manga.links', {}); return { same: pairs(h.same), apart: pairs(h.apart) }; }
const isPair = (p: readonly string[], a: string, b: string): boolean => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);
function relink(a: string, b: string, how: 'same' | 'apart' | null): void { if (a === b) return; const h = handLinks(); h.same = h.same.filter((p) => !isPair(p, a, b)); h.apart = h.apart.filter((p) => !isPair(p, a, b)); if (how) h[how].push([a, b]); save('kt.manga.links', h); }
/** «The same work»; «not the same»; and back to what is worked out by itself. (Keys, or the entries' addresses.) */
export const linkWorks = (a: string, b: string): void => relink(a, b, 'same');
export const splitWorks = (a: string, b: string): void => relink(a, b, 'apart');
export const unlinkWorks = (a: string, b: string): void => relink(a, b, null);
