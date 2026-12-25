// The manga library of a profile: the works kept and their categories; which chapters are read and where reading stopped
// — of every work, kept in the library or not —; what was chosen for a work (language, group, the reader's mode); and the
// works the user joined or split by hand. A work is found by any key it ever had, so nothing is lost when a catalogue
// answers later and gives it a better one.
import { activeId, keyFor, type ProfileKey } from '../library/profiles';
import { localSizes, setItemWithRecovery } from '../storage/recovery';
import { db, uid } from '../db';
import type { ChapterTable } from './chapters';
import { lasting } from './coverOf';
import type { LibraryChange, LibraryPort } from './keep';
import { isPrivate } from './private';
import { ReadMarks, type MarksData } from './readMarks';
import { readElsewhere } from './bookTies';
import { partsKept } from './partPlace';
import { adultOn, barsKnown, carried, chapterShown, inOneGo, isNever as never, mayShow, own, trimmed } from './policy';
import { held, ratedVersion } from './rating';
import { offKept } from './samePage';
import { cardIts, itsCover, named, parted, same, shelfOf, two, type Shelf } from './whose';
import { keysOf, type HandLinks } from './works';
import type { ChapterKey, ChapterRow, Lang, LibraryEntry, SourceRef, Work } from './types';

export interface MangaCategory { id: string; name: string }
type Choices = Partial<Pick<LibraryEntry, 'lang' | 'synopsisLang' | 'preferredGroups' | 'readerPrefs'>>;
/** What AniList's entry said when it was last seen. `id`: the entry he tracks it with; without one it only stands from before
 *  (up to 0.28.0, a backup, his list brought in) and does nothing. */
export type AlSnapshot = NonNullable<LibraryEntry['al']>;
interface Kept { w: Work; cat?: string[]; at: number; al?: AlSnapshot; /** When its catalogues said all they know of it (in hours since 1970: a thousand of these are written each time). */ f?: number }
interface Lib { v: 2; cats: MangaCategory[]; e: Record<string, Kept> }
interface Read { m?: MarksData; c?: Choices; at: number; /** Chapters marked because he read them in another work (bookTies.ts): each once, so that he can take it back. */ t?: ChapterKey[]; /** The work itself, when it is not in the library. */ w?: Work }
export interface Place { key: ChapterKey; releaseId: string; page: number; pages: number; at: number; title?: string; off?: number }
interface Spot { k: ChapterKey; r: string; p: number; n: number; /** The place within that page (samePage.ts). */ o?: number; at: number; t?: string; /** Finished. */ d?: 1; /** Finished, and nothing comes after it. */ e?: 1; /** Taken off «continue reading». */ h?: 1 }

/* ---------- the stores ---------- */
let inside: string | null = null;
/** Where a store of this profile is; the active one's, but for `libraryOf`. */
const pk = (k: ProfileKey): string => keyFor(k, inside ?? activeId());
const OTHERS = 400; // (works read without being in the library: the ones not opened for longest are let go past this)
/** The stores as they were read last, for as long as the same text stands there: a page turned asks for them several times.
 *  Whoever changes one writes it (`save`), and one that could not be written is read anew. */
const parsed = new Map<string, { raw: string; v: object }>();
// (A library of thousands is megabytes of text, and one page's drawing asks for it dozens of times: text that long is taken
// out of the storage once in a run of the code, not at each question. Only `save` and `changeLibrary` write it. And the text
// just read is the one kept to compare with, in place of an equal one that was written: the same text is known at once, two
// alike are read through to the end, megabytes at every question.)
const LONG = 100_000; const turn = new Map<string, string>();
function text(k: string): string | null {
  const had = turn.get(k); if (had !== undefined) return had; const raw = localStorage.getItem(k);
  if (raw && raw.length > LONG) { if (!turn.size) queueMicrotask(() => turn.clear()); turn.set(k, raw); } return raw;
}
function load<T extends object>(key: ProfileKey, empty: T): T {
  const k = pk(key); let raw: string | null = null; try { raw = text(k); if (!raw) return empty; const had = parsed.get(k); if (had?.raw === raw) { had.raw = raw; return had.v as T; } const v = JSON.parse(raw) as T; if (v && typeof v === 'object' && !Array.isArray(v)) { parsed.set(k, { raw, v }); return v; } } catch { /* below */ }
  // (Not readable: put aside before anything is written over it.)
  if (raw) try { if (!localStorage.getItem(`${k}.broken`)) localStorage.setItem(`${k}.broken`, raw); } catch { /* full */ }
  return empty;
}
const save = (key: ProfileKey, v: object): boolean => { const k = pk(key), raw = JSON.stringify(v), ok = setItemWithRecovery(k, raw); turn.delete(k); if (key === 'kt.manga.lib' || key === 'kt.manga.links') shelved = null; if (ok) parsed.set(k, { raw, v }); else parsed.delete(k); try { window.dispatchEvent(new CustomEvent('kt-manga-lib', { detail: { store: key, ok } })); } catch { /* no page */ } return ok; };
const sound = new WeakSet<object>(); // (lists looked through already: what is put in after that is the app's own)
const lib = (): Lib => {
  const l = load<Partial<Lib>>('kt.manga.lib', {}); const e = l.e && typeof l.e === 'object' ? l.e : {}; if (!sound.has(e)) { for (const k of Object.keys(e)) if (!e[k]?.w?.key || !Array.isArray(e[k].w.titles)) delete e[k]; sound.add(e); }
  // (Of works taken apart before the second version one may have the address of the other's cover: it goes, unless it names the work itself.)
  if (l.v !== 2) { l.v = 2; const no = new Set(handLinks().apart.flat()); if (no.size) for (const x of Object.values(e)) { const k = keysOf(x.w); if (x.w.cover && !k.includes(named(x.w.cover) ?? '') && k.some((y) => no.has(y))) { const { cover: _c, ...w } = x.w; x.w = w; } } }
  return { v: 2, cats: Array.isArray(l.cats) ? l.cats.filter((c) => c?.id && typeof c.name === 'string') : [], e };
};
const reads = (): Record<string, Read> => load<Record<string, Read>>('kt.manga.read', {});
const places = (): Record<string, Spot> => load<Record<string, Spot>>('kt.manga.place', {});
const saveReads = (r: Record<string, Read>): boolean => { const e = lib().e, loose = Object.keys(r).filter((k) => !e[k]); if (loose.length > OTHERS) for (const k of loose.sort((a, b) => r[a].at - r[b].at).slice(0, loose.length - OTHERS)) delete r[k]; return save('kt.manga.read', r); };

/** What is kept of a work in the page's own storage: enough to list, find and open it; the rest is in the database. */
function slim(w: Work, names = 14): Work {
  const main = w.titles.filter((t) => t.kind === 'main'), titles = [...main, ...w.titles.filter((t) => t.kind !== 'main')].slice(0, Math.max(names, 3)); const { relations: _r, banner: _b, tags: _t, books: _v, ...rest } = w;
  const cover = lasting(w.cover); if (cover) rest.cover = cover; else delete rest.cover; // (What the engine signed is good for an hour; the address behind it stays.)
  const parts = partsKept(w); return { ...rest, titles, synopses: [], ...(parts?.length ? { parts } : {}), ...(w.genres ? { genres: w.genres.slice(0, 12) } : {}) };
}
const FULL = 'mgl:work:';
const keepFull = (w: Work): void => { void db.setMeta(FULL + w.key, w).catch(() => undefined); };
/** The whole of it; which cover is its own (`fit`) and whom it is for is only the card's to say: this may be from a time when another work stood on it too. */
const wider = (had: Work, card: Work | undefined): Work => { const w = carried(had, card); return card ? { ...w, cover: card.cover, adult: card.adult, adultFrom: card.adultFrom, rating: card.rating, young: card.young } : w; };
/** Everything known of a work of the library, as it was when last opened: its page offline. Null also for one that may not be
 *  shown now (`all`: that one too, as for mangaLibrary). */
export async function fullWork(key: string, o: { all?: boolean } = {}): Promise<Work | null> { const had = await db.getMeta<Work>(FULL + key).catch(() => undefined), was = lib().e[key]?.w, w = had?.key ? wider(had, was) : was; return !w ? null : o.all ? w : here(w) ? trimmed(w) : null; }

/** The same by any key it has, but null when only its card is here: its page has to ask first. */
export async function wholeWork(any: string): Promise<Work | null> { const L = lib().e, key = L[any] ? any : own.keys().has(any) ? Object.keys(L).find((k) => keysKept(L[k].w).includes(any)) : undefined, e = key && L[key]; if (!e) return null; const had = await db.getMeta<Work>(FULL + key).catch(() => undefined), w = had?.key ? wider(had, e.w) : null; return w && here(w) ? trimmed(w) : null; }
/** When its catalogues were last asked for everything (0: never, or it is not in the library), and that they were just now. */
export const askedAt = (key: string): number => (lib().e[key]?.f ?? 0) * 36e5;
export function askedNow(key: string, at = Date.now()): void { const L = lib(), e = L.e[key]; if (!e) return; const f = at > 0 ? Math.floor(at / 36e5) : undefined; if (e.f === f) return; if (f) e.f = f; else delete e.f; save('kt.manga.lib', L); }
/** Taken out a moment ago, and it may come back: nothing of these is swept away yet (tidy.ts). */
export const leaving = new Set<string>();

/* ---------- which card has what (whose.ts) ---------- */
let shelved: { of: string; at: number; raw: (string | null)[]; s: Shelf } | null = null;
/** The cards of this profile, those too that may not be shown now, and which keys he said are two works. (Asked for every row
 *  that comes: looked at again now and then, for another window's writing.) */
export function shelf(): Shelf {
  const of = [inside ?? activeId(), adultOn(), ratedVersion(), barsKnown()].join(), was = shelved?.of === of ? shelved : null, now = Date.now(); if (was && Math.abs(now - was.at) < 2000) return was.s;
  const raw = (['kt.manga.lib', 'kt.manga.links'] as const).map((k) => { try { return text(pk(k)); } catch { return null; } }); if (was && raw.every((x, i) => x === was.raw[i])) { was.at = now; return was.s; }
  shelved = { of, at: now, raw, s: shelfOf(Object.entries(lib().e).map(([k, e]) => [k, e.w] as const), handLinks(), trimmed, keysKept) }; return shelved.s;
}
/** As it is written on its card. The address of a cover stays only if the card has the entry it came from: `from`, the works it
 *  may have come with, the first before the next. And what an old page still has of a work that he parted from this one is
 *  not taken over from it; but what stands on a card that he says is this same work is, whatever he said of single entries of the
 *  two before (one of them may not even be in sight now). `was`: the cards it is made of. */
function fit(key: string, w: Work, was: readonly (Work | undefined)[], from = was): Work {
  const S = shelf(), had = new Set([key, ...was.flatMap((x) => (x ? keysOf(x) : []))]), no = new Set([key, ...was.flatMap((x) => (x ? cardIts(S, key, x).keys : []))].flatMap((k) => [...(S.apart.get(k) ?? [])]).filter((k) => !had.has(k))), yes = (k: string): boolean => !two(S, key, k) && same(S, key, k), refs = w.sourceRefs.filter((r) => { const k = srcKey(r), at = S.at.get(k); return had.has(k) || yes(k) || at?.some(yes) || !(no.has(k) || (at && at.every((c) => no.has(c)))); });
  const next = refs.length === w.sourceRefs.length ? w : { ...w, sourceRefs: refs }, cover = itsCover(cardIts(S, key, next), from.filter((x) => lasting(x?.cover))); if (cover === next.cover) return next; const { cover: _c, ...rest } = next; return cover ? { ...rest, cover } : rest;
}
const srcKey = (r: SourceRef): string => `src:${r.sourceId}|${r.url}`;
/** What was learnt of who these are for, while their covers were looked for, is said of those too. */
const marks = (from: string[], to: string[], open = false): void => { void import('./coverOf').then((m) => m.carryWho(from, to, open)).catch(() => undefined); };

/* ---------- one work, whatever key it had ---------- */
/** Two works AniList itself tells apart are never taken for one, whatever else they share. */
const mayBe = (a: Work | undefined, w: Work): boolean => !a?.ids?.al || !w.ids.al || a.ids.al === w.ids.al;
/** (A work kept is put in whole, never changed in place.) */
const kept = new WeakMap<Work, string[]>(); const keysKept = (w: Work): string[] => { let l = kept.get(w); if (!l) kept.set(w, (l = keysOf(w))); return l; };
/** Which of the works kept go by a key, in the order they are kept: made anew when one of the two stores was written. */
let index: { of: readonly unknown[]; by: Map<string, [at: number, key: string, work: Work][]> } | null = null;
function byKey(l: Lib['e'], r: Record<string, Read>): NonNullable<typeof index>['by'] {
  const of = [l, r, parsed.get(pk('kt.manga.lib')), parsed.get(pk('kt.manga.read'))]; if (index?.of.every((x, i) => x === of[i])) return index.by;
  const by: NonNullable<typeof index>['by'] = new Map(); let at = 0; const put = (k: string, o: Work | undefined): void => { at++; if (o?.key) for (const y of keysKept(o)) { const had = by.get(y); if (had) had.push([at, k, o]); else by.set(y, [[at, k, o]]); } };
  for (const k in l) put(k, l[k].w); for (const k in r) put(k, r[k].w); index = { of, by }; return by;
}
function keysHeld(w: Work): string[] {
  const l = lib().e, r = reads(), p = places(), mine = new Set(keysOf(w)); const out = new Set<string>();
  for (const k of mine) if ((l[k] || r[k] || p[k]) && mayBe(l[k]?.w ?? r[k]?.w, w)) out.add(k);
  const by = byKey(l, r), found = [...mine].flatMap((y) => by.get(y) ?? []); if (found.length > 1) found.sort((a, b) => a[0] - b[0]); for (const [, k, o] of found) if (!out.has(k) && mayBe(o, w)) out.add(k);
  // (Two that he parted stay two, also when an old page of the one still has what is the other's now: the card that has its own key says which. Is it on none, none is its of which he said that anything of it is another work's.)
  const S = shelf(); if (S.apart.size && out.size) {
    const its = [w.key], no = (k: string): boolean => its.some((x) => two(S, x, k)), at = [...out].map((k) => { const o = l[k]?.w ?? r[k]?.w; return { k, all: [k, ...(o ? keysKept(o) : [])] }; });
    for (const { k, all } of at.sort((a, b) => Number(b.all.includes(w.key)) - Number(a.all.includes(w.key)) || order(a.k) - order(b.k))) { const left = [...mine].filter((x) => !no(x)), by = left.find((x) => all.includes(x)); if (no(k) || !by || parted(S, left, by, k)) out.delete(k); else its.push(k); }
  }
  return [...out];
}
const order = (k: string): number => ['al:', 'md:', 'mb:'].findIndex((x) => k.startsWith(x)) >>> 0;
/** Everything kept of this work brought under one key; what was kept under several is joined. Its key of now, unless it is kept
 *  under one that says as much or more: two pages may hold the same work, one from before a catalogue knew it, and each
 *  would take it back from the other for ever (a change is told at once, and whoever hears of it asks again). */
function settle(w: Work): string {
  const all = keysHeld(w); if (!all.some((k) => k !== w.key)) return w.key;
  const to = all.reduce((a, b) => (order(b) < order(a) || (order(b) === order(a) && a === w.key && !all.includes(a)) ? b : a), w.key), held = all.filter((k) => k !== to); if (!held.length) return to;
  if (to !== w.key) w = under(w, to, lib().e[to]?.w ?? reads()[to]?.w);
  const L = lib(), R = reads(), P = places(); let inL = false, inR = false, inP = false;
  for (const k of held) {
    const e = L.e[k], had = L.e[w.key]; if (e) { inL = true; delete L.e[k]; L.e[w.key] = had ? { ...e, ...had, cat: [...new Set([...(had.cat ?? []), ...(e.cat ?? [])])], at: Math.min(had.at, e.at), al: !had.al?.id && e.al?.id ? e.al : had.al ?? e.al } : e; w = fit(w.key, carried(carried(w, had?.w), e.w), [had?.w, e.w], [w, had?.w, e.w]); L.e[w.key].w = slim(w); if (!keysOf(w).includes(k)) marks([k], [w.key]); }
    const r = R[k], old = R[w.key]; if (r) { inR = true; delete R[k]; if (!old) R[w.key] = r; else { const m = new ReadMarks(old.m); m.join(new ReadMarks(r.m)); const t = [...new Set([...(old.t ?? []), ...(r.t ?? [])])]; R[w.key] = { ...r, ...old, m: m.data(), ...(t.length ? { t } : {}), c: { ...r.c, ...old.c }, at: Math.max(r.at, old.at) }; } }
    const s = P[k], now = P[w.key]; if (s) { inP = true; delete P[k]; if (!now || now.at < s.at) P[w.key] = s; }
  }
  if (inL) { if (R[w.key]?.w && L.e[w.key]) { delete R[w.key].w; inR = true; } save('kt.manga.lib', L); keepFull(w); } if (inR) saveReads(R); if (inP) save('kt.manga.place', P);
  return w.key;
}
/** The work as it is kept at `k` (settle): what a page knows of it under a lesser key is not written over the better card. */
const under = (w: Work, k: string, was: Work | undefined): Work => (k === w.key ? w : { ...(was ?? w), key: k, sourceRefs: !was ? w.sourceRefs : [...was.sourceRefs, ...w.sourceRefs.filter((r) => !was.sourceRefs.some((x) => x.sourceId === r.sourceId && x.url === r.url))] });
const place = (s: Spot | undefined): Place | undefined => (s?.k ? { key: s.k, releaseId: s.r, page: s.p, pages: s.n, at: s.at, ...(s.o ? { off: s.o } : {}), ...(s.t ? { title: s.t } : {}) } : undefined);
function entry(k: string, e: Kept, r: Read | undefined, s: Spot | undefined): LibraryEntry {
  const last = place(s); return { workKey: k, work: e.w, category: [...(e.cat ?? [])], preferredGroups: [...(r?.c?.preferredGroups ?? [])], ...(r?.c?.lang ? { lang: r.c.lang } : {}), ...(r?.c?.synopsisLang ? { synopsisLang: r.c.synopsisLang } : {}), ...(r?.c?.readerPrefs ? { readerPrefs: { ...r.c.readerPrefs } } : {}), readKeys: new ReadMarks(r?.m).keys(), ...(last ? { last } : {}), ...(e.al ? { al: e.al } : {}), addedAt: e.at };
}

/* ---------- the library ---------- */
export type LibrarySort = 'read' | 'added' | 'title';
/** (His own: whatever he always leaves out elsewhere stays here.) */
const here = (w: Work, s?: Spot): boolean => mayShow({ ...w, mine: true }, 'library') && chapterShown(w, s?.t);
// (Asked for every list and every answer of a search: read anew only when the store has changed.)
let ownAt: { raw: string | null; keys: ReadonlySet<string> } | null = null;
own.keys = () => { let raw: string | null = null; try { raw = text(pk('kt.manga.lib')); } catch { /* none */ } if (!ownAt || ownAt.raw !== raw) ownAt = { raw, keys: new Set(Object.entries(lib().e).flatMap(([k, e]) => [k, ...keysOf(e.w)])) }; return ownAt.keys; };
held.works = () => [...everything().all.map((e) => ({ work: e.work, at: Math.max(e.last?.at ?? 0, e.addedAt) })), ...libraryOf().beside().map((r) => ({ work: r.work, at: r.at }))];
/** The works kept: of one category (`''`: in none), sorted. `all`: also those that may not be shown now (policy.ts) — for
 *  what is done to every work (progress, a backup, moving a store), never for a list, a count or a message. */
export function mangaLibrary(o: { category?: string; sort?: LibrarySort; all?: boolean } = {}): LibraryEntry[] {
  // (The entries are those in hand, the same for whoever asks: a list of them is one's own, what is in them is not to be changed.)
  const all = (o.all ? everything() : whole()).all.filter((e) => o.category === undefined || (o.category ? e.category.includes(o.category) : !e.category.length)); if (o.sort === 'added') return all; const name = (e: LibraryEntry): string => e.work.titles[0]?.text ?? '';
  return all.sort((a, b) => (o.sort === 'title' ? name(a).localeCompare(name(b)) : Math.max(b.last?.at ?? 0, b.addedAt) - Math.max(a.last?.at ?? 0, a.addedAt)) || b.addedAt - a.addedAt);
}
/** Read from the stores, the last added first. A page turned, a chapter marked write a store: only the works whose own
 *  part of it changed are made anew (what is kept of a work is put in whole, never changed in place). */
const made = new Map<boolean, { sig: string; m: Map<string, { of: readonly unknown[]; x: LibraryEntry | null }> }>();
function readAll(all: boolean): LibraryEntry[] {
  const L = lib(), R = reads(), P = places(), ids = new Set(L.cats.map((c) => c.id)); const out: LibraryEntry[] = []; const sig = [inside ?? activeId(), ...(all ? [] : [adultOn(), ratedVersion(), barsKnown()]), ...ids].join('\n');
  const was = made.get(all), old = was?.sig === sig ? was.m : null, m: NonNullable<typeof was>['m'] = new Map();
  inOneGo(() => { for (const [k, e] of Object.entries(L.e)) {
    const r = R[k], s = P[k], of = [e.w, e.cat, e.at, e.al, r?.m, r?.c, s]; let had = old?.get(k);
    if (!had?.of.every((y, i) => y === of[i])) { const x = all || here(e.w, s) ? entry(k, all ? e : { ...e, w: trimmed(e.w) }, r, s) : null; if (x) x.category = x.category.filter((c) => ids.has(c)); had = { of, x }; }
    m.set(k, had!); if (had!.x) out.push(had!.x);
  } });
  made.set(all, { sig, m }); return out.sort((a, b) => b.addedAt - a.addedAt);
}
export function libraryEntry(w: Work | string): LibraryEntry | null { const k = typeof w === 'string' ? w : settle(w); const e = lib().e[k]; return e ? entry(k, { ...e, w: trimmed(e.w) }, reads()[k], places()[k]) : null; }
export function addToLibrary(w: Work, category: string[] = []): LibraryEntry {
  if (never(w)) return entry(w.key, { w: slim(w), at: Date.now() }, undefined, undefined);
  const k = settle(w), L = lib(), R = reads(), was = L.e[k]?.w ?? R[k]?.w; w = fit(k, carried(under(w, k, was), was), [was], k === w.key ? [w, was] : [was, w]); L.e[k] = { ...L.e[k], w: slim(w), at: L.e[k]?.at ?? Date.now(), ...(category.length ? { cat: [...new Set([...(L.e[k]?.cat ?? []), ...category])] } : {}) };
  save('kt.manga.lib', L); if (R[k]?.w) { delete R[k].w; saveReads(R); } keepFull(w); void import('./coverOf').then((m) => m.covers()).then((C) => C.want({ key: k, work: w, lib: true }, () => undefined, 2).done).catch(() => undefined);
  // (Read before it was kept, as a backup told: its marks come along.)
  const id = inside ?? activeId(); void import('./seen').then((m) => m.wake(w, id)).catch(() => undefined);
  return entry(k, L.e[k], R[k], places()[k]);
}
/** A minute after they left this library — until then it can be taken back —, their covers and facts go, unless another
 *  profile's library has the work: those are kept once for all of them. Answers how to stop that. */
function leave(keys: readonly string[]): () => void {
  const back = (): void => { for (const k of keys) leaving.delete(k); }; for (const k of keys) leaving.add(k);
  const t = setTimeout(() => { back(); void Promise.all([import('./tidy'), import('./covers')]).then(([T, C]) => { T.mineAgain(); const ours = T.oursNow(); for (const k of keys) if (!ours(`mgc:${k}`)) { void C.dropCover(k); void db.deleteMeta(FULL + k).catch(() => undefined); } }).catch(() => undefined); }, 60_000); (t as unknown as { unref?: () => void }).unref?.();
  return () => { clearTimeout(t); back(); };
}
/** Taken out of the library; what was read stays. Answers how to put it back as it was. */
export function removeFromLibrary(w: Work | string): () => void {
  const k = typeof w === 'string' ? w : settle(w), L = lib(), e = L.e[k]; if (!e) return () => undefined; delete L.e[k]; save('kt.manga.lib', L);
  const R = reads(); if (R[k] || places()[k]) { R[k] = { ...(R[k] ?? { at: Date.now() }), w: slim(e.w, 3) }; saveReads(R); }
  const stay = leave([k]);
  return () => { stay(); const N = lib(); N.e[k] = e; save('kt.manga.lib', N); const r = reads(); if (r[k]?.w) { delete r[k].w; saveReads(r); } };
}
/** Newer facts of a work he keeps or reads: its card here follows, under its best key. */
export function refreshWork(w: Work): void {
  const k = settle(w), L = lib(), e = L.e[k]; if (e) { w = fit(k, carried(under(w, k, e.w), e.w), [e.w], k === w.key ? [w, e.w] : [e.w, w]); const next = slim(w); if (JSON.stringify(next) !== JSON.stringify(e.w)) { e.w = next; save('kt.manga.lib', L); } keepFull(w); return; }
  const R = reads(); if (R[k]?.w) { const next = slim(carried(under(w, k, R[k].w), R[k].w), 3); if (JSON.stringify(next) !== JSON.stringify(R[k].w)) { R[k].w = next; saveReads(R); } }
}
/** What was found out in the background (fill.ts), put on the cards of these works in one write, each under the key it has;
 *  what changed here meanwhile stays. In a large library fewer names stand on the card (all of them are in the database).
 *  The last of the room is not for it (it is for what he reads and sets): then only what a list needs — who it is for, its
 *  numbers, its cover — is put on the card. False: there is no room for that either. */
const ROOM = 4_600_000; // (of the 5,242,880 characters a page may keep)
/** A number the card had when it was asked about (`then`) may have been put right; one it has got since, from another card it was joined with, stays. */
const numbers = (now: Work['ids'], told: Work['ids'], then = now): Work['ids'] => { const md = [...new Set([...(now.md ?? []).filter((x) => !then.md?.includes(x)), ...(told.md ?? [])])]; return { ...told, ...Object.fromEntries((['al', 'mal', 'mb', 'mu', 'kt'] as const).filter((f) => now[f] !== undefined && now[f] !== then[f]).map((f) => [f, now[f]])), ...(md.length ? { md } : {}) }; };
export function fillWorks(list: readonly { key: string; work: Work; ids?: Work['ids'] }[]): boolean {
  const L = lib(), R = reads(), n = Object.keys(L.e).length, names = n > 2000 ? 4 : n > 800 ? 7 : 14; let l = false, r = false; const full: Work[] = [], before = new Map<string, Work>();
  for (const { key, work, ids } of list) {
    const e = L.e[key], was = e?.w ?? R[key]?.w; if (!was) continue; const has = new Set(work.sourceRefs.map((x) => `${x.sourceId}|${x.url}`));
    const w = fit(key, carried({ ...work, key: was.key, ids: numbers(was.ids, work.ids, ids), sourceRefs: [...was.sourceRefs.filter((x) => !has.has(`${x.sourceId}|${x.url}`)), ...work.sourceRefs] }, was), [was], [work, was]), next = slim(w, e ? names : 3); if (e) full.push(w);
    if (JSON.stringify(next) === JSON.stringify(was)) continue; if (e) { before.set(key, was); e.w = next; l = true; } else { R[key].w = next; r = true; }
  }
  if (l) {
    const now = localStorage.getItem(pk('kt.manga.lib'))?.length ?? 0, more = JSON.stringify(L).length - now;
    if (more > 0 && localSizes().reduce((s, x) => s + x.size, 0) + more > ROOM) for (const [key, was] of before) { const now = L.e[key].w, { ids, rating, adult, adultFrom, young, cover } = now; L.e[key].w = JSON.parse(JSON.stringify(fit(key, { ...was, ids, rating, adult, adultFrom, young, cover }, [was], [now, was]))) as Work; }
  }
  const ok = (!l || save('kt.manga.lib', L)) && (!r || saveReads(R)); void (async () => { for (const w of full) await db.setMeta(FULL + w.key, w); })().catch(() => undefined); return ok;
}
/** Where a work was found at the extensions, added to what is kept of it (`not`: «extension|address» taken out again); the
 *  rest of it stays as it is. The check for new chapters asks these and no others. (Who found them has only the library's
 *  short card at hand: written over the whole, it would take its synopsis and its related works with it. And its page may stand
 *  under another key than its card, till a catalogue has answered.) */
export async function addEntries(key: string, refs: readonly SourceRef[], not: readonly string[] = []): Promise<void> {
  const more = (w: Work): Work | null => {
    const had = w.sourceRefs.filter((r) => !not.includes(`${r.sourceId}|${r.url}`)), is = (a: SourceRef) => (b: SourceRef): boolean => a.sourceId === b.sourceId && a.url === b.url;
    const next = [...had.map((r) => { const now = refs.find(is(r)), part = !r.part && now?.part, sure = now?.sure; return part || (sure !== undefined && sure !== r.sure) ? { ...r, ...(part ? { part } : {}), ...(sure !== undefined ? { sure } : {}) } : r; }), ...refs.filter((r, i) => !had.some(is(r)) && refs.findIndex(is(r)) === i)];
    const x = fit(key, { ...w, sourceRefs: next }, [w]); return x.sourceRefs.length === w.sourceRefs.length && x.sourceRefs.every((r, i) => r === w.sourceRefs[i]) ? null : x;
  };
  const L = lib(), R = reads(); if (!L.e[key] && !R[key]?.w) key = shelf().at.get(key)?.[0] ?? key; const was = L.e[key]?.w ?? R[key]?.w; if (!was) return; const w = more(was);
  if (w) { const parts = partsKept(w), next = parts?.length && !w.parts ? { ...w, parts } : w; if (L.e[key]) { L.e[key].w = next; save('kt.manga.lib', L); } else { R[key].w = next; saveReads(R); } }
  const full = await db.getMeta<Work>(FULL + key).catch(() => undefined), all = full?.key ? more(full) : null; if (all) keepFull(all);
}
/** They say the same: nothing has to be written. */
export const sameSnapshot = (a: AlSnapshot | null | undefined, b: AlSnapshot | null | undefined): boolean => (!a && !b) || (!!a && !!b && (['id', 'status', 'progress', 'progressVolumes'] as const).every((k) => a[k] === b[k]) && (['title', 'status', 'chapters', 'volumes'] as const).every((k) => a.of?.[k] === b.of?.[k]));
export function setAlSnapshot(w: Work | string, al: AlSnapshot | null): void { const k = typeof w === 'string' ? w : settle(w), L = lib(), e = L.e[k]; if (!e || sameSnapshot(e.al, al)) return; if (al) e.al = al; else delete e.al; save('kt.manga.lib', L); }

/* ---------- categories ---------- */
/** Without one whose every work may not be shown now: its name would tell of them. (`all`: that one too.) */
export function categories(o: { all?: boolean } = {}): MangaCategory[] { const L = lib(), seen = o.all ? null : whole().cats; return L.cats.filter((c) => !seen || seen.has(c.id) || !hiddenCat(L, c.id)).map((c) => ({ ...c })); }
const hiddenCat = (L: Lib, id: string): boolean => { let n = 0; for (const e of Object.values(L.e)) if (e.cat?.includes(id)) { if (here(e.w)) return false; n++; } return n > 0; };
export function addCategory(name: string): MangaCategory | null { const n = name.replace(/\s+/g, ' ').trim().slice(0, 60); if (!n) return null; const L = lib(); const had = L.cats.find((c) => c.name.toLowerCase() === n.toLowerCase() && !hiddenCat(L, c.id)); if (had) return had; const c = { id: uid(), name: n }; L.cats.push(c); save('kt.manga.lib', L); return c; }
export function renameCategory(id: string, name: string): boolean { const n = name.replace(/\s+/g, ' ').trim().slice(0, 60), L = lib(), c = L.cats.find((x) => x.id === id); if (!c || !n || L.cats.some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase() && !hiddenCat(L, x.id))) return false; c.name = n; return save('kt.manga.lib', L); }
/** The category goes, its works stay in the library. Answers how to bring it back: the same one, in its place, with every
 *  work it had — those too that may not be shown just now. */
export function removeCategory(id: string): () => void {
  const L = lib(), at = L.cats.findIndex((c) => c.id === id), was = L.cats[at]; if (!was) return () => undefined; const had = Object.keys(L.e).filter((k) => L.e[k].cat?.includes(id));
  L.cats = L.cats.filter((c) => c.id !== id); for (const k of had) L.e[k].cat = L.e[k].cat!.filter((x) => x !== id); save('kt.manga.lib', L);
  return () => { const N = lib(); if (N.cats.some((c) => c.id === id)) return; N.cats.splice(at, 0, was); for (const k of had) if (N.e[k]) N.e[k].cat = [...(N.e[k].cat ?? []), id]; save('kt.manga.lib', N); };
}
/** (One that is hidden just now keeps its place.) */
export function orderCategories(ids: string[]): void { const L = lib(), at = (c: MangaCategory): number => { const i = ids.indexOf(c.id); return i < 0 ? 1e6 : i; }, seen = L.cats.filter((c) => !hiddenCat(L, c.id)), order = [...seen].sort((a, b) => at(a) - at(b)); L.cats = L.cats.map((c) => (seen.includes(c) ? order.shift()! : c)); save('kt.manga.lib', L); }
export function setCategories(works: readonly (Work | string)[], ids: string[]): void { const keys = works.map((w) => (typeof w === 'string' ? w : settle(w))), L = lib(); for (const k of keys) if (L.e[k]) L.e[k].cat = [...new Set(ids)].filter((i) => L.cats.some((c) => c.id === i)); save('kt.manga.lib', L); }

/* ---------- what was chosen for a work ---------- */
const record = (R: Record<string, Read>, k: string, w: Work): Read => (R[k] ??= { at: Date.now(), ...(lib().e[k] ? {} : { w: slim(under(w, k, undefined), 3) }) });
export const choicesFor = (w: Work): Choices => ({ ...reads()[settle(w)]?.c });
export function choose(w: Work, c: Choices): void { if (never(w)) return; const k = settle(w), R = reads(), r = record(R, k, w); const next = { ...r.c, ...c }; for (const x of Object.keys(next) as (keyof Choices)[]) if (next[x] === undefined || (Array.isArray(next[x]) && !(next[x] as unknown[]).length)) delete next[x]; r.c = next; saveReads(R); }
/** «Always this group here»: before the others from now on, the last one said first. */
export function preferGroup(w: Work, group: string, on = true): void { const had = (choicesFor(w).preferredGroups ?? []).filter((g) => g !== group); choose(w, { preferredGroups: on ? [group, ...had] : had }); }
export const chooseLang = (w: Work, lang: Lang | undefined): void => choose(w, { lang });

/* ---------- reading ---------- */
/** (Private reading, everywhere or of this work or source: nothing of it is noted. What he marks himself still is.) */
export const noNotes = (w?: Work, release?: string): boolean => isPrivate(w, release);
export const marksOf = (w: Work): ReadMarks => new ReadMarks(reads()[settle(w)]?.m);
function changeMarks(w: Work, f: (m: ReadMarks) => void): ReadMarks { if (never(w)) return new ReadMarks(); const k = settle(w), R = reads(), r = record(R, k, w), m = new ReadMarks(r.m); f(m); r.m = m.data(); r.at = Date.now(); saveReads(R); return m; }
/** The marks beside the chapters as they are listed now (see ReadMarks.follow). */
export function marksFor(w: Work, t: ChapterTable): ReadMarks { const m = marksOf(w); if (m.size && m.follow(t)) changeMarks(w, (x) => x.follow(t)); return m; }
/** What he read of it in another work — a story in the book it is in too, a book's story on its own — is read here. */
export function takeTies(w: Work, t: ChapterTable): boolean {
  if (!t.rows.length || never(w) || noNotes(w)) return false; const k = settle(w), R = reads(), L = lib().e; const others = Object.entries(R).flatMap(([x, r]) => { const o = L[x]?.w ?? r.w; return x !== k && r.m && o ? [{ work: o, marks: new ReadMarks(r.m) }] : []; });
  const had = new Set(R[k]?.t), fresh = readElsewhere(w, t, others).filter((r) => !had.has(r.key)); if (!fresh.length) return false;
  setRead(w, fresh, true, t); const now = reads(); if (now[k]) { now[k].t = [...had, ...fresh.map((r) => r.key)]; saveReads(now); } return true;
}
/** `some`: `t` is not all of its chapters, so nothing is read off the place a chapter has in it. */
export const setRead = (w: Work, rows: readonly ChapterRow[], on: boolean, t: ChapterTable, some = false): ReadMarks => changeMarks(w, (m) => { if (!some) m.follow(t); m.mark(rows, on, t); });
/** Marked by number, before any list of its chapters is there (AniList's progress). */
export const markNumbers = (w: Work, from: number, to: number, volumes?: [number, number]): ReadMarks => changeMarks(w, (m) => { for (let n = Math.max(1, from); n <= to && n - from < 20_000; n++) m.put(`n:${n}`); if (volumes) for (let v = Math.max(1, volumes[0]); v <= volumes[1] && v < 2000; v++) m.put(`vol:${v}`); });
export function placeOf(w: Work): (Place & { done: boolean }) | null { const s = places()[settle(w)], p = place(s); return p ? { ...p, done: s.d === 1 } : null; }
function putSpot(w: Work, s: Spot): void { if (never(w)) return; const k = settle(w), P = places(); P[k] = s; const R = reads(), e = lib().e; if (!e[k] && !R[k]?.w) { record(R, k, w).w = slim(under(w, k, undefined), 3); R[k].at = Date.now(); saveReads(R); } for (const x of Object.keys(P)) if (!e[x] && !R[x] && x !== k) delete P[x]; save('kt.manga.place', P); }
/** Where he is in a chapter (pages from 0). Nothing is noted in private reading. */
export function savePlace(w: Work, row: Pick<ChapterRow, 'key' | 'title'>, o: { releaseId: string; page: number; pages: number; off?: number }): void {
  if (noNotes(w, o.releaseId) || !(o.pages > 0)) return; putSpot(w, { k: row.key, r: o.releaseId, p: Math.max(0, Math.min(o.pages - 1, Math.floor(o.page))), n: o.pages, ...offKept(o.off), at: Date.now(), ...(row.title ? { t: row.title.slice(0, 80) } : {}) });
}
/** A chapter read to its end: marked, and the next one is where reading goes on. `last`: nothing comes after it. */
export function finishChapter(w: Work, row: ChapterRow, t: ChapterTable, o: { releaseId: string; pages: number; last?: boolean }): ReadMarks | null {
  if (noNotes(w, o.releaseId)) return null; const m = setRead(w, [row], true, t);
  putSpot(w, { k: row.key, r: o.releaseId, p: Math.max(0, o.pages - 1), n: Math.max(1, o.pages), at: Date.now(), d: 1, ...(row.title ? { t: row.title.slice(0, 80) } : {}), ...(o.last && w.status === 'finished' ? { e: 1 as const } : {}) }); return m;
}
export interface Reading { workKey: string; work: Work; place: Place; /** That chapter is finished: the next one is opened. */ done: boolean; inLibrary: boolean }
/** What he is reading, the last opened first. What is finished whole, or was taken off the row, is left out (`all`: is in it
 *  too), and so is what may not be shown now. */
export function continueReading(o: { limit?: number; all?: boolean } = {}): Reading[] {
  const L = lib().e, R = reads(), out: Reading[] = [];
  for (const [k, s] of Object.entries(places()).sort((a, b) => b[1].at - a[1].at)) { const w = L[k]?.w ?? R[k]?.w, p = place(s); if (!w || !p || (!o.all && (s.e || s.h)) || !here(w, s)) continue; out.push({ workKey: k, work: trimmed(w), place: p, done: s.d === 1, inLibrary: !!L[k] }); if (out.length >= (o.limit ?? 30)) break; }
  return out;
}
/** Off «continue reading» until it is opened again (or `off` is taken back); what was read stays. */
export function hideReading(key: string, off = true): void { const P = places(); if (P[key]) { if (off) P[key].h = 1; else delete P[key].h; save('kt.manga.place', P); } }
/** Everything noted of reading a work forgotten. */
export function forgetReading(w: Work | string): void { const k = typeof w === 'string' ? w : settle(w), R = reads(), P = places(); if (R[k]) { const c = R[k].c; if (c && lib().e[k]) R[k] = { c, at: R[k].at }; else delete R[k]; saveReads(R); } if (P[k]) { delete P[k]; save('kt.manga.place', P); } }

/* ---------- joined and split by hand ---------- */
const pairs = (v: unknown): [string, string][] => (Array.isArray(v) ? v.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string')) : []);
export function handLinks(): HandLinks { const h = load<Partial<HandLinks>>('kt.manga.links', {}); return { same: pairs(h.same), apart: pairs(h.apart) }; }
const isPair = (p: readonly string[], a: string, b: string): boolean => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);
function relink(a: string, b: string, how: 'same' | 'apart' | null): void {
  if (a === b) return; const h = handLinks(); h.same = h.same.filter((p) => !isPair(p, a, b)); h.apart = h.apart.filter((p) => !isPair(p, a, b)); if (how) h[how].push([a, b]);
  // (That it is for adults may be written down of the card they stood on together, not of the one it is.)
  if (how === 'apart') { const { at } = shelf(); for (const c of at.get(a) ?? []) if (at.get(b)?.includes(c)) marks([c], [a, b].filter((k) => k !== c), true); } save('kt.manga.links', h);
}
/** «The same work»; «not the same»; and back to what is worked out by itself. (Keys, or the entries' addresses.) */
export const linkWorks = (a: string, b: string): void => relink(a, b, 'same');
export const splitWorks = (a: string, b: string): void => relink(a, b, 'apart');
export const unlinkWorks = (a: string, b: string): void => relink(a, b, null);

/* ---------- many works at once ---------- */
const HELD = ['kt.manga.lib', 'kt.manga.read', 'kt.manga.place'] as const;
/** Everything of the list written once (a page of works marked, moved, or a whole backup): all of it, or nothing — null,
 *  there is no room. Else how to put just these works back as they were. */
export function changeLibrary(list: readonly LibraryChange[]): (() => void) | null {
  const raw = HELD.map((k) => localStorage.getItem(pk(k))); const L = lib(), R = reads(), P = places(), now = Date.now(); const was = new Map<string, [Kept?, Read?, Spot?]>(), full: Work[] = [], whole = new Map<string, Work>(), gone: string[] = [], placed = new Map<string, [now: SourceRef[], was: SourceRef[]]>(), before = { ...R };
  const copy = <T>(x: T): T => (x === undefined ? x : structuredClone(x)); const but = (w: Work): string => JSON.stringify({ ...w, sourceRefs: 0 });
  for (const c of list) {
    const k = c.key, e = L.e[k]; if (!e && (!c.work || never(c.work))) continue; if (!was.has(k)) was.set(k, [copy(e), copy(R[k]), copy(P[k])]);
    if (c.gone) { if (e) { delete L.e[k]; gone.push(k); if (c.unread === 'all') { delete R[k]; delete P[k]; } else if (R[k] || P[k]) R[k] = { ...(R[k] ?? { at: now }), w: slim(e.w, 3) }; } continue; }
    const next: Kept = { ...(e ?? { w: c.work!, at: now }) }; if (c.work) {
      // (The card kept here, only read from elsewhere now: what more is known of the work stays in the database. And a place that may not be told of now is not lost by it.)
      const same = e && !c.outright ? e.w : undefined, w = fit(k, same ? carried(c.work, same) : c.work, [e?.w], [same && same.cover === c.work.cover ? same : c.work, same]); if (e && but(c.work) === but(e.w)) placed.set(k, [w.sourceRefs, e.w.sourceRefs]); else full.push(w); next.w = slim(w);
    } if (c.addedAt !== undefined) next.at = c.addedAt; if (c.al === null) delete next.al; else if (c.al) next.al = c.al; if (c.category) { if (c.category.length) next.cat = [...new Set(c.category)]; else delete next.cat; } L.e[k] = next;
    const m = new ReadMarks(c.unread === 'all' ? undefined : R[k]?.m); for (const x of c.read ?? []) m.put(x); if (Array.isArray(c.unread)) for (const x of c.unread) m.put(x, false);
    const chosen: Choices = { ...R[k]?.c, ...(c.lang !== undefined ? { lang: c.lang || undefined } : {}), ...(c.synopsisLang !== undefined ? { synopsisLang: c.synopsisLang || undefined } : {}), ...(c.preferredGroups ? { preferredGroups: c.preferredGroups } : {}), ...(c.readerPrefs ? { readerPrefs: c.readerPrefs } : {}) }; for (const x of Object.keys(chosen) as (keyof Choices)[]) if (chosen[x] === undefined || (typeof chosen[x] === 'object' && !Object.keys(chosen[x]!).length)) delete chosen[x];
    if (R[k] || c.read || c.unread || Object.keys(chosen).length) { const { w: _w, c: _c, m: _m, ...rest } = R[k] ?? { at: now }; R[k] = { ...rest, ...(m.size ? { m: m.data() } : {}), ...(Object.keys(chosen).length ? { c: chosen } : {}), at: c.read || c.unread ? now : rest.at }; }
    if (c.last === null) delete P[k]; else if (c.last) { const { key, releaseId, page, pages, at } = c.last; P[k] = { k: key, r: releaseId, p: Math.max(0, page), n: Math.max(0, pages), at, ...(m.keys().includes(key) ? { d: 1 as const } : {}) }; }
  }
  if (!was.size) return () => undefined;
  if (![save('kt.manga.lib', L), saveReads(R), save('kt.manga.place', P)].every(Boolean)) { HELD.forEach((k, i) => { turn.delete(pk(k)); try { if (raw[i] === null) localStorage.removeItem(pk(k)); else setItemWithRecovery(pk(k), raw[i]!); } catch { /* private mode */ } }); shelved = null; return null; }
  // (Their full cards one after another in the background; covers are fetched when they are first shown.)
  const place = async (x: 0 | 1): Promise<void> => { for (const [k, r] of placed) { const w = await db.getMeta<Work>(FULL + k); if (w?.key) await db.setMeta(FULL + k, { ...w, sourceRefs: r[x] }); } };
  const written = (async () => { for (const w of full) { const had = was.get(w.key)?.[0] && !whole.has(w.key) ? await db.getMeta<Work>(FULL + w.key) : undefined; if (had?.key) whole.set(w.key, had); await db.setMeta(FULL + w.key, w); } await place(0); })().catch(() => undefined);
  // (Works read outside the library that had to make room for these: back too when this is undone.)
  const letGo = Object.keys(before).filter((k) => !R[k] && !was.has(k)).map((k) => [k, before[k]] as const);
  if (gone.length) leave(gone);
  return () => { const L2 = lib(), R2 = reads(), P2 = places(); for (const [k, [e, r, p]] of was) { if (e) L2.e[k] = e; else delete L2.e[k]; if (r) R2[k] = r; else delete R2[k]; if (p) P2[k] = p; else delete P2[k]; } for (const [k, r] of letGo) R2[k] ??= r; save('kt.manga.lib', L2); saveReads(R2); save('kt.manga.place', P2); void written.then(async () => { await place(1); for (const w of whole.values()) await db.setMeta(FULL + w.key, w); }).catch(() => undefined); };
}
/** The library as shelf.ts, updates.ts, migrate.ts and mihonBackup.ts take it. What was read stays in hand until something
 *  in it changes: a check of thousands of works asks for each of them. */
let inHand: { of: (string | null)[]; all: LibraryEntry[]; by: Map<string, LibraryEntry>; /** The categories with something in them. */ cats: Set<string> } | null = null;
// (Also anew when what may be shown changed: the 18+ switch, the lock, what is known of a work's rating.)
function whole(): NonNullable<typeof inHand> { const of = [...HELD.map((k) => text(pk(k))), adultOn() ? '18' : '', String(ratedVersion()), String(barsKnown())]; if (!inHand || inHand.of.some((x, i) => x !== of[i])) { const all = readAll(false); inHand = { of, all, by: new Map(all.map((e) => [e.workKey, e])), cats: new Set(all.flatMap((e) => e.category)) }; } return inHand; }
export const libraryPort: LibraryPort = { all: () => whole().all, get: (key) => whole().by.get(key) ?? null, on: (f) => { const h = (): void => f(); window.addEventListener('kt-manga-lib', h); return () => window.removeEventListener('kt-manga-lib', h); }, change: changeLibrary };

/* ---------- tidied from the section's settings (views/manga/settings.ts); what may not be shown now is not counted there and not touched ---------- */
const outside = (): string[] => { const L = lib(), R = reads(), P = places(); return [...new Set([...Object.keys(R), ...Object.keys(P)])].filter((k) => !L.e[k] && (!R[k]?.w || here(R[k].w!))); };
/** Works read or opened that are not in the library. */
export const outsideLibrary = (): number => outside().length;
/** What was read of them, where one stopped and what was chosen for them, forgotten. */
export function forgetOutside(): { keys: string[]; undo: () => void } {
  const keys = outside(), R = reads(), P = places(), was = keys.map((k) => [k, R[k], P[k]] as const); for (const k of keys) { delete R[k]; delete P[k]; } if (keys.length) { saveReads(R); save('kt.manga.place', P); }
  return { keys, undo: () => { const R2 = reads(), P2 = places(); for (const [k, r, p] of was) { if (r) R2[k] ??= r; if (p) P2[k] ??= p; } saveReads(R2); save('kt.manga.place', P2); } };
}
const readerSet = (): string[] => { const L = lib(); return Object.entries(reads()).filter(([k, r]) => r.c?.readerPrefs && ((w) => !w || here(w))(L.e[k]?.w ?? r.w)).map(([k]) => k); };
/** Works whose reader is set apart from the others'. */
export const ownReaders = (): number => readerSet().length;
export function resetReaders(): () => void {
  const R = reads(), was = readerSet().map((k) => [k, R[k].c!.readerPrefs] as const); for (const [k] of was) { const { readerPrefs: _p, ...c } = R[k].c!; R[k].c = c; } if (was.length) saveReads(R);
  return () => { const R2 = reads(); for (const [k, p] of was) if (R2[k]) R2[k].c = { ...R2[k].c, readerPrefs: p }; saveReads(R2); };
}
/** What was read of a work before it was known here (a backup's): joined with what is marked now. */
export function takeMarks(w: Work, d: MarksData, last?: Omit<Place, 'title'>): void {
  const k = settle(w), old = new ReadMarks(reads()[k]?.m), size = old.size; old.join(new ReadMarks(d)); if (old.size > size) changeMarks(w, (m) => m.join(new ReadMarks(d)));
  if (last && lib().e[k] && !places()[k]) putSpot(w, { k: last.key, r: last.releaseId, p: Math.max(0, last.page), n: Math.max(0, last.pages), at: last.at, ...(old.has(last.key) ? { d: 1 as const } : {}) });
}
/** All of it, those too that may not be shown just now: a backup would bring them in twice. */
const ALL = { all: true }; interface Held { of: (string | null)[]; all: LibraryEntry[]; by: Map<string, LibraryEntry> } let every: Held | null = null;
function everything(): Held { const of = HELD.map((k) => text(pk(k))); if (!every || every.of.some((x, i) => x !== of[i])) { const all = readAll(true); every = { of, all, by: new Map(all.map((e) => [e.workKey, e])) }; } return every; }
/** A profile's library, which need not be the active one's: a backup may be brought into any. */
export interface AnyLibrary extends LibraryPort { categories(): MangaCategory[]; addCategory(name: string): MangaCategory | null; removeCategory(id: string): void; links(): HandLinks; /** Joined or split by hand; null: neither. */ link(a: string, b: string, how: 'same' | 'apart' | null): void; takeMarks(w: Work, d: MarksData, last?: Omit<Place, 'title'>): void; /** How many chapters of it are marked. */ marks(w: Work): number; /** Works read without being in it. */ beside(): { key: string; work: Work; marks: MarksData; at: number; last?: Place }[] }
export function libraryOf(id: string = activeId()): AnyLibrary {
  const there = <T>(f: () => T): T => { const was = inside; inside = id; try { return f(); } finally { inside = was; } };
  return {
    all: () => there(() => everything().all), get: (k) => there(() => everything().by.get(k) ?? null), on: libraryPort.on, change: (l) => { const back = there(() => changeLibrary(l)); return back && (() => there(back)); },
    categories: () => there(() => (categories as (o?: { all?: boolean }) => MangaCategory[])(ALL)), addCategory: (n) => there(() => addCategory(n)), removeCategory: (c) => there(() => removeCategory(c)), links: () => there(handLinks), link: (a, b, how) => there(() => relink(a, b, how)), takeMarks: (w, d, last) => there(() => takeMarks(w, d, last)), marks: (w) => there(() => marksOf(w).size),
    beside: () => there(() => { const L = lib().e, P = places(); return Object.entries(reads()).flatMap(([key, r]) => (L[key] || !r.w?.key ? [] : [{ key, work: r.w, marks: r.m ?? {}, at: r.at, ...(P[key] ? { last: place(P[key])! } : {}) }])); }),
  };
}
