// What is known of who a work is for, and who said it: the catalogues, a source's own page, another copy of the same work,
// the reader himself. policy.ts asks here of every work it is asked about, so nothing of this is written on the works: they
// stay as they are, and the switch for adults changes nothing that is stored. In this order:
//   · what the reader set by hand;
//   · the work's own words (rated.ts), and the strictest word of whoever spoke of it under any of its keys;
//   · the same of a copy of it: a work of the same name counts as one unless its author, year, kind or number says it is
//     another; and one that somebody rated as not for adults is not taken for the one that only shares its name;
//   · nobody has said anything, and it is not from a source without works for adults: not rated yet, its cover is held back.
// Works nobody rated are asked about in the background, many in one question, those on the screen first. What was answered
// is kept on the device under short numbers, without a name; a work nobody knows is asked about again after a month.
import type { Net } from '../anilist';
import { activeId, keyFor } from '../library/profiles';
import { setItemWithRecovery } from '../storage/recovery';
import type { EngineAnswer, EngineError, EngineList, EngineManga, EngineSource, MangaEngine } from './engine';
import type { AlMedia } from './facts';
import { adultGenres, adultWord, forAdults, isAdult, noTrace, olderOf, onNoTrace, ratingOf, ratingOfWords, ratingSaid, tagIds, youngOf, type Rated } from './rated';
import { isPhone } from '../player/prefs';
import { fold } from '../util/arNorm';
import { appAway, onStrain } from './asks';
import { moving, whenStill } from './hands';
import { askable, normTitle, readTitle, sameAuthors, scriptOf } from './titles';
import { resting as sourceRests } from './sourceHealth';
import type { Rating, SourceRef, Work, WorkFacts, Young } from './types';
import { GENERIC } from './works';

/** As much of a work as there is: a card, a stamp with its key, an entry of a source's list. */
export type About = Rated & Partial<Pick<Work, 'key' | 'authors' | 'year' | 'adultFrom'>>;
export type Verdict = 'adult' | 'plain' | 'unsure';
export type Speaker = 'al' | 'md' | 'mb' | 'source' | 'copy' | 'you';
const LEVELS: readonly Rating[] = ['safe', 'suggestive', 'erotica', 'explicit']; const YOUNG: readonly (Young | undefined)[] = [undefined, 'cast', 'never'];
const levelOf = (r: Rating | undefined): number => (r ? LEVELS.indexOf(r) + 1 : 0), ADULT = 3, NEVER = YOUNG.indexOf('never');

/* ---------- a source nobody lists ---------- */
const SITE_WORDS = /hentai|porn|nsfw|\bxxx|doujin|ecchi|lewd|r-?18|18\s?\+|\+\s?18|19\s?禁|成人|エロ|성인|هنتاي/i;
/** What a source is known to have when no list of extensions has it: only its name says something. One without a word for
 *  adults in it may have both. */
export const warningOf = (name: string): 'adult' | 'mixed' => (SITE_WORDS.test(name) || fold(name).split(/[\s.\-_/()[\]]+/).some(adultWord) ? 'adult' : 'mixed');

/* ---------- what was said, kept under short numbers ---------- */
/** Of each speaker the level it gave (0: it said nothing); `copy`: 2 by a copy without a doubt, 1 by a likely one; `kids`: a source's
 *  page puts it among those for young readers; `asked`:
 *  who did not know it (1 AniList, 2 MangaDex, 4 MangaBaka, by its name; 8 nobody, by its numbers), on that `day`. */
interface Say { al: number; md: number; mb: number; src: number; copy: number; young: number; kids: number; asked: number; day: number }
const FIELDS = [['al', 5], ['md', 5], ['mb', 5], ['src', 5], ['copy', 3], ['young', 3], ['kids', 2], ['asked', 16]] as const; const SILENT: Say = { al: 0, md: 0, mb: 0, src: 0, copy: 0, young: 0, kids: 0, asked: 0, day: 0 };
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', AT = new Map([...ABC].map((c, i) => [c, i]));
const text = (n: number, len: number): string => { let s = ''; for (let i = 0; i < len; i++) { s += ABC[n % 64]; n = Math.floor(n / 64); } return s; }; const number = (s: string): number => { let n = 0; for (let i = s.length - 1; i >= 0; i--) n = n * 64 + (AT.get(s[i]) ?? 0); return n; };
/** A key as a number of 48 bits: what is kept names no work. */
function short(key: string): string { let a = 0x811c9dc5, b = 0x9747b28c; for (let i = 0; i < key.length; i++) { const c = key.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15; } return text((a & 0xffffff) >>> 0, 4) + text((((a >>> 24) << 16) | (b & 0xffff)) >>> 0, 4); }
const DAY = 864e5, FIRST = 19_700; const today = (): number => Math.max(1, Math.floor(Date.now() / DAY) - FIRST);
const pack = (s: Say): string => { let n = 0; for (let i = FIELDS.length - 1; i >= 0; i--) n = n * FIELDS[i][1] + s[FIELDS[i][0]]; return text(n, 3) + text(s.day % 4096, 2); };
const unpack = (t: string): Say => { let n = number(t.slice(0, 3)); const s = { ...SILENT, day: number(t.slice(3)) }; for (const [k, m] of FIELDS) { s[k] = n % m; n = Math.floor(n / m); } return s; };

const KEY = 'kt.manga.ratings', HAND = 'kt.manga.rated', WIDE = 13, MOST = 25_000; let book: Map<string, string> | null = null, dirty = false, timer: ReturnType<typeof setTimeout> | undefined;
/** Goes up whenever anything known here changes: what was worked out before is worked out again. */
let version = 1; export const ratedVersion = (): number => version;
const idle = (t: ReturnType<typeof setTimeout>): ReturnType<typeof setTimeout> => { (t as unknown as { unref?: () => void }).unref?.(); return t; };
function open(): Map<string, string> {
  if (book) return book; let t = ''; try { t = localStorage.getItem(KEY) ?? ''; } catch { /* no storage: for this run */ }
  book = new Map(); if (t.length % WIDE === 0 && /^[\w-]*$/.test(t)) for (let i = 0; i < t.length; i += WIDE) book.set(t.slice(i, i + 8), t.slice(i + 8, i + WIDE)); return book;
}
function save(): void { clearTimeout(timer); timer = undefined; if (!dirty || !book) return; dirty = false; let l = [...book]; if (l.length > MOST) { l = l.slice(-MOST); book = new Map(l); } try { setItemWithRecovery(KEY, l.map(([k, v]) => k + v).join('')); } catch { /* full: for this run */ } }
const later = (): void => { dirty = true; timer ??= idle(setTimeout(save, 1500)); };
/** (That a work is never shown is not left waiting: the app may be closed the next moment. All that one answer tells, at once.) */
let soon = false; const atOnce = (): void => { dirty = true; if (soon) return; soon = true; queueMicrotask(() => { soon = false; save(); }); };
onNoTrace((w) => { void import('./forgetWork').then((m) => m.forgetWork(w, true)).catch(() => undefined); });
try { if (typeof window !== 'undefined') { window.addEventListener('pagehide', save); window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { book = null; shelfOf = ''; version++; tell(); } }); } } catch { /* no page */ }
function sayOf(keys: readonly string[]): Say { const b = open(); if (!b.size) return SILENT; let out: Say | null = null; for (const k of keys) { const t = b.get(short(k)); if (!t) continue; const s = unpack(t); if (!out) out = s; else for (const f of Object.keys(s) as (keyof Say)[]) out[f] = f === 'asked' ? out[f] | s[f] : Math.max(out[f], s[f]); } return out ?? SILENT; }
/** The keys whose rating somebody spoke of since the copies were looked for the last time (learn). */
let stale = new Set<string>();
/** Written down under each of the keys. True when it was not known. (That one more catalogue does not know a work, or that a
 *  page said nothing, turns no answer: nobody works out his lists anew for it.) */
function put(keys: readonly string[], say: Partial<Say>, w?: Rated): boolean {
  const b = open(), level = 'src' in say || 'al' in say || 'md' in say || 'mb' in say; let news = false, turns = false; for (const k of new Set(keys)) { const h = short(k), had = b.get(h), next = pack({ ...(had ? unpack(had) : SILENT), ...say }); if (had === next || (!had && next === pack(SILENT))) continue; b.delete(h); b.set(h, next); news = true; if (level) stale.add(k); turns ||= !k.startsWith('page:') && (Object.keys(say).some((f) => f !== 'asked' && f !== 'day') || EVERYBODY(had ? unpack(had).asked : 0) !== EVERYBODY(say.asked ?? 0)); }
  if (news) { if (say.young === NEVER) { atOnce(); if (w) noTrace(w); } else later(); } if (turns) version++; return news;
}

/* ---------- the reader's own word ---------- */
let hands: { raw: string; adult: Set<string>; plain: Set<string> } | null = null; const handKey = (): string => keyFor(HAND, activeId());
let holding = false; /** (policy.ts inOneGo.) */ export function handHeld<T>(f: () => T): T { hand(); const was = holding; holding = true; try { return f(); } finally { holding = was; } }
function hand(): NonNullable<typeof hands> {
  if (holding && hands) return hands;
  let raw = ''; try { raw = localStorage.getItem(handKey()) ?? ''; } catch { /* none */ } if (hands?.raw === raw) return hands; let v: { a?: unknown; n?: unknown } = {}; try { v = JSON.parse(raw || '{}') as typeof v; } catch { /* none */ }
  const set = (x: unknown): Set<string> => new Set(Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []); return (hands = { raw, adult: set(v?.a), plain: set(v?.n) });
}
const handIn = (keys: readonly string[]): 'adult' | 'plain' | null => { const h = hand(); if (!h.raw) return null; for (const k of keys) { const s = short(k); if (h.adult.has(s)) return 'adult'; if (h.plain.has(s)) return 'plain'; } return null; };
/** What the reader set this work to; null: nothing. */
export const markOf = (w: About): 'adult' | 'plain' | null => handIn(keysIn(w));
/** «For adults», «not for adults», or null: as the others say. It wins over every other word. */
export function mark(w: About, how: 'adult' | 'plain' | null): void {
  const h = hand(), keys = keysIn(w).map(short); const a = new Set(h.adult), n = new Set(h.plain); for (const k of keys) { a.delete(k); n.delete(k); if (how) (how === 'adult' ? a : n).add(k); }
  try { if (a.size + n.size) setItemWithRecovery(handKey(), JSON.stringify({ a: [...a], n: [...n] })); else localStorage.removeItem(handKey()); } catch { /* full */ } for (const k of keysIn(w)) stale.add(k); if (shelfBy === h) shelfBy = hand(); line = null; version++; tell(true); void relearn();
}

/* ---------- a work and its copies ---------- */
function keysIn(w: About): string[] {
  const k = new Set<string>(); if (w.key) k.add(w.key); const i = w.ids; if (i) { if (i.al) k.add(`al:${i.al}`); for (const m of i.md ?? []) k.add(`md:${m}`); if (i.mb) k.add(`mb:${i.mb}`); if (i.mal) k.add(`mal:${i.mal}`); } for (const r of w.sourceRefs ?? []) k.add(`src:${r.sourceId}|${r.url}`); return [...k];
}
/** What tells a work from another of the same name. `firm`: somebody spoke of this very work, not only of its site. */
interface Ident { keys: string[]; names: string[]; authors: readonly string[]; year?: number; novel: boolean; fan: boolean; origin?: string; firm?: boolean }
const idents = new WeakMap<object, Ident>(), NOBODY: Ident = { keys: [], names: [], authors: [], novel: false, fan: false };
function identOf(w: About): Ident {
  const had = w.titles && idents.get(w.titles); if (had && had.authors === (w.authors ?? had.authors)) return { ...had, keys: keysIn(w) };
  const names = new Set<string>(); for (const t of [...(w.titles ?? []).slice(0, 8).map((x) => x.text), ...(w.title ? [w.title] : [])]) { const n = normTitle(readTitle(t).base || t); if (n.length > 1 && !GENERIC.has(n)) names.add(n); }
  const d: Ident = { keys: keysIn(w), names: [...names], authors: w.authors ?? [], ...(w.year ? { year: w.year } : {}), novel: w.format === 'novel', fan: !!w.doujinshi, ...(w.origin ? { origin: w.origin.split('-')[0] } : {}) }; if (w.titles) idents.set(w.titles, d); return d;
}
/** A name long enough that two works hardly share it by chance. */
const telling = (n: string): boolean => (scriptOf(n) === 'latin' || scriptOf(n) === 'cyrillic' ? n.length >= 10 || (n.length >= 7 && n.includes(' ')) : n.replace(/\s/g, '').length >= 5);
/** 2: the same work; 1: likely, a name of theirs is the same and nothing tells them apart; 0: another, or nothing says so. */
function alike(a: Ident, b: Ident): 0 | 1 | 2 {
  if (a.keys.some((k) => b.keys.includes(k))) return 2; const al = (i: Ident): string | undefined => i.keys.find((k) => k.startsWith('al:')); const x = al(a), y = al(b); if (x && y && x !== y) return 0;
  const both = a.names.filter((n) => b.names.includes(n)); if (!both.length) return 0; const who = sameAuthors(a.authors, b.authors); if (who === 'other' || a.novel !== b.novel) return 0; if (who === 'same') return 2;
  if (a.fan !== b.fan || (a.year && b.year && Math.abs(a.year - b.year) > 1) || (a.origin && b.origin && a.origin !== b.origin) || (a.keys.some((k) => k.startsWith('md:')) && b.keys.some((k) => k.startsWith('md:')))) return 0;
  return both.length > 1 ? 2 : telling(both[0]) ? 1 : 0;
}
/** The works for adults known here, by each of their names and keys: the copies of them are found by it. */
let kin = new Map<string, Ident[]>(), kinOf = '', /** The list of them. */ kinAll: readonly Ident[] = [];
const known = (i: Ident): string[] => [...i.keys, ...i.names], shelve = (i: Ident, m: Map<string, Ident[]>): Map<string, Ident[]> => { for (const k of known(i)) { const l = m.get(k); if (l) l.push(i); else m.set(k, [i]); } return m; };
/** `own`: somebody said that this one is not for adults. (What names a work without its card — a download, a stamp — has
 *  nothing to tell it from another by, so only its keys are looked at.) */
function copied(w: About, own: boolean): 0 | 1 | 2 {
  if (!kin.size || kinOf !== activeId()) return 0; const me = w.titles ? identOf(w) : { ...NOBODY, keys: keysIn(w) }, seen = new Set<Ident>(); let best: 0 | 1 = 0;
  for (const k of w.titles ? [...me.keys, ...me.names] : me.keys) for (const o of kin.get(k) ?? []) { if (seen.has(o)) continue; seen.add(o); const a = alike(me, o); if (a === 2 && o.firm) return 2; if (!own && (o.firm ? a === 1 : a === 2)) best = 1; }
  return best;
}

/* ---------- who a work is for ---------- */
/** (What a card says: a catalogue's word is known by the names that catalogue gave it.) */
const spoke = (w: About): boolean => !!w.rating && !!w.titles?.some((t) => t.from === 'al' || t.from === 'md' || t.from === 'mb');
const safeSource = (w: About): boolean => !!w.sourceRefs?.some((r) => !r.mixed && !r.adult);
/** For adults only because one of its sources is, as a whole. */
const bySite = (w: About): boolean => w.adult === true && !!w.adultFrom?.length && !forAdults(ratingOf(w)) && w.adultFrom.every((id) => w.sourceRefs?.some((r) => r.adult && r.sourceId === id));
const READERS = new Set(['shounen', 'shoujo', 'kids']), forKids = (words: readonly string[]): boolean => tagIds(words).some((g) => READERS.has(g)); const EVERYBODY = (asked: number): boolean => (asked & 1) > 0 && (asked & 6) > 0;
interface Told { v: Verdict; /** The work with everybody's words but the reader's on it. */ all: Rated; own: boolean; say: Say; refs: unknown; of: readonly unknown[]; n: number; h: unknown }
const memo = new WeakMap<object, Told>();
function look(w: About): Told {
  const of = [w.key, w.adult, w.rating, w.genres, w.tags, w.mixed, w.young], h = hand(), had = w.titles && memo.get(w.titles); if (had && had.n === version && had.h === h && had.refs === w.sourceRefs && had.of.every((x, i) => x === of[i])) return had;
  const keys = keysIn(w), say = keys.length ? sayOf(keys) : SILENT, by = handIn(keys), cat = Math.max(say.al, say.md, say.mb), said = Math.max(cat, say.src); const card = isAdult(w) && !(cat > 0 && said < ADULT && bySite(w)), rt = ratingOf(w);
  // Somebody rated it as not for adults. (A source with both that calls it «Ecchi» has not.)
  const own = (cat > 0 && cat < ADULT) || rt === 'safe' || (rt === 'suggestive' && (spoke(w) || !w.sourceRefs?.length || !w.sourceRefs.every((r) => r.mixed))) || (safeSource(w) && w.mixed !== true);
  const copy = card || said >= ADULT ? 0 : Math.max(copied(w, own), say.copy === 1 && own ? 0 : say.copy); const adult = card || said >= ADULT || copy > 0, sure = card || said >= ADULT || copy === 2;
  const young = olderOf(w.young, YOUNG[say.young]), all: Rated = sure ? (isAdult(w) && young === w.young ? w : { ...w, adult: true, rating: rt && forAdults(rt) ? rt : LEVELS[Math.max(ADULT, said) - 1], ...(young ? { young } : {}) }) : isAdult(w) || (cat && !w.rating) || young !== w.young ? { ...w, adult: false, rating: w.rating ?? (cat ? LEVELS[cat - 1] : undefined), ...(young ? { young } : {}) } : w;
  const v: Verdict = by ?? (adult ? 'adult' : own || cleared(w, say) || !undecided(w) ? 'plain' : 'unsure'); const out: Told = { v, all, own, say, refs: w.sourceRefs, of, n: version, h }; if (w.titles) memo.set(w.titles, out); return out;
}
/** Whether it is still to be said: it comes from a source with both, or only a catalogue's number is known of it. */
const undecided = (w: About): boolean => w.mixed === true || (!!w.sourceRefs?.some((r) => r.mixed) && !safeSource(w)) || (!w.rating && !safeSource(w) && !!(w.ids?.al || w.ids?.md?.length || w.ids?.mb || w.ids?.mal));
/** Without a catalogue, the sources' own pages: two of them with genres and none of those for adults; or one, when it is
 *  also said to be for young readers, or when the catalogues were asked and none knows it. */
function cleared(w: About, say: Say): boolean {
  if (say.src !== 1 || !w.sourceRefs) return false; const l = new Set(w.sourceRefs.filter((r) => sayOf([`src:${r.sourceId}|${r.url}`]).src === 1).map((r) => r.sourceId)); if (l.size > 1) return true;
  return l.size === 1 && (EVERYBODY(say.asked) || say.kids > 0 || forKids([...(w.genres ?? []), ...(w.tags ?? [])]));
}
export const forWhom = (w: About): Verdict => look(w).v;
/** The work with all that was said of it, whoever is asked, but for the reader's own mark: what may never be shown is
 *  decided by it. */
export const allWords = (w: About): Rated => look(w).all;
/** Who said something of its rating, and what (a copy says only that it is for adults). */
export function saidOf(w: About): { who: Speaker; rating: Rating }[] {
  const { say } = look(w), by = markOf(w), out: { who: Speaker; rating: Rating }[] = by ? [{ who: 'you', rating: by === 'adult' ? 'erotica' : 'safe' }] : [];
  for (const [who, n] of [['al', say.al], ['md', say.md], ['mb', say.mb], ['source', say.src]] as const) if (n) out.push({ who, rating: LEVELS[n - 1] }); if (say.copy) out.push({ who: 'copy', rating: 'erotica' }); return out;
}

/* ---------- told when it changes ---------- */
const heard = new Set<(lists: boolean) => void>(); let due: ReturnType<typeof setTimeout> | undefined, toldAt = 0, quiet = 1500, listsToo = false;
/** Told when what is known has changed for some work, at most once in a while. `lists`: a work may have to go out of a list
 *  or come into it; else only what stands there looks different (veil.ts sees to that). */
export function onRated(f: (lists: boolean) => void): () => void { heard.add(f); return () => { heard.delete(f); }; }
function tell(now = false, lists = true): void {
  if (!heard.size) return; listsToo ||= lists; const run = (): void => { clearTimeout(due); due = undefined; toldAt = Date.now(); const l = listsToo; listsToo = false; for (const f of [...heard]) try { f(l); } catch (e) { console.warn('manga', e); } };
  if (now) run(); else due ??= idle(setTimeout(run, Math.max(60, Math.min(quiet, toldAt + quiet - Date.now()))));
}

/* ---------- the works that are here ---------- */
/** The reader's works, those too that may not be shown now (library.ts tells them: it asks policy.ts, which asks here). */
export const held: { works: () => readonly { work: About; at: number }[] } = { works: () => [] };
/** `own`: told by library.ts, not only by the history. `name`: it is asked for by it (nameFor). */
interface Item { w: About; at: number; keys: string[]; own?: boolean; name?: string; /** Whether it is for adults was looked at. */ weighed?: boolean }
let items: Item[] = [], /** Those of them still to be asked about; null: to be looked for. */ line: Item[] | null = null, gathered = false, tracked = new Map<string, Item>(); /** What came and no run has looked at yet, whoever gathered it. */ const owed = new Set<Item>();
/** Keys that more than one of them has. */ let shared = new Set<string>(); /** What only the history knows. */ let far: { of: string; l: Item[] } | null = null;
/** (Tests:) how many works were put together, weighed and compared with those for adults, and how often it began to ask. */ export const tally = { keyed: 0, weighed: 0, compared: 0, runs: 0 };
const item = (w: About, at = 0, own = false): Item => ({ w, at, keys: keysIn(w), own });
/** Whether the page is to have its turn: after 6 ms, after 3 while something moves (as hands.ts inBites). */
const inTurns = (): (() => Promise<void> | null) => { let t = performance.now(); return () => (performance.now() - t < (moving() ? 3 : 6) ? null : new Promise<void>((r) => { idle(setTimeout(r, 0)); }).then(() => { t = performance.now(); })); };
/** Those of a long list of which `f` is true, a few milliseconds at a time; `one`: the first is enough. */
async function those(l: readonly Item[], f: (i: Item) => boolean, one = false): Promise<Item[]> { const turn = inTurns(), out: Item[] = []; for (const i of l) { const p = turn(); if (p) await p; if (f(i)) { out.push(i); if (one) break; } } return out; }
let gathers: Promise<unknown> = Promise.resolve();
/** The works that are here, one asker after the other. Answers those that are new, or not as they were. */
const gather = (anew = false): Promise<Item[]> => { const p = gathers.then(() => collect(anew)); gathers = p.catch(() => undefined); return p; };
/** (library.ts puts a work in whole: the same object is the same work, and is taken over with what is known of it.) */
async function collect(anew: boolean): Promise<Item[]> {
  const id = activeId(), turn = inTurns(), had = new Map<object, Item>(), l: Item[] = [], news: Item[] = [], here = new Map<string, Item>(), twice = new Set<string>(); let strangers = 0; for (const i of items) if (i.own) had.set(i.w, i);
  const take = (i: Item): void => { l.push(i); for (const k of i.keys) { if (here.has(k)) twice.add(k); here.set(k, i); } };
  for (const x of held.works()) { const p = turn(); if (p) await p; let i = had.get(x.work); if (i) { had.delete(x.work); i.at = x.at; } else { news.push((i = item(x.work, x.at, true))); if (!tracked.has(i.keys[0])) strangers++; } take(i); }
  // (All that was ever read is long: it is read again only when a work has left the library, or was joined to another; and
  // when many come at once: a backup is being brought in, and beside them what was read.)
  if (anew || strangers > 5 || far?.of !== id || [...had.values()].some((i) => i.keys.some((k) => !here.has(k)))) {
    const old: Item[] = [], seen = new Set<string>(); try { const k = (await import('./keep')).keep(); for (const p of ['hist:', 'seen:']) for (const v of (await k.many<{ w?: About; at?: number; c?: { at?: number }[] }>(p)).values()) { const q = turn(); if (q) await q; if (!v?.w || keysIn(v.w).some((x) => here.has(x) || seen.has(x))) continue; const i = item(v.w, v.at ?? v.c?.[0]?.at ?? 0); old.push(i); for (const x of i.keys) seen.add(x); } } catch { /* no database: the library then */ }
    far = { of: id, l: old }; news.push(...old);
  }
  for (const i of far.l) if (!i.keys.some((k) => here.has(k))) take(i);
  gathered = true; tally.keyed += news.length; if (on) for (const i of news) owed.add(i); if (news.length || had.size) line = null; items = l.sort((a, b) => b.at - a.at); shared = twice; tracked = new Map(); for (const i of items) for (const k of i.keys) tracked.set(k, i); return news;
}
/** Those of them that are for adults, and what tells their copies; for which profile, and by which marks of the reader. */
const shelf = new Map<Item, Ident>(); let shelfOf = '', shelfBy: unknown = null;
const unchanged = (a: Ident | undefined, b: Ident | undefined): boolean => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));
function grown(i: Item): Ident | undefined { tally.weighed++; const say = sayOf(i.keys), by = handIn(i.keys); return (by ? by === 'adult' : isAdult(i.w) || Math.max(say.al, say.md, say.mb, say.src) >= ADULT) ? { ...identOf(i.w), firm: !!by || !bySite(i.w) || say.src >= ADULT } : undefined; }
async function equal(a: readonly Ident[], b: readonly Ident[]): Promise<boolean> {
  if (a.length !== b.length) return false; const turn = inTurns(), was = new Set<string>(); for (const d of a) { const p = turn(); if (p) await p; was.add(JSON.stringify(d)); } for (const d of b) { const p = turn(); if (p) await p; if (!was.has(JSON.stringify(d))) return false; } return true;
}
let learning: Promise<void> | null = null, again = false;
/** Who is a copy of a work for adults: only from words said of a work itself, never from another copy. */
async function relearn(): Promise<void> { if (!gathered) await gather(); await learn(); }
/** (Worked out for the works that are new or of which something was said since, and for whatever shares a key or a name with
 *  one that came to those for adults or left them. For the others the answer is the same as before.) */
function learn(): Promise<void> {
  if (learning) { again = true; return learning; }
  return (learning = (async () => {
    do {
      again = false; const list = items, said = stale, id = activeId(), h = hand(), whole = shelfOf !== id || kinOf !== id || shelfBy !== h, turn = inTurns(), weigh = new Set<Item>(), turned: Ident[] = []; stale = new Set(); if (whole) shelf.clear(); shelfOf = id; shelfBy = h;
      const now = new Set(list); for (const [i, d] of shelf) if (!now.has(i)) { shelf.delete(i); turned.push(d); }
      for (const i of list) {
        const p = turn(); if (p) await p; if (!whole && i.weighed && !(said.size && i.keys.some((k) => said.has(k)))) continue; i.weighed = true; const d = grown(i), had = shelf.get(i); if (d) shelf.set(i, d); else { shelf.delete(i); weigh.add(i); }
        if (!unchanged(d, had)) turned.push(...[had, d].filter((x): x is Ident => !!x));
      }
      if (whole || turned.length) { const m = new Map<string, Ident[]>(); for (const d of shelf.values()) { const p = turn(); if (p) await p; shelve(d, m); } const all = [...shelf.values()], same = kinOf === id && (await equal(kinAll, all)); kin = m; kinOf = id; kinAll = all;
        // (The same as the last time the app ran: nobody's answer has changed.)
        if (!same) { version++; void import('./keep').then((k) => k.keep(id).set('kin', all)).catch(() => undefined); } }
      const near = new Set(turned.flatMap(known)), beside = new Set<string>(); let news = false;
      for (const i of list) {
        const p = turn(); if (p) await p; if (shelf.has(i) || !(whole || weigh.has(i) || (near.size && known(identOf(i.w)).some((k) => near.has(k))) || (beside.size && i.keys.some((k) => beside.has(k))))) continue;
        tally.compared++; const say = sayOf(i.keys), c = copied(i.w, look(i.w).own); if (say.copy === c || !put(i.keys, { copy: c })) continue; news = true;
        // (Another work under the same key hears of it with this one, and the next time this one of that.)
        for (const k of i.keys) if (shared.has(k)) { beside.add(k); stale.add(k); }
      }
      if (news) tell();
    } while (again);
  })().finally(() => { learning = null; }));
}
/** What was worked out last time is there again: waited for before the first list (policy.ts ready). */
export async function ready(): Promise<void> { const id = activeId(); if (kinOf === id) return; try { const l = await (await import('./keep')).keep(id).get<Ident[]>('kin'); if (Array.isArray(l) && kinOf !== id) { const m = new Map<string, Ident[]>(); for (const i of l) shelve(i, m); kin = m; kinOf = id; kinAll = l; version++; } } catch { /* worked out again */ } }

/* ---------- what passes ---------- */
const byWords = (genres: readonly string[], title: string): number => { const r = adultGenres(genres) ? ratingOfWords(genres) ?? 'erotica' : ratingOfWords(genres); return forAdults(r) ? levelOf(r) : readTitle(title).adult ? ADULT : r === 'suggestive' ? 2 : 1; };
function word(m: EngineManga, sourceId: string, url: string, whole: boolean): boolean {
  const key = `src:${sourceId}|${url}`, i = tracked.get(key), genres = (m.genres ?? []).map((g) => g.trim()).filter(Boolean), told = ratingSaid(m, 'mixed'); if ((!genres.length && !told) || (!whole && !i)) return false; const n = Math.max(byWords(genres, m.title), levelOf(told)); if (!whole && n < ADULT) return false; // (A list that says nothing of it has not said that it is clean.)
  const y = YOUNG.indexOf(youngOf([...genres, m.title])), keys = n >= ADULT ? [key, ...(i?.keys ?? [])] : [key]; return put(keys, { src: n, kids: n < ADULT && (told || forKids(genres)) ? 1 : 0, ...(y > 0 ? { young: y } : {}) }, { key, title: m.title, sourceRefs: [{ sourceId, url, edition: 'main', linkedBy: 'title' }] }) && n >= ADULT;
}
/** An answer of a source (engine.ts tells every one): a work's own page is a word of its own, its lists only where they
 *  say that one of the reader's works is for adults. */
export function hearSource(a: EngineAnswer): void {
  let adult = false; if (a.ask === 'details') adult = word(a.answer as EngineManga, a.sourceId, String(a.args[1]), true); else if (a.ask === 'search' || a.ask === 'popular' || a.ask === 'latest') for (const m of (a.answer as EngineList | null)?.items ?? []) adult = word(m, a.sourceId, m.url, false) || adult;
  if (adult) { tell(); void relearn(); } else if (a.ask === 'details') tell(false, false);
}
/** Everything the catalogues answered of a work that was opened (workLoad.ts). (A database asked only for what they miss —
 *  `tie` — is heard when it says that it is for adults; that it says nothing of it means nothing.) */
export function hearFacts(w: About, facts: readonly WorkFacts[]): void {
  const say: Partial<Say> = {}; let y = 0; for (const f of facts) { const n = factLevel(f), who = f.from === 'al' || f.from === 'md' || f.from === 'mb' ? f.from : f.tie && n >= ADULT ? 'src' : null; if (who && n) say[who] = Math.max(say[who] ?? 0, n); if (who || f.tie) y = Math.max(y, YOUNG.indexOf(f.young)); }
  if (Object.keys(say).length && put([...keysIn(w), ...facts.flatMap((f) => (f.from in say ? [f.at] : []))], { ...say, ...(y ? { young: y } : {}) }, w)) { tell(); if (Object.values(say).some((n) => n >= ADULT)) void relearn(); }
}
const factLevel = (f: Pick<WorkFacts, 'rating' | 'adult'>): number => (f.adult ? Math.max(ADULT, levelOf(f.rating)) : f.rating ? levelOf(f.rating) : f.adult === false ? 1 : 0);

/* ---------- asking ---------- */
/** How a work is asked for: by a catalogue's number, many at once, or («?») by its name. */
type Kind = 'md' | 'al' | 'mal' | 'mb' | 'al?' | 'md?' | 'mb?'; type Site = 'al' | 'md' | 'mb';
const AT_ONCE: Record<Kind, number> = { md: 100, al: 100, mal: 100, mb: 1, 'al?': 8, 'md?': 1, 'mb?': 1 }, SITE: Record<Kind, Site> = { md: 'md', 'md?': 'md', al: 'al', mal: 'al', 'al?': 'al', mb: 'mb', 'mb?': 'mb' };
/** (One name in a question: so many of them in one run, the others the next time.) */
const ONE_BY_ONE = 120;
export interface Catalogues { /** The answers beside the works asked for. */ ask(kind: Kind, list: readonly { ids: NonNullable<About['ids']>; name: string }[], net: Net): Promise<WorkFacts[][]>; /** Milliseconds it is closed for. */ closed(site: Site): Promise<number> | number }
const CARD = 'id idMal title { romaji english native } synonyms format countryOfOrigin startDate { year } genres isAdult tags { name rank }', STAFF = ' staff(perPage: 3, sort: [RELEVANCE]) { edges { role node { name { full native alternative } } } }';
type Pages = Record<string, { media?: (AlMedia | null)[] | null } | null>;
const CATALOGUES: Catalogues = {
  async ask(kind, list, net) {
    if (SITE[kind] === 'al') {
      const { gql } = await import('../anilist'), { alFacts } = await import('./facts'); const facts = (p: Pages[string]): WorkFacts[] => (p?.media ?? []).filter((m): m is AlMedia => !!m?.id && !!m.title).map(alFacts);
      if (kind === 'al?') { const d = await gql<Pages>(`query (${list.map((_, i) => `$n${i}: String`).join(', ')}) { ${list.map((_, i) => `q${i}: Page(perPage: 6) { media(search: $n${i}, type: MANGA) { ${CARD}${STAFF} } }`).join(' ')} }`, Object.fromEntries(list.map((x, i) => [`n${i}`, x.name])), false, false, net); return list.map((_, i) => facts(d[`q${i}`])); }
      const ids = [...new Set(list.map((x) => x.ids[kind as 'al' | 'mal']!))], parts = Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, i * 50 + 50));
      const d = await gql<Pages>(`query (${parts.map((_, i) => `$a${i}: [Int]`).join(', ')}) { ${parts.map((_, i) => `a${i}: Page(perPage: 50) { media(${kind === 'al' ? 'id_in' : 'idMal_in'}: $a${i}, type: MANGA) { ${CARD} } }`).join(' ')} }`, Object.fromEntries(parts.map((p, i) => [`a${i}`, p])), false, false, net);
      const by = new Map<number, WorkFacts[]>(); for (const f of Object.values(d).flatMap(facts)) { const id = f.ids[kind as 'al' | 'mal']; if (id) by.set(id, [...(by.get(id) ?? []), f]); } return list.map((x) => by.get(x.ids[kind as 'al' | 'mal']!) ?? []);
    }
    if (SITE[kind] === 'md') { const m = await import('./mangadex'); if (kind === 'md?') return [await m.mdSearch(list[0].name, net)]; const got = new Map((await m.mdByIds(list.map((x) => x.ids.md![0]), net)).map((f) => [f.at, f])); return list.map((x) => { const f = got.get(`md:${x.ids.md![0]}`); return f ? [f] : []; }); }
    const m = await import('./mangabaka'); if (kind === 'mb?') return [await m.mbSearch(list[0].name, net)]; const f = await m.mbOf(list[0], net); return [f ? [f] : []];
  },
  async closed(site) { return site === 'al' ? (await import('../anilist')).alQueue.paused() : site === 'md' ? (await import('./mangadex')).mdClosed() : (await import('./mangabaka')).mbClosed(); },
};
let from: Catalogues = CATALOGUES, pace = 1200, on = false, running = false, wake: ReturnType<typeof setTimeout> | undefined, off: AbortController | null = null; const front = new Map<string, Item>(), tried = new Map<string, Set<Kind>>(), resting = new Map<Site, { until: number; n: number }>(), alone = new Map<Kind, number>(), asking = new Set<string>();
/** The name a work is asked for by: in Latin letters if it has one, else as it is written. */
function nameFor(w: About): string { const l = [...(w.titles ?? []).map((t) => t.text), ...(w.title ? [w.title] : [])].map((t) => readTitle(t).base || t).filter((t) => { const n = normTitle(t); return n.length > 1 && !GENERIC.has(n); }); return askable(l.find((t) => scriptOf(t) === 'latin') ?? l[0] ?? '').slice(0, 120); }
const named = (i: Item): string => (i.name ??= nameFor(i.w));
const BIT: Record<Kind, number> = { 'al?': 1, 'md?': 2, 'mb?': 4, al: 8, md: 8, mal: 8, mb: 8 };
/** The ways it can still be asked for: not those that brought nothing within the month. */
function kinds(i: Item): Kind[] {
  const d = i.w.ids ?? {}, out: Kind[] = []; if (d.md?.length) out.push('md'); if (d.al) out.push('al'); if (d.mal) out.push('mal'); if (d.mb || d.al || d.mal || d.mu || d.kt) out.push('mb');
  // (A site for adults is not believed any less because some other work has the same name.)
  if (!bySite(i.w) && named(i)) out.push('al?', 'md?', 'mb?'); const say = sayOf(i.keys); return say.asked && today() - say.day < 30 ? out.filter((k) => !(say.asked & BIT[k])) : out;
}
/** Whether it is still to be asked about. */
function toAsk(i: Item): boolean {
  if (handIn(i.keys)) return false; const say = sayOf(i.keys); if (say.al || say.md || say.mb || spoke(i.w)) return false; return (!isAdult(i.w) || bySite(i.w)) && kinds(i).length > 0;
}
/** Nobody has said for whom it is, or somebody is still to be asked. */ const isOpen = (i: Item): boolean => forWhom(i.w) === 'unsure' || toAsk(i);
const idOf = (i: Item): string => i.keys[0] ?? '';
/** What a name brought: the answers that are this work. Those of the same name that do not agree say nothing. */
function chosen(i: Item, facts: readonly WorkFacts[]): WorkFacts[] {
  const me = identOf(i.w), l = facts.map((f) => ({ f, a: alike(me, identOf({ ...f, key: f.at })) })).filter((x) => x.a && factLevel(x.f)), sure = l.filter((x) => x.a === 2); const use = (sure.length ? sure : l).map((x) => x.f);
  return sure.length || new Set(use.map((f) => factLevel(f) >= ADULT)).size === 1 ? use : [];
}
/* A work no catalogue has cleared: its own sources' pages say for whom it is too (hearSource), so they are read, one after
 * the other. Else it would stand under its veil until the reader opens it, and look like a cover that did not load. */
/** Of one source, and of all, so many pages in one run; on a phone only `UNSEEN` of works that are not on the screen: the others the next time. */
const OF_ONE = 40, UNSEEN = 25, phone = (): boolean => typeof document !== 'undefined' && isPhone(); let shop: { by: Map<string, EngineSource> } | null = null, /** Works were left unsure for want of the list of extensions. */ shopless = false, /** The one that is being read. */ leaf: Promise<void> | null = null, lookedAt = 0, pagesRead = 0; /** The list of extensions is on its way. */ let shops: Promise<void> | null = null; const read = new Map<string, number>(), leafed = new Set<string>();
const pageKey = (r: SourceRef): string => `src:${r.sourceId}|${r.url}`;
/** (The library stands on this file, and the rule on the library: it is there once there are extensions to ask.) */
let rule: typeof import('./whom') | null = null;
/** Which extensions there are: none where the engine is not on the device yet (it is not fetched for this). */
async function sourcesNow(): Promise<void> { if (Date.now() - lookedAt < 60_000) return; lookedAt = Date.now(); rule ??= await import('./whom'); try { const e = (await import('./engine')).mangaEngine(), l = e ? await e.sources() : []; shopOf(l); } catch { shop = null; } }
const shopOf = (l: readonly EngineSource[]): void => { shop = l.length ? { by: new Map(l.filter((s) => s.supported).map((s) => [s.id, s])) } : null; };
/** The list was told, whoever asked for it: what waits for it is taken up. */
async function shopTold(a: { ask: string; answer: unknown }): Promise<void> { if (a.ask !== 'sources' || shop || !Array.isArray(a.answer) || !a.answer.length) return; rule ??= await import('./whom'); if (!on || shop) return; shopOf(a.answer as EngineSource[]); if (shopless) { shopless = false; await pump(); } }
const wantsShop = (i: Item): boolean => !!i.w.sourceRefs?.length && forWhom(i.w) === 'unsure';
/** Its pages that can still be read: not one that said nothing within the month, nor of a source that rests or fails. (Of a
 *  work that is not on the screen only what may be asked when nobody waits for it: whom.ts.) */
function pagesOf(i: Item, seen = front.has(idOf(i))): SourceRef[] {
  if (!shop || pagesRead >= (!seen && phone() ? UNSEEN : ONE_BY_ONE) || !i.w.sourceRefs?.length || forWhom(i.w) !== 'unsure') return [];
  return i.w.sourceRefs.filter((r) => { const k = pageKey(r), s = shop!.by.get(r.sourceId), blank = sayOf([`page:${k}`]); return !!s && !leafed.has(k) && (read.get(r.sourceId) ?? 0) < OF_ONE && !sourceRests(s) && !sourceRests(s, undefined, 'work') && !sayOf([k]).src && !(blank.asked && today() - blank.day < 30) && (seen || !!rule?.mayTake(s)); });
}
/** (Asked in the one line for all questions, behind everybody else: how long it may take, and what it says of its source, is
 *  seen to there — conductor.ts.) */
async function readPage(i: Item, r: SourceRef, signal: AbortSignal | undefined): Promise<void> {
  const k = pageKey(r); leafed.add(k); pagesRead++; read.set(r.sourceId, (read.get(r.sourceId) ?? 0) + 1);
  try {
    const e = (await import('./engine')).mangaEngine('later', { kind: front.has(idOf(i)) ? 'left' : 'fill' }); if (!e || signal?.aborted) return; const s = shop?.by.get(r.sourceId); if (s && !front.has(idOf(i))) rule?.taken(s);
    const m = await e.details(r.sourceId, r.url, signal, r.title ? { title: r.title } : undefined); if (signal?.aborted) return; hearSource({ ask: 'details', sourceId: r.sourceId, args: [r.sourceId, r.url], answer: m }); if (!sayOf([k]).src) put([`page:${k}`], { asked: 8, day: today() });
  } catch (e) {
    if (signal?.aborted) return; const x = e as Partial<EngineError>, why = x?.name === 'EngineError' ? x.kind : undefined;
    // (An entry that is gone says nothing against its source: it is only not asked for more of them now, a few times wrong.)
    if (why !== 'limited' && why !== 'needs-page' && why !== 'locked') { if (why === 'source-error') put([`page:${k}`], { asked: 8, day: today() }); read.set(r.sourceId, (read.get(r.sourceId) ?? 0) + OF_ONE / 4); }
  } finally { if (!pagesOf(i).length) front.delete(idOf(i)); }
}
/** One question put, its answers written down. False: it could not be asked. */
async function question(kind: Kind, list: readonly Item[], signal: AbortSignal | undefined, prio: number): Promise<boolean> {
  const site = SITE[kind]; for (const i of list) asking.add(idOf(i));
  try {
    const got = await from.ask(kind, list.map((i) => ({ ids: i.w.ids ?? {}, name: named(i) })), { signal, prio }); if (signal?.aborted) return false; resting.delete(site); if (AT_ONCE[kind] === 1) alone.set(kind, (alone.get(kind) ?? 0) + 1); let news = false; const was = list.map((i) => forWhom(i.w));
    list.forEach((i, n) => {
      const facts = kind.endsWith('?') ? chosen(i, got[n] ?? []) : (got[n] ?? []).filter((f) => factLevel(f)), t = tried.get(idOf(i)) ?? new Set<Kind>(); tried.set(idOf(i), t.add(kind));
      if (facts.length) { const y = Math.max(0, ...facts.map((f) => YOUNG.indexOf(f.young))); news = put([...i.keys, ...facts.map((f) => f.at)], { [site]: Math.max(...facts.map(factLevel)), ...(y ? { young: y } : {}), asked: 0, day: 0 }, i.w) || news; }
      else if (kind.endsWith('?') || kinds(i).every((k) => k.endsWith('?') || t.has(k))) { const say = sayOf(i.keys); news = put(i.keys, { asked: (today() - say.day < 30 ? say.asked : 0) | BIT[kind], day: today() }) || news; }
    });
    for (const i of list) if (!pagesOf(i).length && (!shops || forWhom(i.w) !== 'unsure')) front.delete(idOf(i));
    // (That one more catalogue does not know a work is nothing to draw a page anew for.)
    const turned = news ? list.filter((i, n) => forWhom(i.w) !== was[n]) : []; if (turned.length) tell(false, list.some((i, n) => (was[n] === 'adult') !== (forWhom(i.w) === 'adult'))); return true;
  } catch (e) { if (signal?.aborted) return false; const had = resting.get(site), n = Math.min(5, (had?.n ?? 0) + 1); if (!had || had.until < Date.now()) resting.set(site, { until: Date.now() + 60_000 * 2 ** (n - 1), n }); console.warn('manga ratings', site, String((e as Error)?.message ?? e)); return false; }
  finally { for (const i of list) asking.delete(idOf(i)); }
}
/** The next question: the first work that is still open says how it is asked, and as many others as fit go with it.
 *  `wait`: nothing can be asked now, but it can be in so many milliseconds. */
async function next(line: Iterable<Item>, only?: (k: Kind) => boolean): Promise<{ kind: Kind; list: Item[] } | { wait: number } | null> {
  const shut: Record<Site, number> = { al: 0, md: 0, mb: 0 }; for (const s of ['al', 'md', 'mb'] as const) shut[s] = Math.max(await from.closed(s), (resting.get(s)?.until ?? 0) - Date.now(), 0); let kind: Kind | undefined, wait = Infinity; const list: Item[] = [], seen = new Set<string>(), turn = inTurns();
  for (const i of line) {
    const p = turn(); if (p) await p; if (seen.has(idOf(i)) || asking.has(idOf(i)) || !toAsk(i)) continue; seen.add(idOf(i)); const t = tried.get(idOf(i));
    for (const k of kinds(i)) { if (t?.has(k) || (only && !only(k)) || (AT_ONCE[k] === 1 && (alone.get(k) ?? 0) >= ONE_BY_ONE)) continue; if (shut[SITE[k]]) { wait = Math.min(wait, shut[SITE[k]]); continue; } kind ??= k; if (k === kind) list.push(i); break; }
    if (kind && list.length >= AT_ONCE[kind]) break;
  }
  return kind ? { kind, list } : wait < Infinity ? { wait } : null;
}
const nap = (ms: number): Promise<void> => new Promise((r) => { idle(setTimeout(r, ms)); });
/** Nobody waits for the most of this: it rests while the app is not what is seen, outside the section, while a chapter is
 *  read, and while something moves under the reader's hand. (What is known already is not held back by it: only asking.) */
const elsewhere = (): boolean => { const at = (globalThis.location as Location | undefined)?.hash; return appAway() || (at !== undefined && (!/^#\/manga(?:[/?]|$)/.test(at) || at.startsWith('#/manga/read'))); };
const sleepers = new Set<() => void>(), rouse = (): void => { for (const f of [...sleepers]) f(); };
async function myTurn(signal: AbortSignal | undefined): Promise<void> {
  while (!signal?.aborted && (elsewhere() || moving())) await new Promise<void>((ok) => { let still: (() => void) | undefined; const go = (): void => { sleepers.delete(go); still?.(); ok(); }; sleepers.add(go); if (!elsewhere()) still = whenStill(go); });
}
/** Told when a work came to the front: a page that is slow to come is not waited for then. */
let called: (() => void) | null = null;
async function pump(): Promise<void> {
  if (running || !on) return; running = true; tally.runs++; line = null; clearTimeout(wake); wake = undefined; const signal = off?.signal; let n = 0, leaves: Item[] | null = null;
  try {
    await myTurn(signal);
    // (No catalogue's question about what is on the screen waits for the list of extensions: it is long, and only their pages need it.)
    if ((await those([...front.values(), ...items], wantsShop, true)).length) { const p = (shops = sourcesNow().finally(() => { if (shops === p) shops = null; })); }
    for (;;) {
      await myTurn(signal); if (signal?.aborted || (typeof navigator !== 'undefined' && navigator.onLine === false)) break; const some = front.size > 0; while (!line) { const of = items, due = [...owed], l = await those(of, toAsk); if (of === items) { line = l; if (due.length) leaves = null; for (const i of due) owed.delete(i); } }
      const q = await next([...[...front.values()].reverse(), ...line]); if (signal?.aborted) break;
      // (Those on the screen first, here too; the others once no catalogue has anything more to be asked.)
      const list = q && 'list' in q ? q.list : null; if (shops && !(list && front.has(idOf(list[0])))) { await shops; if (signal?.aborted) break; for (const [id, i] of front) if (tried.has(id) && !pagesOf(i).length) front.delete(id); continue; }
      let open = list && front.has(idOf(list[0])) ? undefined : [...front.values()].reverse().find((i) => pagesOf(i).length); if (!open && !list && shop) { leaves ??= await those(items, (i) => pagesOf(i).length > 0); open = leaves.find((i) => pagesOf(i).length); }
      if (open && !leaf) { n++; const p: Promise<void> = (leaf = readPage(open, pagesOf(open)[0], signal).finally(() => { if (leaf === p) leaf = null; })); }
      if (leaf && (open || !list)) { await Promise.race([leaf, new Promise<void>((ok) => { called = ok; })]); called = null; if (signal?.aborted) break; if (!leaf) await nap(pace); if (signal?.aborted) break; continue; }
      if (!q) break;
      if ('wait' in q) { wake = idle(setTimeout(() => void pump(), Math.min(30 * 60_000, Math.max(1000, q.wait) + 500))); break; }
      quiet = some ? 400 : 4000; await question(q.kind, q.list, signal, some ? 1 : 2); if (++n % 10 === 0) { line = leaves = null; await learn(); } await nap(front.size ? pace / 5 : pace); if (signal?.aborted) break;
    }
  } finally { running = false; if (n) await learn(); save(); if (!signal?.aborted) { if (!shop && !shops) shopless = (await those(items, wantsShop, true)).length > 0; /* (What came as it was ending.) */ if (on && !running && !(typeof navigator !== 'undefined' && navigator.onLine === false) && (await those([...owed], isOpen, true)).length) { clearTimeout(wake); wake = idle(setTimeout(() => void pump(), pace)); } } }
}
/** A work on the screen whose cover is held back: asked about before the others, its own page too. */
export function askFirst(w: About): void {
  if (!on) return; const i = item(w); if (!i.keys.length || front.has(idOf(i)) || (!pagesOf(i, true).length && (!toAsk(i) || kinds(i).every((k) => tried.get(idOf(i))?.has(k))))) return; front.set(idOf(i), i); if (front.size > 60) front.delete(front.keys().next().value!); called?.();
  if (!running) { clearTimeout(wake); wake = idle(setTimeout(() => void pump(), pace / 20)); }
}
/** A work in a list of results, with the switch for adults off: whether somebody is still to say who it is for. It is asked
 *  about at once. «first»: nobody rated it, and a catalogue that can be reached is to answer; «later»: only ones that rest.
 *  (One catalogue's word is enough: what it has cleared waits for nobody else's.) */
export function awaited(w: About): 'first' | 'later' | null {
  if (!on || forWhom(w) !== 'unsure') return null;
  askFirst(w); const i = item(w), id = idOf(i), had = tried.get(id), now = Date.now(); if (asking.has(id)) return 'first'; if (!front.has(id)) return null;
  const l = kinds(i).filter((k) => !had?.has(k)); return !l.length ? null : l.some((k) => (resting.get(SITE[k])?.until ?? 0) < now) ? 'first' : 'later';
}
/** The works that came with a backup and have a catalogue's number, before it is said to be done. Whatever cannot be asked
 *  now is asked in the background. */
export async function askNow(works: readonly About[], o: { signal?: AbortSignal; within?: number } = {}): Promise<void> {
  const c = new AbortController(), stop = (): void => c.abort(); if (o.signal?.aborted) return; o.signal?.addEventListener('abort', stop); const t = setTimeout(stop, o.within ?? 60_000), l = works.map((w) => item(w));
  try { for (;;) { const q = await next(l, (k) => !k.endsWith('?') && AT_ONCE[k] > 1); if (!q || 'wait' in q || c.signal.aborted) break; await question(q.kind, q.list, c.signal, 1); if (c.signal.aborted) break; } } finally { clearTimeout(t); o.signal?.removeEventListener('abort', stop); }
  if (!o.signal?.aborted) { await gather(true); await learn(); save(); }
}
/** Works nobody rated are asked about from now on, wherever it stopped the last time. */
export function startRatings(o: { catalogues?: Catalogues; pace?: number } = {}): () => void {
  if (on) return stopRatings; on = true; from = o.catalogues ?? CATALOGUES; pace = o.pace ?? 1200; const c = (off = new AbortController()); let t: ReturnType<typeof setTimeout> | undefined; 
  /** (After something was written into the library: only what is new there is gone through, and nothing is asked when nothing of it is open.) */
  const go = async (first = false): Promise<void> => { await ready(); await gather(); if (c.signal.aborted) return; await learn(); if (first || (shopless && Date.now() - lookedAt >= 60_000) || (await those([...owed], isOpen, true)).length) await pump(); else owed.clear(); };
  const soon = (e: Event): void => { const s = (e as CustomEvent<{ store?: string } | undefined>).detail?.store; if (s && s !== 'kt.manga.lib') return; clearTimeout(t); t = idle(setTimeout(() => void go(), 3 * pace)); };
  try { window.addEventListener('kt-manga-lib', soon, { signal: c.signal }); window.addEventListener('kt-manga-brought', (e) => { far = null; soon(e); }, { signal: c.signal }); window.addEventListener('online', () => { resting.clear(); void pump(); }, { signal: c.signal }); window.addEventListener('hashchange', rouse, { signal: c.signal }); document.addEventListener('visibilitychange', rouse, { signal: c.signal }); } catch { /* no page */ }
  const strained = onStrain(rouse); c.signal.addEventListener('abort', () => { strained(); rouse(); });
  void import('./engine').then((m) => { if (!c.signal.aborted) { const un = m.onEngineAnswer((a) => { hearSource(a); void shopTold(a).catch(() => undefined); }); c.signal.addEventListener('abort', un); } }).catch(() => undefined); going = go(true).catch(() => undefined); return stopRatings;
}
let going: Promise<void> = Promise.resolve();
/** (Tests:) once there is nothing more to ask for now. */
export const ratingsDone = (): Promise<void> => going;
export function stopRatings(): void { on = false; off?.abort(); clearTimeout(wake); front.clear(); tried.clear(); resting.clear(); alone.clear(); leafed.clear(); read.clear(); pagesRead = lookedAt = 0; shop = shops = leaf = null; shopless = false; owed.clear(); save(); }
