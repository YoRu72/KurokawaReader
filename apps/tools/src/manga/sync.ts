// The manga he tracks on AniList, each by his own choice (views/manga/trackSheets.ts): which entry it is, what he changes of
// it, and — only when he switched that on too — how far he has read. Nothing is tracked by itself, nothing is marked read
// here because AniList says so, and his list is read as a whole only when he asks for it.
import { isAuth, isLater, today, type AlDate, type Net } from '../anilist';
import { accountNow, entryAbout, entryNow, keepManga, letGo, myManga, removeManga, saveMangaOrKeep, trackingOn, type AlMangaEntry, type AlMangaItem, type EntryChange } from './alManga';
import type { ChapterTable } from './chapters';
import type { LibraryChange } from './keep';
import { changeLibrary, finishChapter, handLinks, libraryEntry, mangaLibrary, marksFor, marksOf, noNotes, setAlSnapshot, type AlSnapshot } from './library';
import { visible } from './policy';
import { mangaPrefs } from './prefs';
import { reached, type Reached } from './readMarks';
import type { ChapterKey, ChapterRow, EntryWork, LibraryEntry, Work } from './types';
import { keysOf, WorkPool } from './works';

/* ---------- which ones ---------- */
/** The entry of AniList he tracks this manga with. (Not the work's own number: he may have picked another one.) */
export const trackedId = (w: Work): number | undefined => libraryEntry(w)?.al?.id;
const snapshot = (id: number | undefined, e: AlMangaEntry): AlSnapshot => ({ ...(id ? { id } : {}), status: e.status, progress: e.progress, progressVolumes: e.volumes });
/** What AniList told of the entry's work: asked last, else kept with the tracking. (Its name as he saw it when he picked it.) */
const workOf = (al: AlSnapshot): EntryWork | undefined => { const now = entryAbout(al.id!) ?? al.of; return now && { ...now, ...(al.of?.title ? { title: al.of.title } : {}) }; };
/** The work his entry is of, for how long it is and whether it is over. Only of the library's own number may the library
 *  fill in what AniList does not say; what is not known of another one is left open. */
export function entryWork(w: Work): EntryWork {
  const al = libraryEntry(w)?.al, of = al?.id ? workOf(al) : undefined; if (al?.id && al.id !== w.ids.al) return of ?? {};
  return { title: of?.title, status: of?.status ?? w.status, chapters: of?.chapters ?? w.chapters, volumes: of?.volumes ?? w.volumes };
}
/** He says that this manga of the library is that entry (`of`: what it is called and how long it is). Nothing is sent by it. */
export function track(w: Work, id: number, of?: EntryWork): void { const had = libraryEntry(w)?.al; if (had?.id === id) { if (of) setAlSnapshot(w, { ...had, of }); return; } if (had?.id) letGo(had.id); setAlSnapshot(w, { ...(had && !had.id && w.ids.al === id ? had : {}), id, ...(of ? { of } : {}) }); }
/** Not tracked any more; AniList keeps the entry as it stands there. Answers how to take that back. */
export function stopTracking(w: Work): () => void { const had = libraryEntry(w)?.al, back = had?.id ? letGo(had.id) : null; setAlSnapshot(w, null); return () => { setAlSnapshot(w, had ?? null); back?.(); }; }
/** What was heard of his entry stands with the manga: its page says it without asking. */
export function noteEntry(w: Work, id: number, e: AlMangaEntry | null): void { const al = libraryEntry(w)?.al; if (al?.id !== id) return; const of = workOf(al); setAlSnapshot(w, { ...(e ? snapshot(id, e) : { id }), ...(of ? { of } : {}) }); }

/* ---------- how far he is ---------- */
/** What to write on AniList once he is `r` far; null: nothing. `row`: the chapter just finished (reading again counts from
 *  the start, and only that says where he is). */
export function changeFor(o: { entry: AlMangaEntry | null; work: Pick<Work, 'status' | 'chapters' | 'volumes'>; r: Reached; row?: Pick<ChapterRow, 'number'> | null; day?: AlDate }): EntryChange | null {
  const { entry: e, work: w } = o, day = o.day ?? today(), total = w.status === 'finished' && w.chapters ? w.chapters : 0; const c: EntryChange = {};
  if (e?.status === 'REPEATING') {
    const at = Math.floor(o.row?.number ?? 0); if (at <= e.progress) return null;
    return total && at >= total ? { progress: total, status: 'COMPLETED', repeat: e.repeat + 1 } : { progress: total ? Math.min(at, total) : at };
  }
  const p = o.r.progress ?? 0, v = w.status === 'finished' && w.volumes ? Math.min(o.r.volumes, w.volumes) : o.r.volumes;
  if (p > (e?.progress ?? 0)) c.progress = p; if (v > (e?.volumes ?? 0)) c.volumes = v;
  if (e?.status === 'COMPLETED') return Object.keys(c).length ? c : null;
  // (Finished: only when the work itself is over and its length known.)
  if (total && p >= total) { if (w.volumes && (e?.volumes ?? 0) < w.volumes) c.volumes = w.volumes; return { ...c, progress: total, status: 'COMPLETED', ...(e ? {} : { startedAt: day }), ...(e?.completedAt ? {} : { completedAt: day }) }; }
  if (!Object.keys(c).length) return null;
  if (!e || e.status === 'PLANNING') return { ...c, status: 'CURRENT', ...(e?.startedAt ? {} : { startedAt: day }) };
  return e.status === 'PAUSED' ? { ...c, status: 'CURRENT' } : c;
}

export type Told = 'sent' | 'kept' | 'none';
const may = (w: Work, release?: string): boolean => trackingOn() && mangaPrefs().trackReading && !!trackedId(w) && !noNotes(w, release);
async function tell(w: Work, t: ChapterTable, row: ChapterRow): Promise<Told> {
  // (What is read is told from the library's own chapters; how far the entry can go, from the entry's work.)
  const id = trackedId(w)!, own = id === w.ids.al, far = (x: EntryWork): Reached => { const r = reached(t, marksFor(w, t), own ? { ...w, ...x } : { ...w, chapters: undefined }); return x.status === 'finished' && x.chapters && (r.progress ?? 0) > x.chapters ? { ...r, progress: x.chapters } : r; };
  let work = entryWork(w), r = far(work); if (!r.progress && !r.volumes) return 'none'; const who = accountNow(); let e: AlMangaEntry | null;
  try { e = await entryNow(id, { prio: 0, tries: 1 }); work = entryWork(w); r = far(work); }
  catch (err) {
    if (!isLater(err) && !isAuth(err)) return 'none';
    // (Not known what stands there: kept — how far he is, and whether that is the end —, and laid over it once it can be
    // read. Its state and its days are worked out then: mergeChange.)
    const c = changeFor({ entry: null, work, r, row }); if (!c) return 'none'; if (c.status === 'CURRENT') delete c.status; delete c.startedAt; delete c.completedAt; keepManga(id, c, who); return 'kept';
  }
  const c = changeFor({ entry: e, work, r, row }); if (!c) { noteEntry(w, id, e); return 'none'; }
  try { const s = await saveMangaOrKeep(id, c, e); if (s.entry) noteEntry(w, id, s.entry); return s.sent ? 'sent' : 'kept'; } catch { return 'none'; }
}
/** A chapter was read to its end: marked here, and, where he wants it, told to AniList. (Chapters he marks himself are told
 *  with the next one he finishes.) */
export async function chapterFinished(w: Work, t: ChapterTable, row: ChapterRow, o: { releaseId: string; pages: number; last?: boolean }): Promise<Told> { finishChapter(w, row, t, o); return may(w, o.releaseId) ? tell(w, t, row) : 'none'; }

/* ---------- by his own hand ---------- */
/** His own change of the entry (state, score, progress up or down). `was`: null when he has none, undefined when that is
 *  not known; the answer has an entry only when it is. */
export async function editEntry(w: Work, change: EntryChange, was: AlMangaEntry | null | undefined, /** (Which one he changed: by the time it is sent he may track another.) */ id = trackedId(w)): Promise<{ entry?: AlMangaEntry; sent: boolean }> {
  if (!id) return { sent: false }; const r = await saveMangaOrKeep(id, change, was); if (r.entry) noteEntry(w, id, r.entry); return r;
}
/** Off his AniList list, and so not tracked any more (the next chapter would put it on again); the library here keeps the
 *  work. AniList is told with `commit`, when it can no longer be undone: an entry made anew would lack what only AniList
 *  knows of the old one (his own lists, its priority). One he tracks again by then stays. */
export function untrack(w: Work, entry: AlMangaEntry): { undo: () => void; commit: () => Promise<void> } {
  const id = trackedId(w)!, who = accountNow(), undo = stopTracking(w);
  return { undo, commit: async () => {
    if (!entry.id || trackedId(w) === id) return;
    try { if (accountNow() !== who) throw new Error('AniList: another account'); await removeManga(id, entry.id); } catch (e) { if (!trackedId(w)) undo(); throw e; }
  } };
}
const keys = (kind: 'n' | 'vol', to: number): ChapterKey[] => Array.from({ length: Math.max(0, Math.min(Math.floor(to), kind === 'n' ? 20_000 : 1999)) }, (_, i) => `${kind}:${i + 1}`);
/** The first `n` chapters, as far as they are not marked read here. (Where numbers begin again in every volume they are
 *  counted through, which takes its list of chapters.) */
export function unreadUpTo(w: Work, n: number, t?: ChapterTable): ChapterKey[] {
  const m = t ? marksFor(w, t) : marksOf(w), nums = (t?.rows ?? []).filter((r) => r.number !== null && Number.isInteger(r.number) && r.number >= 1 && !r.extra);
  if (t?.resets ?? w.resetsPerVolume) { const seq = nums.filter((r) => r.volume); return seq.length < n ? [] : seq.slice(0, n).filter((r) => !m.isRead(r)).map((r) => r.key); }
  return nums.length && nums.every((r) => r.number! > n || m.isRead(r)) ? [] : keys('n', n).filter((k) => !m.has(k));
}
/** They are marked, because he asks for it. Answers how to take that back; null: there was no room. */
export function markThese(w: Work, l: readonly ChapterKey[]): (() => void) | null { const key = libraryEntry(w)?.workKey; return key ? changeLibrary([{ key, read: [...l] }]) : null; }

/* ---------- his whole list, when he asks for it ---------- */
/** `out`: how many of them his settings do not show; `held`: those that stand in the library here already, and on which card. */
export interface ListLook { items: AlMangaItem[]; out: number; held: ReadonlyMap<number, string> }
const cardOf = (x: AlMangaItem): Work | undefined => new WorkPool().add(x.facts).get(x.facts.at);
/** By AniList's number, else as the library itself finds doubles (doubles.ts): a manga known only from an extension or
 *  another catalogue has no such number, and would stand there twice. */
async function standing(items: readonly AlMangaItem[]): Promise<Map<number, string>> {
  const lib = mangaLibrary({ all: true }), by = new Map(lib.flatMap((e) => [e.work.ids.al, e.al?.id].flatMap((id) => (id ? [[id, e.workKey] as const] : [])))), out = new Map<number, string>(), rest = new Map<string, number>(), news: LibraryEntry[] = [];
  for (const x of items) { const k = by.get(x.id); if (k) { out.set(x.id, k); continue; } const work = cardOf(x); if (work) { rest.set(work.key, x.id); news.push({ workKey: work.key, work, category: [], preferredGroups: [], readKeys: [], addedAt: 0 }); } }
  if (!news.length || !lib.length) return out; const { findDoubles, suspects } = await import('./doubles');
  for (const g of findDoubles(await suspects([...lib, ...news]), handLinks()).sure) { const mine = g.find((e) => !rest.has(e.workKey)); if (mine) for (const e of g) { const id = rest.get(e.workKey); if (id) out.set(id, mine.workKey); } }
  return out;
}
export async function lookAtList(net?: Net): Promise<ListLook> {
  const all = await myManga(undefined, net), items = visible(all, 'library', (x) => x.facts); return { items, out: all.length - items.length, held: await standing(items) };
}
/** What of a work was read there: its chapters, or its volumes where he counts only those. (`f`: how long AniList says it is.) */
const readThere = (w: Work, e: AlMangaEntry, f: Pick<Work, 'chapters'>): ChapterKey[] => { const n = e.status === 'COMPLETED' ? Math.max(e.progress, f.chapters ?? 0) : e.progress; return w.resetsPerVolume ? [] : n ? keys('n', n) : keys('vol', e.volumes); };
/** These works put in the library — those that stand there (`held`, lookAtList) are not put in again —, and what he read of
 *  them there marked when he wants that: one write for all of them, or none. Not one of them is tracked by it. Answers how
 *  many are new, how many chapters were marked, and how to take it back; null: there is no room. */
export function bringList(items: readonly AlMangaItem[], o: { read: boolean; held?: ReadonlyMap<number, string> }): { n: number; read: number; undo: () => void } | null {
  const before = mangaLibrary({ all: true }), byKey = new Map(before.map((e) => [e.workKey, e])), here = new Map(before.flatMap((e) => [e.work.ids.al, e.al?.id].flatMap((id) => (id ? [[id, e] as const] : [])))), now = Date.now(), all: LibraryChange[] = []; let n = 0, marks = 0;
  items.forEach((x, i) => {
    const e = x.entry; if (!e) return; const had = here.get(x.id) ?? byKey.get(o.held?.get(x.id) ?? ''), w = had?.work ?? cardOf(x); if (!w) return; const m = new Set(had?.readKeys), read = o.read ? readThere(w, e, x.facts).filter((k) => !m.has(k)) : []; marks += read.length;
    // (The one changed last on his list stands first here too.)
    if (had) { if (read.length) all.push({ key: had.workKey, read }); } else { n++; all.push({ key: w.key, work: w, addedAt: now - i, al: snapshot(undefined, e), ...(read.length ? { read } : {}) }); }
  });
  return all.length && !changeLibrary(all) ? null : { n, read: marks, undo: () => takeBack(all, before) };
}
/** Only what bringing the list in did is taken back. A card that has since become one with a manga he had before — two were
 *  found to be the same work — or that he tracks or sorted stays, without the marks that came from the list; so does whatever
 *  he read himself. */
function takeBack(all: readonly LibraryChange[], before: readonly LibraryEntry[]): void {
  const lib = mangaLibrary({ all: true }), byKey = new Map(lib.map((e) => [e.workKey, e])), byAny = new Map(lib.flatMap((e) => keysOf(e.work).map((k) => [k, e] as const))), out: LibraryChange[] = [];
  const old = new Map<string, LibraryEntry[]>(); for (const e of before) for (const k of [e.workKey, ...keysOf(e.work)]) old.set(k, [...(old.get(k) ?? []), e]);
  for (const c of all) {
    const e = byKey.get(c.key) ?? byAny.get(c.key), put = new Set(c.read); if (!e) continue;
    const was = [...new Set([e.workKey, ...keysOf(e.work)].flatMap((k) => old.get(k) ?? []))], his = new Set(was.flatMap((x) => x.readKeys)), unread = [...put].filter((k) => !his.has(k)); if (unread.length) out.push({ key: e.workKey, unread });
    if (!c.work || was.some((x) => (byKey.get(x.workKey) ?? e) === e) || e.al?.id || e.category.length) continue;
    out.push({ key: e.workKey, gone: true, ...(e.last || e.lang || e.readerPrefs || e.preferredGroups.length || e.readKeys.some((k) => !put.has(k)) ? {} : { unread: 'all' as const }) });
  }
  if (out.length) changeLibrary(out);
}
