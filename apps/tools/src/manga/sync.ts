// The library and the user's AniList manga list. What is finished here moves the list on: the highest finished chapter,
// never back. What was read elsewhere is marked read here — only what the list has gained since it was last looked at, so
// a chapter he marked as unread stays unread. Nothing is told in private reading, or when he switched it off.
import { isAuth, isLater, linked, today, type AlDate, type Net } from '../anilist';
import { accountNow, entryNow, flushManga, keepManga, myManga, pendingManga, removeManga, saveMangaOrKeep, type AlMangaEntry, type AlMangaItem, type EntryChange } from './alManga';
import type { ChapterTable } from './chapters';
import type { LibraryChange } from './keep';
import { changeLibrary, finishChapter, libraryEntry, mangaLibrary, markNumbers, marksFor, noNotes, sameSnapshot, setAlSnapshot, setRead, type AlSnapshot } from './library';
import { isNever, visible } from './policy';
import { mangaPrefs } from './prefs';
import { reached, type Reached } from './readMarks';
import type { ChapterRow, LibraryEntry, Work } from './types';

const snapshot = (e: AlMangaEntry, had?: AlSnapshot): AlSnapshot => ({ status: e.status, progress: e.progress, progressVolumes: e.volumes, ...(had?.applied !== undefined ? { applied: had.applied } : {}), ...(had?.appliedVolumes !== undefined ? { appliedVolumes: had.appliedVolumes } : {}) });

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
const may = (w: Work, release?: string): boolean => linked() && !!w.ids.al && mangaPrefs().autoProgress && !noNotes(w, release);
async function tell(w: Work, t: ChapterTable, row?: ChapterRow): Promise<Told> {
  const id = w.ids.al!, r = reached(t, marksFor(w, t), w); if (!r.progress && !r.volumes) return 'none'; const who = accountNow(); let e: AlMangaEntry | null;
  try { e = await entryNow(id, { prio: 0, tries: 1 }); }
  catch (err) {
    if (!isLater(err) && !isAuth(err)) return 'none';
    // (Not known what stands there: kept — how far he is, and whether that is the end —, and laid over it once it can be
    // read. Its state and its days are worked out then: mergeChange.)
    const c = changeFor({ entry: null, work: w, r, row }); if (!c) return 'none'; if (c.status === 'CURRENT') delete c.status; delete c.startedAt; delete c.completedAt; keepManga(id, c, who); return 'kept';
  }
  const c = changeFor({ entry: e, work: w, r, row }); const had = libraryEntry(w)?.al as AlSnapshot | undefined;
  if (!c) { if (e) setAlSnapshot(w, snapshot(e, had)); return 'none'; }
  try { const s = await saveMangaOrKeep(id, c, e); if (s.entry) setAlSnapshot(w, { ...snapshot(s.entry, had), applied: Math.max(had?.applied ?? 0, s.entry.progress) }); return s.sent ? 'sent' : 'kept'; } catch { return 'none'; }
}
/** A chapter was read to its end: marked here, and told to AniList. */
export async function chapterFinished(w: Work, t: ChapterTable, row: ChapterRow, o: { releaseId: string; pages: number; last?: boolean }): Promise<Told> { finishChapter(w, row, t, o); return may(w, o.releaseId) ? tell(w, t, row) : 'none'; }
/** Chapters he marked himself. Unmarking tells AniList nothing: its progress only goes back by his own hand (editEntry). */
export async function markChapters(w: Work, t: ChapterTable, rows: readonly ChapterRow[], on: boolean): Promise<Told> { setRead(w, rows, on, t); return on && may(w) ? tell(w, t) : 'none'; }

type Seen = Pick<AlMangaEntry, 'status' | 'progress' | 'volumes'>;
const seen = (e: Seen, had?: AlSnapshot): AlSnapshot => snapshot({ ...e, score: 0, repeat: 0 }, had);
/** What the list has that was not marked read here yet: the chapters after `from` up to `to`, the volumes after `vFrom` up
 *  to `vTo` where he counts volumes only. */
function gained(w: Work, e: Seen, had?: AlSnapshot): { from: number; to: number; vFrom: number; vTo: number } {
  const from = had?.applied ?? 0, vFrom = had?.appliedVolumes ?? 0, again = e.status === 'REPEATING', to = again ? from : e.status === 'COMPLETED' ? Math.max(e.progress, w.chapters ?? 0) : e.progress;
  return { from, to: Math.max(from, to), vFrom, vTo: to || again ? vFrom : Math.max(vFrom, e.volumes) };
}
/** What the list has gained is marked read here. `t`: the chapters, needed where numbers begin again in every volume. */
export function applyRemote(w: Work, e: Seen, t?: ChapterTable): boolean {
  const had = libraryEntry(w)?.al as AlSnapshot | undefined, { from, to, vFrom, vTo } = gained(w, e, had), next = seen(e, had); let did = false;
  if (to > from) {
    if (t?.resets ?? w.resetsPerVolume) { const seq = t?.rows.filter((r) => r.number !== null && Number.isInteger(r.number) && r.number >= 1 && !r.extra && r.volume); if (t && seq && seq.length >= to) { setRead(w, seq.slice(from, to), true, t); next.applied = to; did = true; } }
    else { markNumbers(w, from + 1, to); next.applied = to; did = true; }
  }
  if (vTo > vFrom) { markNumbers(w, 1, 0, [vFrom + 1, vTo]); next.appliedVolumes = vTo; did = true; }
  setAlSnapshot(w, next); return did;
}
const count = (from: number, to: number, key: string): string[] => Array.from({ length: Math.max(0, Math.min(to - from, 20_000)) }, (_, i) => `${key}:${from + 1 + i}`);
/** The same for one work of many, to be written with the others. Null: the list says nothing new of it. (Where numbers begin
 *  again in every volume the marks wait for its chapters.) */
function newOf(x: LibraryEntry, e: Seen): LibraryChange | null {
  const had = x.al as AlSnapshot | undefined, { from, to, vFrom, vTo } = gained(x.work, e, had), al = seen(e, had), chapters = to > from && !x.work.resetsPerVolume, volumes = vTo > vFrom; if (chapters) al.applied = to; if (volumes) al.appliedVolumes = vTo;
  if (sameSnapshot(had, al)) return null; const read = isNever(x.work) ? [] : [...(chapters ? count(from, to, 'n') : []), ...(volumes ? count(vFrom, Math.min(vTo, 1999), 'vol') : [])]; return { key: x.workKey, al, ...(read.length ? { read } : {}) };
}
/** His list read, and what it gained marked on the works of the library. The list itself is handed on: the screens show it
 *  (what may be shown of it; the marks are made on every work, or they would be missing when the switch is on again).
 *  Everything is written once, and nothing at all when the list says what it said before: a write is the whole library, and
 *  one for every work on the list held the phone for minutes. No room for it: it is looked at again the next time. */
export async function pullList(net?: Net): Promise<{ items: AlMangaItem[]; marked: string[] }> {
  if (!linked()) return { items: [], marked: [] }; await flushManga(); const items = await myManga(undefined, net), byId = new Map(items.map((x) => [x.id, x.entry])); const all: LibraryChange[] = [], waiting = pendingManga();
  for (const x of mangaLibrary({ all: true })) { const id = x.work.ids.al; if (!id || waiting[id]) continue; const e = byId.get(id), c = e ? newOf(x, e) : x.al && !byId.has(id) ? { key: x.workKey, al: null } : null; if (c) all.push(c); }
  const done = !!all.length && !!changeLibrary(all); return { items: visible(items, 'library', (x) => x.facts), marked: done ? all.filter((c) => c.read).map((c) => c.key) : [] };
}
/** His own change of the entry (state, score, progress up or down). `was`: null when he has none, undefined when that is
 *  not known; the answer has an entry only when it is. */
export async function editEntry(w: Work, change: EntryChange, was: AlMangaEntry | null | undefined, t?: ChapterTable): Promise<{ entry?: AlMangaEntry; sent: boolean }> {
  const r = await saveMangaOrKeep(w.ids.al!, change, was); if (r.entry && libraryEntry(w)) applyRemote(w, r.entry, t); return r;
}
/** Off his AniList list; the library here keeps the work. Answers how to put it back as it stood: what was marked read here
 *  because of it is not marked once more. */
export async function untrack(w: Work, entry: AlMangaEntry): Promise<() => Promise<AlMangaEntry | undefined>> {
  const id = w.ids.al!, had = libraryEntry(w)?.al as AlSnapshot | undefined, { id: _, updatedAt: __, ...was } = entry; if (entry.id) await removeManga(id, entry.id); setAlSnapshot(w, null);
  return async () => { setAlSnapshot(w, had ?? null); return (await editEntry(w, was, null)).entry; };
}
