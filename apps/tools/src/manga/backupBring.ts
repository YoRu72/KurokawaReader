// A looked-at backup (backupPlan.ts) brought into a library, a few works at a time. After every piece it is written down
// how far it came, and the file itself is kept until the end: stopped by the reader, by the app being closed or for want
// of room, it goes on from there. What each work was before is written down first, so all of it can be taken back for seven
// days; a work that was opened or changed since then stays.
// What is here is never made less: read chapters, marks, categories, notes and places are joined with it, the earliest
// date of adding and the last reading win, and where the same chapter was read in both the longer time counts. So the
// same file brought in again changes nothing. A tracking service is told nothing: only what it said is taken over.
import { db } from '../db';
import { activeId } from '../library/profiles';
import { cardOf, entryFacts, answers, works, ALL_PARTS, type BackupPlan, type BringParts, type From, type Go } from './backupPlan';
import { cleanOwn, histCard, oursOf, type Own } from './backupOwn';
import { tellBring } from './bringNow';
import type { Half, Joining } from './doubles';
import { buildChapters, buildChaptersLater, oneshot, type ChaptersIn } from './chapters';
import { joinHist, type HistChapter, type HistWork } from './history';
import { keep, line, type Keep, type LibraryChange, type Op } from './keep';
import { cleanNote, counted, marksIn, tidy, toKnown, type KnownChapter, type Tracked, type WorkInfo } from './known';
import { langMatch, langTag, UNKNOWN } from './lang';
import type { AnyLibrary } from './library';
import { BackupProblem, printOf, readWorks, type RawChapter, type RawManga } from './mihonBackup';
import { privateOf } from './private';
import { readingLangs } from './prefs';
import { ReadMarks } from './readMarks';
import { splitGroups } from './releases';
import { gone, isSeen, joinAddresses, packAddresses, seenKey, type Addresses, type Seen, type SeenAt } from './seen';
import { shelfPrefs, type Sort } from './shelf';
import { partOfRef, partsKnown } from './partPlace';
import { olderOf } from './rated';
import { joined } from './twins';
import type { ChapterKey, Lang, LibraryEntry, SourceRef, Work } from './types';
import { dayOf } from './upcoming';
import { keysOf } from './works';
export { ALL_PARTS, type BringParts };

/** Works new here, joined with one that was here, and nothing new for them; works beside the library; chapters read that
 *  came with either; entries that could not be read. Nothing of what may not be mentioned is in it. */
export interface BringSum { added: number; joined: number; same: number; others: number; read: number; marks: number; damaged: number; /** Entries that stood there twice, one work here. */ doubles?: number; /** Works that are never kept here. */ barred?: number }
/** `running` with nobody running it: the app was closed in between. */
export interface BringJob {
  id: string; print: string; name: string; at: number; ended?: number; state: 'running' | 'stopped' | 'done' | 'undoing' | 'undone'; /** What stopped it: the reader (nothing said), no room, the file gone or another, something else. */ why?: 'room' | 'file' | 'other';
  parts: BringParts; langs: Lang[]; from: Record<string, From>; done: number; total: number; /** So many of them may not be shown: no number on a page has them (`tolled`). */ veiled?: number; cats: { name: string; id: string; sort?: Sort }[]; made: string[]; links: [string, string][]; sum: BringSum; /** After it was taken back: works taken out, put back as they were, and left because something was done with them since. */ back?: { gone: number; restored: number; kept: number };
}
/** How far it is, as it may be said: of the works that may be shown. */
export function tolled(j: Pick<BringJob, 'done' | 'total' | 'veiled'>): { a: number; b: number } { const b = j.total - (j.veiled ?? 0); return { a: j.total ? Math.round((j.done / j.total) * b) : 0, b }; }
export interface Files { getFile(key: string): Promise<Blob | undefined>; putFile(key: string, blob: Blob): Promise<void>; deleteFile(key: string): Promise<void> }
export interface BringDeps { library: AnyLibrary; keep: Keep; files: Files; now: () => number; /** Everything known of a work that is here. */ full: (key: string) => Promise<Work | null>; /** Works a piece. */ piece: number; /** Asks how the works are rated, before it is said to be done. */ rate?: (works: Work[], signal: AbortSignal) => Promise<void> }
/** (Those too that may not be shown just now.) */
export const fullOf = (L: typeof import('./library'), profile: string): BringDeps['full'] => async (key) => { const w = L.libraryOf(profile).get(key)?.work ?? null; return profile === activeId() ? (await (L.fullWork as (key: string, o: { all: true }) => Promise<Work | null>)(key, { all: true })) ?? w : w; };
/** The library, records and files of a profile. */
export async function depsFor(profile = activeId()): Promise<BringDeps> { const L = await import('./library'); return { library: L.libraryOf(profile), keep: keep(profile), files: db, now: Date.now, full: fullOf(L, profile), piece: 150, rate: async (l, signal) => (await import('./rating')).askNow(l, { signal }) }; }
/** (The page's storage is read and written whole each time, so a few large pieces; but no more chapters than a phone holds.) */
const HEAVY = 10_000;
export const UNDO_FOR = 7 * 864e5;
const jobKey = (id: string): string => `bring:${id}`, goKey = (id: string): string => `bring.go:${id}`, fileKey = (id: string): string => `mgbring:${id}`, undoKey = (id: string): string => `undo:${id}:`;
const print = (x: unknown): string => { const s = JSON.stringify(x) ?? ''; let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return `${s.length.toString(36)}.${h.toString(36)}`; };
const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/* ---------- entries of the file as one work of ours ---------- */
interface Made { work: Work; at: number; read: ChapterKey[]; marks: ChapterKey[]; known: KnownChapter[]; hist: HistWork | null; last?: LibraryEntry['last']; /** The file gives no date for `last`: it is never newer than a place already here. */ undated?: true; lang?: Lang; from: NonNullable<WorkInfo['from']>; addr: Addresses; out: string[]; note: string; mode: number; tracks: Tracked[]; cats: string[]; own?: Own; /** The cards of the file that become this one, each as it was: they can be taken apart later (doubles.ts). */ halves?: Made[] }
const STATE: Record<number, string> = { 1: 'CURRENT', 2: 'COMPLETED', 3: 'PAUSED', 4: 'DROPPED', 5: 'PLANNING', 6: 'REPEATING' };
/** A file made here says each work as it was; the other entries of the group, if any, are read as they are. */
async function make(raws: readonly RawManga[], g: Go, j: Pick<BringJob, 'langs' | 'from'>, cats: ReadonlyMap<number, string>, now: number): Promise<Made> {
  const own = raws.map(cleanOwn).filter((x): x is Own => !!x), there = new Set(own.map((x) => x.k)), rest = raws.filter((m) => { const o = oursOf(m); return !o || !there.has(o.k); });
  const l = own.map((x) => ofOwn(x, g, now)); if (rest.length) l.push(await ofEntries(rest, g, j, cats, now)); return l.reduce(both);
}
/** What was a card of its own in the file, the one most was read of first. Not of a file made here: there one work has several entries. */
async function halves(raws: readonly RawManga[], g: Go, j: Pick<BringJob, 'langs' | 'from'>, cats: ReadonlyMap<number, string>, now: number): Promise<Made[]> {
  const l = raws.filter((m) => m.favourite); if (g.hidden || g.alone || l.length + (g.here ? 1 : 0) < 2 || raws.some(oursOf)) return []; const { here: _h, ...alone } = { ...g, kept: true, alone: true as const }; const out: Made[] = []; for (const m of [...l].sort((a, b) => b.sum.read - a.sum.read)) out.push(await make([m], alone, j, cats, now)); return out;
}
function ofOwn(own: Own, g: Go, now: number): Made { return { work: g.alone ? { ...own.w, ids: {} } : own.w, at: own.at > 0 && own.at <= now + 864e5 ? own.at : now, read: new ReadMarks(own.m).keys(), marks: own.info?.marks ?? [], known: own.known ?? [], hist: own.hist ?? null, ...(own.last ? { last: own.last } : {}), ...(own.lang ? { lang: own.lang } : {}), from: own.info?.from ?? {}, addr: own.addr ?? {}, out: own.info?.groupsOut ?? [], note: own.info?.note ?? '', mode: 0, tracks: own.info?.tracks ?? [], cats: own.cat ?? [], own }; }
const both = (a: Made, b: Made): Made => ({
  work: { ...joined(a.work, b.work), key: a.work.key }, at: Math.min(a.at, b.at), read: union(a.read, b.read), marks: union(a.marks, b.marks), known: [...addKnown(a.known, b.known)], hist: a.hist && b.hist ? joinHist(a.hist, b.hist) : a.hist ?? b.hist, ...((x) => (x?.last ? { last: x.last, ...(x.undated ? { undated: true as const } : {}) } : {}))(a.last && b.last ? (!!a.undated === !!b.undated ? a.last.at >= b.last.at : !a.undated) ? a : b : a.last ? a : b), ...(a.lang ?? b.lang ? { lang: a.lang ?? b.lang } : {}),
  from: { ...b.from, ...a.from }, addr: joinAddresses(a.addr, b.addr), out: union(a.out, b.out), note: notes(a.note, b.note) ?? '', mode: a.mode || b.mode, tracks: tracks([...a.tracks, ...b.tracks]), cats: union(a.cats, b.cats), ...(a.own ?? b.own ? { own: { ...(a.own ?? b.own)!, info: undefined } } : {}),
});
async function ofEntries(raws: readonly RawManga[], g: Go, j: Pick<BringJob, 'langs' | 'from'>, cats: ReadonlyMap<number, string>, now: number): Promise<Made> {
  // (A clock a little ahead: its date as it stands, so that the same file says the same another time.)
  const when = (t: number): number => (t > 0 && t <= now + 864e5 ? t : 0); const src = (id: string): From => j.from[id] ?? { id, name: '', lang: 'all', home: '', warning: 'safe' };
  const work = cardOf(raws.map((m) => entryFacts(m, src(m.source))), g.alone); const best = [...raws].sort((a, b) => Number(b.favourite) - Number(a.favourite) || b.sum.read - a.sum.read);
  // (The entries' chapters laid beside each other: one numbered through and one volume by volume then agree.)
  interface At { c: RawChapter; source: string; place: string } const all = new Map<string, At>(); const lists: ChaptersIn['lists'][number][] = [];
  for (const m of best) { const lang = src(m.source).lang; const chapters: ChaptersIn['lists'][number]['chapters'][number][] = []; for (const c of m.chapters) { const key = `${m.source}|${c.url}`, had = all.get(key); if (had) { had.c = { ...had.c, read: had.c.read || c.read, marked: had.c.marked || c.marked, page: Math.max(had.c.page, c.page) }; continue; } all.set(key, { c, source: m.source, place: `${m.source}|${m.url}` }); chapters.push({ url: c.url, name: line(c.name, 300), ...(c.number !== undefined ? { number: c.number } : {}), ...(c.volume ? { volume: line(c.volume, 20) } : {}), ...(c.groups.length ? { scanlator: c.groups.map((x) => line(x, 200)).join(', ') } : {}), ...(when(c.at) ? { at: when(c.at) } : {}), ...(c.lang ? { lang: c.lang } : {}) }); } lists.push({ sourceId: m.source, title: line(m.title, 300), ...partOfRef(work.sourceRefs.find((r) => r.sourceId === m.source && r.url === m.url) ?? {}), ...(lang && lang !== 'all' ? { lang: langTag(lang) } : {}), chapters }); }
  const input: ChaptersIn = { lists, languages: j.langs, oneshot: oneshot(work), parts: partsKnown(work) }; const t = all.size > 1500 ? (await buildChaptersLater(input))! : buildChapters(input);
  const rowOf = new Map<string, { key: ChapterKey; n?: number; title?: string; lang: Lang }>(), read: ChapterKey[] = [], marks: ChapterKey[] = [], found = new Map<ChapterKey, number>();
  for (const r of [...t.rows, ...t.volumes]) for (const p of [r, ...(r.parts ?? [])]) { let was = false, mark = false, f = Infinity; for (const q of p.releases) for (const y of q.places) { const key = `${y.sourceId}|${y.url}`, x = all.get(key); if (!x) continue; rowOf.set(key, { key: p.key, ...(p.number !== null ? { n: p.number } : {}), ...(p.title ? { title: p.title } : {}), lang: q.lang }); was ||= x.c.read; mark ||= x.c.marked; const at = when(x.c.found) || when(x.c.at); if (at) f = Math.min(f, at); } if (was) read.push(p.key); if (mark) marks.push(p.key); if (f < Infinity) found.set(r.key, Math.min(f, found.get(r.key) ?? Infinity)); }
  // (Whatever could not be placed keeps its address as its name: what was read of it is not forgotten.)
  for (const [key, x] of all) if (!rowOf.has(key)) { const k = `x:${x.c.url.slice(-200)}`; rowOf.set(key, { key: k, ...(x.c.number !== undefined ? { n: x.c.number } : {}), lang: UNKNOWN }); if (x.c.read) read.push(k); if (x.c.marked) marks.push(k); }
  const out = [...new Set(raws.flatMap((m) => m.groupsOut.flatMap((x) => splitGroups(line(x, 200)))))]; const added = Math.min(...raws.filter((m) => m.favourite || !g.kept).map((m) => when(m.added) || now)); const known = g.kept || g.here ? toKnown(t.rows, t.volumes, now, out).map((k) => ({ ...k, f: found.get(k.k) ?? k.at ?? added })) : [];

  // ---- what was read when (one date a chapter is all the file knows: its whole time goes to that day)
  const c = new Map<ChapterKey, HistChapter>(), days = new Map<number, [number, Lang, number, number]>(); let last: LibraryEntry['last'], undated = false;
  const rowIn = (r: NonNullable<ReturnType<typeof rowOf.get>>, id: string): Pick<HistChapter, 'k' | 'n' | 't' | 'l' | 'r'> => ({ k: r.key, ...(r.n !== undefined ? { n: r.n } : {}), ...(r.title ? { t: r.title.slice(0, 120) } : {}), ...(r.lang !== UNKNOWN ? { l: r.lang } : {}), r: id });
  for (const m of best) for (const h of m.history) {
    const id = `${m.source}|${h.url}`, r = rowOf.get(id), raw = all.get(id)?.c, at = when(h.at); if (!r || !raw || !at) continue; const s = Math.min(86_400, Math.max(0, Math.round(h.ms / 1000) || 0)), page = Math.min(9999, Math.max(0, raw.page)), o = c.get(r.key);
    // (One chapter begun in two uploads: the one he got further in.)
    const far = o && !o.d && !raw.read && o.p > page ? o : { r: id, p: page }; if (o) o.s += s; if (!o || o.at < at) c.set(r.key, { ...rowIn(r, far.r), p: far.p, of: 0, at, s: o?.s ?? s, ...(raw.read || o?.d ? { d: 1 as const } : {}) }); else if (raw.read) o.d = 1; else if (!o.d && page > o.p) { o.p = page; o.r = id; }
    const day = dayOf(at), y = days.get(day); if (y) { y[2] += s; if (raw.read && !o) y[3]++; } else days.set(day, [day, r.lang === UNKNOWN ? '' : r.lang, s, raw.read && !o ? 1 : 0]); if (!last || last.at < at) last = { key: r.key, releaseId: id, page: raw.read ? 0 : page, pages: 0, at };
  }
  const at0 = last && c.get(last.key); if (last && at0 && !at0.d) last = { ...last, releaseId: at0.r, page: at0.p };
  // (Left in the middle, and no day known for it: its page is kept, before all that has one. A work that has no day at all is
  // not put into the history for it, as it was not in the other app's.)
  if (c.size) { const first = Math.min(...[...c.values()].map((x) => x.at)), done = new Set(read); for (const [id, x] of all) { const r = rowOf.get(id)!; if (!x.c.read && x.c.page > 0 && !c.has(r.key) && !done.has(r.key)) c.set(r.key, { ...rowIn(r, id), p: Math.min(9999, x.c.page), of: 0, at: Math.min(first, when(x.c.found) || first), s: 0 }); } }
  if (!last) for (const [id, x] of all) if (!x.c.read && x.c.page > 0) { last = { key: rowOf.get(id)!.key, releaseId: id, page: Math.min(9999, x.c.page), pages: 0, at: added }; undated = true; break; }
  const hist: HistWork | null = c.size ? { w: histCard(work), c: [...c.values()].sort((a, b) => b.at - a.at), d: [...days.values()].sort((a, b) => a[0] - b[0]) } : null;

  // ---- the addresses: of a work that is kept all of them, else of what was done with
  const said = new Set(best.flatMap((m) => m.history.map((h) => `${m.source}|${h.url}`))); const places = new Map<string, { key: ChapterKey; url: string }[]>(); for (const [id, x] of all) if (g.kept || g.here || x.c.read || x.c.marked || x.c.page > 0 || said.has(id)) { const l = places.get(x.place), y = { key: rowOf.get(id)!.key, url: x.c.url }; if (l) l.push(y); else places.set(x.place, [y]); }
  // (In his languages it needs no word; else the language most of it was read in.)
  const langs = best.map((m) => src(m.source).lang).filter((l) => l && l !== 'all').map(langTag); const foreign = langs.length && !langs.some((l) => j.langs.some((y) => langMatch(l, y) > 0)) && langs.length === best.length ? langs[0] : undefined;
  const from: Made['from'] = {}; for (const m of best) { const top = Math.max(-1, ...m.chapters.map((x) => x.number ?? -1)), had = from[m.source]; from[m.source] = { n: Math.max(had?.n ?? 0, m.chapters.length), ...(Math.max(top, had?.top ?? -1) >= 0 ? { top: Math.max(top, had?.top ?? -1) } : {}), at: Math.max(had?.at ?? 0, ...m.chapters.map((x) => when(x.found))) }; }
  return { work, at: added, read: [...new Set(read)], marks: [...new Set(marks)], known, hist, ...(last ? { last } : {}), ...(undated ? { undated } : {}), ...(foreign ? { lang: foreign } : {}), from, addr: Object.fromEntries([...places].map(([p, l]) => [p, packAddresses(l)])), out, note: [...new Set(raws.map((m) => cleanNote(m.note)).filter(Boolean))].join('\n\n'), mode: best.find((m) => m.mode)?.mode ?? 0, tracks: tracks(raws.flatMap((m) => m.tracks.map((x): Tracked => ({ s: x.service, id: x.id, ...(x.progress ? { p: x.progress } : {}), ...(x.total ? { t: x.total } : {}), ...(x.score ? { v: x.score } : {}), ...(x.status ? { st: x.status } : {}) })))), cats: [...new Set(raws.flatMap((m) => m.cats.map((o) => cats.get(o)).filter((x): x is string => !!x)))] };
}

/* ---------- joined with what is here: the very same object given back when nothing is new ---------- */
/** One place at a service once, as far as either says it was read. */
function tracks(l: readonly Tracked[]): Tracked[] { const by = new Map<string, Tracked>(); for (const t of l) { const k = `${t.s} ${t.id}`, o = by.get(k); by.set(k, !o ? t : (t.p ?? 0) > (o.p ?? 0) ? { ...o, ...t } : o); } return [...by.values()]; }
export function addKnown(old: readonly KnownChapter[], now: readonly KnownChapter[]): readonly KnownChapter[] {
  const at = new Map(old.map((c, i) => [c.k, i])); let out: KnownChapter[] | null = null, more = false;
  for (const c of now) { const i = at.get(c.k); if (i === undefined) { (out ??= [...old]).push(c); more = true; continue; } const o = old[i], sure = o.l.filter((x) => x !== UNKNOWN), l = c.l.filter((x) => x !== UNKNOWN && !o.l.includes(x)), f = Math.min(o.f, c.f), d = c.at && (!o.at || c.at < o.at) ? c.at : undefined; if (l.length || d || f < o.f) (out ??= [...old])[i] = { ...o, l: l.length ? [...sure, ...l] : o.l, ...(d ? { at: d } : {}), f }; }
  return !out ? old : more ? out.sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || 0) : out;
}
/** Of a chapter read in both the longer time counts, and only what is more than before goes to its day. */
export function addHist(old: HistWork | undefined, now: HistWork): HistWork {
  if (!old) return now; const c = new Map(old.c.map((x) => [x.k, x])), d = new Map(old.d.map((x): [string, HistWork['d'][number]] => [`${x[0]} ${x[1]}`, x])); let did = false;
  for (const x of now.c) {
    const o = c.get(x.k), more = Math.max(0, x.s - (o?.s ?? 0)), ends = !!x.d && !o?.d; if (o && !more && !ends && o.at >= x.at) continue; did = true;
    c.set(x.k, !o ? x : { ...(o.at >= x.at ? o : x), s: Math.max(o.s, x.s), ...(o.d || x.d ? { d: 1 as const } : {}) }); if (!more && !ends) continue; const key = `${dayOf(x.at)} ${x.l ?? ''}`, y = d.get(key); d.set(key, y ? [y[0], y[1], y[2] + more, y[3] + (ends ? 1 : 0)] : [dayOf(x.at), x.l ?? '', more, ends ? 1 : 0]);
  }
  return did ? { w: old.w, c: [...c.values()].sort((a, b) => b.at - a.at), d: [...d.values()].sort((a, b) => a[0] - b[0]) } : old;
}
const union = <T>(a: readonly T[] | undefined, b: readonly T[]): T[] => [...new Set([...(a ?? []), ...b])];
const sameSet = (a: readonly unknown[] | undefined, b: readonly unknown[]): boolean => (a?.length ?? 0) === b.length;
/** Written above the other only when it says something else. */
const notes = (a: string | undefined, b: string): string | undefined => cleanNote(!a ? b : !b || a.includes(b) ? a : b.includes(a) ? b : `${a}\n\n${b}`) || undefined;

/** What one work brings beside what is here: the change of the library, the records to write, and what was there. */
interface Step { key: string; change: LibraryChange | null; ops: Op[]; was: Record<string, unknown>; had: LibraryEntry | null; read: number; marks: number; doubles?: number }
/** Whether the file knows something of who the work is for that its card here has not heard: a word where nobody had one, or
 *  a stricter one of its characters. */
const tells = (here: Work, file: Work): boolean => (!here.adult && !here.rating && (file.adult || !!file.rating)) || olderOf(here.young, file.young) !== here.young;
interface Has { entry: LibraryEntry | null; records: Map<string, unknown>; full: Work | null; waiting: { home: string; seen: Seen }[]; secret: ReturnType<typeof privateOf>; /** Whether a record may lead from this key to another. */ free: (key: string) => boolean }
function step(g: Go, m: Made, h: Has, j: Pick<BringJob, 'parts' | 'cats' | 'id' | 'at'>): Step {
  const p = j.parts, key = g.key, rec = <T>(kind: string): T | undefined => h.records.get(`${kind}:${key}`) as T | undefined; const ops: Op[] = [], was: Step['was'] = {}; const put = (kind: string, old: unknown, now: unknown): void => { if (now === old) return; was[`${kind}:${key}`] = old; ops.push([`${kind}:${key}`, now]); };
  const secret = [key, ...keysOf(m.work), ...(h.entry ? keysOf(h.entry.work) : [])].some((x) => h.secret.works.has(x)); const c = m.hist?.c.filter((x) => !h.secret.sources.includes(x.r.split('|', 1)[0])); const hist = !p.progress || secret || !m.hist || !c?.length ? null : c.length === m.hist.c.length ? m.hist : { ...m.hist, c };
  if (hist) put('hist', rec('hist'), addHist(rec('hist'), { ...hist, w: { ...hist.w, key } }));
  if (!g.kept && !g.here) {
    // ---- beside the library: it waits until the work is opened or added (seen.ts)
    const there = rec<Seen | SeenAt>('seen'), old = there && isSeen(there) ? there : undefined, marks = new ReadMarks(old?.m), size = marks.size; marks.join(marksIn(m.read)); const fresh = marks.size - size, mk = union(old?.marks, m.marks), last = m.last && (!old?.last || (!m.undated && m.last.at > old.last.at)) ? m.last : old?.last, out = p.settings ? union(old?.out, m.out) : old?.out ?? [];
    if (!old || fresh || !sameSet(old.marks, mk) || !sameSet(old.out, out) || last !== old.last) { const rest: Seen = { ...(old ?? { w: histCard(m.work), at: m.at, m: {} }) }; if (fresh) delete rest.woke; put('seen', there, { ...rest, w: { ...rest.w, key }, at: Math.max(rest.at, m.last?.at ?? 0), m: marks.data(), ...(mk.length ? { marks: mk } : {}), ...(last ? { last } : {}), ...(out.length ? { out } : {}) }); }
    if (!old) for (const y of keysOf(m.work)) if (y !== key && h.free(y)) { const at = seenKey(y); was[at] = undefined; ops.push([at, { to: key } satisfies SeenAt]); }
    if (Object.keys(m.addr).length) put('addr', rec('addr'), joinAddresses(rec('addr'), m.addr)); return { key, change: null, ops, was, had: null, read: fresh, marks: mk.length - (old?.marks?.length ?? 0) };
  }
  // ---- in it
  const e = h.entry, own = m.own; const waits = p.progress ? h.waiting : []; const read = p.progress ? union(m.read, waits.filter((x) => !x.seen.woke).flatMap((x) => new ReadMarks(x.seen.m).keys())) : []; const has = marksIn(e?.readKeys ?? []), more = read.filter((k) => !has.has(k)); const change: LibraryChange = { key };
  const refs = new Set(e?.work.sourceRefs.map((r) => `${r.sourceId}|${r.url}`)), ids = e?.work.ids; const grows = !e || m.work.sourceRefs.some((r) => !refs.has(`${r.sourceId}|${r.url}`)) || (Object.keys(m.work.ids) as (keyof Work['ids'])[]).some((k) => ids![k] === undefined) || tells(e.work, m.work); if (grows) change.work = e ? { ...joined(h.full ?? e.work, m.work), key: e.work.key } : g.key === m.work.key ? m.work : { ...m.work, key: g.key };
  if (!e || m.at < e.addedAt) change.addedAt = m.at; if (more.length) change.read = more;
  if (p.categories) { const cat = m.cats.map((n) => j.cats.find((x) => x.name === n)?.id).filter((x): x is string => !!x), all = union(e?.category, cat); if (!sameSet(e?.category, all)) change.category = all; }
  const last = [m.undated && e?.last ? undefined : m.last, ...waits.map((x) => x.seen.last)].reduce((a, b) => (b && (!a || b.at > a.at) ? b : a), undefined); if (p.progress && last && (!e?.last || last.at > e.last.at)) change.last = last;
  if (p.settings) { if (m.lang && !e?.lang) change.lang = m.lang; const mode = own?.prefs ?? (m.mode ? { mode: m.mode } : undefined); if (mode && !e?.readerPrefs?.mode) change.readerPrefs = { ...mode, ...e?.readerPrefs }; if (own?.groups?.length && !e?.preferredGroups.length) change.preferredGroups = own.groups; if (own?.syn && !e?.synopsisLang) change.synopsisLang = own.syn; }
  const t = m.tracks.find((x) => x.s === 2), al = own?.al ?? (t ? { ...(STATE[t.st ?? 0] ? { status: STATE[t.st!] } : {}), progress: Math.floor(t.p ?? 0) } : undefined); if (p.progress && al && (!e?.al || (own?.al?.id && !e.al.id))) change.al = al;
  // ---- the records beside it
  const known = addKnown(rec<KnownChapter[]>('known') ?? [], m.known); put('known', rec('known'), rec('known') || known.length ? known : undefined); if (Object.keys(m.addr).length) put('addr', rec('addr'), joinAddresses(rec('addr'), m.addr));
  const verbatim = !!own?.info && !rec('info') && p.progress && !waits.length, i = rec<WorkInfo>('info') ?? (verbatim ? own.info : undefined) ?? {}, now = marksIn([...(e?.readKeys ?? []), ...more]), lang = e?.lang ?? change.lang; const mk = p.progress ? union(i.marks, [...m.marks, ...waits.flatMap((x) => x.seen.marks ?? [])]) : i.marks ?? [], from = { ...i.from }; for (const [s, f] of Object.entries(m.from)) from[s] ??= f;
  const next = tidy({ ...i, ...(verbatim || !known.length || !(known !== rec('known') || more.length || change.lang) ? {} : counted(known, now, lang ?? i.lang)), ...(verbatim || rec('known') === known ? {} : { next: undefined }), marks: mk, note: p.settings ? notes(i.note, m.note) : verbatim ? undefined : i.note, groupsOut: p.settings ? union(i.groupsOut, [...m.out, ...waits.flatMap((x) => x.seen.out ?? [])]) : verbatim ? undefined : i.groupsOut, from: Object.keys(from).length ? from : undefined, tracks: p.progress ? tracks([...(i.tracks ?? []), ...m.tracks]) : i.tracks });
  if (rec('info') ? print(next) !== print(tidy(i)) : Object.keys(next).length) put('info', rec('info'), next); for (const x of waits) for (const op of gone(x.home, x.seen)) { if (h.records.get(op[0]) !== undefined || op[0] === seenKey(x.home)) was[op[0]] = h.records.get(op[0]) ?? x.seen; ops.push(op); }
  // ---- entries that were cards of their own there: written down as they were, as every joining is
  const each = change.work ? (m.halves ?? []).filter((x) => !x.work.sourceRefs.some((r) => refs.has(`${r.sourceId}|${r.url}`))).map((x): Half => ({ entry: { workKey: x.work.key, work: x.work, category: x.cats.map((n) => j.cats.find((c) => c.name === n)?.id).filter((c): c is string => !!c), preferredGroups: [], readKeys: p.progress ? x.read : [], addedAt: x.at, ...(p.progress && x.last ? { last: x.last } : {}) } })) : [];
  const main = e ? { entry: e } : each.shift(); if (main && each.length) { const id = `${j.id}-${g.es[0]}`; was[`join:${id}`] = undefined; ops.push([`join:${id}`, { id, key, at: j.at, by: 'self', main, parts: each } satisfies Joining]); }
  return { key, change: Object.keys(change).length > 1 ? change : null, ops, was, had: e, read: more.length, marks: mk.length - (i.marks?.length ?? 0), doubles: main ? each.length : 0 };
}

/* ---------- carried out ---------- */
/** Before and after, of one work: enough to take it back when nothing was done with it since, or only what came. */
interface Undo { had: LibraryEntry | null; change: LibraryChange | null; was: Record<string, unknown>; /** As it was left: missing where nothing was written. */ after?: Record<string, string>; info?: WorkInfo; entry?: string; hidden?: true }
/** What the reader himself put down of it. */
const ownPrint = (i: WorkInfo | undefined): string => print([i?.note, i?.marks, i?.cover, i?.own, i?.groupsOut]);
const entryPrint = (e: LibraryEntry | null): string => (e ? print([e.readKeys, e.category, e.last ? [e.last.key, e.last.page, e.last.at] : 0, e.lang, e.preferredGroups, e.readerPrefs, e.addedAt]) : '');
/** Its sources changed by the reader since: one of them gone, or one linked by hand. (Those the app finds by itself come beside.) */
const relinked = (e: LibraryEntry, was: Work): boolean => { const at = (r: SourceRef): string => `${r.sourceId}|${r.url}`, now = new Set(e.work.sourceRefs.map(at)), had = new Set(was.sourceRefs.map(at)); return [...had].some((x) => !now.has(x)) || e.work.sourceRefs.some((r) => r.linkedBy === 'user' && !had.has(at(r))); };
export class Bringing {
  private keys: ReadonlySet<string>; private heard = new Set<(j: BringJob) => void>(); private halt = new AbortController(); /** Done, stopped, or out of room: never rejected. */ readonly end: Promise<BringJob>;
  constructor(readonly job: BringJob, private go: readonly Go[], private file: Blob, private cats: ReadonlyMap<number, string>, private d: BringDeps) { this.keys = new Set(go.map((g) => g.key)); live.set(job.id, this); this.end = this.run().finally(() => live.delete(job.id)); }
  on(f: (j: BringJob) => void): () => void { this.heard.add(f); return () => { this.heard.delete(f); }; }
  /** After the piece under way; `resume` goes on from there. */
  stop(): Promise<BringJob> { this.halt.abort(); return this.end; }
  private say(): void { const j = this.job; tellBring(j.state === 'running' ? { id: j.id, ...tolled(j) } : null, this.d.keep.profile); for (const f of [...this.heard]) f(j); }
  private async run(): Promise<BringJob> {
    const j = this.job, k = this.d.keep; j.state = 'running'; delete j.why; this.say();
    try {
      if ((await printOf(this.file)) !== j.print) throw new BackupProblem('changed');
      const at = new Map<number, number>(), held = new Map<number, RawManga[]>(); let from = Infinity; for (let i = j.done; i < this.go.length; i++) for (const n of this.go[i].es) { at.set(n, i); if (n < from) from = n; }
      let batch: { g: Go; m: Made | null }[] = [], breath = performance.now(); let heavy = 0; const flush = async (): Promise<void> => { const b = batch; batch = []; heavy = 0; if (b.length) await this.piece(b); };
      if (from < Infinity) await readWorks(this.file, async (m, n) => {
        const i = at.get(n); if (i === undefined) return; const l = held.get(i) ?? []; if (m) l.push(m); held.set(i, l); const g = this.go[i]; if (n !== g.es.at(-1)) return; held.delete(i); let x: Made | null = null;
        // (An entry of ours that only says where it belongs, without the one it belongs to, is an entry like any other.)
        if (l.length) try { x = await make(l, g, j, this.cats, this.d.now()); const each = await halves(l, g, j, this.cats, this.d.now()); if (each.length) x.halves = each; } catch (e) { if (e instanceof BackupProblem) throw e; }
        batch.push({ g, m: x }); heavy += m?.sum.uploads ?? 0; if (performance.now() - breath > 16) { await pause(); breath = performance.now(); } if (batch.length >= this.d.piece || heavy > HEAVY) { await flush(); this.halt.signal.throwIfAborted(); }
      }, { from, signal: this.halt.signal });
      await flush(); await this.d.rate?.(this.d.library.all().map((e) => e.work), this.halt.signal); j.state = 'done'; j.ended = this.d.now(); const names = Object.fromEntries(Object.values(j.from).filter((s) => s.name).map((s) => [s.id, { name: s.name, lang: s.lang }])); await k.change<Record<string, unknown>>('names', (o) => ({ ...names, ...o })); await k.write([[jobKey(j.id), j], [goKey(j.id), undefined]]); await this.d.files.deleteFile(fileKey(j.id)).catch(() => undefined);
    } catch (e) {
      j.state = 'stopped'; const full = e instanceof NoRoom || (e instanceof Error && e.name === 'QuotaExceededError'); if (full) j.why = 'room'; else if (e instanceof BackupProblem) j.why = 'file'; else if (!this.halt.signal.aborted) j.why = 'other'; await k.set(jobKey(j.id), j).catch(() => undefined);
    }
    this.say(); if ((j.state === 'done' || j.sum.added || j.sum.joined) && typeof window !== 'undefined') window.dispatchEvent(new Event('kt-manga-brought')); /* (start.ts: what is missing on their cards is looked for.) */ return j;
  }
  /** Some works at once: first what they were, then the library, then their records with how far this came. */
  private piece(b: readonly { g: Go; m: Made | null }[]): Promise<void> {
    const j = this.job, k = this.d.keep, lib = this.d.library, secret = privateOf(k.profile); const seenOf = (m: Made): string[] => keysOf(m.work).map(seenKey); const keys = b.flatMap(({ g, m }) => (m ? [...['info', 'known', 'hist', 'addr', 'seen'].map((x) => `${x}:${g.key}`), ...seenOf(m)] : []));
    return k.together([...new Set(keys)], async (records) => {
      const homes = [...records].flatMap(([key, x]) => (key.startsWith('seen:') && !isSeen(x as Seen | SeenAt) ? [seenKey((x as SeenAt).to)] : [])); const far = await k.some<Seen>(homes.filter((x) => !records.has(x))); const full = new Map<string, Work | null>(); const by = (): Map<string, LibraryEntry> => new Map(lib.all().map((e) => [e.workKey, e])); let now = by(); for (const { g, m } of b) if (m && now.has(g.key)) full.set(g.key, await this.d.full(g.key).catch(() => null));
      const plan = (): Step[] => { const led = new Set<string>(), free = (y: string): boolean => !this.keys.has(y) && !records.has(seenKey(y)) && !led.has(y) && !!led.add(y); return b.flatMap(({ g, m }) => { if (!m) return []; const wait = new Map<string, Seen>(); if (g.kept || g.here) for (const key of [seenKey(g.key), ...seenOf(m)]) { const x = records.get(key) as Seen | SeenAt | undefined; if (!x) continue; const home = isSeen(x) ? key : seenKey(x.to), s = isSeen(x) ? x : (records.get(home) as Seen | undefined) ?? far.get(home); if (s && isSeen(s)) wait.set(home.slice(5), s); } return [step(g, m, { entry: now.get(g.key) ?? null, records, full: full.get(g.key) ?? null, waiting: [...wait].map(([home, seen]) => ({ home, seen })), secret, free }, j)]; }); };
      let steps = plan(); const undo = `${undoKey(j.id)}`; const before = await k.some<Undo>(steps.map((s) => undo + s.key)); const hidden = new Set(b.filter((x) => x.g.hidden).map((x) => x.g.key)); const first = (s: Step): Undo => { const o = before.get(undo + s.key); return o ?? { had: s.had, change: s.change, was: s.was, ...(hidden.has(s.key) ? { hidden: true as const } : {}) }; };
      const mine = (): Step[] => steps.filter((s) => s.change || s.ops.length); await k.write(mine().filter((s) => !before.has(undo + s.key)).map((s): Op => [undo + s.key, first(s)]));
      // (Read again: a page turned in the meantime is not written over.)
      for (const { g, m } of b) if (j.parts.categories && m && g.hidden && (g.kept || g.here)) for (const n of m.cats) if (!j.cats.some((c) => c.name === n)) { const had = new Set(lib.categories().map((c) => c.id)), c = category(lib, n); if (!c) continue; j.cats.push({ name: n, id: c.id }); if (!had.has(c.id)) j.made.push(c.id); }
      now = by(); steps = plan(); const back = lib.change(steps.map((s) => s.change).filter((c): c is LibraryChange => !!c)); if (!back) throw new NoRoom(); now = by(); const sum = { ...j.sum };
      for (const s of steps) { const g = b.find((x) => x.g.key === s.key)!.g; if (g.hidden) continue; if (g.kept || g.here) { if (!s.change && !s.ops.length) sum.same++; else if (first(s).had) sum.joined++; else sum.added++; } else if (s.ops.length) sum.others++; sum.read += s.read; sum.marks += s.marks; if (s.doubles) sum.doubles = (sum.doubles ?? 0) + s.doubles; } sum.damaged += b.filter((x) => !x.m && !x.g.hidden).length;
      const next = { ...j, sum, done: j.done + b.length };
      try { await k.write([...steps.flatMap((s) => s.ops), ...mine().map((s): Op => [undo + s.key, { ...first(s), after: { ...before.get(undo + s.key)?.after, ...Object.fromEntries(s.ops.map(([key, v]) => [key, print(v)])) }, ...(infoIn(s) ? { info: infoIn(s) } : before.get(undo + s.key)?.info ? { info: before.get(undo + s.key)!.info } : {}), entry: entryPrint(now.get(s.key) ?? null) }]), [jobKey(j.id), next]]); } catch (e) { back(); throw e; }
      j.sum = sum; j.done = next.done; this.say();
    });
  }
}
class NoRoom extends Error {}
const infoIn = (s: Step): WorkInfo | undefined => s.ops.find(([key]) => key.startsWith('info:'))?.[1] as WorkInfo | undefined;
const live = new Map<string, Bringing>();
export const running = (id: string): Bringing | undefined => live.get(id);
/** The one that is coming in now: only one at a time. */
export const atWork = (): Bringing | undefined => [...live.values()][0];

const category = (lib: AnyLibrary, name: string): { id: string } | null => lib.categories().find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? lib.addCategory(name);
/** Begins: from here on it goes by itself; `on` tells how far, `end` when it is over. Null: no room even to begin. */
export async function bring(file: Blob, plan: BackupPlan, parts: BringParts = ALL_PARTS, d?: BringDeps, name = ''): Promise<Bringing | null> {
  const deps = d ?? await depsFor(), k = deps.keep, lib = deps.library, now = deps.now(); await clearOld(k, deps); const go = works(plan, parts, new Map(lib.all().flatMap((e) => [e.workKey, ...keysOf(e.work)].map((k): [string, string] => [k, e.workKey])))).sort((a, b) => a.es.at(-1)! - b.es.at(-1)!); const id = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  // (Categories first; one of hidden works alone is made with the first of them: empty, it would be seen.)
  const cats: BringJob['cats'] = [], made: string[] = []; if (parts.categories && parts.library) { const had = new Set(lib.categories().map((c) => c.id)); for (const c of plan.categories) { const y = category(lib, c.name); if (!y) continue; cats.push({ name: c.name, id: y.id, ...(c.sort ? { sort: c.sort } : {}) }); if (!had.has(y.id)) made.push(y.id); } }
  const mark = new Set(made); if (made.length) shelfPrefs.edit((p) => ({ ...p, catSort: { ...p.catSort, ...Object.fromEntries(cats.filter((c) => c.sort && mark.has(c.id)).map((c) => [c.id, c.sort!])) } }), k.profile);
  const links: [string, string][] = []; for (const x of answers(plan)) { lib.link(x.a, x.b, x.how); links.push([x.a, x.b]); }
  const job: BringJob = { id, print: plan.print, name: line(name, 200), at: now, state: 'running', parts, langs: [...readingLangs()], from: plan.from, done: 0, total: go.length, ...(go.some((g) => g.hidden) ? { veiled: go.filter((g) => g.hidden).length } : {}), cats, made, links, sum: { added: 0, joined: 0, same: 0, others: 0, read: 0, marks: 0, damaged: plan.damaged, ...(plan.barred ? { barred: plan.barred } : {}) } };
  try { await deps.files.putFile(fileKey(id), file); await k.write([[jobKey(id), job], [goKey(id), go]]); } catch { await deps.files.deleteFile(fileKey(id)).catch(() => undefined); tidyUp(job, deps); return null; }
  return new Bringing(job, go, file, await catsOf(file), deps);
}
async function catsOf(file: Blob): Promise<Map<number, string>> { const { readList } = await import('./mihonBackup'); return new Map((await readList(file)).categories.map((c): [number, string] => [c.order, line(c.name, 60)])); }
/** Goes on where it stopped. Null: there is nothing to go on with. */
export async function resume(id: string, d?: BringDeps): Promise<Bringing | null> {
  const there = live.get(id); if (there) return there; const deps = d ?? await depsFor(), job = await deps.keep.get<BringJob>(jobKey(id)), go = await deps.keep.get<Go[]>(goKey(id)), file = await deps.files.getFile(fileKey(id)).catch(() => undefined); if (!job || !go || (job.state !== 'running' && job.state !== 'stopped')) return null;
  if (!file) { job.state = 'stopped'; job.why = 'file'; await deps.keep.set(jobKey(id), job); return null; } return new Bringing(job, go, file, await catsOf(file), deps);
}
/** All of them, the last first. One that is `running` while `running(id)` knows nothing of it was cut off: offered to go on. */
export const brings = async (k: Keep = keep()): Promise<BringJob[]> => [...(await k.many<BringJob>('bring:')).values()].sort((a, b) => b.at - a.at);
export const canUndo = (j: BringJob, now = Date.now()): boolean => j.state !== 'undone' && now - (j.ended ?? j.at) < UNDO_FOR && !live.has(j.id);
/** After seven days there is nothing to take back; the last ten are remembered by name. */
async function clearOld(k: Keep, d: BringDeps): Promise<void> {
  const now = d.now(); for (const [i, j] of (await brings(k)).entries()) { if (live.has(j.id) || (canUndo(j, now) && j.state !== 'undone')) continue; const left = await k.many<unknown>(undoKey(j.id)); await k.write([...[...left.keys()].map((x): Op => [undoKey(j.id) + x, undefined]), [goKey(j.id), undefined], ...(i >= 10 || j.state !== 'done' ? [[jobKey(j.id), undefined] as Op] : [])]); await d.files.deleteFile(fileKey(j.id)).catch(() => undefined); }
}
function tidyUp(j: BringJob, d: BringDeps): void {
  for (const [a, b] of j.links) d.library.link(a, b, null); const used = new Set(d.library.all().flatMap((e) => e.category)); const empty = j.made.filter((c) => !used.has(c)); for (const c of empty) d.library.removeCategory(c); if (empty.length) shelfPrefs.edit((p) => ({ ...p, catSort: Object.fromEntries(Object.entries(p.catSort).filter(([c]) => !empty.includes(c))) }), d.keep.profile);
}

/** What came with the import taken out of a record that was changed again since. */
function without(now: WorkInfo, came: WorkInfo, old: WorkInfo): WorkInfo {
  const out = { ...now } as Record<string, unknown>, c = came as Record<string, unknown>, o = old as Record<string, unknown>;
  for (const f of ['marks', 'note', 'groupsOut', 'tracks', 'from']) { if (print(out[f]) === print(c[f])) out[f] = o[f]; else if (Array.isArray(out[f])) { const had = new Set(((o[f] as unknown[]) ?? []).map(print)), more = new Set(((c[f] as unknown[]) ?? []).map(print).filter((x) => !had.has(x))); out[f] = (out[f] as unknown[]).filter((x) => !more.has(print(x))); } }
  return tidy(out as WorkInfo);
}
/** The works that import brought or added to, as long as it can be taken back (its records tell them). */
export async function broughtBy(id: string, d?: BringDeps): Promise<Set<string>> { return new Set([...await (d ?? await depsFor()).keep.many<Undo>(undoKey(id))].map(([key]) => key)); }
/** Taken back, a piece at a time too: what came goes, what was here is as it was; a work with which something was done
 *  since keeps that. Null: it cannot be (no room, too long ago). */
export async function undoBring(id: string, d?: BringDeps, on?: (part: number) => void): Promise<BringJob | null> {
  const deps = d ?? await depsFor(), k = deps.keep, lib = deps.library; await live.get(id)?.stop(); const j = await k.get<BringJob>(jobKey(id)); if (!j || !canUndo(j, deps.now())) return null; j.state = 'undoing'; j.back ??= { gone: 0, restored: 0, kept: 0 }; await k.set(jobKey(id), j); const all = [...await k.many<Undo>(undoKey(id))], total = all.length;
  while (all.length) {
    const b = all.splice(0, 60); const back: NonNullable<BringJob['back']> = { ...j.back! }; const recs = [...new Set(b.flatMap(([, u]) => Object.keys(u.was)))];
    const ok = await k.together(recs, async (now) => {
      const by = new Map(lib.all().map((e) => [e.workKey, e])), list: LibraryChange[] = [], ops: Op[] = [];
      for (const [key, u] of b) {
        const e = by.get(key) ?? null, c = u.change, info = now.get(`info:${key}`) as WorkInfo | undefined, left = c?.work ?? u.had?.work, moved = !!e && !!left && relinked(e, left), touched = e && u.entry !== undefined && (entryPrint(e) !== u.entry || moved || (!!u.info && ownPrint(info) !== ownPrint(u.info))); ops.push([undoKey(id) + key, undefined]); const count = (x: 'gone' | 'restored' | 'kept'): void => { if (!u.hidden) back[x]++; };
        // (New here and used since: it stays, whole.)
        if (c && !u.had && touched) { count('kept'); continue; }
        const whole = !u.had && !touched; let all = true;
        for (const [r, old] of Object.entries(u.was)) { const a = u.after?.[r], n = now.get(r); if (a === undefined) continue; if (print(n) === a || (whole && c)) ops.push([r, old]); else { all = false; if (r.startsWith('info:') && n && u.info) ops.push([r, without(n as WorkInfo, u.info, (old ?? {}) as WorkInfo)]); } }
        if (!c || !e) { count(!all ? 'kept' : u.had ? 'restored' : 'gone'); continue; } if (!u.had) { list.push({ key, gone: true, unread: 'all' }); count('gone'); continue; } const h = u.had;
        if (!touched) list.push({ key, ...(c.work ? { work: h.work } : {}), category: h.category, addedAt: h.addedAt, unread: 'all', read: h.readKeys, ...(c.last ? { last: h.last ?? null } : {}), lang: h.lang ?? '', synopsisLang: h.synopsisLang ?? '', preferredGroups: h.preferredGroups, readerPrefs: h.readerPrefs ?? {}, al: h.al ?? null });
        else { const came = new Set(c.read ?? []), cats = new Set(c.category?.filter((x) => !h.category.includes(x))); list.push({ key, ...(c.work && !moved ? { work: h.work } : {}), ...(cats.size ? { category: e.category.filter((x) => !cats.has(x)) } : {}), ...(c.addedAt !== undefined ? { addedAt: h.addedAt } : {}), ...(came.size ? { unread: [...came] } : {}), ...(c.last && e.last?.at === c.last.at ? { last: h.last ?? null } : {}), ...(c.lang && e.lang === c.lang ? { lang: h.lang ?? '' } : {}), ...(c.al ? { al: h.al ?? null } : {}) }); count('kept'); continue; } count('restored');
      }
      if (!lib.change(list)) return false; await k.write([...ops, [jobKey(id), { ...j, back }]]); return true;
    }); if (!ok) return null; j.back = back; on?.(1 - all.length / Math.max(1, total)); await pause();
  }
  tidyUp(j, deps); j.state = 'undone'; j.ended = deps.now(); await k.write([[jobKey(id), j], [goKey(id), undefined]]); await deps.files.deleteFile(fileKey(id)).catch(() => undefined); return j;
}
