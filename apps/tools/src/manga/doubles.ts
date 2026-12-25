// Works that stand in the library twice. What is proven to be one work (a catalogue's number, the same entry of a source,
// the merging rules of works.ts) is joined without a question: one card with every place it is read at, everything read on
// either of them, the oldest date, all categories and notes. What is only likely is asked about. Each joining is written
// down with the cards as they were, so it can be taken apart later — «Not the same» — and is then never joined again.
import { adopt } from './adopt';
import { factsOfWork } from './chapterFeed';
import { keep, type Keep, type LibraryChange, type LibraryPort, type Op } from './keep';
import { infoKey, recount, setCover, tellCover, type WorkInfo } from './known';
import { handLinks, libraryPort, linkWorks, splitWorks, unlinkWorks } from './library';
import { mayShow } from './policy';
import { normTitle, readTitle } from './titles';
import type { LibraryEntry, Work } from './types';
import { agesOf, joined } from './twins';
import { cardIts, itsCover, shelfOf } from './whose';
import { buildWorks, keysOf, type HandLinks } from './works';

/** A card as it was before it was joined. */
export interface Half { entry: LibraryEntry; info?: WorkInfo }
export interface Joining { id: string; /** The card they stand on now. */ key: string; at: number; by: 'self' | 'user'; main: Half; parts: Half[] }
export interface Doubles { /** The best card first. */ sure: LibraryEntry[][]; maybe: [LibraryEntry, LibraryEntry][] }
export interface Links { get(): HandLinks; same(a: string, b: string): void; apart(a: string, b: string): void; off(a: string, b: string): void }
export interface DoublesDeps { library?: LibraryPort; keep?: Keep; links?: Links; now?: () => number }
const LINKS: Links = { get: handLinks, same: linkWorks, apart: splitWorks, off: unlinkWorks };
const RECORD = 'join:', SEEN = 'joinsSeen'; const KINDS = ['info:', 'known:', 'hist:', 'told:', 'watch:'];

const rank = (w: Work): number => (w.ids.al ? 0 : w.ids.md?.length ? 1 : w.ids.mb ? 2 : 3) + (w.key.startsWith('src:') ? 0.5 : 0);
const best = (a: LibraryEntry, b: LibraryEntry): number => rank(a.work) - rank(b.work) || b.readKeys.length - a.readKeys.length || b.work.sourceRefs.length - a.work.sourceRefs.length || a.addedAt - b.addedAt;

export function findDoubles(entries: readonly LibraryEntry[], hand: HandLinks = { same: [], apart: [] }): Doubles {
  const by = new Map(entries.map((e) => [e.workKey, e])), holder = new Map<string, LibraryEntry>(), same = [...hand.same];
  // (The very same entry of a source on two cards; unless AniList has two numbers for them.)
  for (const e of entries) for (const k of keysOf(e.work)) { const o = holder.get(k); if (!o) holder.set(k, e); else if (o !== e && !(o.work.ids.al && e.work.ids.al && o.work.ids.al !== e.work.ids.al)) same.push([o.workKey, e.workKey]); }
  // (He may have said it of one of their entries, or while a card had another key.)
  const apart = [...shelfOf(entries.map((e) => [e.workKey, e.work] as const), hand).apart].flatMap(([a, l]) => [...l].map((b): [string, string] => [a, b]));
  const out = buildWorks(entries.map((e) => ({ ...factsOfWork(e.work), at: e.workKey })), { same, apart });
  const groups = new Map<string, LibraryEntry[]>(); for (const e of entries) { const k = out.of.get(e.workKey) ?? e.workKey; const g = groups.get(k); if (g) g.push(e); else groups.set(k, [e]); }
  const at = (k: string): LibraryEntry | undefined => by.get(k) ?? groups.get(k)?.[0]; const seen = new Set<string>(); const maybe: Doubles['maybe'] = [];
  for (const m of out.maybe) { const a = at(m.a), b = at(m.b); if (!a || !b || a === b) continue; const id = [a.workKey, b.workKey].sort().join('\n'); if (seen.has(id)) continue; seen.add(id); maybe.push(best(a, b) <= 0 ? [a, b] : [b, a]); }
  return { sure: [...groups.values()].filter((g) => g.length > 1).map((g) => [...g].sort(best)), maybe };
}

/** One card out of several: what the others have is added to the first one's. */
export function together(g: readonly LibraryEntry[]): LibraryChange[] {
  const [a, ...rest] = g; const lasts = g.map((e) => e.last).filter((l): l is NonNullable<LibraryEntry['last']> => !!l).sort((x, y) => y.at - x.at); const first = <T>(of: (e: LibraryEntry) => T | undefined): T | undefined => { for (const e of g) { const v = of(e); if (v !== undefined) return v; } return undefined; };
  const lang = first((e) => e.lang), groups = [...new Set(g.flatMap((e) => e.preferredGroups))], how = first((e) => e.readerPrefs), al = first((e) => (e.al?.id ? e.al : undefined));
  return [{ key: a.workKey, work: rest.reduce((w, e) => joined(w, e.work), a.work), category: [...new Set(g.flatMap((e) => e.category))], addedAt: Math.min(...g.map((e) => e.addedAt)), read: [...new Set(g.flatMap((e) => e.readKeys))], ...(lasts[0] ? { last: lasts[0] } : {}), ...(lang ? { lang } : {}), ...(groups.length ? { preferredGroups: groups } : {}), ...(how ? { readerPrefs: how } : {}), ...(al && al !== a.al ? { al } : {}) },
    // (Nothing read is left behind under the old card, or it would be «continue reading» twice.)
    ...rest.flatMap((e): LibraryChange[] => [{ key: e.workKey, unread: 'all', last: null }, { key: e.workKey, gone: true }])];
}
let count = 0; let turn: Promise<unknown> = Promise.resolve();
/** One after the other: two looks at once (the library's page, a work's, the reader) each joined the same cards, and it
 *  was written down and told twice. */
const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const mine = turn.then(f); turn = mine.catch(() => undefined); return mine; };
/** What he says of these pairs now. Answers how to go back to what he had said before. */
function say(links: Links, how: 'same' | 'apart', pairs: readonly (readonly [string, string])[], not: readonly (readonly [string, string])[] = []): () => void {
  const { same, apart } = links.get(), is = (l: readonly (readonly [string, string])[], a: string, b: string): boolean => l.some(([x, y]) => (x === a && y === b) || (x === b && y === a)), was = [...pairs, ...not].map(([a, b]) => [a, b, is(apart, a, b) ? 'apart' : is(same, a, b) ? 'same' : 'off'] as const);
  for (const [a, b] of not) links.off(a, b); for (const [a, b] of pairs) links[how](a, b); return () => { for (const [a, b, then] of was) links[then](a, b); };
}
/** That one of them is for adults may only be written down under its number in a catalogue (learnt while its cover was looked for),
 *  and the joined card has room for one number of each: then its card says so itself, as it would if it had been told. */
const told = (g: readonly LibraryEntry[]): Promise<LibraryEntry[]> => {
  const has = new Set([g[0].workKey, ...keysOf(together(g)[0].work!)]); return Promise.all(g.map(async (e) => {
    const off = e.work.adult ? [] : [...new Set([e.workKey, ...keysOf(e.work)])].filter((k) => !has.has(k)), said = off.length ? await import('./covers').then((m) => m.marked(off)).catch(() => []) : []; if (!said.length) return e;
    return { ...e, work: { ...e.work, adult: true, adultFrom: [...new Set([...(e.work.adultFrom ?? []), ...said.map(([k]) => (k.startsWith('src:') ? k.slice(4, k.indexOf('|')) : k.slice(0, k.indexOf(':'))))])], ...(said.some(([, n]) => n === 2) ? { young: 'never' as const } : {}) } };
  }));
};
/** These cards joined, all at once. Null: there was no room, nothing changed. (n 0: they had been joined meanwhile.) */
export const joinWorks = (groups: readonly (readonly LibraryEntry[])[], by: Joining['by'], d: DoublesDeps = {}): ReturnType<typeof join> => inTurn(() => join(groups, by, d));
async function join(groups: readonly (readonly LibraryEntry[])[], by: Joining['by'], d: DoublesDeps): Promise<{ n: number; undo: () => Promise<void> } | null> {
  const lib = d.library ?? libraryPort, k = d.keep ?? keep(), links = d.links ?? LINKS, now = d.now?.() ?? Date.now(); const here = (g: readonly LibraryEntry[]): LibraryEntry[] => g.flatMap((e) => lib.get(e.workKey) ?? []); let todo = await Promise.all(groups.map(here).filter((g) => g.length > 1).map(told)); if (!todo.length) return { n: 0, undo: async () => undefined };
  const made: string[] = []; const names = todo.flatMap((g) => g.flatMap((e) => KINDS.map((x) => x + e.workKey))); const was: Op[] = await Promise.all(names.map(async (x): Promise<Op> => [x, await k.get(x)])); const info = (key: string): WorkInfo | undefined => was.find(([x]) => x === infoKey(key))?.[1] as WorkInfo | undefined;
  const half = (e: LibraryEntry): Half => ({ entry: e, ...(info(e.workKey) ? { info: info(e.workKey) } : {}) }); const records = todo.map((g): Op => { const id = `${now.toString(36)}-${(count++).toString(36)}`; made.push(RECORD + id); return [RECORD + id, { id, key: g[0].workKey, at: now, by, main: half(g[0]), parts: g.slice(1).map(half) } satisfies Joining]; }); const forget = made.map((x): Op => [x, undefined]);
  // (Written down first, all in one go: no card is ever joined without the way to take it apart. A note of a joining that
  // was cut short before the cards were touched is dropped here.)
  try { const cards = new Map(todo.flat().map((e) => [e.workKey, e.addedAt])); const short = [...(await k.many<Joining>(RECORD)).values()].filter((j) => j.parts.some((p) => cards.get(p.entry.workKey) === p.entry.addedAt)); await k.write([...short.map((j): Op => [RECORD + j.id, undefined]), ...records]); } catch { return null; }
  // (As they are now: a chapter may have been read, or a card taken out, while that was written.)
  const latest = todo.map((g) => here(g).map((e) => { const x = g.find((y) => y.workKey === e.workKey)!.work; return x.adult && !e.work.adult ? { ...e, work: { ...e.work, adult: true, adultFrom: x.adultFrom, ...(x.young ? { young: x.young } : {}) } } : e; })); if (latest.some((g, i) => g.length < todo[i].length)) { await k.write(forget).catch(() => undefined); return { n: 0, undo: async () => undefined }; } todo = latest;
  // (By his own word they are one, whatever he had said before of an entry of the one and one of the other: or the card would not take that in.
  // And the number AniList has for one of them, when the card has another one's already: nobody could tell any more that it is the same work.)
  const mine = by === 'user' ? todo : [], all = (e: LibraryEntry): Set<string> => new Set([e.workKey, ...keysOf(e.work)]), sets = mine.map((g) => g.map(all)), un = say(links, 'same', mine.flatMap((g) => { const { al } = together(g)[0].work!.ids; return g.slice(1).flatMap((e) => [...new Set([e.workKey, ...(e.work.ids.al && e.work.ids.al !== al ? [`al:${e.work.ids.al}`] : [])])].map((x) => [g[0].workKey, x] as const)); }), mine.length ? links.get().apart.filter(([a, b]) => sets.some((g) => g.some((x) => x.has(a)) && g.some((x) => x.has(b)))) : []);
  const back = lib.change(todo.flatMap(together)); if (!back) { un(); await k.write(forget).catch(() => undefined); return null; }
  const undo = async (): Promise<void> => { back(); un(); await k.write([...was, ...forget]); for (const g of todo) if (g.some((e) => info(e.workKey)?.cover)) for (const e of g) tellCover(e.workKey); };
  try {
    for (const g of todo) { await adopt(g.slice(1).map((e) => e.workKey), g[0].workKey, k); const e = lib.get(g[0].workKey); if (e) await recount(e, e.lang ?? info(g[0].workKey)?.lang, k); }
  } catch { await undo().catch(() => undefined); return null; }
  return { n: todo.reduce((n, g) => n + g.length - 1, 0), undo };
}

/** One of them made a card of its own again, as it was, with what it had read; the two are never joined again. */
export async function takeApart(j: Joining, i: number, d: DoublesDeps = {}): Promise<{ undo: () => Promise<void> } | null> {
  const lib = d.library ?? libraryPort, k = d.keep ?? keep(), links = d.links ?? LINKS; const part = j.parts[i]; if (!part) return null; const p = part.entry, stay = [j.main, ...j.parts.filter((_, x) => x !== i)].map((h) => h.entry);
  const mine = new Set(keysOf(j.main.entry.work)); const now = lib.get(j.key) ?? lib.all().find((e) => keysOf(e.work).some((x) => mine.has(x)));
  // (The card they stand on may have got this one's key since: this one takes its place then, and the others have the key of their own again. The one was written over the other.)
  const took = now?.workKey === p.workKey, to = took ? j.main.entry.workKey : now?.workKey ?? ''; const change: LibraryChange[] = [{ key: p.workKey, ...(took ? { outright: true, unread: 'all', last: null, lang: '', preferredGroups: [], readerPrefs: {}, al: null } : {}), work: p.work, category: p.category, addedAt: p.addedAt, read: p.readKeys, ...(p.last ? { last: p.last } : {}), ...(p.lang ? { lang: p.lang } : {}), ...(p.preferredGroups.length ? { preferredGroups: p.preferredGroups } : {}), ...(p.readerPrefs ? { readerPrefs: p.readerPrefs } : {}), ...(p.al ? { al: p.al } : {}) }];
  if (now) {
    // (Taken off the card that stays: only what came with this one.)
    const ref = (r: { sourceId: string; url: string }): string => `${r.sourceId}|${r.url}`; const refs = new Set(stay.flatMap((e) => e.work.sourceRefs.map(ref))), names = new Set(stay.flatMap((e) => e.work.titles.map((t) => t.text))), md = new Set(stay.flatMap((e) => e.work.ids.md ?? [])), read = new Set(stay.flatMap((e) => e.readKeys)), cats = new Set(stay.flatMap((e) => e.category));
    const theirs = { refs: new Set(p.work.sourceRefs.map(ref)), names: new Set(p.work.titles.map((t) => t.text)), md: new Set(p.work.ids.md ?? []), cats: new Set(p.category) }; const ids = { ...now.work.ids }; for (const f of ['al', 'mal', 'mb', 'mu', 'kt'] as const) if (ids[f] !== undefined && ids[f] === p.work.ids[f] && !stay.some((e) => e.work.ids[f] === ids[f])) delete ids[f]; if (ids.md) { ids.md = ids.md.filter((x) => md.has(x) || !theirs.md.has(x)); if (!ids.md.length) delete ids.md; }
    const card: Work = { ...now.work, key: to, ids, titles: now.work.titles.filter((t) => names.has(t.text) || !theirs.names.has(t.text)), sourceRefs: now.work.sourceRefs.filter((r) => refs.has(ref(r)) || !theirs.refs.has(ref(r))) };
    // (Who it is for: the word of the cards that stay, unless something else was learned since they were joined. Then it is said of the one whose entry told it; of both, when nobody can tell.)
    const word = (w: Pick<Work, 'adult' | 'adultFrom' | 'rating' | 'young'>): string => JSON.stringify([w.adult, w.adultFrom, w.rating, w.young]), then = agesOf([j.main, ...j.parts].map((h) => h.entry.work)), by = new Set(now.work.adultFrom ?? []), says = (w: Work): boolean => keysOf(w).some((x) => by.has(x.startsWith('src:') ? x.slice(4, x.indexOf('|')) : x.slice(0, x.indexOf(':'))));
    const grown = !!now.work.adult && !then.adult, its = grown && says(p.work), ages = word(now.work) === word(then) || (its && !says(card)) ? agesOf(stay.map((e) => e.work)) : {}; if (grown && (its || !says(card))) change[0].work = { ...p.work, adult: true, adultFrom: now.work.adultFrom, rating: now.work.rating };
    // (The address of its cover stays only if it is of one of the entries that stay.)
    const cover = itsCover(cardIts(shelfOf([], links.get()), to, card), [now.work, ...stay.map((e) => e.work)]);
    const off = new Set(p.readKeys.filter((x) => !read.has(x))), { last, lang, preferredGroups, readerPrefs } = now;
    // (The entry he tracks it with goes with the one that brought it.)
    const al = p.al?.id && now.al?.id === p.al.id && !stay.some((e) => e.al?.id === p.al!.id) ? stay.find((e) => e.al?.id)?.al ?? j.main.entry.al ?? null : took ? now.al : undefined;
    change.push({ key: to, outright: true, work: { ...card, ...ages, cover }, category: now.category.filter((c) => cats.has(c) || !theirs.cats.has(c)), addedAt: Math.min(...stay.map((e) => e.addedAt)), ...(took ? { read: now.readKeys.filter((x) => !off.has(x)), preferredGroups, ...(last ? { last } : {}), ...(lang ? { lang } : {}), ...(readerPrefs ? { readerPrefs } : {}) } : { unread: [...off] }), ...(now.last && p.last && now.last.at === p.last.at ? { last: j.main.entry.last ?? null } : {}), ...(al !== undefined ? { al } : {}) });
  }
  const id = RECORD + j.id, info = infoKey(p.workKey), stays = now ? infoKey(took ? p.workKey : to) : ''; const was: Op[] = await Promise.all([...new Set([id, info, ...(stays ? [stays] : []), ...(took ? [...KINDS, 'addr:'].flatMap((x) => [x + p.workKey, x + to]) : [])])].map(async (x): Promise<Op> => [x, await k.get(x)]));
  // (… and the one he chose for this one, when he had chosen none for the others.)
  const chosen = (was.find(([x]) => x === stays)?.[1] as WorkInfo | undefined)?.cover, his = !!chosen && chosen === part.info?.cover && ![j.main, ...j.parts.filter((_, x) => x !== i)].some((h) => h.info?.cover === chosen);
  const back = lib.change(change); if (!back) return null; const left = new Set(stay.flatMap((e) => [e.workKey, ...keysOf(e.work)])), only = new Set([p.workKey, ...keysOf(p.work).filter((x) => !left.has(x))]), were = links.get().same;
  // (Nor is any entry of it the same as they are, though he had said so.)
  const un = say(links, 'apart', stay.flatMap(({ workKey: e }) => [...new Set([p.workKey, ...were.flatMap(([a, b]) => (a === e && only.has(b) ? [b] : b === e && only.has(a) ? [a] : []))])].filter((x) => x !== e).map((x) => [e, x] as const))), rest = j.parts.filter((_, x) => x !== i);
  const undo = async (): Promise<void> => { back(); un(); await k.write(was); if (his) await setCover(now!.workKey, chosen!, k); };
  try { if (took) await adopt([p.workKey], to, k); if (his) await setCover(to, null, k); await k.write([[id, rest.length ? { ...j, parts: rest } : undefined], [info, part.info]]); if (part.info?.cover) tellCover(p.workKey); if (now) { const e = lib.get(to); if (e) await recount(e, e.lang, k); } } catch { await undo().catch(() => undefined); return null; }
  return { undo };
}
/** «Keep both»: not asked about again. Answers how to take it back. */
export function keepBoth(a: string, b: string, links: Links = LINKS): () => void { links.apart(a, b); return () => links.off(a, b); }

const show = (w: Work): boolean => mayShow({ ...w, mine: true }, 'library');
/** What was joined, the newest first: only what may be shown, and still stands in the library. */
export async function joinings(d: DoublesDeps = {}): Promise<Joining[]> { const k = d.keep ?? keep(), lib = d.library ?? libraryPort, here = new Set(lib.all().flatMap((e) => keysOf(e.work))), cards = new Map(lib.all().map((e) => [e.workKey, e.addedAt])); return [...(await k.many<Joining>(RECORD)).values()].filter((j) => !j.parts.some((p) => cards.get(p.entry.workKey) === p.entry.addedAt) && (here.has(j.key) || keysOf(j.main.entry.work).some((x) => here.has(x))) && [j.main, ...j.parts].every((h) => show(h.entry.work))).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1)); }
/** How many were joined by themselves since the reader last looked. */
export async function news(d: DoublesDeps = {}): Promise<number> { const k = d.keep ?? keep(), seen = (await k.get<number>(SEEN)) ?? 0; return (await joinings(d)).filter((j) => j.by === 'self' && j.at > seen).reduce((n, j) => n + j.parts.length, 0); }
export const newsSeen = (d: DoublesDeps = {}): Promise<unknown> => (d.keep ?? keep()).set(SEEN, d.now?.() ?? Date.now());

/** Only cards that share a number, a source's entry or a name with another one are worth weighing: found in small steps, so
 *  that a page of thousands of works never waits for it. */
export async function suspects(all: readonly LibraryEntry[], pause: () => Promise<unknown> = () => new Promise((r) => { setTimeout(r); })): Promise<LibraryEntry[]> {
  const first = new Map<string, LibraryEntry>(), out = new Set<LibraryEntry>(); let from = Date.now();
  for (const e of all) {
    for (const k of new Set([...keysOf(e.work), ...(e.work.ids.mal ? [`mal:${e.work.ids.mal}`] : []), ...e.work.titles.map((x) => `=${normTitle(readTitle(x.text).base || x.text)}`)])) { if (k === '=') continue; const o = first.get(k); if (!o) first.set(k, e); else if (o !== e) { out.add(o); out.add(e); } }
    if (Date.now() - from > 8) { await pause(); from = Date.now(); }
  }
  return all.filter((e) => out.has(e));
}
let looked = ''; let likely: Doubles['maybe'] = [];
/** The library gone through once for what is in it now: what is proven is joined, what is likely is kept to be asked. */
export const tidyDoubles = (d: DoublesDeps = {}): ReturnType<typeof tidy> => inTurn(() => tidy(d));
async function tidy(d: DoublesDeps): Promise<{ joined: number; maybe: Doubles['maybe'] }> {
  const lib = d.library ?? libraryPort, links = d.links ?? LINKS; const sign = (): string => JSON.stringify([links.get(), lib.all().map((e) => [e.workKey, e.work.sourceRefs.length, e.work.titles.length])]); const stamp = sign(); if (stamp === looked) return { joined: 0, maybe: likely };
  const some = await suspects(lib.all()); if (stamp !== sign()) return tidy(d); const f = findDoubles(some, links.get()); const r = f.sure.length ? await join(f.sure, 'self', d) : null;
  const here = new Map(lib.all().map((e) => [e.workKey, e])); likely = f.maybe.filter(([a, b]) => here.has(a.workKey) && here.has(b.workKey)).map(([a, b]) => [here.get(a.workKey)!, here.get(b.workKey)!]); looked = r?.n ? '' : stamp; return { joined: r?.n ?? 0, maybe: likely };
}
