// Release groups by their names: whether two names are one group, and where a release's group stands in the reader's list
// of favourites. One comparison for a manga's translation groups and for the groups of an anime or a series. A name is
// written many ways — «[Erai-raws]», «Erai Raws», «erai-raws» —, so what is compared are its letters and digits, of any
// writing; an ending that only says what a group does («Scans», «Subs») may be left out by one of the two, but not said
// otherwise by the other: «Moon Scans» are not «Moon Subs». Two groups together («A & B») count when either is meant.
// Names only: which part of a release's title is its group is ofTitle.ts's to say. Pure: no storage, no interface.

interface Name { whole: string; core: string; does: string }
const DOES: [string, RegExp][] = [
  ['subs', /(?:fansub(?:s|bers?|bing)?|subs?|subbers?|subtitles)$/], ['scans', /(?:scan(?:s|lations?|lators?|trad)?)$/], ['raws', /raws?$/],
  ['', /(?:translat(?:ions?|ors?)|releases?|encodes?|team|group|فريق|تيم|مجموعة|مجموعه|字幕组|字幕組|汉化组|漢化組|翻译组|翻譯組)$/],
];
const BEFORE = /^(?:the|team|فريق|تيم|مجموعة|مجموعه|ترجمة|ترجمه)[\s._-]+(?=\S)/u;
/** (Two letters say enough in Chinese or Korean; in Latin letters a core shorter than three would be anybody's.) */
const enough = (s: string): boolean => s.length >= (/^[\x20-\x7e]*$/.test(s) ? 3 : 2);
const letters = (s: string): string => s.replace(/[^\p{L}\p{N}]+/gu, '');
const names = new Map<string, Name>();
function read(name: string): Name {
  let n = names.get(name); if (n) return n;
  // (Marks over letters — «Équipe», «é» in two signs — and an Arabic word's short vowels are no difference.)
  const low = name.normalize('NFKD').replace(/\p{M}+/gu, '').normalize('NFKC').toLowerCase().trim(), whole = letters(low); let core = letters(low.replace(/^[^\p{L}\p{N}]+/u, '').replace(BEFORE, '')), does = ''; if (!enough(core)) core = whole;
  for (let again = true; again;) { again = false; for (const [what, end] of DOES) { const less = core.replace(end, ''); if (less !== core && enough(less)) { core = less; does ||= what; again = true; break; } } }
  if (names.size > 4000) names.clear(); names.set(name, n = { whole, core, does }); return n;
}
/** Whether two names, of one group each, are the same group. */
export function sameGroup(a: string, b: string): boolean {
  const x = read(a), y = read(b); if (!x.whole || !y.whole) return false; return x.whole === y.whole || (x.core === y.core && (!x.does || !y.does || x.does === y.does));
}
/** The groups one name stands for: «Nekomoe kissaten&LoliHouse» are two; «B&W» is one, whose parts say nothing. */
export function groupsIn(name: string): string[] {
  const parts = name.replace(/^\s*[[【(]\s*|\s*[\])】]\s*$/g, '').split(/\s*[&＆]\s*|\s+[+/×]\s+|\s*[,،、，;|]\s*/u).map((s) => s.trim()).filter(Boolean); return parts.length > 1 && parts.every((p) => enough(letters(p.toLowerCase()))) ? parts : [name.trim()].filter(Boolean);
}
/** Whether a favourite is meant by these groups of one release (one name, or one for each). */
function meant(groups: readonly string[], fav: string): boolean {
  if (groups.some((g) => sameGroup(g, fav))) return true; const each = groups.flatMap(groupsIn), mine = groupsIn(fav); return mine.every((m) => each.some((g) => sameGroup(g, m)));
}
/** The place of the first favourite among a release's groups; Infinity: none of them is one. */
export type Place = (groups: readonly string[]) => number;
const NONE: Place = () => Infinity, made = new WeakMap<readonly string[], Place>();
/** `favs`: the names in their order. The answers are kept as long as that very list is. */
export function placeIn(favs: readonly string[] | undefined): Place {
  if (!favs?.length) return NONE; let f = made.get(favs); if (f) return f; const known = new Map<string, number>();
  made.set(favs, f = (groups) => { if (!groups.length) return Infinity; const k = groups.length === 1 ? groups[0] : groups.join('\n'); let n = known.get(k); if (n === undefined) { const i = favs.findIndex((x) => meant(groups, x)); known.set(k, n = i < 0 ? Infinity : i); } return n; }); return f;
}
/** A list with its favourites first, in the order of the favourites and then in its own; the others stay as they were.
 *  `right`: only these may be put ahead — a favourite is no reason to take what is wrong. */
export function favouritesFirst<T>(list: readonly T[], place: (x: T) => number, right: (x: T) => boolean = () => true): T[] {
  const at = new Map<T, number>(); for (const x of list) { const n = place(x); if (n < Infinity && right(x)) at.set(x, n); } if (!at.size) return [...list];
  return [...[...at.keys()].sort((a, b) => at.get(a)! - at.get(b)!), ...list.filter((x) => !at.has(x))];
}
/** What is left when each of these is asked for in turn, one that nothing answers to being passed over: the ones that are
 *  right in all that can be had. */
export function rightest<T>(list: readonly T[], ...tests: ((x: T) => boolean)[]): Set<T> { let l = list; for (const f of tests) { const some = l.filter(f); if (some.length) l = some; } return new Set(l); }
