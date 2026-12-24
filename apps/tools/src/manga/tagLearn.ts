// Tags learned by themselves. The catalogue (tags.ts) knows the words many sources use; what only the reader's own
// extensions have a word for is gathered here, from their filter lists and from the genres of the works they answer
// with, whatever repository they came from. tagRules.ts says what is a tag and what is an order, a state, a year, a
// letter, a language, a person or an advert.
//
//   · a learned tag's id is «~» and its key: spellings that differ by case, accents, hyphens or a plural are one tag, and
//     so are two words a source writes together («Inflation | Stomach Bulge»). The reader can unite two more, or part
//     them (sameTag, apartTag);
//   · it counts the extensions that have it (one site's sixty languages are one), and forgets what only a source that is
//     gone knew (keepTagSources);
//   · each source is told what it wrote itself (spellingsAt);
//   · through setOwnTags the rest of the app needs nothing new: tagById, tagName, wordsOf and findTags know them;
//   · 18+ is a word that only sources for adults have, or that says so. Words about children are never learned
//     (isChildWord); one that may be about them, or about a school, is not learned beside works for adults, and
//     elsewhere it is 'cast' like the catalogue's own.
//
// Nothing here is fetched, and what the reader opens teaches nothing beyond the words the source itself sent.
import { db } from '../db';
import { pk } from '../library/profiles';
import { fuzzyScore } from '../util/fuzzy';
import type { EngineField, EngineManga } from './engine';
import { loadAliases, type Found } from './tagFind';
import { type Cleaned, judge, knowSite, listsOf, nearChildren, readList, saysAdult, tagKey, trust } from './tagRules';
import { type Tag, plain, saysChild, setOwnTags, tagById, wordKey } from './tags';

/** What one source said: its filter fields, or works of an answer (the name book takes the same thing). Reading that is
 *  to leave no trace is not passed on: the caller knows. */
export interface TagLesson {
  sourceId: string;
  /** A source for adults only (EngineSource.warning is 'adult'). */ adult: boolean;
  /** Its extension: sources of one count once. */ pkg?: string;
  /** Its name, which is never a tag. */ name?: string;
  fields?: readonly EngineField[]; works?: readonly Pick<EngineManga, 'url' | 'genres' | 'author' | 'artist'>[];
}
export interface LearnedTag {
  id: string; name: string;
  /** Every way it is written, the name first. */ spellings: string[];
  /** How many extensions have it (without those for adults while `adult` is off). */ sources: number;
  adult: boolean; young?: 'cast';
}

/* ---------- what is kept ---------- */
interface Kept {
  p?: string; n?: string; a?: 1;
  /** Unknown words of its lists of tags, as written; those of a list that holds too much else. */ t: string[]; m: string[];
  /** Unknown words of its works' genres → up to three works that have it. */ g: Record<string, number[]>;
  /** Known tags met in its works' genres: whether its genres are worth trusting. */ k: string[];
}
const KEY = 'manga:tags'; const HANDS = 'kt.manga.tagHands';
const MOST = 600, MOST_WORDS = 400, MOST_KNOWN = 200;
let kept = new Map<string, Kept>(); let people = new Set<string>(); const authors = new Set<string>();

/* ---------- the reader's own hand ---------- */
/** Pairs of keys: these are one, those are not. A known tag stands with its id behind «=». */
interface Hands { same: [string, string][]; apart: [string, string][] }
let hands: Hands | null = null;
const pairs = (x: unknown): [string, string][] => (Array.isArray(x) ? x.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2 && p.every((s) => typeof s === 'string' && s.length > 0 && s.length < 120)).slice(-500) : []);
function byHand(): Hands {
  if (hands) return hands;
  try { const x = JSON.parse(globalThis.localStorage?.getItem(pk(HANDS)) ?? 'null') as Partial<Hands> | null; hands = { same: pairs(x?.same), apart: pairs(x?.apart) }; } catch { hands = { same: [], apart: [] }; }
  return hands;
}
function setHands(h: Hands): void { hands = h; try { globalThis.localStorage?.setItem(pk(HANDS), JSON.stringify(h)); } catch { /* full: this time only */ } changed(); }
const nodeOf = (id: string): string => (id.startsWith('~') ? id.slice(1) : `=${id}`);
const isPair = (p: readonly [string, string], a: string, b: string): boolean => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a);
/** «These two are the same»: a learned tag and another one, learned or of the catalogue. False when that cannot be. */
export function sameTag(a: string, b: string): boolean {
  const x = nodeOf(a), y = nodeOf(b); if (x === y || (x.startsWith('=') && y.startsWith('=')) || !tagById(a) || !tagById(b)) return false;
  // (A word about children, or one that may be, cannot be hidden behind another.)
  if (tagById(a)?.young || tagById(b)?.young) return false;
  const h = byHand(); setHands({ same: [...h.same.filter((p) => !isPair(p, x, y)), [x, y]], apart: h.apart.filter((p) => !isPair(p, x, y)) }); return true;
}
/** «These two are not the same»: parts what was united by hand or because a source wrote both together. */
export function apartTag(a: string, b: string): void {
  const x = nodeOf(a), y = nodeOf(b); if (x === y) return; const h = byHand();
  setHands({ same: h.same.filter((p) => !isPair(p, x, y)), apart: [...h.apart.filter((p) => !isPair(p, x, y)), [x, y]] });
}

/** What the reader has united, to be shown and parted again (`apartTag`): ids, for tagName. */
export const madeSame = (): { a: string; b: string }[] => byHand().same.map(([x, y]) => ({ a: idOf(x), b: idOf(y) })).filter((p) => tagById(p.a) && tagById(p.b));
const idOf = (node: string): string => (node.startsWith('=') ? node.slice(1) : `~${node}`);

/* ---------- the tags made of it ---------- */
interface Spelling { name: string; /** The extensions that call it so, */ src: Set<string>; /** and those that only name it beside another name. */ beside: Set<string> }
interface Union {
  keys: Set<string>; spell: Map<string, Spelling>;
  /** Extension → whether it is one for adults; `sure`: a list of tags has it, `works`: trusted genres have it (how many works). */
  all: Map<string, boolean>; sure: Set<string>; works: Map<string, number>;
  known?: string;
}
interface View extends LearnedTag { order: number; words: { text: string; plain: string; key: string }[] }
interface Index { byKey: Map<string, Union>; ids: Map<Union, string>; tags: Map<Union, View>; open: Map<Union, View> }
let index: Index | null = null;
/** Another number whenever the index is made anew: rated.ts keeps what it read until then. */
let at = 0;
const siteOf = (id: string, k: Kept): string => k.p ?? id;
/** What the source had to say about a label, thought about once. */
const thought = new Map<string, ReturnType<typeof judge>>();
const think = (label: string): ReturnType<typeof judge> => { let j = thought.get(label); if (!j) { if (thought.size > 20_000) thought.clear(); thought.set(label, (j = judge(label))); } return j; };
/** Names of extensions, never tags: only what was judged before and is one of them is thought about again. */
function sitesAre(names: Iterable<string>): void {
  const no = new Set<string>(); for (const n of names) for (const k of knowSite(n)) no.add(k); if (!no.size) return;
  for (const [label, j] of thought) if ('tag' in j && no.has(wordKey(j.tag.name))) { thought.delete(label); index = null; at++; }
}

function build(): Index {
  const unions = new Map<string, Union>(); const links: [string, string][] = [];
  const at = (key: string): Union => { let u = unions.get(key); if (!u) unions.set(key, (u = { keys: new Set([key]), spell: new Map(), all: new Map(), sure: new Set(), works: new Map() })); return u; };
  const spelling = (u: Union, name: string): Spelling => { let s = u.spell.get(name); if (!s) u.spell.set(name, (s = { name, src: new Set(), beside: new Set() })); return s; };
  const put = (label: string, site: string, adult: boolean, how: 'list' | 'cloud' | number): void => {
    const j = think(label); if (!('tag' in j)) return; const c: Cleaned = j.tag; const u = at(c.key);
    spelling(u, c.name).src.add(site);
    // (An extension with one source that is not for adults only is not one for adults only.)
    u.all.set(site, (u.all.get(site) ?? true) && adult);
    if (how === 'list') u.sure.add(site); else if (typeof how === 'number') u.works.set(site, Math.max(how, u.works.get(site) ?? 0));
    for (const other of c.also) { const k = tagKey(other); if (k !== c.key && k.length > 2) { spelling(at(k), other).beside.add(site); links.push([c.key, k]); } }
  };
  for (const [id, k] of kept) {
    const site = siteOf(id, k), adult = !!k.a; for (const l of k.t) put(l, site, adult, 'list'); for (const l of k.m) put(l, site, adult, 'cloud');
    const words = Object.keys(k.g); const good = trust(k.k.length, 0, words.length, false); for (const l of words) put(l, site, adult, good ? k.g[l].length : 'cloud');
  }
  // What belongs together: by the reader's hand first, then as a source wrote it, unless the reader has parted them.
  const h = byHand(); const parted = (a: Union, b: Union) => h.apart.some(([x, y]) => (has(a, x) && has(b, y)) || (has(a, y) && has(b, x)));
  const has = (u: Union, node: string) => (node.startsWith('=') ? u.known === node.slice(1) : u.keys.has(node));
  const join = (a: Union, b: Union): void => {
    if (a === b || (a.known && b.known && a.known !== b.known) || parted(a, b)) return;
    for (const x of b.keys) { a.keys.add(x); unions.set(x, a); } a.known ??= b.known;
    for (const [n, s] of b.spell) { const mine = a.spell.get(n); if (!mine) a.spell.set(n, s); else { for (const x of s.src) mine.src.add(x); for (const x of s.beside) mine.beside.add(x); } }
    for (const [x, v] of b.all) a.all.set(x, (a.all.get(x) ?? true) && v); for (const x of b.sure) a.sure.add(x); for (const [x, n] of b.works) a.works.set(x, Math.max(n, a.works.get(x) ?? 0));
  };
  for (const [x, y] of h.same) {
    const [mine, other] = x.startsWith('=') ? [y, x] : [x, y]; const u = unions.get(mine); if (!u) continue;
    if (other.startsWith('=')) { const id = other.slice(1); const to = tagById(id); if (to && !to.young && !youngWords(u) && !u.known && !parted(u, { known: id, keys: new Set() } as unknown as Union)) u.known = id; } else { const o = unions.get(other); if (o) join(u, o); }
  }
  for (const [x, y] of links) { const a = unions.get(x), b = unions.get(y); if (a && b) join(a, b); }
  const ix: Index = { byKey: unions, ids: new Map(), tags: new Map(), open: new Map() };
  for (const u of new Set(unions.values())) {
    const count = (key: string) => { let n = 0; for (const s of u.spell.values()) if (about(s.name).key === key) n += s.src.size; return n; };
    ix.ids.set(u, `~${u.keys.size === 1 ? [...u.keys][0] : [...u.keys].map((k) => [k, count(k)] as const).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0][0]}`);
    const full = view(u, ix.ids.get(u) as string, true); if (full) ix.tags.set(u, full); const open = view(u, ix.ids.get(u) as string, false); if (open) ix.open.set(u, open);
  }
  return ix;
}
/** Its spellings, the one most extensions use first. */
const usual = (u: Union): Spelling[] => [...u.spell.values()].sort((a, b) => b.src.size - a.src.size || Number(/^\p{Lu}/u.test(b.name)) - Number(/^\p{Lu}/u.test(a.name)) || (a.name < b.name ? -1 : 1));
const youngName = (c: Cleaned): boolean => [c.name, ...c.also].some((n) => saysChild(n, true) || nearChildren(n));
/** What a spelling is by itself: worked out once, since every new word makes the index anew. */
interface About { adult: boolean; young: boolean; key: string; text: string }
const spelled = new Map<string, About>();
const about = (name: string): About => { let a = spelled.get(name); if (!a) { if (spelled.size > 20_000) spelled.clear(); spelled.set(name, (a = { adult: saysAdult(name), young: youngName({ name, key: '', also: [] }), key: tagKey(name), text: shown(name) })); } return a; };
const asWord = (() => { const had = new Map<string, View['words'][number]>(); return (text: string) => { let w = had.get(text); if (!w) { if (had.size > 20_000) had.clear(); had.set(text, (w = { text, plain: plain(text), key: wordKey(text) })); } return w; }; })();
const youngWords = (u: Union): boolean => [...u.spell.keys()].some((name) => about(name).young);
/** A union as a tag; null while too little speaks for it: a list of tags has it, or two extensions' works, or three works
 *  of one. `adult`: with the sources and words for adults. */
function view(u: Union, id: string, adult: boolean): View | null {
  if (u.known) return null;
  const mine = (site: string) => adult || !u.all.get(site); const count = (l: Iterable<string>) => { let n = 0; for (const s of l) if (mine(s)) n++; return n; };
  const sources = count(u.all.keys()), sure = count(u.sure); if (!sources) return null;
  if (!sure && !(count(u.works.keys()) > 1 || [...u.works].some(([s, n]) => mine(s) && n > 2))) return null;
  const spellings = usual(u);
  // (Somebody's name; two extensions that list a word mean the word.)
  if (sure < 2 && [...u.keys].some((k) => people.has(k) || authors.has(k))) return null;
  const grown = [...u.all.values()].every(Boolean) || spellings.some((s) => about(s.name).adult); if (grown && !adult) return null;
  const child = youngWords(u); if (grown && child) return null;
  // (What only sources for adults call it is not shown while they are off, and never its name while another one has it: the
  // name stands on chips and in saved searches, whatever the switch says.)
  const ours = (s: Spelling) => [...s.src, ...s.beside].some((x) => !u.all.get(x)); const said = spellings.filter((s) => count(s.src) || count(s.beside)); const name = about((said.find(ours) ?? said[0]).name).text; const words = [...new Set([name, ...said.map((s) => s.name)])];
  return { id, name, spellings: words, sources, adult: grown, ...(child ? { young: 'cast' as const } : {}), order: sources * 4 + (sure > 1 ? 1 : 0), words: words.map(asWord) };
}
/** «beauty mark» → «Beauty Mark», «GARTER BELT» too; a name its source gave capitals stays as it is. */
function shown(s: string): string {
  if (s !== s.toLowerCase() && !(s === s.toUpperCase() && s.length > 5)) return s; const low = s.toLowerCase();
  return /^[\p{Script=Latin}\d\s'’&/.,()-]+$/u.test(low) ? low.replace(/(^|[\s/(-])(\p{L}[\p{L}'’]*)/gu, (_, a: string, w: string) => a + (a === '' || w.length > 3 ? w[0].toUpperCase() + w.slice(1) : w)) : low.replace(/^\p{L}/u, (c) => c.toUpperCase());
}
const now = (): Index => (index ??= build());
/** The name one key of a union goes by. */
const nameOf = (u: Union, id: string): string | undefined => { const s = usual(u).find((x) => `~${about(x.name).key}` === id); return s && about(s.name).text; };
const unionOf = (id: string): Union | undefined => (id.startsWith('~') ? now().byKey.get(id.slice(1)) : undefined);

/* ---------- the rest of the app's way in ---------- */
const own = {
  at: () => at,
  tag(id: string): Tag | undefined {
    const u = unionOf(id); if (!u) return undefined; if (u.known) return tagById(u.known); const v = now().tags.get(u);
    return v && { id: v.id, group: 'more', adult: v.adult, young: v.young };
  },
  name(id: string): string | undefined { const u = unionOf(id); return u && (now().tags.get(u)?.name ?? nameOf(u, id)); },
  ids(label: string): readonly string[] | null {
    const j = think(label); if (!('tag' in j)) return j.not === 'known' && j.ids?.length ? j.ids : null;
    const u = now().byKey.get(j.tag.key); if (!u) return null; if (u.known) return [u.known]; const v = now().tags.get(u); return v ? [v.id] : null;
  },
  find(text: string, o: { adult: boolean; near: boolean }): Found[] {
    const q = plain(text), k = wordKey(text); if (!k) return []; const hits: { f: Found; score: number }[] = [];
    for (const v of (o.adult ? now().tags : now().open).values()) {
      let best = -1, by = '';
      for (const w of v.words) { const s = o.near ? nearly(q, k, w) : w.key === k ? 0 : w.plain.startsWith(q) || w.key.startsWith(k) ? 10 : ` ${w.plain}`.includes(` ${q}`) ? 20 : w.plain.includes(q) || w.key.includes(k) ? 30 : -1; if (s >= 0 && (best < 0 || s < best)) { best = s; by = w.text; } }
      if (best >= 0) hits.push({ score: best - Math.min(9, v.sources), f: { id: v.id, name: v.name, ...(by === v.name || wordKey(by) === wordKey(v.name) ? {} : { by }) } });
    }
    return hits.sort((a, b) => a.score - b.score).map((x) => x.f);
  },
};
const nearly = (q: string, k: string, w: { plain: string; key: string }): number => { if (k.length < 4 || Math.abs(w.key.length - k.length) > 3) return -1; const s = fuzzyScore(q, w.plain); return s > 0 ? (1000 - s) / 5 : -1; };

/** The learned tags, those most extensions have first; among equals the ones in the reader's own writing, then Latin. */
export function learnedTags(o: { adult: boolean; text?: string; lang?: string; from?: number; count?: number; order?: 'sources' | 'name' }): { tags: LearnedTag[]; total: number } {
  const from = o.from ?? 0, to = from + (o.count ?? Infinity); const pool = o.adult ? now().tags : now().open; let list: View[];
  if (o.text?.trim()) { const byId = new Map([...pool.values()].map((v) => [v.id, v])); const found = own.find(o.text, { adult: o.adult, near: false }); list = (found.length ? found : own.find(o.text, { adult: o.adult, near: true })).map((f) => byId.get(f.id)).filter((v): v is View => !!v); }
  else {
    const mine = SCRIPT[(o.lang ?? 'en').slice(0, 2)] ?? /\p{Script=Latin}/u; const far = (s: string) => (mine.test(s) ? 0 : /\p{Script=Latin}/u.test(s) ? 1 : 2);
    list = [...pool.values()].map((v) => ({ v, far: far(v.name) })).sort((a, b) => (o.order === 'name' ? 0 : b.v.order - a.v.order) || a.far - b.far || (a.v.name < b.v.name ? -1 : 1)).map((x) => x.v);
  }
  return { tags: list.slice(from, to).map(({ order: _o, words: _w, ...x }) => x), total: list.length };
}
const SCRIPT: Record<string, RegExp> = { ar: /\p{Script=Arabic}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u, ko: /\p{Script=Hangul}/u, zh: /\p{Script=Han}/u };
/** What a source itself wrote for a tag, letter by letter: in its filters, and in its works' genres. Works for a known
 *  tag as well when the reader has said that a learned word is the same. */
export function spellingsAt(id: string, sourceId: string): { filters: string[]; works: string[] } {
  const k = kept.get(sourceId); const out = { filters: [] as string[], works: [] as string[] }; if (!k) return out; const want = unionOf(id);
  const same = (label: string): boolean => { const j = think(label); const u = 'tag' in j ? now().byKey.get(j.tag.key) : undefined; return !!u && (u === want || (!!u.known && u.known === (want?.known ?? id))); };
  out.filters = [...k.t, ...k.m].filter(same); out.works = Object.keys(k.g).filter((l) => same(l) && !out.filters.includes(l)); return out;
}

/* ---------- learning ---------- */
const hash = (s: string): number => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return h >>> 0; };
/** Text that is no word («<b>», a page of it), dropped before anything looks at it. */
const usable = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length < 80 && s.trim().length > 0;
/** Words that are the names of authors met so far. */
const whoIsMeant = (): Set<string> => new Set([...now().byKey.keys()].filter((k) => people.has(k) || authors.has(k)));
function learn(l: TagLesson): void {
  // (`moved`: to be written down; `anew`: the tags may be others now.)
  let k = kept.get(l.sourceId); let moved = !k, anew = false; const taught = !!k && (k.t.length > 0 || k.m.length > 0 || Object.keys(k.g).length > 0); if (!k) kept.set(l.sourceId, (k = { t: [], m: [], g: {}, k: [] }));
  if (l.pkg && k.p !== l.pkg) { k.p = l.pkg; moved = anew = true; }
  // (An update may turn a source into one for adults: its words follow at once.)
  if (l.adult !== !!k.a) { if (l.adult) k.a = 1; else delete k.a; moved = anew = true; }
  if (l.name && k.n !== l.name) { k.n = l.name; moved = true; sitesAre([l.name]); }
  if (l.fields) {
    const t = new Set<string>(), m = new Set<string>();
    for (const list of listsOf(l.fields)) { const r = readList({ name: list.name, words: list.words.filter(usable) }); if (r) for (const x of r.tags) if (!r.grown || !youngName(x.c)) (r.tidy ? t : m).add(x.label); }
    for (const x of t) m.delete(x); const nt = [...t].slice(0, MOST), nm = [...m].slice(0, MOST - nt.length);
    if (nt.join('\n') !== k.t.join('\n') || nm.join('\n') !== k.m.join('\n')) { k.t = nt; k.m = nm; moved = anew = true; }
  }
  for (const w of l.works ?? []) {
    for (const raw of [w.author, w.artist]) for (const one of (raw ?? '').split(/\s*[,;/&、・]\s*/)) { const key = one ? tagKey(one) : ''; if (key.length > 2 && !authors.has(key)) { if (authors.size > 5000) { people = whoIsMeant(); authors.clear(); } authors.add(key); if (index?.byKey.has(key)) moved = anew = true; } }
    const work = hash(w.url);
    for (const label of w.genres ?? []) {
      if (!usable(label)) continue; const j = think(label);
      if (!('tag' in j)) { const id = j.ids?.find((x) => !x.includes(':')); if (id && k.k.length < MOST_KNOWN && !k.k.includes(id)) { k.k.push(id); moved = true; anew ||= Object.keys(k.g).length > 0; } continue; }
      const had = (Object.hasOwn(k.g, label) ? k.g[label] : undefined) ?? []; if (had.length > 2 || had.includes(work)) continue;
      if (!had.length && Object.keys(k.g).length >= MOST_WORDS) { const thin = Object.keys(k.g).find((x) => k.g[x].length < 2); if (!thin) continue; delete k.g[thin]; }
      k.g[label] = [...had, work]; moved = anew = true;
    }
  }
  if (anew && (k.t.length || k.m.length || Object.keys(k.g).length || taught)) changed(); else if (moved) save();
}

let queue: TagLesson[] = []; let timer: ReturnType<typeof setTimeout> | null = null; let ready = false; let idle: (() => void)[] = [];
/** Takes in what a source said. Returns at once: the reading is done a little at a time while nothing else runs. */
export function learnTags(l: TagLesson): void { if (!l.sourceId || (!l.fields && !l.works?.length)) return; queue.push(l); if (ready) later(); else void loadLearned().catch(() => undefined); }
function later(): void { timer ??= setTimeout(drain, 0); }
function drain(): void {
  timer = null; const until = Date.now() + 6;
  while (queue.length) { const l = queue.shift() as TagLesson; try { learn(l); } catch { /* one odd answer must not keep the others out */ } if (Date.now() >= until) break; }
  if (queue.length) later(); else { const all = idle; idle = []; for (const f of all) f(); }
}
/** When everything taken in so far has been read. */
export async function settled(): Promise<void> { await loadLearned(); if (queue.length || timer) await new Promise<void>((r) => { idle.push(r); later(); }); }

const heard = new Set<() => void>(); let telling = false; let saving: ReturnType<typeof setTimeout> | null = null;
/** Tells when the learned tags may have changed (a panel that is open draws them again). */
export function onLearned(f: () => void): () => void { heard.add(f); return () => heard.delete(f); }
function changed(): void {
  index = null; at++; if (!telling) { telling = true; setTimeout(() => { telling = false; for (const f of [...heard]) f(); }, 60); }
  save();
}
function save(): void { if (ready) saving ??= setTimeout(() => void saveLearned(), 1500); }

/** Forgets sources that are gone; what another one has too stays, with one less. */
export function forgetTagSources(ids: Iterable<string>): void {
  const gone = new Set(ids); queue = queue.filter((l) => !gone.has(l.sourceId)); drop((id) => gone.has(id));
}
/** (What is on the device may not have been read yet: then it goes as soon as it is.) */
function drop(gone: (id: string) => boolean): void {
  if (!ready) { early.push(gone); void loadLearned().catch(() => undefined); return; }
  let any = false; for (const id of [...kept.keys()]) if (gone(id)) any = kept.delete(id) || any; if (any) changed();
}
let early: ((id: string) => boolean)[] = [];
/** The same, told by those that are there: after a repository or an extension is removed or switched off, with every source
 *  that is left. An empty list says that the engine has no answer, not that there are none: `forgetTagSources` does that. */
export function keepTagSources(ids: Iterable<string>): void { const here = new Set(ids); if (!here.size) return; queue = queue.filter((l) => here.has(l.sourceId)); drop((id) => !here.has(id)); }

/* ---------- kept on the device ---------- */
interface Stored { v: 1; s: Record<string, Kept>; people: string[] }
const strings = (x: unknown, most: number): string[] => (Array.isArray(x) ? x.filter(usable).slice(0, most) : []);
let loading: Promise<void> | null = null;
/** Reads what was learned before (once), with the other sources' words, which decide what is new. Call it before a query
 *  from a link or a saved search is read: until then an id with «~» means nothing. */
export function loadLearned(): Promise<void> {
  return (loading ??= Promise.all([loadAliases(), db.getMeta<Stored>(KEY).catch(() => undefined)]).then(async ([, x]) => {
    if (x?.v === 1 && x.s && typeof x.s === 'object') {
      for (const [id, k] of Object.entries(x.s)) if (!kept.has(id) && k && typeof k === 'object') kept.set(id, { ...(typeof k.p === 'string' ? { p: k.p } : {}), ...(typeof k.n === 'string' ? { n: k.n } : {}), ...(k.a ? { a: 1 as const } : {}), t: strings(k.t, MOST), m: strings(k.m, MOST), g: Object.fromEntries(Object.entries(k.g ?? {}).filter(([l, w]) => usable(l) && Array.isArray(w)).slice(0, MOST_WORDS)), k: strings(k.k, MOST_KNOWN) });
      for (const p of strings(x.people, 2000)) people.add(p);
    }
    // (Judged before the aliases were there, it may be known by now.)
    thought.clear(); sitesAre([...kept.values()].flatMap((k) => (k.n ? [k.n] : [])));
    // (A few thousand words are judged anew after every start: a little at a time, not all of them in the first search.)
    let until = Date.now() + 6;
    for (const k of kept.values()) for (const l of [...k.t, ...k.m, ...Object.keys(k.g)]) { think(l); if (Date.now() >= until) { await new Promise<void>((r) => { setTimeout(r, 0); }); until = Date.now() + 6; } }
    index = null; at++; ready = true; setOwnTags(own); for (const gone of early) drop(gone); early = []; if (queue.length) later();
  }).catch((e: unknown) => { loading = null; throw e; }));
}
/** Writes it down now (otherwise a moment after the last change). */
export async function saveLearned(): Promise<void> {
  if (saving) { clearTimeout(saving); saving = null; } if (!ready) return;
  await db.setMeta<Stored>(KEY, { v: 1, s: Object.fromEntries(kept), people: [...whoIsMeant()] }).catch(() => undefined);
}
