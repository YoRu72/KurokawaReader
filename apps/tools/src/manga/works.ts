// One card per work, out of what every catalogue and source says of it. Two entries are one work when the user said so,
// when they carry the same id, or when a title is equal and something else says it too (an author, the year and country,
// the first chapter's name, a second title in another script). A title alone never joins: a series and its pilot, a novel
// and its comic, the parts of a long series often share one, and a wrong join mixes two works' chapters and sends wrong
// progress. An id that names something plainly else (a one-shot's entry with the id of its series) is a relation, not the
// id. A name counts for the work it is the title of, before a work that only lists it: a book of stories lists the stories
// in it. What stays apart for want of proof is offered as «maybe the same», with what would have to be asked for; what
// something speaks against is not. The coloured printing of a work is an edition inside it; parts and seasons that are
// works of their own stay apart. The outcome depends on what is said, never on who answered first.
import { fold } from '../util/arNorm';
import { langTag } from './lang';
import { barred, higher, olderOf } from './rated';
import { CROWD, earTitle, isHouse, likenesses, makersOf, marksDiffer, otherPart, ownWords, printOf, sameWords, taleOf, telling, type Likeness, type Print } from './proofs';
import { apartBy, nameKeys, normTitle, partOf, readTitle, sameAuthors, scriptOf } from './titles';
import type { Edition, SourceRef, Synopsis, Work, WorkFacts, WorkRelation, WorkTitle } from './types';

/** What the user joined or split by hand: pairs of keys (a work's, or a source entry's «src:…»). */
export interface HandLinks { same: [string, string][]; apart: [string, string][] }
export interface Maybe { /** Keys of the two works. */ a: string; b: string; /** What may bring the proof: entries whose own page has not been asked for yet (their facts' `at`), and catalogue ids nobody has told of («al:132182»). */ ask: string[] }
/** A catalogue's entry whose facts would settle something: `id` an entry of these carries but may not be («id»: a one-shot
 *  with what is perhaps its series' id), or the work whose title one of these bears («name»: a story of a known book, a
 *  series known by its pilot only). */
export interface Asked { id: string; for: string[]; why: 'id' | 'name' }
export interface WorksOut { /** In the order they first turned up. */ works: Work[]; /** Every key and address → its work's key. */ of: Map<string, string>; maybe: Maybe[]; ask: Asked[] }

/** Every key one entry is known by. */
export const keysOfFacts = (f: Pick<WorkFacts, 'at' | 'ids'>): string[] => [...new Set([f.at, ...(f.ids.al ? [`al:${f.ids.al}`] : []), ...(f.ids.md ?? []).map((m) => `md:${m}`), ...(f.ids.mb ? [`mb:${f.ids.mb}`] : [])])];
/** Every key a work is known by, the best first: what was kept under any of them is this work's. */
export const keysOf = (w: Pick<Work, 'key' | 'ids' | 'sourceRefs'>): string[] => [...new Set([w.key, ...(w.ids.al ? [`al:${w.ids.al}`] : []), ...(w.ids.md ?? []).map((m) => `md:${m}`), ...(w.ids.mb ? [`mb:${w.ids.mb}`] : []), ...w.sourceRefs.map((r) => `src:${r.sourceId}|${r.url}`)])];

/* ---------- what one entry says, read once ---------- */
const RANK = (f: WorkFacts): number => (f.from === 'al' ? 0 : f.from === 'md' ? 1 : f.from === 'mb' ? 2 : 3);
/** «single»: a catalogue calls it a manga, of one chapter — which is what others call a one-shot. */
type Shape = 'novel' | 'oneshot' | 'single' | 'series';
interface Name { text: string; main: boolean; /** Nothing was read off it. */ whole: boolean }
interface Doubt { text: string; who?: string[]; or?: string; weak?: boolean }
interface Reading { names: Map<string, Name>; doubts: Map<string, Doubt>; pairs: [string, string][]; parts: Set<number>; series: Set<string>; parents: Set<string>; events: Set<string>; /** Its titles, and all its names, as written. */ titles: string[]; all: string[]; /** Who made it, without houses; nobody for a book by a crowd. */ authors: string[]; makers: string[]; crowd: boolean; /** Stories it holds, by name. */ inside: Set<string>; prints: Print[]; shape?: Shape; /** Its title itself says one-shot. */ marked: boolean; pilot: boolean; grown: boolean; /** One upload of one book, signed in its title: «[Circle (Artist)] …». */ piece: boolean }
interface Entry { f: WorkFacts; i: number; keys: Set<string>; r: Reading; /** Its AniList id is that work's for certain. */ firm: boolean; /** Names it lists that are another work's. */ taken: Set<string>; /** The families of works it is of. */ kin: Set<string>; /** Entries like it, though their names differ. */ like: Map<Entry, Likeness> }

const running = (f: WorkFacts): boolean => f.status === 'ongoing' || f.status === 'hiatus';
/** (Two chapters are said of one-shots in two halves: neither the one nor the other. What a source says of its state is
 *  mostly «ongoing», whatever it is.) */
const shapeOf = (f: WorkFacts, marked: boolean): Shape | undefined => (f.format === 'novel' ? 'novel' : f.format === 'oneshot' || marked ? 'oneshot' : RANK(f) === 3 ? ((f.held ?? 0) > 3 ? 'series' : f.held === 1 && f.status === 'finished' ? 'single' : undefined) : running(f) || (f.chapters ?? 0) > 2 || (f.volumes ?? 0) > 1 ? 'series' : f.chapters === 1 ? 'single' : undefined);
/** A book of stories: its list of other names holds the stories' names as well. (Folded text.) */
const STORIES = /short (?:stor(?:y|ies)|comics?)|(?:stor(?:y|ies)|manga|horror|works|masterpieces?|one ?shots?) collection|collect(?:ed|ion of) (?:short )?(?:stories|works)|anthology|tanpen ?(?:shu|collection)|sakuhin ?shu|kessaku ?shu|短[編篇]|作品集|傑作集|アンソロジー|단편집|작품집|histoires courtes|historias cortas|historias curtas|racconti|kurzgeschichten|opowiadan|сборник|рассказ|قصص|cerita pendek|tuyen tap/;
/** Four names or more in its own language that have nothing to do with one another: the stories in it, whatever it is called. */
function manyNames(f: WorkFacts): string[] | null {
  if (RANK(f) === 3 || running(f) || (f.volumes ?? 0) > 2 || f.titles.length < 8) return null;
  const own = new Set(f.titles.filter((t) => t.lang === f.origin && /^(?:ja|ko|zh)/.test(t.lang ?? '') && !/^latin$/.test(scriptOf(t.text))).map((t) => normTitle(readTitle(t.text, { authors: f.authors }).base)).filter((k) => k.length > 1)); const kinds: string[] = [];
  for (const k of own) { const two = new Set([...k].slice(1).map((c, i) => [...k][i] + c)); if (!kinds.some((x) => x.includes(k) || k.includes(x) || [...x].slice(1).filter((c, i) => two.has([...x][i] + c)).length * 3 >= Math.min(x.length, k.length))) kinds.push(k); }
  return kinds.length > 3 ? kinds : null;
}
const RUN_OF_BOOKS = /^(.*?\p{L}.*?)[\s:：,–—-]*\d+\s*[-–—~〜～－]\s*\d+(?:\s*[,&]\s*\d+\s*[-–—~〜～－]\s*\d+)*$/u;
/** «Series - Its name (Doujinshi)», as catalogues write fans' works. */
const SIGNED = /^.{2,}? [-–—] (.{2,}?)\s*\(doujinshi\)\s*$/i;
/** «Summer 4 -The Neighbour-» among the names of «Summer»: a part of it with a line of its own. (Not «Mob Psycho 100».) */
const laterPart = (titles: readonly string[], name: string): boolean => /[2-9]\s*[-–—~〜～:：]\s*\p{L}/u.test(name) && titles.some((t) => { const m = fold(name).startsWith(fold(t)) && /^\s*([2-9])\s*[-–—~〜～:：]\s*\p{L}.{3}/u.exec(fold(name).slice(fold(t).length)); return !!m && !new RegExp(`(?<!\\d)${m[1]}(?!\\d)`).test(t); });
const kept = new WeakMap<WorkFacts, Reading>();
function reading(f: WorkFacts): Reading {
  const had = kept.get(f); if (had) return had;
  const names = new Map<string, Name>(), doubts = new Map<string, Doubt>(), pairs: [string, string][] = [], parts = new Set<number>(), series = new Set<string>(), parents = new Set<string>(), events = new Set<string>(), inside = new Set((f.contents ?? []).map((c) => normTitle(readTitle(c).base))), titles: string[] = [], others: string[] = []; const makers = f.authors.filter((a) => !isHouse(a)), crowd = makers.length > CROWD, authors = [...makers, ...(f.authorsAlt ?? []).filter((a) => !isHouse(a))];
  let marked = false, pilot = false, grown = false, piece = false; const doubt = (name: string, d: Omit<Doubt, 'text'>): void => { const k = normTitle(name); if (k && !/^[a-z]{1,3}$/.test(k) && (!doubts.has(k) || (doubts.get(k)!.weak && !d.weak))) doubts.set(k, { ...d, text: name }); };
  for (const t of f.titles) {
    const r = readTitle(t.text, { authors }), main = t.kind === 'main'; const whole = normTitle(t.text);
    const name = (text: string): string => { const k = normTitle(text), n = names.get(k); if (k) { if (!n) names.set(k, { text, main, whole: main && k === whole }); else if (main) { n.main = true; n.whole ||= k === whole; } } return k; };
    if (main && RANK(f) === 3 && (r.circle || r.event || (r.artists && /^\s*[[【［]/.test(t.text)))) piece = true;
    const k = normTitle(r.base); if (!main && (inside.has(k) || laterPart(titles, r.base))) { inside.add(k); continue; } name(r.base); (main ? titles : others).push(r.base); for (const o of r.others ?? []) { const x = name(o); if (k && x && k !== x) pairs.push([k, x]); }
    for (const d of r.doubts ?? []) doubt(d.name, { ...(d.who ? { who: d.who } : {}), ...(d.or ? { or: normTitle(d.or) } : {}), ...(d.weak ? { weak: true } : {}) });
    if (main) { marked ||= r.format === 'oneshot'; pilot ||= !!r.pilot; grown ||= !!r.adult; }
    if (r.parent) parents.add(normTitle(r.parent)); if (r.event && /\d/.test(r.event)) events.add(normTitle(r.event));
    // («Series - A story of it (Doujinshi)»: what stands before the stroke is whose people they are.)
    if (f.doujinshi) { const p = /^(.{2,}?)\s*(?: [-–—] |[:：])/u.exec(r.base); if (p) parents.add(normTitle(p[1])); }
    const s = main ? SIGNED.exec(t.text) : null; if (s) name(s[1]);
    const p = partOf(r.base); if (p) { parts.add(p.n); if (p.series) series.add(p.series); }
  }
  // («Chainsaw Man» with «Chainsaw Man Part 2» among its other names is the whole of it, not its second part.)
  if ([...names].some(([k, n]) => n.main && series.has(k))) { series.clear(); parts.clear(); }
  // («Short Stories 17-21» and «22-26» are both «Short Stories» for short: that name is neither's alone.)
  for (const n of [...names.values()]) { const m = /\d\s*[-–—~〜～－]\s*\d+$/.test(n.text) ? RUN_OF_BOOKS.exec(n.text) : null; if (!m) continue; const k = normTitle(m[1]); if (k.length > 3 && !names.get(k)?.main) { names.delete(k); doubts.set(k, { text: m[1], weak: true }); } }
  const many = manyNames(f), heads = [...names].filter(([, n]) => n.main).map(([k]) => k); if (many) heads.push(many[0]); // (its own name in its own language comes first)
  if (many || (RANK(f) < 3 && [...names.values()].some((n) => n.main && STORIES.test(fold(n.text))))) for (const [k, n] of [...names]) if (!n.main && !(many && heads.some((h) => k.includes(h) || h.includes(k))) && !STORIES.test(fold(n.text)) && !/\d/.test(n.text) && !readTitle(n.text, { authors }).doubts?.some((d) => !d.who && !d.weak)) { names.delete(k); doubts.set(k, { text: n.text, weak: true }); }
  const out: Reading = { names, doubts, pairs, parts, series, parents, events, titles, all: [...titles, ...others], authors, makers, crowd, inside, prints: f.synopses.map((x) => printOf(taleOf(x.text))), shape: shapeOf(f, marked), marked, pilot, grown, piece }; kept.set(f, out); return out;
}
/** Names that say nothing of which work it is. */
const GENERIC = new Set(['one shot', 'oneshot', 'untitled', 'no title', 'prologue', 'epilogue', 'extra', 'omake', 'bonus', 'special', 'short story', 'short stories', 'after story', 'side story', 'tanpen', 'tanpenshuu', 'yomikiri', 'mudai', 'collection', 'anthology', '読み切り', '読切', '無題', '短編', '短編集', '番外編', '特別編', '後日談', 'プロローグ', '读切', '短篇', '短篇集', '番外', '단편', '단편집', '무제', '외전', 'بدون عنوان', 'وان شوت', 'ون شوت', 'مقدمة', 'فصل خاص'].map(normTitle));

/* ---------- a group of entries taken for one work ---------- */
/** (Never changed once made: two groups joined are a new one. So what is worked out of a group is kept with it.) */
interface Group { es: Entry[]; byHand: boolean; kept: Map<unknown, unknown>; /** Its place in line: the best known first, then as its first entry stands. */ o: number }
const once = <T>(g: Group, what: unknown, make: () => T): T => { const had = g.kept.get(what); if (had !== undefined) return had as T; const v = make(); if (v !== undefined) g.kept.set(what, v); return v; };
const all = <T>(g: Group, of: (e: Entry) => Iterable<T>): Set<T> => once(g, of, () => { const s = new Set<T>(); for (const e of g.es) for (const x of of(e)) s.add(x); return s; });
const pick = (of: (n: Name) => boolean) => function* (e: Entry): Iterable<string> { for (const [k, n] of e.r.names) if (of(n) && !e.taken.has(k)) yield k; };
const NAMES = pick(() => true), MAINS = pick((n) => n.main), WHOLE = pick((n) => n.whole);
const DOUBTS = function* (e: Entry): Iterable<string> { for (const k of e.r.doubts.keys()) if (!e.taken.has(k)) yield k; };
const PARTS = (e: Entry): Set<number> => e.r.parts, SERIES = (e: Entry): Set<string> => e.r.series, WHO = (e: Entry): string[] => e.r.authors, MAKERS = (e: Entry): string[] => e.r.makers, DRAWN = (e: Entry): string[] => (e.f.drawn ?? []).filter((a) => !isHouse(a)), TITLES = (e: Entry): string[] => e.r.titles, INSIDE = (e: Entry): Set<string> => e.r.inside, PARENTS = (e: Entry): Set<string> => e.r.parents, FIRM = (e: Entry): number[] => (e.f.ids.al && e.firm ? [e.f.ids.al] : []), AL = (e: Entry): number[] => (e.f.ids.al ? [e.f.ids.al] : []);
const HELD = (e: Entry): number | undefined => e.f.held ?? (RANK(e.f) < 3 || e.f.status === 'finished' ? e.f.chapters : undefined); const FROM = (e: Entry): string[] => [e.f.from]; const FIRST = (e: Entry): string[] => (e.f.firstChapter ? [normTitle(e.f.firstChapter)] : []), MU = (e: Entry): string[] => (e.f.ids.mu ? [e.f.ids.mu] : []), KT = (e: Entry): string[] => (e.f.ids.kt ? [e.f.ids.kt] : []);
const SOLD = (e: Entry): Set<string> => e.r.events;
const ORIGIN = (e: Entry): string | undefined => e.f.origin, YEAR = (e: Entry): number | undefined => e.f.year, SHAPE = (e: Entry): Shape | undefined => e.r.shape;
const meet = <T>(a: Set<T>, b: Set<T>): boolean => { for (const x of a) if (b.has(x)) return true; return false; };
const first = (a: Entry, b: Entry): number => Number(!!a.f.edition) - Number(!!b.f.edition) || RANK(a.f) - RANK(b.f) || (a.f.at < b.f.at ? -1 : 1);
const one = <T>(g: Group, of: (e: Entry) => T | undefined): T | undefined => once(g, of, () => { for (const e of [...g.es].sort(first)) { const v = of(e); if (v !== undefined) return v; } return undefined; });
/** Works of one family, or the one it is named after. */
const KIN = (e: Entry): Set<string> => e.kin; const akin = (a: Group, b: Group): boolean => meet(all(a, KIN), all(b, KIN));
/** (A source of comics says so when an entry is a novel: silence means a comic, though not for certain.) */
const novel = (g: Group): boolean | null => once(g, 'novel', () => { const s = new Set(g.es.filter((e) => e.f.format).map((e) => e.f.format === 'novel')); return s.size === 1 ? [...s][0] : null; });
const silent = (g: Group): boolean => once(g, 'silent', () => g.es.every((e) => RANK(e.f) === 3 && !e.f.format));
const shape = (g: Group): Shape | undefined => once(g, 'shape', () => { const s = one(g, SHAPE); return s === 'single' && g.es.some((e) => e.r.shape === 'oneshot') ? 'oneshot' : s; });
const doujin = (g: Group): boolean => once(g, 'doujin', () => g.es.some((e) => e.f.doujinshi));
const listed = (g: Group): boolean => once(g, 'listed', () => g.es.some((e) => RANK(e.f) < 3));
const strengthOf = (es: readonly Entry[]): number => (es.some((e) => e.f.ids.al) ? 3 : es.some((e) => RANK(e.f) < 3 || e.f.ids.md) ? 2 : 1);
const strength = (g: Group): number => 3 - Math.floor(g.o / LINE);
const LINE = 1e7;
/** (One of forty in common says nothing.) */
const crowd = (g: Group): boolean => once(g, 'crowd', () => g.es.some((e) => e.r.crowd));
const HOUSE = (e: Entry): string[] => (e.r.makers.length ? [] : e.f.authors.map(normTitle));
const authorsOf = (a: Group, b: Group): 'same' | 'other' | 'unknown' => { const who = sameAuthors([...all(a, WHO)], [...all(b, WHO)]); if (who === 'unknown' && meet(all(a, HOUSE), all(b, HOUSE))) return 'same'; return who !== 'unknown' && crowd(a) !== crowd(b) ? 'unknown' : who; };
const people = (a: Group, b: Group): ReturnType<typeof makersOf> => makersOf([...all(a, MAKERS)], [...all(b, MAKERS)], nameKeys);
/** The most that any entry of one and any of the other have in common. */
const NOTHING: Likeness = { text: 0, ear: false, words: 0 };
const likeness = (a: Group, b: Group): Likeness => { let v = NOTHING; const [s, l] = a.es.length < b.es.length ? [a, b] : [b, a]; const them = once(l, 'entries', () => new Set(l.es)); for (const e of s.es) for (const [o, x] of e.like) if (them.has(o)) v = v === NOTHING ? x : { text: Math.max(v.text, x.text), ear: v.ear || x.ear, words: Math.max(v.words, x.words) }; return v; };
/** The same story by the same writer, drawn by others: two comics of one novel, mostly. */
const redrawn = (a: Group, b: Group): boolean => { const x = [...all(a, DRAWN)], y = [...all(b, DRAWN)]; return x.length > 0 && y.length > 0 && !makersOf(x, [...all(b, WHO)], nameKeys).shared && !makersOf(y, [...all(a, WHO)], nameKeys).shared; };
const apartMarks = (a: Group, b: Group): boolean => marksDiffer([...all(a, TITLES)], [...all(b, TITLES)]);
/** Both stand on their own in one catalogue, which keeps one entry for a work and another for its coloured printing. */
const shelved = (a: Group, b: Group): boolean => (['md', 'mb'] as const).some((c) => [a, b].every((g) => once(g, c, () => g.es.some((e) => e.f.from === c && !e.f.edition)))) || MD_MB.some((of) => { const x = all(a, of), y = all(b, of); return x.size > 0 && y.size > 0 && !meet(x, y); });
const MD_MB = [(e: Entry): string[] => (e.f.edition ? [] : e.f.ids.md ?? []), (e: Entry): string[] => (e.f.edition || !e.f.ids.mb ? [] : [String(e.f.ids.mb)])] as const;
const apartIds = (a: Set<number>, b: Set<number>): boolean => a.size > 0 && b.size > 0 && !meet(a, b);

const namesOf = (a: Group, b: Group, keys: readonly string[]): string[] => [a, b].flatMap((g) => g.es.flatMap((e) => keys.flatMap((k) => e.r.names.get(k)?.text ?? e.r.doubts.get(k)?.text ?? [])));
/** A story of a book: its title is one of those the book lists as its stories, or its bracket names the book. */
const insideOf = (story: Group, book: Group): boolean => { const t = all(story, MAINS); return (meet(t, all(book, INSIDE)) && !meet(t, all(book, MAINS))) || (meet(all(story, PARENTS), all(book, MAINS)) && !meet(t, all(book, MAINS)) && authorsOf(story, book) === 'same'); };
/** What keeps two groups apart even when an id says they are one (catalogues do link a part, or a fan's work, to its
 *  whole series): different parts, a novel and a comic, two AniList works, other people with no name in common. */
function blocked(a: Group, b: Group): boolean { return blockedBut(a, b) || (!meet(all(a, NAMES), all(b, NAMES)) && authorsOf(a, b) === 'other'); }
/** (… whoever made them.) */
function blockedBut(a: Group, b: Group): boolean {
  const pa = all(a, PARTS), pb = all(b, PARTS); if (pa.size && pb.size && !meet(pa, pb)) return true;
  const na = novel(a), nb = novel(b); if (na !== null && nb !== null && na !== nb) return true;
  return apartIds(all(a, FIRM), all(b, FIRM));
}
/** Two entries with one id between them, where one of them cannot be what the id names: a one-shot and a story of many
 *  chapters — unless they bear one name, of one year, and nothing in the title says «one-shot» (a book of short pieces has
 *  that tag too) —, or a fan's work and the work it is about. */
function elsewhere(x: Entry, y: Entry): boolean {
  const share = (): boolean => { for (const k of x.r.names.keys()) if (y.r.names.has(k)) return true; return false; };
  if (x.f.format && y.f.format && (x.f.format === 'novel') !== (y.f.format === 'novel')) return true;
  if (!!x.f.doujinshi !== !!y.f.doujinshi) { const who = sameAuthors(x.r.authors, y.r.authors); if (who === 'other' || (who === 'unknown' && !share())) return true; }
  const s = x.r.shape === 'oneshot' ? x : y, l = s === x ? y : x; if (s.r.shape !== 'oneshot' || l.r.shape !== 'series') return false;
  // (Its title, not one of its other names: «Gyo» lists the one-shot printed at its end.)
  return s.r.marked || ![...l.r.names].some(([k, n]) => n.main && s.r.names.has(k)) || (!!s.f.year && !!l.f.year && s.f.year !== l.f.year);
}

interface Said { v: 'yes' | 'maybe' | 'no'; /** How the name is shared: 4 the title as it stands, 3 the title, 2 one's title among the other's names, 1 among the other names of both, 0 only if something is read off. */ level: number; who: 'same' | 'other' | 'unknown'; /** A one-shot and the series of its name. */ pilot?: boolean; /** One is a story in the other. */ inside?: boolean }
/** With a name in common: is it the same work? 'no' something speaks against it, 'maybe' nothing proves it. */
function weigh(a: Group, b: Group): Said | null {
  const na = all(a, NAMES), nb = all(b, NAMES); let who = authorsOf(a, b); const like = likeness(a, b); let proven = false; const said = (v: Said['v'], x: Partial<Said> = {}): Said => ({ v, level, who, ...x });
  // (The bare name of a series is not the name of its seventh part.)
  const bare = (k: string): boolean => all(a, SERIES).has(k) || all(b, SERIES).has(k);
  let shared = [...na].filter((k) => nb.has(k) && !bare(k)), level = 0, cap = false;
  if (shared.length) { const at = (of: (e: Entry) => Iterable<string>, how: 'every' | 'some'): boolean => shared.some((k) => [a, b][how]((g) => all(g, of).has(k))); level = at(WHOLE, 'every') ? 4 : at(MAINS, 'every') ? 3 : at(MAINS, 'some') ? 2 : 1; }
  else {
    // A name one of them would have if something in its title is a remark: believed with the author, with him being the
    // remark, or with both halves of the title known as names of the other.
    let best = 0;
    for (const k of new Set([...all(a, DOUBTS), ...all(b, DOUBTS)])) {
      if (bare(k)) continue; let sure = true, his = false, there = true, weak = false;
      for (const [g, o, names, others] of [[a, b, na, nb], [b, a, nb, na]] as const) {
        if (names.has(k)) continue; const ds = g.es.flatMap((e) => (e.taken.has(k) ? [] : e.r.doubts.get(k) ?? [])); if (!ds.length) { there = false; break; }
        if (ds.some((d) => d.who && sameAuthors(d.who, [...all(o, WHO)]) === 'same')) his = true; else if (ds.some((d) => d.or && others.has(d.or))) his = true; else if (!ds.some((d) => !d.weak && !d.who) || who !== 'same') { sure = false; weak ||= ds.every((d) => d.weak || d.who); }
      }
      // (In brackets, or before a stroke, on both: whose people two fans' works draw, as a rule.)
      if (!there || (!na.has(k) && !nb.has(k) && (doujin(a) || doujin(b) || [a, b].some((g) => g.es.some((e) => e.r.doubts.get(k)?.weak))))) continue; const n = sure ? (his ? 3 : 2) : who === 'same' && [...na, ...nb].length ? 1 : !weak && who !== 'other' ? 1 : 0; if (n > best) { best = n; shared = [k]; cap = !sure; if (his && who === 'unknown') who = 'same'; }
    }
    if (!best) {
      // No name in common: nearly the same one by the same people, or the same story.
      if (like === NOTHING || apartMarks(a, b)) return null; const { text, ear, words } = like; const p = who === 'same' ? people(a, b) : null; level = 1;
      // (Two entries of one source, or a one-shot beside what may be the series it grew into, tell one story as well.)
      const odd = !ear && (meet(all(a, FROM), all(b, FROM)) || (shape(a) === 'oneshot') !== (shape(b) === 'oneshot'));
      if (p) { proven = ear || (text >= 0.5 && !p.split && !odd) || (p.whole && (words >= 0.99 || (words >= 0.8 && p.shared > 1))); cap = !proven; if (cap && text < 0.35 && words < 0.6) return null; }
      else if (who === 'unknown') { proven = (text >= 0.8 && !odd) || (ear && [...all(a, TITLES)].some(telling) && [...all(b, TITLES)].some(telling)); cap = !proven; if (cap && text < 0.5 && !ear) return null; }
      else if (text >= 0.9) return blockedBut(a, b) ? said('no') : said('maybe'); else return null;
    }
  }
  // One person by two customs of writing, on a work that has the name or the story in common; or the very same story under
  // the very same name, whoever is named; or a long name one of them only adds a line to.
  if (who !== 'same' && ((shared.length && level > 0) || like.text >= 0.5) && people(a, b).shared > 0) { who = 'same'; if (!shared.length) { proven = !people(a, b).split; cap = !proven; } }
  else if (who === 'other' && level > 1 && shared.length && like.text >= 0.7 && !apartMarks(a, b)) { who = 'unknown'; proven = !cap; }
  if (cap && who === 'same' && shared.length && level < 2 && !apartMarks(a, b)) { const p = people(a, b); if (p.whole && (like.text >= 0.5 || (p.shared > 1 && shared.some((k) => namesOf(a, b, [k]).some(telling))))) { cap = false; proven = true; } }
  if (insideOf(a, b) || insideOf(b, a)) return said('no', { inside: true });
  if ((level < 1 || !shared.length) && ((like.text < 0.5 && akin(a, b)) || otherPart([...all(a, TITLES)], [...all(b, TITLES)]))) return said('no');
  if ((who === 'other' ? blockedBut(a, b) : blocked(a, b)) || who === 'other') return said('no');
  if (doujin(a) !== doujin(b) && who !== 'same') return said('no');
  const sa = shape(a), sb = shape(b); const short = (s: Shape | undefined): boolean => s === 'oneshot' || s === 'single';
  if ((novel(a) && silent(b)) || (novel(b) && silent(a))) cap = true;
  if ((sa === 'oneshot' && sb === 'series') || (sa === 'series' && sb === 'oneshot')) return said('no', { pilot: who === 'same' && level > 0 });
  if ((sa === 'single' && sb === 'series') || (sa === 'series' && sb === 'single')) cap = true;
  const oa = one(a, ORIGIN), ob = one(b, ORIGIN); if (oa && ob && oa !== ob && (who !== 'same' || Math.min(strength(a), strength(b)) > 1)) return said('no');
  const edition = [a, b].some((g) => g.es.every((e) => e.f.edition)); const ya = one(a, YEAR), yb = one(b, YEAR); if (!edition && ya && yb && Math.abs(ya - yb) > 2) { if (who !== 'same' || level < 2 || !short(sa) || !short(sb)) return said('no'); cap = true; /* (The year of the book a one-shot was printed in, often.) */ }
  for (const [g, h, s] of [[a, b, sb], [b, a, sa]] as const) {
    // (The version for adults and the one for everybody are two.)
    if (g.es.some((e) => e.r.grown) && !h.es.some((e) => e.f.adult || e.r.grown)) { if (h.es.some((e) => RANK(e.f) < 3 && e.f.adult === false)) return said('no'); cap = true; }
    // An entry that says nothing of its length, beside a one-shot: the series, when there is one of that name.
    if (!short(shape(g)) || s || h.es.every((e) => e.r.piece)) continue;
    if (g.es.some((e) => e.r.pilot) && !listed(h)) return said('no', { pilot: who === 'same' });
    if ((like.text < 0.7 || g.es.some((e) => e.r.marked)) && (listed(h) ? !(ya && ya === yb) : !listed(g) || g.es.some((e) => RANK(e.f) < 3 && e.r.marked) || grew(g).length)) cap = true;
  }
  if (apartIds(all(a, AL), all(b, AL)) || redrawn(a, b)) cap = true;
  // (A catalogue has one entry for a work: two there are two, unless their very titles are one.)
  if (!edition && shelved(a, b)) { if (level < 2) return said('no'); cap = true; }
  // Fans' works: a line that both only list may be whose people they draw, or was copied from one entry to the next. (One
  // title sold at one event is one book, in whatever script its artist is written.)
  const sold = level > 1 && meet(all(a, SOLD), all(b, SOLD));
  if (doujin(a) && doujin(b) && ((who !== 'same' && !sold) || (level < 2 && like.text < 0.5 && meet(all(a, SCRIPTS), all(b, SCRIPTS))))) cap = true;
  const met = meet(all(a, FIRST), all(b, FIRST)); if (shared.length && shared.every((k) => GENERIC.has(k)) && !(met || (ya && ya === yb && oa && oa === ob))) cap = true;
  const twice = [a, b].some((g) => g.es.some((e) => e.r.pairs.some((p) => p.every((k) => shared.includes(k)))));
  // (The same entry in another database: not enough alone, enough beside an equal title.)
  // An equal name that can hardly be another work's, and nobody says who made the other; or a second proof for a short one.
  // (A second proof may be that both have as many chapters, or that one's end is where the other's says it is.)
  if (shared.length && who === 'unknown' && !proven && !apartMarks(a, b)) { const x = one(a, HELD), y = one(b, HELD); const texts = namesOf(a, b, shared); proven = like.text >= 0.5 || (level > 2 && !!x && !!y && Math.min(x, y) > 9 && Math.min(x, y) >= Math.max(x, y) * 0.9) || (texts.some(telling) && (level > 1 || shared.length > 1 || shared.some((k) => k.length > 23))); }
  const yes = proven || who === 'same' || (ya && yb && Math.abs(ya - yb) <= 1 && oa && oa === ob) || met || twice || sold || new Set(shared.map(scriptOf)).size > 1 || [MU, KT].some((k) => meet(all(a, k), all(b, k)));
  return said(yes && !cap ? 'yes' : 'maybe');
}
const SCRIPTS = function* (e: Entry): Iterable<string> { for (const [k, n] of e.r.names) if (n.main) yield scriptOf(k); };
/** The series a one-shot of the same name grew into, as its catalogue ties them. */
const grew = (g: Group): WorkRelation[] => once(g, 'grew', () => g.es.flatMap((e) => (e.f.relations ?? []).filter((r) => /^(?:al|md):/.test(r.key) && r.format !== 'oneshot' && r.format !== 'novel' && !/source|adaptation|adapted|based/.test(r.relation) && !readTitle(r.title).pilot && [...all(g, NAMES)].includes(normTitle(readTitle(r.title).base)))));
/** Ties to other works that are neither versions of this one nor what it was made from: a name of theirs is not its. */
/** A title and the line under it. */
const LINED = /^(.{3,}?)\s*(?:[:：]| [-–—~〜～]|[〜～~](?=\S))\s*(\S.{2,})$/u;
const OTHER_WORK = /^(?:other|contains|compilation|sequel|prequel|side_story|spin_off|summary|character|same_franchise|shared_universe|main_story)$/;


/* ---------- the works ---------- */
const MAIN = (f: WorkFacts): string => f.titles.find((t) => t.kind === 'main')?.text ?? f.titles[0]?.text ?? '';
/** An AniList link a source copied from the novel's page, or another part's: a catalogue that knows the same work by its
 *  MangaUpdates or Kitsu number says which AniList work it really is. */
function disown(es: Entry[]): void {
  const by = new Map<string, Entry[]>(); for (const e of es) if (RANK(e.f) < 3 && e.f.ids.al) for (const id of ['mu', 'kt'] as const) if (e.f.ids[id]) { const k = `${id}:${e.f.ids[id]}`, l = by.get(k); if (l) l.push(e); else by.set(k, [e]); }
  for (const e of es) if (RANK(e.f) === 3 && e.f.ids.al) { const known = (['mu', 'kt'] as const).flatMap((id) => by.get(`${id}:${e.f.ids[id]}`) ?? []); if (!known.length || known.some((o) => o.f.ids.al === e.f.ids.al)) continue; const { al: _, mal: __, ...ids } = e.f.ids; e.f = { ...e.f, ids }; e.keys = new Set(keysOfFacts(e.f)); }
}
/** What one entry's ids are worth beside the others': an id of something plainly else becomes a tie to it. */
function settle(es: Entry[]): Map<Entry, WorkRelation> {
  const ties = new Map<Entry, WorkRelation>(); const wrong = new Set<Entry>();
  for (const id of ['al', 'mal', 'mb', 'mu', 'kt'] as const) {
    const by = new Map<string, Entry[]>(); for (const e of es) { const v = e.f.ids[id]; if (v) { const k = id === 'mal' && e.f.format === 'novel' ? `n${v}` : String(v), l = by.get(k); if (l) l.push(e); else by.set(k, [e]); } }
    for (const l of by.values()) {
      const own = l.find((e) => e.f.from === id); if (id === 'al') for (const e of l) e.firm = e === own || (own ? !elsewhere(e, own) : e.r.shape !== 'oneshot');
      for (const e of l) {
        // (The catalogue's own entry is what its id names; without it, the long story among those who claim it.)
        const o = own ? (e !== own && (elsewhere(e, own) || (!shareName(e, own) && l.some((x) => x !== e && twins(x, e) && shareName(x, own)))) ? own : undefined) : e.r.shape === 'oneshot' ? l.find((x) => x.r.shape === 'series' && elsewhere(e, x)) : undefined; if (!o || wrong.has(e)) continue; wrong.add(e);
        const kin = e.r.shape === 'oneshot' && o.r.shape === 'series' && sameAuthors(e.r.authors, o.r.authors) !== 'other' && (e.r.pilot || [...o.r.names].some(([k, n]) => n.main && e.r.names.has(k))); const key = own ? own.f.at : keysOfFacts(o.f)[1] ?? o.f.at;
        ties.set(e, { relation: e.f.doujinshi && !o.f.doujinshi ? 'based_on' : kin ? 'serialization' : o.f.format === 'novel' && e.f.format !== 'novel' ? 'source' : 'other', key, title: MAIN(o.f), ...(o.f.format ? { format: o.f.format } : {}), ...(o.f.cover ? { cover: o.f.cover } : {}) });
      }
    }
  }
  // (Its other ids were taken from the same page.)
  for (const e of wrong) { const { md } = e.f.ids; e.f = { ...e.f, ids: { ...(md ? { md } : {}), ...(e.f.from === 'mb' && e.f.ids.mb ? { mb: e.f.ids.mb } : {}) } }; e.firm = false; e.keys = new Set(keysOfFacts(e.f)); }
  return ties;
}
/** Two entries of one catalogue that have a name each, though they give one id: one of them has it by mistake. */
const twins = (a: Entry, b: Entry): boolean => RANK(a.f) < 3 && a.f.from === b.f.from && !a.f.edition && !b.f.edition && !shareName(a, b);
const shareName = (a: Entry, b: Entry): boolean => { for (const k of a.r.names.keys()) if (b.r.names.has(k)) return true; return false; };
/** Names an entry lists that are other works': titles of what it is tied to, and of other entries of a catalogue by the
 *  same people (a book of stories lists the stories, a second part the first). */
function take(es: readonly Entry[]): void {
  // A name that three works each put a line of their own to is a family's: «Hero Saga: Fire», «: Water», «: Wind» are none of
  // them «Hero Saga», nor is that any one of them, though it lists their names. (Two of them in one source: elsewhere a line
  // may be the same one translated.)
  const base = (k: string): string => k.replace(/(\d)(?:st|nd|rd|th)$/, '$1'), cut = (t: string): { of: string; line: string } | null => { const m = LINED.exec(t); return m ? { of: base(normTitle(m[1])), line: m[2] } : null; };
  const lines = new Map<string, { e: Entry; line: string }[]>(), lists = (e: Entry, line: string): boolean => line.length > 0 && e.r.all.some((n) => earTitle(n).includes(line));
  for (const e of es) { const seen = new Set<string>(); for (const t of e.r.titles) { const c = cut(t); if (!c || c.of.length < 4 || seen.has(c.of)) continue; seen.add(c.of); const l = lines.get(c.of), x = { e, line: c.line }; if (l) l.push(x); else lines.set(c.of, [x]); } }
  const families = new Set<string>();
  for (const [k, l] of lines) {
    if (l.length < 3) continue; for (const x of l) x.line = earTitle(x.line); const apart: typeof l = []; for (const x of l) if (apart.every((y) => y.line !== x.line && sameAuthors(x.e.r.authors, y.e.r.authors) !== 'other' && !lists(x.e, y.line) && !lists(y.e, x.line))) apart.push(x);
    if (apart.length > 2 && new Set(apart.map((x) => x.e.f.from)).size < apart.length) families.add(k);
  }
  if (families.size) for (const e of es) {
    const kinds = (names: readonly string[]): Set<string> => new Set(names.flatMap((t) => { const c = cut(t); return c && families.has(c.of) ? [c.of] : []; })); let own = kinds(e.r.titles); const plain = e.r.titles.map((t) => base(normTitle(t))).filter((k) => families.has(k)), itself = !own.size && plain.length > 0;
    if (!own.size && !itself) own = kinds(e.r.all); e.kin = itself ? new Set(plain) : own; if (!e.kin.size) continue;
    const called = itself ? new Set(e.r.all.map((t) => base(normTitle(t)))) : own; for (const [k, text] of [...[...e.r.names].filter(([, n]) => !n.main).map(([k, n]) => [k, n.text]), ...[...e.r.doubts].map(([k, d]) => [k, d.text])]) { const c = itself ? cut(text) : null; if (itself ? c && called.has(c.of) : own.has(base(k))) e.taken.add(k); }
  }
  const owners = new Map<string, Entry[]>(); for (const e of es) if (RANK(e.f) < 3 && !e.f.edition) for (const [k, n] of e.r.names) if (n.main) { const l = owners.get(k); if (l) l.push(e); else owners.set(k, [e]); }
  for (const e of es) {
    for (const r of e.f.relations ?? []) if (OTHER_WORK.test(r.relation) && r.format !== 'novel' && !r.key.startsWith('anime:')) { const k = normTitle(readTitle(r.title).base); if ((e.r.names.has(k) && !e.r.names.get(k)!.main) || e.r.doubts.has(k)) e.taken.add(k); }
    const theirs = (o: Entry): boolean => o !== e && ((o.f.from === e.f.from && !e.f.edition) || (!!o.f.ids.al && !!e.f.ids.al && o.f.ids.al !== e.f.ids.al && o.firm && e.firm)) && sameAuthors(o.r.authors, e.r.authors) === 'same';
    for (const [k, n] of e.r.names) if (!n.main && !e.taken.has(k) && owners.get(k)?.some(theirs)) e.taken.add(k);
    for (const k of e.r.doubts.keys()) if (!e.taken.has(k) && e.r.doubts.get(k)!.weak && owners.get(k)?.some(theirs)) e.taken.add(k);
  }
}

export function buildWorks(facts: readonly WorkFacts[], hand: HandLinks = { same: [], apart: [] }): WorksOut {
  // One entry said twice: the fuller answer, else the newer.
  const last = new Map<string, { f: WorkFacts; i: number; r: WorkFacts }>();
  facts.forEach((f, i) => { const had = last.get(f.at); if (!had) last.set(f.at, { f, i, r: f }); else if (!had.f.full || f.full) last.set(f.at, { f: f.firstChapter || !had.f.firstChapter ? f : { ...f, firstChapter: had.f.firstChapter }, i: had.i, r: f }); });
  const apart = hand.apart.map(([a, b]) => [a, b] as const);
  // (An entry split from the work its own id names loses that id: the id was the mistake.)
  const es = [...last.values()].map(({ f, i, r }): Entry => {
    let ids = f.ids; for (const [a, b] of apart) for (const [x, y] of [[a, b], [b, a]]) if (x === f.at) { ids = { ...ids }; if (y === `al:${ids.al}`) { delete ids.al; delete ids.mal; } if (y === `mb:${ids.mb}` && f.from !== 'mb') delete ids.mb; if (f.from !== 'md' && ids.md?.some((m) => y === `md:${m}`)) delete ids.md; }
    const g = ids === f.ids ? f : { ...f, ids }; return { f: g, i, keys: new Set(keysOfFacts(g)), r: reading(r), firm: true, taken: new Set(), kin: new Set(), like: new Map() };
  }).sort((a, b) => RANK(a.f) - RANK(b.f) || (a.f.at < b.f.at ? -1 : 1));
  disown(es); const ties = settle(es); take(es);
  const texts = es.flatMap((e) => e.r.prints.map((print) => ({ e, from: e.f.from, print }))), own = new Map<Entry, Print[]>(); ownWords(texts).forEach((p, i) => { const l = own.get(texts[i].e); if (l) l.push(p); else own.set(texts[i].e, [p]); });
  // (Nor by ear is a name that is another work's one of its own.)
  const called = (e: Entry): string[] => { const others = e.r.all.slice(e.r.titles.length), gone = e.taken.size ? others.filter((n) => e.taken.has(normTitle(n))) : []; return gone.length ? [...e.r.titles, ...others.filter((n) => !gone.some((g) => g === n || earTitle(g) === earTitle(n) || sameWords(g, n).part > 0.9))] : e.r.all; };
  likenesses(es.map((e) => ({ prints: own.get(e) ?? [], names: called(e), titles: e.r.titles.length, who: e.r.makers.flatMap(nameKeys) }))).forEach((m, i) => { for (const [j, x] of m) es[i].like.set(es[j], x); });

  const pos = new Map(es.map((e, i) => [e, i])); const made = (l: Entry[], byHand: boolean): Group => ({ es: l, byHand, kept: new Map(), o: (3 - strengthOf(l)) * LINE + pos.get(l[0])! });
  const group = new Map<Entry, Group>(es.map((e) => [e, made([e], false)]));
  const split = (a: Group, b: Group): boolean => apart.some(([x, y]) => (a.es.some((e) => e.keys.has(x)) && b.es.some((e) => e.keys.has(y))) || (a.es.some((e) => e.keys.has(y)) && b.es.some((e) => e.keys.has(x))));
  const unite = (x: Entry, y: Entry, force = false): boolean => {
    const a = group.get(x)!, b = group.get(y)!; if (a === b) return true; if (split(a, b) || (!force && blocked(a, b))) return false;
    const g = made([...a.es, ...b.es], force || a.byHand || b.byHand); for (const e of g.es) group.set(e, g); return true;
  };
  const byKey = (k: string): Entry[] => es.filter((e) => e.keys.has(k));
  const joinAll = (keyOf: (e: Entry) => (string | undefined)[]): void => { const seen = new Map<string, Entry[]>(); for (const e of es) for (const k of keyOf(e)) if (k) { const l = seen.get(k); if (l) l.push(e); else seen.set(k, [e]); } for (const l of seen.values()) for (let i = 1; i < l.length; i++) for (let j = 0; j < i; j++) if (!twins(l[j], l[i]) && unite(l[j], l[i])) break; };

  for (const [a, b] of hand.same) { const x = byKey(a), y = byKey(b); for (const e of x) for (const o of y) unite(e, o, true); }
  joinAll((e) => [e.f.ids.al ? `al:${e.f.ids.al}` : undefined]);
  joinAll((e) => (e.f.ids.md ?? []));
  joinAll((e) => [e.f.ids.mb ? String(e.f.ids.mb) : undefined]);
  joinAll((e) => [e.f.ids.mal ? `${e.f.format === 'novel' ? 'n' : 'm'}${e.f.ids.mal}` : undefined]);
  // A coloured printing and its black and white one, as the catalogue ties them.
  const at = new Map(es.map((e) => [e.f.at, e])); for (const e of es) for (const k of e.f.editionOf ?? []) { const o = at.get(k); if (o && !!o.f.doujinshi === !!e.f.doujinshi) unite(e, o); }

  // Equal titles with proof. Who fits two works that are not one another fits neither for certain.
  const order = (a: Group, b: Group): number => a.o - b.o;
  const live = new Set(group.values()); const index = new Map<string, Set<Group>>(); const words = (g: Group): Set<string> => once(g, 'words', () => new Set([...all(g, NAMES), ...all(g, DOUBTS)]));
  const list = (g: Group): void => { for (const k of words(g)) { const l = index.get(k); if (l) l.add(g); else index.set(k, new Set([g])); } }; for (const g of live) list(g);
  const near = (g: Group): Set<Group> => { const out = new Set<Group>(); for (const k of words(g)) for (const h of index.get(k)!) if (h !== g) out.add(h); for (const e of g.es) for (const o of e.like.keys()) { const h = group.get(o)!; if (h !== g) out.add(h); } return out; };
  type Verdict = Said | null; const said = new Map<Group, Map<Group, Verdict>>(); const sayings = (g: Group): Map<Group, Verdict> => { let m = said.get(g); if (!m) said.set(g, (m = new Map())); return m; };
  const verdict = (g: Group, h: Group): Verdict => { const had = sayings(g).get(h); if (had !== undefined) return had; const v: Verdict = split(g, h) ? { v: 'no', level: 0, who: 'unknown' } : weigh(g, h); sayings(g).set(h, v); sayings(h).set(g, v); return v; };
  const clash = (xs: Group[]): boolean => xs.some((a, i) => xs.slice(i + 1).some((b) => blocked(a, b) || verdict(a, b)?.v === 'no'));
  const short = (g: Group): boolean => ['oneshot', 'single'].includes(shape(g) ?? '');
  const fits = (g: Group): { with?: Group; torn?: Group[] } => {
    const seen = [...near(g)].map((h) => ({ h, s: verdict(g, h) })).filter((x): x is { h: Group; s: Said } => !!x.s && x.s.v !== 'no'); let hs = seen.filter((x) => x.s.v === 'yes' && strength(x.h) >= strength(g)); if (!hs.length) return {};
    // (Against itself? Then the story that ran on, not its pilot, unless the entry says it is a one-shot; but not a book that
    // only lists it.)
    if (hs.length > 1 && !short(g) && clash(hs.map((x) => x.h))) { const best = Math.min(3, Math.max(...hs.map((x) => x.s.level))), long = hs.filter((x) => !short(x.h) && x.s.level >= best); if (long.length) hs = long; }
    // The work it is the title of, before one that lists it among its names; and not the second for want of proof of the first.
    const top = Math.max(...hs.map((x) => x.s.level)), better = top < 3 ? seen.filter((x) => x.s.v === 'maybe' && x.s.level > 2 && strength(x.h) >= strength(g) && hs.some((y) => blocked(x.h, y.h) || verdict(x.h, y.h)?.v !== 'yes')) : [];
    if (better.length) return { torn: [...better, ...hs].map((x) => x.h) };
    if (hs.length > 1 && clash(hs.map((x) => x.h))) { hs = hs.filter((x) => x.s.level === top); if (clash(hs.map((x) => x.h))) return { torn: hs.map((x) => x.h) }; }
    return { with: hs.map((x) => x.h).sort(order)[0] };
  };
  // (The best known first, one join at a time, each weighed again with all that is known of both. Only what stands near a
  // join is looked at anew: a search over twenty sources brings hundreds of entries.)
  const found = new Map<Group, ReturnType<typeof fits>>(); const fit = (g: Group): ReturnType<typeof fits> => { let f = found.get(g); if (!f) found.set(g, (f = fits(g))); return f; };
  const line = [...live].sort(order); const place = (g: Group): number => { let lo = 0, hi = line.length; while (lo < hi) { const m = (lo + hi) >> 1; if (line[m].o < g.o) lo = m + 1; else hi = m; } return lo; };
  for (let i = 0; i < line.length;) {
    const g = line[i], h = fit(g).with; if (!h) { i++; continue; } const touched = new Set([...near(g), ...near(h)]); if (!unite(g.es[0], h.es[0])) { i++; continue; } const both = group.get(g.es[0])!;
    for (const x of [g, h]) { line.splice(place(x), 1); live.delete(x); touched.delete(x); found.delete(x); said.delete(x); for (const k of words(x)) index.get(k)!.delete(x); }
    line.splice(place(both), 0, both); live.add(both); list(both); for (const x of near(both)) touched.add(x);
    i = place(both); for (const x of touched) { found.delete(x); said.get(x)?.delete(g); said.get(x)?.delete(h); i = Math.min(i, place(x)); }
  }
  const maybe = new Map<string, [Group, Group]>(); const note = (a: Group, b: Group): void => { const [x, y] = [a, b].sort((p, q) => pos.get(p.es[0])! - pos.get(q.es[0])!); maybe.set(`${x.es[0].f.at}¦${y.es[0].f.at}`, [x, y]); };
  const kin = new Map<Group, Group[]>(); const tie = (a: Group, b: Group): void => { const l = kin.get(a); if (l) l.push(b); else kin.set(a, [b]); };
  const groups = [...live].sort((a, b) => pos.get(a.es[0])! - pos.get(b.es[0])!);
  // (A novel only when there is no comic of that name.)
  const idle = (src: Group, book: Group): boolean => silent(src) && novel(book) === true && [...near(src)].some((x) => x !== book && !silent(x) && !novel(x) && ['yes', 'maybe'].includes(verdict(src, x)?.v ?? 'no'));
  for (const g of groups) { for (const h of near(g)) { const s = verdict(g, h); if (s?.v === 'maybe' && !idle(g, h) && !idle(h, g)) note(g, h); if (s?.pilot) tie(g, h); } for (const h of fit(g).torn ?? []) note(g, h); }
  // A name written nearly the same, by the same people.
  const byWho = new Map<string, Group[]>(); for (const g of groups) for (const k of new Set([...all(g, WHO)].flatMap(nameKeys))) { const l = byWho.get(k); if (l) l.push(g); else byWho.set(k, [g]); }
  for (const l of byWho.values()) for (let i = 1; i < l.length; i++) for (let j = 0; j < i; j++) { const a = l[j], b = l[i]; if (!verdict(a, b) && !split(a, b) && alike(a, b)) note(a, b); }

  /* ---- the cards ---- */
  const owner = new Map<number, Group>();
  // (Two groups that both name one AniList work: the entry of AniList itself keeps it, else the strongest.)
  for (const g of groups) for (const e of g.es) if (e.f.ids.al && (!owner.has(e.f.ids.al) || e.f.from === 'al')) owner.set(e.f.ids.al, g);
  const of = new Map<string, string>(); const cards = groups.map((g) => ({ g, w: card(g, (al) => owner.get(al) === g, g.es.flatMap((e) => ties.get(e) ?? [])), at: Math.min(...g.es.map((e) => e.i)) })).sort((a, b) => a.at - b.at);
  for (const { g, w } of cards) for (const k of [...g.es.map((e) => e.f.at), ...keysOf(w)]) if (!of.has(k)) of.set(k, w.key);
  const cardOf = new Map(cards.map((c) => [c.g, c.w])), keyed = new Map(cards.map((c) => [c.w.key, c.w]));
  // (What a tie says of the other work's age is what everyone says of it, once it is known.)
  const aged = (r: WorkRelation): WorkRelation => { const o = keyed.get(r.key); if (!o) return r; const rating = higher(r.rating, o.rating), young = olderOf(r.young, o.young); return { ...r, ...(r.adult || o.adult ? { adult: true } : {}), ...(rating ? { rating } : {}), ...(young ? { young } : {}) }; };
  for (const { g, w } of cards) {
    // A one-shot and the series of its name name each other.
    const more = [...(w.relations ?? [])]; for (const h of kin.get(g) ?? []) { const o = cardOf.get(h)!; if (o.key.startsWith('src:') || more.some((r) => (of.get(r.key) ?? r.key) === o.key)) continue; more.push({ relation: shape(g) === 'oneshot' || shape(h) === 'series' ? 'serialization' : 'preserialization', key: o.key, title: o.titles[0]?.text ?? '', format: o.format, ...(o.cover ? { cover: o.cover } : {}) }); }
    const seen = new Set<string>(); const rs = more.map((r) => (of.has(r.key) ? { ...r, key: of.get(r.key)! } : r)).filter((r) => r.key !== w.key && !seen.has(r.key) && !!seen.add(r.key)).map(aged); if (rs.length) w.relations = rs; else delete w.relations;
  }
  // What nobody has told of yet and would settle something.
  const ask: Asked[] = []; const wanted = new Map<Group, Set<string>>(); const want = (id: string, g: Group, why: Asked['why']): void => { if (at.has(id)) return; const had = ask.find((x) => x.id === id && x.why === why), key = cardOf.get(g)!.key; if (!had) ask.push({ id, for: [key], why }); else if (!had.for.includes(key)) had.for.push(key); const s = wanted.get(g); if (s) s.add(id); else wanted.set(g, new Set([id])); };
  for (const g of groups) for (const e of g.es) {
    if (e.f.ids.al && !e.firm) want(`al:${e.f.ids.al}`, g, 'id');
    for (const r of e.f.relations ?? []) if (/^(?:al|md):/.test(r.key) && r.format !== 'novel' && !at.has(r.key) && !/source|adapt|based/.test(r.relation)) for (const h of index.get(normTitle(readTitle(r.title).base)) ?? []) if (h !== g && !all(h, FIRM).size && !h.es.some((x) => x.keys.has(r.key)) && !(shape(h) === 'oneshot' && r.format === 'manga')) want(r.key, h, 'name');
  }
  const pages = (g: Group): string[] => [...g.es.filter((e) => !e.f.full).map((e) => e.f.at), ...(wanted.get(g) ?? [])];
  return { works: cards.map((c) => c.w), of, maybe: [...maybe.values()].map(([a, b]) => ({ a: cardOf.get(a)!.key, b: cardOf.get(b)!.key, ask: [...new Set([...pages(a), ...pages(b)])] })), ask };
}
/** Titles that differ in a letter or two, numbers alike, with nothing else against them. */
function alike(a: Group, b: Group): boolean {
  if (akin(a, b)) return false;
  const num = (s: string): string => s.replace(/\D+/g, ' '); const has = [...all(b, MAINS)]; const same = [...all(a, MAINS)].some((x) => x.length > 7 && has.some((y) => y.length > 7 && Math.abs(x.length - y.length) < 3 && scriptOf(x) === 'latin' && num(x) === num(y) && apartBy(x, y) <= (Math.min(x.length, y.length) > 15 ? 2 : 1)));
  if (!same || authorsOf(a, b) !== 'same' || blocked(a, b) || doujin(a) !== doujin(b) || shelved(a, b)) return false;
  const sa = shape(a), sb = shape(b), ya = one(a, YEAR), yb = one(b, YEAR), oa = one(a, ORIGIN), ob = one(b, ORIGIN);
  return !((sa === 'series' && sb === 'oneshot') || (sa === 'oneshot' && sb === 'series') || (ya && yb && Math.abs(ya - yb) > 2) || (oa && ob && oa !== ob) || (all(a, PARTS).size !== all(b, PARTS).size));
}

function card(g: Group, owns: (al: number) => boolean, ties: readonly WorkRelation[]): Work {
  // What is said of the plain printing first, then AniList, MangaDex, MangaBaka, the sources.
  const es = [...g.es].sort(first), who = [...all(g, WHO)]; const top = <T>(of: (f: WorkFacts) => T | undefined): T | undefined => { for (const e of es) { const v = of(e.f); if (v !== undefined && (!Array.isArray(v) || v.length)) return v; } return undefined; };
  const al = [...new Set(es.map((e) => e.f.ids.al).filter((x): x is number => !!x && owns(x)))][0]; const md = [...new Set(es.filter((e) => e.f.from === 'md').concat(es.filter((e) => e.f.from !== 'md')).flatMap((e) => e.f.ids.md ?? []))]; const mb = top((f) => f.ids.mb);
  const ids: Work['ids'] = { ...(al ? { al } : {}), ...(top((f) => f.ids.mal) && (al || !es.some((e) => e.f.ids.al)) ? { mal: top((f) => f.ids.mal) } : {}), ...(md.length ? { md } : {}), ...(mb ? { mb } : {}), ...(top((f) => f.ids.mu) ? { mu: top((f) => f.ids.mu) } : {}), ...(top((f) => f.ids.kt) ? { kt: top((f) => f.ids.kt) } : {}) };
  const key = al ? `al:${al}` : md.length ? `md:${md[0]}` : mb ? `mb:${mb}` : es[0].f.at;

  const titles: WorkTitle[] = []; const seen = new Set<string>();
  // (A copy's own mark, «(Official Colored)», is not another name of the work.)
  for (const kind of ['main', 'alt'] as const) for (const e of es) for (const t of e.f.titles) if (t.kind === kind) {
    const own = e.f.edition || RANK(e.f) === 3 ? readTitle(t.text, { authors: who }) : null;
    for (const [i, text] of (own ? [own.base, ...(own.others ?? [])] : [t.text]).entries()) { const k = text.toLowerCase(); if (seen.has(k)) continue; seen.add(k); const { lang, ...rest } = t; titles.push({ ...rest, ...(lang && !own?.others ? { lang } : {}), text, kind: !i && RANK(e.f) === RANK(es[0].f) && !e.f.edition ? t.kind : 'alt' }); }
  }
  const synopses: Synopsis[] = []; for (const e of es) for (const s of e.f.synopses) if (!synopses.some((x) => langTag(x.lang) === langTag(s.lang) && (x.text === s.text || x.from === s.from))) synopses.push(s);
  const relations: WorkRelation[] = []; for (const e of [{ keys: new Set<string>(), f: { relations: ties } }, ...es]) for (const r of e.f.relations ?? []) if (!relations.some((x) => x.key === r.key) && !e.keys.has(r.key)) relations.push(r);

  // For adults when anyone who speaks of this very work says so. A site that is for adults as a whole speaks of the work
  // only where no catalogue does: its entry (SourceRef.adult) is hidden either way.
  const said = es.filter((e) => e.f.adult === true).map((e) => e.f.from), denied = es.some((e) => RANK(e.f) < 3 && e.f.adult === false); const sites = es.filter((e) => e.f.adultSite).map((e) => e.f.from);
  const adultFrom = [...new Set(denied ? said : [...said, ...sites])];
  const rating = es.reduce<Work['rating']>((r, e) => higher(r, e.f.rating), undefined), young = es.reduce<Work['young']>((y, e) => olderOf(y, e.f.young), undefined), tags = [...new Set(es.flatMap((e) => e.f.tags ?? []))];

  const editions: Edition[] = [{ id: 'main', ...(es.find((e) => e.f.from === 'md' && !e.f.edition) ? { md: es.find((e) => e.f.from === 'md' && !e.f.edition)!.f.ids.md![0] } : {}) }];
  for (const e of es) if (e.f.edition && e.f.edition !== 'main') { const own = e.f.from === 'md' ? e.f.ids.md?.[0] : undefined; const had = editions.find((x) => x.id === e.f.edition && (!own || !x.md || x.md === own)); if (had) { if (own && !had.md) had.md = own; } else editions.push({ id: e.f.edition, ...(own ? { md: own } : {}), ...(e.f.editionLabel ? { label: e.f.editionLabel } : {}) }); }
  const sourceRefs: SourceRef[] = es.filter((e) => e.f.ref).map((e) => ({ ...e.f.ref!, linkedBy: g.byHand && e.f.ref!.linkedBy !== 'id' ? 'user' : e.f.ref!.linkedBy }));
  const get = <K extends keyof WorkFacts>(k: K): Partial<Record<K, NonNullable<WorkFacts[K]>>> => { const v = top((f) => f[k]); return (v === undefined ? {} : { [k]: v }) as Partial<Record<K, NonNullable<WorkFacts[K]>>>; };
  return {
    key, ids, titles, authors: top((f) => (f.authors.length ? f.authors : undefined)) ?? [], ...get('year'), format: shape(g) === 'oneshot' ? 'oneshot' : top((f) => f.format) ?? 'manga', ...get('origin'), ...get('status'), ...get('genres'), synopses, ...get('cover'), ...get('banner'),
    adult: adultFrom.length > 0, ...(adultFrom.length ? { adultFrom } : {}), ...(rating ? { rating } : {}), ...(tags.length ? { tags } : {}), ...(young ? { young } : {}), ...(es.some((e) => e.f.doujinshi) ? { doujinshi: true } : {}), ...(es.some((e) => e.f.longStrip) && !es.some((e) => e.f.origin === 'ja' && RANK(e.f) < 3) ? { longStrip: true } : {}),
    ...(relations.length ? { relations } : {}), ...get('score'), ...get('popularity'), editions, sourceRefs, ...(es.some((e) => e.f.resetsPerVolume) ? { resetsPerVolume: true } : {}), ...get('chapters'), ...get('volumes'),
  };
}

/* ---------- two works with one name ---------- */
/** Words the line may need, in the user's language: without them it does without. */
export interface TellWords { format?: (f: Work['format']) => string; chapters?: (n: number) => string }
const VERSION_WORD = /version|\bver\b|\bv\d|edition|remake|reboot|pilot|serial|one-?shot|\bpart\b|\bold\b|\bnew\b|\bpromo\b|版|リメイク|読み?切り?|버전|단편|리메이크|نسخ|شوت/iu;
/** What its titles add to the name: «Romance Dawn - Version 1», «Blue Box (Oneshot)». */
function versionOf(w: Work, name: string, any = false): string | undefined {
  const n = fold(name); if (!n) return undefined;
  for (const t of w.titles) { const at = fold(t.text).indexOf(n); if (at !== 0 || t.text.normalize('NFC').length !== fold(t.text).length) continue; const rest = t.text.normalize('NFC').slice(n.length).replace(/^[\s:：,–—~〜([{（【-]+|[\s)\]}）】]+$/gu, ''); if (rest && rest.length <= 28 && /[\p{L}\p{N}]/u.test(rest) && (any || VERSION_WORD.test(rest))) return rest; }
  return undefined;
}
/** For works whose shown name is one: the shortest line that tells them apart — the version, the year, the format, how many
 *  chapters, the author, in that order, or as few of these together as it takes. Works with a name of their own are not in it. */
export function tellApart(works: readonly Work[], o: { name?: (w: Work) => string; say?: TellWords } = {}): Map<string, string> {
  const name = o.name ?? ((w: Work): string => w.titles[0]?.text ?? ''); const by = new Map<string, Work[]>();
  for (const w of works) { const k = normTitle(readTitle(name(w)).base); if (!k) continue; const l = by.get(k); if (l) l.push(w); else by.set(k, [w]); }
  const out = new Map<string, string>();
  for (const l of by.values()) {
    if (l.length < 2) continue;
    const facets = l.map((w) => { const base = readTitle(name(w)).base; return [versionOf(w, base), w.year ? String(w.year) : undefined, o.say?.format?.(w.format), w.chapters ? o.say?.chapters?.(w.chapters) : undefined, w.authors.slice(0, 2).join(', ') || undefined, versionOf(w, base, true)]; });
    let best: { set: number[]; apart: number; bare: number } | null = null;
    for (const set of SETS) {
      const lines = facets.map((f) => set.map((i) => f[i]).filter(Boolean).join(' · ')); const x = { set, apart: new Set(lines).size, bare: facets.reduce((n, f) => n + set.filter((i) => !f[i]).length, 0) };
      if (!best || x.apart > best.apart || (x.apart === best.apart && x.set.length === best.set.length && x.bare < best.bare)) best = x;
    }
    if (best!.apart < 2) continue; l.forEach((w, i) => { const s = [...new Set(best!.set.map((j) => facets[i][j]).filter(Boolean))].join(' · '); if (s) out.set(w.key, s); });
  }
  return out;
}
const SETS: number[][] = Array.from({ length: 63 }, (_, m) => [0, 1, 2, 3, 4, 5].filter((i) => ((m + 1) >> i) & 1)).sort((a, b) => a.length - b.length || a.join().localeCompare(b.join()));

/** The works of one screen while the answers come in: facts are added as each catalogue and source answers. */
export class WorkPool {
  private facts: WorkFacts[] = []; private made: WorksOut | null = null;
  constructor(private hand: HandLinks = { same: [], apart: [] }) {}
  add(...facts: WorkFacts[]): this { if (facts.length) { this.facts.push(...facts); this.made = null; } return this; }
  link(hand: HandLinks): this { this.hand = hand; this.made = null; return this; }
  out(): WorksOut { return (this.made ??= buildWorks(this.facts, this.hand)); }
  /** (Without those that are never shown: rated.ts. The rest of what may be seen is policy.ts shown().) */
  works(): Work[] { return this.out().works.filter((w) => !barred(w)); }
  get(key: string): Work | undefined { const k = this.out().of.get(key); return this.works().find((w) => w.key === k); }
  /** The facts behind one work: to keep looking at it alone, and to take another answer into account. */
  factsOf(key: string): WorkFacts[] { const { of } = this.out(); const k = of.get(key); return k ? this.facts.filter((f) => of.get(f.at) === k) : []; }
}
