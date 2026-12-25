// Moving works to another source: the same work is looked for by its names in the sources the reader picks, the matches
// are shown, and then taken over or added beside what is there. Only a name that is really the same (and not somebody
// else's work) counts as sure; anything merely alike is the reader's to confirm. Nothing changes until he says so, and
// it can be taken back.
// The search and what moves are ported from Mihon's BaseSmartSearchEngine.kt, MigrationListViewModel.kt and
// MigrateMangaUseCase.kt (commit e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015 Javier Tomás, © 2024 Mihon
// Open Source Project, Apache License 2.0 (NOTICE.md). Changed: all names of a work are compared, a lone result is not
// taken for the work by itself, and a work keeps its card — a copy means two sources on it, not two cards.
import { fold } from '../util/arNorm';
import { adopt } from './adopt';
import { buildChapters } from './chapters';
import { EngineError, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import { choice, keep, obj, strings, type Keep, type Op, type LibraryChange, type LibraryPort } from './keep';
import { counted, editInfo, infoKey, infoOf, knownKey, knownOf, marksIn, tidy, toKnown, type WorkInfo } from './known';
import { isQuotaError } from '../storage/recovery';
import { langMatch } from './lang';
import { inParts, partSaid, partsKnown } from './partPlace';
import { asAsked, mayShow, never, wouldGo } from './policy';
import { normTitle, partOf, readTitle, sameAuthors, splitNames } from './titles';
import type { ChapterKey, Lang, LibraryEntry, SourceRef, Work } from './types';
import { keysOf } from './works';

export interface MoveParts { chapters: boolean; marks: boolean; categories: boolean; note: boolean; cover: boolean; /** What was downloaded from the old source is deleted. */ dropDownloads: boolean }
export interface MovePrefs {
  /** Sources looked in, in this order. */
  sources: string[]; parts: MoveParts;
  /** Several shorter searches for each name too. */ deep: boolean;
  /** The source that has the most chapters, instead of the first that has the work. */ furthest: boolean;
  /** Works without a match, or without a newer chapter there, are left out of the list. */ hideNone: boolean; hideNoNewer: boolean;
}
const bool = (x: unknown, or: boolean): boolean => (typeof x === 'boolean' ? x : or);
export const movePrefs = choice<MovePrefs>('kt.manga.move', (x) => { const o = obj(x), p = obj(o.parts); return { sources: strings(o.sources), parts: { chapters: bool(p.chapters, true), marks: bool(p.marks, true), categories: bool(p.categories, true), note: bool(p.note, true), cover: bool(p.cover, true), dropDownloads: bool(p.dropDownloads, false) }, deep: bool(o.deep, false), furthest: bool(o.furthest, true), hideNone: bool(o.hideNone, false), hideNoNewer: bool(o.hideNoNewer, false) }; });

/* ---------- how alike two names are ---------- */
/** 1: the same, 0: nothing in common (letters to change, for their length). */
export function alike(a: string, b: string): number {
  const x = [...a].slice(0, 200), y = [...b].slice(0, 200); if (!x.length || !y.length) return x.length === y.length ? 1 : 0; let prev = Array.from({ length: y.length + 1 }, (_, i) => i), cur = new Array<number>(y.length + 1);
  for (let i = 1; i <= x.length; i++) { cur[0] = i; for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); [prev, cur] = [cur, prev]; }
  return 1 - prev[y.length] / Math.max(x.length, y.length);
}
/** A name without brackets, signs and case, for the shorter searches; read from its end when nothing is left that way. */
export function bareName(title: string): string {
  const t = title.toLowerCase(); const strip = (fwd: boolean): string => { const open = fwd ? '([<{【「' : ')]>}】」', shut = fwd ? ')]>}】」' : '([<{【「'; let depth = 0; const out: string[] = []; for (const c of fwd ? [...t] : [...t].reverse()) { if (open.includes(c)) depth++; else if (shut.includes(c)) { if (depth) depth--; } else if (!depth) out.push(c); } return (fwd ? out : out.reverse()).join(''); };
  let s = strip(true).trim(); if (s.length <= 5) s = strip(false).trim() || s; return s.replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
}
/** The whole name, its two longest words, its longest, its first two, its first. */
export function shorter(title: string): string[] { const s = bareName(title), w = s.split(' ').filter(Boolean), long = [...w].sort((a, b) => b.length - a.length); return [...new Set([s, long.slice(0, 2).join(' '), long[0] ?? '', w.slice(0, 2).join(' '), w[0] ?? ''])].filter((q) => q.length > 1); }
const MIN = 0.4;

/* ---------- looking for a work ---------- */
export interface Match { ref: SourceRef; manga: EngineManga; /** 0–1. */ alike: number; /** The same name, and nobody else's. */ sure: boolean; /** Chapters there in the languages he reads, and the highest number. */ chapters: number; top?: number }
export interface Looked { best: Match | null; others: Match[]; failed: { sourceId: string; why: string; url?: string }[] }
/** Why nothing is known of a work: not one of the sources asked answered. (That is not «no match».) */
export const unheard = (l: Looked | undefined, asked: number): string | undefined => (l && !l.best && l.failed.length && l.failed.length >= asked ? l.failed[0].why : undefined);
export interface LookIn { engine: Pick<MangaEngine, 'search' | 'chapters'>; /** The sources to look in, in order. */ sources: readonly EngineSource[]; langs: readonly Lang[]; deep?: boolean; furthest?: boolean; /** Words added to every search. */ extra?: string; signal?: AbortSignal; sideBySide?: number }

/** The names to search for in a source: in its language or in Latin letters first. */
function namesFor(w: Work, s: EngineSource, most: number): string[] {
  const latin = (t: string): boolean => /^[\u0000-\u024f\u1e00-\u1eff\u2000-\u206f]*$/.test(t); const rank = (t: Work['titles'][number]): number => (t.lang && s.lang !== 'all' && langMatch(t.lang, s.lang) > 0 ? 0 : t.kind === 'main' ? 1 : latin(t.text) ? 2 : 3);
  const seen = new Set<string>(); return [...w.titles].sort((a, b) => rank(a) - rank(b)).map((t) => readTitle(t.text).base || t.text).filter((t) => { const k = normTitle(t); return !!k && !seen.has(k) && seen.add(k); }).slice(0, most);
}
/** How a result compares with the work: null when it cannot be it (another part, a one-shot of a series, another author). */
export function compare(w: Pick<Work, 'titles' | 'authors' | 'format'>, m: EngineManga): { alike: number; sure: boolean } | null {
  const names = [m.title, ...(m.altTitles ?? [])], read = readTitle(m.title); if (read.format && read.format !== w.format) return null; const by = m.author ? sameAuthors(w.authors, splitNames(m.author).names) : 'unknown';
  const mine = new Set(w.titles.map((t) => normTitle(readTitle(t.text).base || t.text))); if (names.some((n) => mine.has(normTitle(readTitle(n).base || n)))) return by === 'other' ? null : { alike: 1, sure: true };
  if (by === 'other') return null; const part = partOf(m.title); let best = 0;
  for (const t of w.titles) { const p = partOf(t.text); if ((p?.n ?? 1) !== (part?.n ?? 1)) continue; for (const n of names) best = Math.max(best, alike(fold(bareName(t.text)), fold(bareName(n)))); }
  return best >= MIN ? { alike: best, sure: false } : null;
}
/** Whether an entry may be put beside this work: not one that is never shown, nor one whose name would make the two that. */
export const mayJoin = (w: Work, m: EngineManga, s: Pick<EngineSource, 'warning'>): boolean => mayShow({ ...asAsked(m, s), mine: true }, 'library') && !never({ ...w, titles: [...w.titles, ...[m.title, ...(m.altTitles ?? [])].map((text) => ({ text }))], genres: [...(w.genres ?? []), ...(m.genres ?? [])] });
async function lookInOne(e: Pick<LibraryEntry, 'work' | 'lang'>, s: EngineSource, d: LookIn): Promise<Match | null> {
  const w = e.work, have = new Set(w.sourceRefs.map((r) => `${r.sourceId}|${r.url}`)); const found = new Map<string, { m: EngineManga; alike: number; sure: boolean }>(); const names = namesFor(w, s, d.deep ? 3 : 2); const ask = async (q: string): Promise<void> => {
    d.signal?.throwIfAborted(); for (const m of (await d.engine.search(s.id, [q, d.extra?.trim()].filter(Boolean).join(' '), 1, undefined, d.signal)).items.slice(0, 40)) { if (have.has(`${s.id}|${m.url}`) || found.has(m.url)) continue; const c = compare(w, m); if (c && mayJoin(w, m, s)) found.set(m.url, { m, ...c }); }
  };
  for (const n of names) { await ask(n); if ([...found.values()].some((f) => f.sure)) break; }
  if (d.deep && ![...found.values()].some((f) => f.sure)) for (const q of [...new Set(names.flatMap(shorter))].slice(0, 6)) { await ask(q); if ([...found.values()].some((f) => f.sure)) break; }
  const best = [...found.values()].sort((a, b) => Number(b.sure) - Number(a.sure) || b.alike - a.alike)[0]; if (!best) return null;
  const list = await d.engine.chapters(s.id, best.m.url, d.signal); if (wouldGo(w, list.map((c) => c.name))) return null; const t = buildChapters({ lists: [{ sourceId: s.id, chapters: list, title: best.m.title, ...(s.lang && s.lang !== 'all' ? { lang: s.lang } : {}) }] }); const known = toKnown(t.rows, t.volumes, 0).filter((k) => { const want = e.lang ? [e.lang] : d.langs; return !want.length || k.l.some((l) => want.some((x) => langMatch(l, x) > 0)); }); const c = counted(known, marksIn([]), undefined);
  // (Of a work in parts: which of them that entry is; its other parts are found on the work's page.)
  const of = inParts(w) ? partsKnown(w) : undefined, said = of ? partSaid(best.m.title, of) : null;
  return { ref: { sourceId: s.id, url: best.m.url, title: best.m.title, ...(typeof said === 'number' ? { part: said } : {}), edition: readTitle(best.m.title).edition ?? 'main', linkedBy: 'title', ...(s.warning === 'adult' ? { adult: true } : {}) }, manga: best.m, alike: best.alike, sure: best.sure, chapters: c.total ?? 0, ...(c.top !== undefined ? { top: c.top } : {}) };
}
const better = (a: Match, b: Match): number => Number(b.sure) - Number(a.sure) || (b.top ?? -1) - (a.top ?? -1) || b.chapters - a.chapters || b.alike - a.alike;
/** The work looked for in these sources. A source that has it without a chapter in his languages is no help. */
export async function lookFor(e: Pick<LibraryEntry, 'work' | 'lang'>, d: LookIn): Promise<Looked> {
  const got: Match[] = [], failed: Looked['failed'] = []; const one = async (s: EngineSource): Promise<Match | null> => { try { const m = await lookInOne(e, s, d); return m && m.chapters > 0 ? m : null; } catch (err) { if (d.signal?.aborted) throw err; failed.push({ sourceId: s.id, why: err instanceof EngineError ? err.kind : 'source-error', ...(err instanceof EngineError && err.detail.url ? { url: err.detail.url } : {}) }); return null; } };
  if (!d.furthest) { for (const s of d.sources) { d.signal?.throwIfAborted(); const m = await one(s); if (m) got.push(m); if (m?.sure) break; } const best = got.find((m) => m.sure) ?? [...got].sort((a, b) => b.alike - a.alike)[0] ?? null; return { best, others: got.filter((m) => m !== best), failed }; }
  const left = [...d.sources]; await Promise.all(Array.from({ length: Math.min(d.sideBySide ?? 5, left.length) }, async () => { for (let s = left.shift(); s; s = left.shift()) { d.signal?.throwIfAborted(); const m = await one(s); if (m) got.push(m); } })); got.sort(better); return { best: got[0] ?? null, others: got.slice(1), failed };
}
/** The one the reader picked himself, from a source's own search. */
export const byHand = (m: EngineManga, x: { chapters?: number; top?: number; edition?: SourceRef['edition']; adult?: boolean } = {}): Match => ({ ref: { sourceId: m.sourceId, url: m.url, title: m.title, edition: x.edition ?? readTitle(m.title).edition ?? 'main', linkedBy: 'user', ...(x.adult ? { adult: true } : {}) }, manga: m, alike: 1, sure: true, chapters: x.chapters ?? 0, ...(x.top !== undefined ? { top: x.top } : {}) });

export interface MoveItem { key: string; entry: LibraryEntry; /** Highest chapter known now. */ top?: number; state: 'waiting' | 'looking' | 'found' | 'none' | 'left'; looked?: Looked; /** None of the sources answered, and why. */ why?: string; pick?: Match; /** To be moved: sure ones by themselves, the others when he says so. */ on: boolean }
/** Many works looked for one after another; each can be picked by hand, left out, or looked for again. */
export class MoveList {
  items: MoveItem[]; busy = false; private stopper: AbortController | null = null; private heard = new Set<() => void>();
  constructor(entries: readonly LibraryEntry[], infos: ReadonlyMap<string, WorkInfo>) { this.items = entries.map((entry) => ({ key: entry.workKey, entry, ...(infos.get(entry.workKey)?.top !== undefined ? { top: infos.get(entry.workKey)!.top } : {}), state: 'waiting', on: false })); }
  on(f: () => void): () => void { this.heard.add(f); return () => { this.heard.delete(f); }; }
  /** (Always the first that waits: one asked for again comes before those further down.) */
  private next(): MoveItem | undefined { return this.items.find((x) => x.state === 'waiting'); }
  private tell(): void { for (const f of [...this.heard]) f(); }
  async look(d: Omit<LookIn, 'signal'>): Promise<void> {
    if (this.busy) return; this.busy = true; const c = (this.stopper = new AbortController());
    try { for (let it = this.next(); it && !c.signal.aborted; it = this.next()) { it.state = 'looking'; this.tell(); try { const l = await lookFor(it.entry, { ...d, signal: c.signal }); if ((it.state as MoveItem['state']) !== 'looking') continue; it.looked = l; if (l.best) { it.pick = l.best; it.on = l.best.sure; it.state = 'found'; } else { it.state = 'none'; it.why = unheard(l, d.sources.length); } } catch { if (it.state === 'looking') it.state = c.signal.aborted ? 'waiting' : 'none'; } this.tell(); } }
    finally { this.busy = false; this.stopper = null; this.tell(); }
  }
  stop(): void { this.stopper?.abort(); }
  choose(key: string, m: Match): void { const it = this.items.find((x) => x.key === key); if (it) { it.pick = m; it.on = true; it.state = 'found'; this.tell(); } }
  leaveOut(key: string): void { const it = this.items.find((x) => x.key === key); if (it) { it.state = 'left'; it.on = false; this.tell(); } }
  again(key: string): void { const it = this.items.find((x) => x.key === key); if (it) { it.state = 'waiting'; delete it.pick; delete it.looked; delete it.why; it.on = false; this.tell(); } }
  turn(key: string, on: boolean): void { const it = this.items.find((x) => x.key === key); if (it?.pick) { it.on = on; this.tell(); } }
  get done(): number { return this.items.filter((x) => x.state !== 'waiting' && x.state !== 'looking').length; }
  shown(p: Pick<MovePrefs, 'hideNone' | 'hideNoNewer'>): MoveItem[] { return this.items.filter((x) => x.state !== 'left' && !(p.hideNone && x.state === 'none' && !x.why) && !(p.hideNoNewer && x.state === 'found' && x.pick!.ref.linkedBy !== 'user' && (x.pick!.top ?? 0) <= (x.top ?? 0))); }
}

/* ---------- taking it over ---------- */
/** `move`: the new source in place of the old ones (`from`: only of these; none given: all of them). `copy`: beside them. */
export interface MoveHow { how: 'move' | 'copy'; from?: readonly string[]; parts: Omit<MoveParts, 'dropDownloads'> & { dropDownloads?: boolean } }
/** What changes on the work's own card. Its marks are of chapters, not of sources, so they hold there as they are. */
export function moved(e: LibraryEntry, place: SourceRef, h: MoveHow): LibraryChange {
  // (He has seen it and said so: whatever its page tells, it is his place of the work from now on.)
  const { sure: _, ...at } = place, to: SourceRef = { ...at, linkedBy: place.linkedBy === 'id' ? 'id' : 'user' };
  const same = (r: SourceRef): boolean => r.sourceId === to.sourceId && r.url === to.url; const rest = e.work.sourceRefs.filter((r) => !same(r) && (h.how === 'copy' || (!!h.from && !h.from.includes(r.sourceId))));
  // (The place he stopped at names a release of the old source: the chapter stays, the release is looked for anew.)
  const last = e.last && h.how === 'move' && !rest.some((r) => r.sourceId === e.last!.releaseId.split('|', 1)[0]) ? { ...e.last, releaseId: '' } : undefined;
  return { key: e.workKey, work: { ...e.work, sourceRefs: h.how === 'copy' ? [...rest, to] : [to, ...rest] }, ...(h.parts.chapters ? last ? { last } : {} : { unread: 'all' as const, last: null }), ...(h.parts.categories ? {} : { category: [] }) };
}
export interface MoveDeps { library: LibraryPort; keep?: Keep; /** Downloads from these sources of a work deleted, after everything else went well. */ dropDownloads?: (work: string, sources: readonly string[]) => void }
type Undo = () => Promise<void>;
/** The picked ones taken over, all at once. Null: there was no room, nothing changed. */
export async function takeOver(items: readonly Pick<MoveItem, 'entry' | 'pick' | 'on'>[], h: MoveHow, d: MoveDeps): Promise<{ n: number; undo: Undo } | null> {
  const k = d.keep ?? keep(), todo = items.filter((i) => i.on && i.pick); if (!todo.length) return { n: 0, undo: async () => undefined }; const before = await Promise.all(todo.map(async (i) => [i.entry.workKey, await k.get(`info:${i.entry.workKey}`)] as const));
  const back = d.library.change(todo.map((i) => moved(i.entry, i.pick!.ref, h))); if (!back) return null;
  try {
    await k.together(before.map(([w]) => infoKey(w)), (is) => k.write(before.map(([w]): Op => { const x = (is.get(infoKey(w)) ?? {}) as WorkInfo; return [infoKey(w), tidy({ ...x, ...(h.parts.marks ? {} : { marks: undefined }), ...(h.parts.note ? {} : { note: undefined }), ...(h.parts.cover ? {} : { cover: undefined }), next: undefined, ...(h.parts.chapters ? {} : { unread: x.total }) })]; })));
  } catch (e) { back(); if (isQuotaError(e)) return null; throw e; }
  if (h.how === 'move' && h.parts.dropDownloads) for (const i of todo) d.dropDownloads?.(i.entry.workKey, i.entry.work.sourceRefs.filter((r) => r.sourceId !== i.pick!.ref.sourceId && (!h.from || h.from.includes(r.sourceId))).map((r) => r.sourceId));
  return { n: todo.length, undo: async () => { back(); await k.write(before.map(([w, v]) => [`info:${w}`, v])); } };
}

/** One work's reading moved to another work altogether (a second card of it, another edition, a wrong match put right).
 *  The other's own chapters say what counts as read: all up to the highest one read. */
export async function moveToWork(from: LibraryEntry, to: Work, h: MoveHow, d: MoveDeps): Promise<{ undo: Undo } | null> {
  const k = d.keep ?? keep(), had = d.library.get(to.key), a = from.workKey, b = to.key; if (keysOf(to).includes(a) || a === b) return null; const [known, target, info, there] = await Promise.all([knownOf(a, k), knownOf(b, k), infoOf(a, k), infoOf(b, k)]); const marks = marksIn(from.readKeys);
  const top = Math.max(0, ...from.readKeys.map((x) => Number(/^n:(\d+(?:\.\d+)?)/.exec(x)?.[1] ?? 0)), ...known.filter((c) => c.n !== undefined && marks.has(c.k)).map((c) => c.n!)); const keys = new Set(target.map((c) => c.k));
  // (Chapters the other does not list yet keep their marks, when both count alike: through, or anew in every volume.)
  const inVol = (l: readonly string[]): boolean => l.some((x) => /^v[^/]+\/n:/.test(x)), alike = inVol([...from.readKeys, ...known.map((c) => c.k)]) === inVol([...keys]), holds = (x: ChapterKey): boolean => alike || !keys.size || keys.has(x);
  const read: ChapterKey[] = target.length ? [...target.filter((c) => c.n !== undefined && c.n <= top).map((c) => c.k), ...from.readKeys.filter(holds)] : from.readKeys; const parts = h.parts;
  const change: LibraryChange[] = [{ key: b, work: had?.work ?? to, addedAt: h.how === 'move' ? Math.min(from.addedAt, had?.addedAt ?? Infinity) : had?.addedAt ?? Date.now(), category: [...new Set([...(had?.category ?? []), ...(parts.categories ? from.category : [])])], ...(parts.chapters && read.length ? { read: [...new Set(read)] } : {}), ...(parts.chapters && from.last && !had?.last ? { last: { ...from.last, releaseId: '' } } : {}), ...(from.lang && !had?.lang ? { lang: from.lang } : {}), ...(from.readerPrefs && !had?.readerPrefs ? { readerPrefs: from.readerPrefs } : {}) }, ...(h.how === 'move' ? [{ key: a, gone: true as const }] : [])];
  const records = [`info:${a}`, `known:${a}`, `hist:${a}`, `watch:${a}`, `info:${b}`, `known:${b}`, `hist:${b}`, `watch:${b}`]; const was = await Promise.all(records.map(async (r) => [r, await k.get(r)] as const)); const back = d.library.change(change); if (!back) return null;
  try {
    if (h.how === 'move') { await k.del(knownKey(a)); await adopt([a], b, k); }
    await editInfo(b, { ...there, ...(parts.marks && info.marks ? { marks: [...new Set([...(there.marks ?? []), ...info.marks.filter(holds)])] } : { marks: there.marks }), note: parts.note ? [there.note, info.note].filter((x, i, l) => x && l.indexOf(x) === i).join('\n\n') || undefined : there.note, cover: there.cover ?? (parts.cover ? info.cover : undefined), own: there.own ?? info.own, ...(target.length ? counted(target, marksIn(d.library.get(b)?.readKeys ?? []), had?.lang ?? from.lang) : {}) }, k);
  } catch (e) { back(); await k.write(was.map(([r, v]) => [r, v])).catch(() => undefined); if (isQuotaError(e)) return null; throw e; }
  if (h.how === 'move' && parts.dropDownloads) d.dropDownloads?.(a, from.work.sourceRefs.map((r) => r.sourceId));
  return { undo: async () => { back(); await k.write(was.map(([r, v]) => [r, v])); } };
}
