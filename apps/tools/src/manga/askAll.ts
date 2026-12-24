// One search, put to everybody: the three catalogues and the sources of every repository that may be asked. As many at a
// time as the device bears, each gets ten seconds, nobody is waited for, and what has come in is shown as it comes. Once
// the screen is full, or enough of them have what is looked for (whom.ts, the rule for everybody), the rest wait until the
// reader scrolls on or says «ask the rest». A source that cannot say what is
// asked is told what it can and sorted out afterwards (askSource.ts, fits.ts); one that fails rests (sourceHealth.ts); one
// whose site wants to see the reader is put on a list and never waited for, opened or passed by itself. No request goes
// out twice: answers are kept for ten minutes, and for days on the device (answerStore.ts), renewed behind what is shown.
// Nothing is asked, read or drawn anew while the reader's hands are at work (asks.ts, hands.ts).
import { alByIds, alByTitles, askAniList, planAniList, TITLES_AT_ONCE, type Answer } from './askAniList';
import { answerKept, FRESH, forgetKept, keepAnswer } from './answerStore';
import { Board, type Card } from './askBoard';
import { device, mayAskNow, notWaiting, quietly, takes, type Need } from './asks';
import { askMangaBaka, planMangaBaka } from './askMangaBaka';
import { askMangaDex, countMangaDex, mdVoicesOf, planMangaDex } from './askMangaDex';
import { askName, itsShelf, likely, type NameSort, type Role, type Whom } from './askName';
import { heard, isDeaf, listens, needsFilters, planSource, sourceVoice, unheeded, unripe, vocabulary, type Spell, type SourcePlan } from './askSource';
import { kept } from './catalogue';
import { EngineError, mangaEngine, type EngineErrorKind, type EngineField, type EngineList, type EngineSource, type MangaEngine } from './engine';
import { conditionsOf, evidenceOf, judge as fits, personId, type Voice } from './fits';
import { inBites, moving, whenStill } from './hands';
import { langMatch, langTag, UNKNOWN } from './lang';
import { handLinks, mangaLibrary } from './library';
import { numbers } from './pace';
import { nameByKey, nameOf, openBook, spellingsAt } from './nameBook';
import { adultOn, mayShow, onPolicyChange, queryNow, ratingsNow, ready, sourcesAllowed } from './policy';
import { awaited, onRated } from './rating';
import { onPassed } from './passes';
import { mangaPrefs, readingLangs } from './prefs';
import { clean, toLink, type Held, type MangaQuery, type Rating } from './query';
import { resting, wake, wantsReader, went } from './sourceHealth';
import { loadLearned } from './tagLearn';
import { askable, normTitle } from './titles';
import type { SourceRef, Work, WorkFacts } from './types';
import { inOrder, langAt, mayTake, Round, taken, type Got } from './whom';
import { isPhone } from '../player/prefs';

export interface Asking {
  /** In order. What fits for certain comes first: `works.slice(0, knownTo)`; the rest go under «Not known». */
  works: Work[]; knownTo: number;
  /** `more`: there are more than `n`. Null: nothing has answered yet. */
  total: { n: number; more: boolean } | null;
  /** Sources dealt with, of how many: «212 of 640». Those of `waiting` and `resting` are of them, but not asked. */
  asked: number; of: number;
  /** Their site wants to see the reader first (`url`), or asks them to sign in. Nobody waits for them. */
  waiting: { source: EngineSource; why: EngineErrorKind; url?: string }[];
  /** Nobody is left to ask, and nobody has more. */
  done: boolean;
  /** Somebody is being asked now. Neither busy nor done: the screen is full, more() or askTheRest() goes on. */
  busy: boolean;
  /** Nobody more is asked by itself (whom.ts), and there is no full screen: only askTheRest() goes on. */
  over: boolean;
  /** (Of `asked`:) sources without a way to look for this; those that did not answer. */
  unable: number; failed: number;
  /** Sources left alone for a while after failing three times. */
  resting: number;
  /** Sources in languages the reader does not read: askTheRest(true) asks them as well. */
  otherLangs: number;
  /** Per card (Work.key): entries of the same title that nothing proves to be this work. */
  alike: Record<string, SourceRef[]>;
  /** Sources that gave their first pages and stopped at a later one: what they gave stays, and they have more. retry() asks for that very page. */
  stuck: { source: EngineSource; why: EngineErrorKind; url?: string }[];
  /** Catalogues that could not be reached. */
  missing: ('al' | 'md' | 'mb')[];
  /** The engine that runs the sources is not there: only the catalogues are asked. */
  noEngine: boolean;
}
export interface AskOptions {
  signal?: AbortSignal;
  /** Who runs the sources. Unset: mangaEngine(). */
  engine?: MangaEngine | null | (() => MangaEngine | null | Promise<MangaEngine | null>);
  /** Sources at a time, cards that make a full screen (three of them), how long one source gets, how often to draw. */
  atOnce?: number; fill?: number; limitMs?: number; paintMs?: number;
  /** For who looks for one work and draws nothing (hunt.ts): every answer as it comes, `src` whose it is (none: a
   *  catalogue's). Everybody is asked for one page until stop(); no cards are made, and `works` stays empty. */
  heard?: (facts: readonly WorkFacts[], src?: EngineSource) => void;
  /** For a work the reader added: what he leaves out of his lists does not count. */
  mine?: boolean;
  /** Which sources; whether the catalogues. */
  only?: (s: EngineSource) => boolean; catalogues?: boolean;
  /** Turns shared with the searches that run beside this one. */
  turns?: Turns;
  /** After so long one that is slow gives its place to the next; it may still answer. */
  lendMs?: number;
  /** Whether a screen waits for it (asks.ts). Unset: it does. */
  need?: () => Need;
  /** Whether the page it is for is on the screen (whom.ts). Unset: while the section is. */
  there?: () => boolean;
  /** It stays open for what comes after the round: answers of another day are shown at once, and renewed behind it. */
  renews?: boolean;
}
export interface AskHandle {
  /** The reader is near the end of the list. */
  more(): void;
  /** Everybody who was not asked yet; `everyLanguage`: also those in languages the reader does not read. */
  askTheRest(everyLanguage?: boolean): void;
  /** Ask these again (all that wait, failed or are stuck): the reader has been at the site. */
  retry(ids?: readonly string[]): void;
  /** A page made anew goes on with it: `there`, whether that one is on the screen. (The page it was begun for is gone, and with
   *  it nobody would ever be asked again.) */
  back(there?: () => boolean): void;
  stop(): void;
}
const FILL = 60, LIMIT = 10_000, PAINT = 200, /** While nobody looks at it. */ UNSEEN = 3000, PER_HOST = 2, BITE = 12, /** Further pages of a catalogue, and names looked up (ten at a time), until the reader scrolls on. */ PAGES = 3, LOOKUPS = 4, /** A card nobody rated waits so long for a catalogue's word, with the switch for adults off, */ JUDGE_MS = 4000, /** and its cover so long. */ COVER_MS = 60_000, /** A later page that did not come is asked for once more when he scrolls on; after that at his word. */ STUCK = 2;

/** Turns at the sites: so many at one site at once, so many in all. */
export class Turns {
  private at = new Map<string, number>(); private n = 0; private on = new Set<() => void>(); most = 0;
  constructor(private all = Infinity, private per = PER_HOST) {}
  free = (host: string): boolean => this.n < this.all && (this.at.get(host) ?? 0) < this.per;
  take(host: string): void { this.n++; const n = (this.at.get(host) ?? 0) + 1; this.at.set(host, n); this.most = Math.max(this.most, n); }
  /** (Its place among all, not the one at its site.) */
  lend(): void { this.n--; this.tell(); }
  give(host: string, lent = false): void { if (!lent) this.n--; const n = (this.at.get(host) ?? 1) - 1; if (n > 0) this.at.set(host, n); else this.at.delete(host); this.tell(); }
  /** One question more, in its turn beside them. */
  async run<T>(host: string, signal: AbortSignal, f: () => Promise<T>): Promise<T> {
    while (!this.free(host)) await new Promise<void>((res, rej) => { const end = (go: () => void) => (): void => { off(); signal.removeEventListener('abort', stop); go(); }; const stop = end(() => rej(new DOMException('stopped', 'AbortError'))); const off = this.watch(() => { if (this.free(host)) end(res)(); }); if (signal.aborted) stop(); else signal.addEventListener('abort', stop); });
    if (signal.aborted) throw new DOMException('stopped', 'AbortError'); this.take(host); try { return await f(); } finally { this.give(host); }
  }
  watch(f: () => void): () => void { this.on.add(f); return () => { this.on.delete(f); }; }
  private tell(): void { for (const f of [...this.on]) f(); }
}

/* ---------- answers, kept for ten minutes ---------- */
const KEEP = 600_000, MOST = 15_000; const answers = new Map<string, { at: number; v: Answer }>(); let held = 0;
function recall(k: string): Answer | null { const a = answers.get(k); if (!a) return null; if (Date.now() - a.at > KEEP) { answers.delete(k); held -= a.v.voices.length + 1; return null; } answers.delete(k); answers.set(k, a); return a.v; }
function remember(k: string, v: Answer): Answer { const had = answers.get(k); if (had) held -= had.v.voices.length + 1; answers.delete(k); answers.set(k, { at: Date.now(), v }); held += v.voices.length + 1; for (const [o, a] of answers) { if (held <= MOST) break; answers.delete(o); held -= a.v.voices.length + 1; } return v; }
/** (After a source's settings were changed, or in a test.) */
export function forgetAnswers(): void { answers.clear(); held = 0; forgetKept(); }
function hash(s: string): string { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

/* ---------- one request ---------- */
/** An answer in time, or a fault; when it is too late or nobody wants it any more, it is called off. */
export function within<T>(ms: number, stop: AbortSignal, f: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return new Promise<T>((ok, no) => {
    const c = new AbortController(); const end = (e: unknown): void => { clear(); no(e); c.abort(); }; const cut = (): void => end(new DOMException('stopped', 'AbortError')); const t = setTimeout(() => end(new EngineError('network', 'no answer in time')), ms); const clear = (): void => { clearTimeout(t); stop.removeEventListener('abort', cut); };
    if (stop.aborted) { cut(); return; } stop.addEventListener('abort', cut); f(c.signal).then((v) => { clear(); ok(v); }, (e) => { clear(); no(e); });
  });
}
const kindOf = (e: unknown): EngineErrorKind => (e as { name?: string })?.name === 'EngineError' ? (e as EngineError).kind : 'source-error';
const detailOf = (e: unknown): { url?: string; retryAfter?: number } => (e as Partial<EngineError>)?.detail ?? {};
/** A source's filter list, on the disk until the source is updated. Many fetch theirs on being opened and have half of it
 *  at first: such a one is asked for again, and not kept before it is whole. */
export async function filtersOf(engine: MangaEngine, src: EngineSource, signal: AbortSignal): Promise<EngineField[]> {
  let late: EngineField[] | null = null;
  try {
    return await kept(`flt:${src.id}:${src.version}`, 30, async () => {
      let f = await engine.filters(src.id); for (const wait of [600, 2000]) { if (!unripe(f) || signal.aborted) break; await new Promise((ok) => { setTimeout(ok, wait); }); if (!signal.aborted) f = await engine.filters(src.id); }
      if (unripe(f)) { late = f; throw new Error('not whole yet'); } return f;
    });
  } catch (e) { if (late) return late; throw e; }
}

/* ---------- who is asked ---------- */
interface Job { src: EngineSource; host: string; state: 'new' | 'busy' | 'ok' | 'failed' | 'unable' | 'waiting' | 'resting'; why?: EngineErrorKind; url?: string; page: number; seen: number; more: boolean; /** Pages running of which nothing can be shown (all of it fan works, and those are left out). */ vain?: number; /** Its next page did not come, so often in a row (`why`, `url`: what stood in the way). */ stuck?: number; /** It has what is looked for, for certain. */ hit?: boolean; plan?: SourcePlan | null; /** A search for one name: its works there, page after page (`at`: how many were asked for), and the tags the source has words for. */ name?: { pager: ReturnType<typeof askName>; at: number; words: ReadonlySet<string> } }
/** The site a source stands on: one at which so many are asked at once. */
export const hostOf = (s: EngineSource): string => { try { return new URL(s.home).hostname.replace(/^www\./, ''); } catch { return s.id; } };
/** Every source that may be asked, in the order of the rule (whom.ts): the reader's own first. `rest`: in languages they do
 *  not read. */
export function whomToAsk(list: readonly EngineSource[], q: MangaQuery): { now: EngineSource[]; rest: EngineSource[] } {
  const p = mangaPrefs(), chosen = Array.isArray(q.sources) ? q.sources : null, pinned = q.sources === 'pinned'; const mine = chosen ?? p.sources; const nth = new Map(mine.map((id, i) => [id, i])); const langs = q.readIn.length ? q.readIn : readingLangs(p);
  // (The same source from two repositories, or one site under two numbers: once.)
  const once = new Map<string, EngineSource>(), at = new Map<string, string>();
  for (const s of [...sourcesAllowed(list, 'browse', q)].sort((a, b) => Number(!nth.has(a.id)) - Number(!nth.has(b.id)) || b.version - a.version || (a.repo < b.repo ? -1 : 1))) {
    if (!s.supported || (chosen || pinned ? !nth.has(s.id) : p.off.includes(s.id) || (s.ownServer && !nth.has(s.id)))) continue;
    const k = s.home ? `${s.name.toLowerCase()}|${s.lang}|${hostOf(s)}` : s.id; if (once.has(s.id) || at.has(k)) continue; once.set(s.id, s); at.set(k, s.id);
  }
  const all = inOrder([...once.values()].sort((a, b) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1)), { langs, pinned: mine }); const here = (s: EngineSource): boolean => nth.has(s.id) || langAt(s, langs) < Infinity; return { now: all.filter(here), rest: all.filter((s) => !here(s)) };
}
/** What may be asked now, and what of the age ratings was asked for in this very search. Null: nothing may. */
function heldNow(q: MangaQuery, mine = false): { h: Held; ratings: Rating[] } | null {
  let h = queryNow(q); if (h) h = { ...h, query: { ...h.query, text: askable(h.query.text) } }; if (h && mine) { const young = ['loli', 'shota'].filter((t) => h!.query.tags[t] === -1); h = { query: { ...h.query, tags: { ...q.tags, ...Object.fromEntries(young.map((t) => [t, -1 as const])) }, types: q.types, origin: q.origin }, tags: young, types: [], langs: [], groups: [], sources: [] }; }
  if (!h || !h.query.ratings.length) return null; const ratings = [...h.query.ratings]; const every = ratingsNow().every((r) => ratings.includes(r));
  return { h: every || !clean(q).ratings.length ? { ...h, query: { ...h.query, ratings: [] } } : h, ratings };
}
/* ---------- names ---------- */
const inBook = (sort: NameSort, name: string, key?: string): ReturnType<typeof nameOf> => (key ? nameByKey(key) : null) ?? nameOf(sort, name);
/** How a name may be written at this source: as it has written it before, then the likeliest in its language. */
const spellAt = (src: EngineSource): Spell => (sort, name, key) => { const b = inBook(sort, name, key); return [...new Set([...(b?.sources.includes(src.id) ? spellingsAt(b.key, src.id) : []), ...likely([name, ...(b?.spellings ?? [])], src.lang, sort)])]; };
/** The one name a search is for and nothing beside: then a source is asked for all of its works (askName.ts), also one that
 *  has no filter for names. */
interface Sole { id: string; sort: NameSort; name: string; role?: Role; key?: string }
function soleName({ query: q }: Held, conditions: ReturnType<typeof conditionsOf>): Sole | null {
  if (q.text.trim() || q.sort !== 'match' || conditions.filter((c) => c.narrows && c.id !== 'rating' && c.id !== 'readIn').length !== 1) return null; const p = q.people.find((x) => x.want === 1); if (p) return { id: personId(p), sort: 'person', name: p.name, role: p.role, ...(p.key ? { key: p.key } : {}) };
  for (const [sort, r, to] of [['magazine', q.magazines, '+mag:'], ['group', q.groups, '+group:']] as const) for (const n of Object.keys(r)) if (r[n] === 1) return { id: conditions.find((c) => c.id.startsWith(to))!.id, sort, name: n }; return null;
}
interface Catalogue { id: 'al' | 'md' | 'mb'; key: string; ask(page: number, signal: AbortSignal): Promise<Answer>; page: number; more: boolean; busy: boolean; off: boolean; left: number; total?: number; answered: boolean }
function cataloguesFor(h: Held, ratings: readonly Rating[]): Catalogue[] {
  if (h.query.sources !== 'all') return []; const out: Catalogue[] = []; const put = (id: Catalogue['id'], plan: unknown, ask: Catalogue['ask']): void => { out.push({ id, key: `${id}|${hash(JSON.stringify(plan))}`, ask, page: 0, more: true, busy: false, off: false, left: PAGES, answered: false }); };
  const al = planAniList(h, ratings), md = planMangaDex(h, ratings), mb = planMangaBaka(h, ratings);
  if (al) put('al', al, (p, signal) => askAniList(al, p, { signal, quick: true })); if (md) put('md', md, (p, signal) => askMangaDex(md, p, { signal, quick: true })); if (mb) put('mb', mb, (p, signal) => askMangaBaka(mb, p, { signal, quick: true })); return out;
}

export function askAll(q: MangaQuery, on: (a: Asking) => void, o: AskOptions = {}): AskHandle {
  const atOnce = o.atOnce ?? (isPhone() ? 8 : 16), fill = o.fill ?? FILL, limit = o.limitMs ?? LIMIT, paintMs = o.paintMs ?? PAINT;
  let ended = false, run = { stop: new AbortController(), halt: new AbortController() }; let jobs: Job[] = [], others: EngineSource[] = [], cats: Catalogue[] = [], board: Board | null = null, engine: MangaEngine | null = null, noEngine = false, known = false;
  let running = 0, begun = 0, looking = false, lookups = LOOKUPS, pages = 2 * atOnce, goal = fill, everyLang = false, fitting = 0, certain = 0, wave = 0; const looked = new Set<string>(), tapped = new Set<string>(), turns = o.turns ?? new Turns(); let away = 0; let blamed: [EngineSource, EngineErrorKind][] | null = []; let conditions: ReturnType<typeof conditionsOf> = [], may: { h: Held; ratings: Rating[] } | null = null, sole: Sole | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined, judge: ReturnType<typeof setTimeout> | undefined, cost = 0, drawn = false, waits: { w: Work; how: ReturnType<typeof awaited>; until: number }[] = [], last: Card[] = [], since = 0; const metAt = new Map<string, number>(), bare = new Set<Work>(), plates = new WeakMap<Work, Work>();

  /* ---- drawing ---- */
  // (Thousands of entries take a phone a while to put together: in small bites, so that scrolling stays smooth. Answers that
  //  keep coming in meanwhile do not hold the picture up for ever. The more a picture costs, drawing it too, the longer the
  //  next one waits.)
  let still: (() => void) | undefined; const calm = (): void => { still?.(); still = undefined; };
  const paint = (): void => {
    if (ended || timer) return; let bites = 0, took = 0; const step = (): void => {
      // (Not under the reader's hand: what came in is there as soon as it lies still. Only the first of them are not held back.)
      if (drawn && moving()) { still = whenStill(step); return; } still = undefined; const t = Date.now(), all = !board || board.build(BITE) || ++bites > (drawn ? 80 : 4); took += Date.now() - t; if (all) { timer = undefined; const d = Date.now(); draw(); cost = took + Date.now() - d; } else timer = setTimeout(step, 0); };
    timer = setTimeout(step, drawn ? Math.max(need() > 1 ? UNSEEN : paintMs, cost * 4) : 0);
  };
  /** With the switch for adults off: cards that nobody rated, from sources that have both. The catalogues are asked who they
   *  are for before they are shown, those at the top first. After JUDGE_MS they are there, but without a cover, which would
   *  be fetched to be blurred; nobody waits for that longer than COVER_MS. */
  const unjudged = (l: readonly Card[]): Set<Card> => {
    clearTimeout(judge); judge = undefined; bare.clear(); waits = []; const out = new Set<Card>(); if (adultOn()) return out; const now = Date.now();
    for (let i = l.length - 1; i >= 0; i--) { const c = l[i], how = awaited(c.work); if (!how) continue; const at = metAt.get(c.work.key) ?? now, age = now - at, hide = how === 'first' && age < JUDGE_MS; if (age >= COVER_MS) continue; metAt.set(c.work.key, at); if (hide) out.add(c); else bare.add(c.work); waits.push({ w: c.work, how, until: at + (hide ? JUDGE_MS : COVER_MS) }); }
    // (That nobody knows a work is told to nobody: so it is looked at, and drawn only when one of them has waited enough.)
    // (Hundreds of them take a phone a while: never more than a tenth of its time.)
    const over = (): void => { const t = Date.now(); if (waits.some((x) => t >= x.until || awaited(x.w) !== x.how)) draw(); else judge = setTimeout(over, Math.max(300, 10 * (Date.now() - t))); }; if (waits.length) judge = setTimeout(over, 300); return out;
  };
  /** (The same object every time: a list keeps the card it has drawn of it.) */
  const uncovered = (w: Work): Work => { let b = plates.get(w); if (!b) plates.set(w, (b = { ...w, cover: undefined })); return b; };
  const draw = (): void => {
    if (ended) return; const all = (board?.cards() ?? []).filter((c) => mayShow(c.work, 'library')), wait = unjudged(all); last = wait.size ? all.filter((c) => !wait.has(c)) : all; drawn ||= last.length > 0; const sure = last.filter((c) => c.fits === 'yes').length; fitting = all.length; certain = sure; since = 0; pump(); further(); renew();
    const count = (s: Job['state']): number => jobs.filter((j) => j.state === s).length; const busy = !known || running > 0 || looking || wait.size > 0 || cats.some((c) => c.busy), done = !busy && !left(), stuck = jobs.filter((j) => j.stuck), over = !busy && !done && fitting < goal && stops(); const told = Math.max(0, ...cats.map((c) => c.total ?? 0)); const any = cats.some((c) => c.answered) || jobs.some((j) => j.state === 'ok');
    const alike: Asking['alike'] = {}; for (const c of last) if (c.alike.length) alike[c.work.key] = c.alike;
    on({
      works: last.map((c) => (c.work.cover && bare.has(c.work) ? uncovered(c.work) : c.work)), knownTo: sure, total: any || done ? { n: done && !stuck.length ? last.length : Math.max(last.length, told), more: !done || stuck.length > 0 } : null, asked: jobs.filter((j) => j.page > 0).length + count('failed') + count('unable'), of: jobs.length,
      waiting: jobs.filter((j) => j.state === 'waiting').map((j) => ({ source: j.src, why: j.why!, ...(j.url ? { url: j.url } : {}) })), done, busy, over, unable: count('unable'), failed: count('failed'), resting: count('resting'), otherLangs: everyLang ? 0 : others.length, alike, stuck: stuck.map((j) => ({ source: j.src, why: j.why!, ...(j.url ? { url: j.url } : {}) })), missing: cats.filter((c) => c.off).map((c) => c.id), noEngine,
    });
  };
  const left = (): boolean => (!(o.heard && stops()) && jobs.some((j) => j.state === 'new')) || jobs.some((j) => (!o.heard && j.state === 'ok' && j.more && (j.stuck ?? 0) < STUCK)) || cats.some((c) => (o.heard ? !c.page : c.more) && !c.off);

  /* ---- asking ---- */
  const free = (j: Job): boolean => turns.free(j.host), need = (): Need => o.need?.() ?? 1, more = (): void => further();
  const add = (v: readonly Voice[], src?: EngineSource): void => { if (o.heard) o.heard(v.map((x) => x.facts), src); else board!.add(v); };
  /** What there is so far: of a work looked for by its words, who has it; else, how many cards there are and who gave them.
   *  (Who looks for one work and draws nothing says himself when he has it: `heard`.) */
  const sofar = (): Got => {
    if (o.heard) return 0; const n = numbers(device()).enough; if (may?.h.query.text.trim()) return jobs.filter((j) => j.hit).length >= n.title.sources && begun >= n.title.waves * atOnce ? 2 : certain ? 1 : 0;
    return !fitting ? 0 : jobs.filter((j) => j.state === 'ok').length >= n.wide.answers ? 2 : 1;
  };
  const next = (l: readonly Job[], out: number): ReturnType<Round['next']> => round.next(l.map((j) => j.src), { out, most: atOnce, asked: begun, got: sofar(), need: need(), tapped, ...(o.heard ? { cap: numbers(device()).enough.title.waves * numbers(device()).wave.size } : {}) });
  /** Some were not asked yet, and nobody of them is by itself. */
  const stops = (): boolean => { const l = jobs.filter((j) => j.state === 'new'); return l.length > 0 && next(l, 0) === 'over'; };
  const goOn = (): void => { if (ended || !known) return; for (const c of cats) if (!c.page && !c.busy && !c.off) void askCatalogue(c); pump(); paint(); };
  const round: Round = new Round({ there: o.there, go: goOn, hold: () => { if (!running && !renewing && !cats.some((c) => c.busy)) return; run.halt.abort(); run.halt = new AbortController(); } });
  /** Those who were not asked yet, as many as there is room for. (And not many more before what they brought is counted:
   *  the screen may be full by then.) */
  const pump = (): void => {
    if (ended || !known) return; while (running - away < atOnce && (round.all || begun < wave || (fitting < goal && since < atOnce))) { const l = jobs.filter((x) => x.state === 'new' && free(x)), x = next(l, running - away); if (typeof x === 'string' || !mayAskNow(x.need, pump)) break; since++; round.begins(x.s, x.need); void askSource(l.find((j) => j.src.id === x.s.id)!, x.need); }
  };
  /** Second pages and names to look up. A catalogue knows most and is asked on while the sources give their first; the
   *  sources themselves go in rounds, when everybody has answered: so it does not hang on who was first what is asked. */
  const further = (): void => {
    if (ended || !known || !board || round.stands) return; const hungry = fitting < goal, quiet = !running && !looking && !cats.some((c) => c.busy), fresh = jobs.some((j) => j.state === 'new') && !stops(); if (!quiet && (round.all || !fresh || begun < wave)) return;
    if (hungry) for (const c of cats) if (!c.busy && c.more && !c.off && c.left > 0) void askCatalogue(c); if (!quiet) return;
    if (hungry && !fresh) { const l = jobs.filter((j) => j.state === 'ok' && j.more && !j.stuck && (j.vain ?? 0) < 2).sort((x, y) => x.page - y.page); for (const j of l) if (pages > 0 && running < atOnce && free(j) && mayAskNow(need(), more)) { pages--; void askSource(j); } }
    if (lookups <= 0) return; const names = board.toLearn(looked, TITLES_AT_ONCE), ids = board.toSettle(looked, 50); if (names.length || ids.length) void lookUp(names, ids);
  };
  const askCatalogue = async (c: Catalogue): Promise<void> => {
    const mine = run, halt = mine.halt.signal; c.busy = true; const page = c.page + 1, k = `${c.key}|${page}`;
    try { const a = recall(k) ?? remember(k, await within(limit, halt, (signal) => c.ask(page, signal))); if (mine !== run || ended) return; c.page = page; c.left--; c.more = a.more; c.answered = true; if (a.total !== undefined) c.total = a.total; add(a.voices); proven(); } catch { if (mine !== run || ended) return; c.off = !halt.aborted; }
    c.busy = false; paint();
  };
  /** Names that only sources gave, looked up: where the work is from, what it is about, who made it. With them the entries
   *  that would settle whether two cards are one work. */
  const lookUp = async (names: string[], ids: string[]): Promise<void> => {
    const mine = run, net = { signal: mine.stop.signal, quick: true, prio: 2 }; looking = true; lookups--; for (const n of names) looked.add(normTitle(n)); for (const id of ids) looked.add(id);
    const of = (at: string): string[] => ids.filter((x) => x.startsWith(at)).map((x) => x.slice(at.length)).sort(), al = of('al:'), md = of('md:');
    const ask = async (k: string, l: readonly string[], f: () => Promise<Voice[]>): Promise<boolean> => { if (!l.length) return true; try { const a = recall(`${k}|${l.join('|')}`) ?? remember(`${k}|${l.join('|')}`, { voices: await f(), more: false }); if (mine === run && !ended) board!.add(a.voices); return true; } catch { return false; } };
    const went = await Promise.all([ask('t', names.map(normTitle).sort(), () => alByTitles(names, net)), ask('al', al, () => alByIds(al.map(Number), net)), ask('md', md, () => mdVoicesOf(md, net))]); if (mine !== run || ended) return;
    if (!went[0] || !went[1]) lookups = 0; looking = false; paint();
  };
  /** Answers that were kept and are no longer fresh, asked for again one by one behind everything else. Nobody is told of it:
   *  what is new comes in beside the rest. */
  const old: { j: Job; run: (signal: AbortSignal) => Promise<void> }[] = []; let renewing = false; const renew = (): void => {
    if (ended || renewing || !old.length || running || looking || round.stands) return; const i = old.findIndex((x) => free(x.j) && mayTake(x.j.src)); if (i < 0 || !mayAskNow(2, renew)) return; const halt = run.halt.signal, [x] = old.splice(i, 1), give = takes(2); renewing = true; taken(x.j.src); turns.take(x.j.host);
    void within(limit, halt, x.run).then(() => { went(x.j.src, 'ok'); }, () => undefined).finally(() => { renewing = false; turns.give(x.j.host); give(); renew(); });
  };
  // (Without a network everybody fails: nobody is blamed before somebody has answered.)
  const proven = (): void => { for (const [s, why] of blamed ?? []) went(s, why); blamed = null; };
  const blame = (s: EngineSource, why: EngineErrorKind, retryAfter?: number): void => { if (why === 'network' && blamed) blamed.push([s, why]); else went(s, why, { retryAfter }); };

  const planFor = async (j: Job, signal: AbortSignal): Promise<SourcePlan | null> => {
    const { h, ratings } = may!; let fields: EngineField[] = [];
    if (j.src.filters && needsFilters(h, conditions, ratings, j.src)) try { fields = await filtersOf(engine!, j.src, signal); } catch (e) { if (kindOf(e) !== 'source-error' || !h.query.text.trim()) throw e; }
    return planSource(fields, h, conditions, ratings, j.src, spellAt(j.src));
  };
  /** A page of somebody's works at one source. Null: it cannot be asked for them. */
  const worksOf = async (j: Job, s: Sole, page: number, signal: AbortSignal): Promise<Answer | null> => {
    const k = `${j.src.id}@${j.src.version}|name|${s.id}|${s.key ?? ''}|${page}`, had = recall(k); if (had) return had; const e = engine!, q = may!.h.query, spell = spellAt(j.src);
    const n = (j.name ??= { pager: askName({ search: e.search.bind(e), details: e.details.bind(e), filters: async (id) => { const f = id === j.src.id ? await filtersOf(e, j.src, signal) : []; j.name!.words = vocabulary(f); return f; } }, j.src, { sort: s.sort, spellings: spell(s.sort, s.name, s.key), ...(s.role ? { role: s.role } : {}) }, { without: q.people.filter((p) => p.want === -1).map((p): Whom => ({ sort: 'person', role: p.role, spellings: spell('person', p.name, p.key) })) }), at: 0, words: new Set() });
    // (Its first pages may have come out of what is kept.)
    let r = await n.pager.next(signal); for (n.at++; n.at < page && r.more && !signal.aborted; n.at++) r = await n.pager.next(signal); if (signal.aborted) throw new DOMException('stopped', 'AbortError'); if (r.how === 'cannot') return null;
    const met = new Set(r.sure || r.how === 'plain' ? [s.id] : []); return remember(k, { voices: r.items.slice(0, 100).map((m, i) => sourceVoice(m, j.src, { met, vocabulary: n.words }, j.seen + i)), more: r.more });
  };
  /** Whether an entry can be on a card at all, as far as it says itself. */
  const canShow = (v: Voice): boolean => fits(conditions, { ...evidenceOf([v]), inLibrary: false }).fits !== 'no' && mayShow(v.facts, 'browse', q);
  const askSource = async (j: Job, waits: Need = need()): Promise<void> => {
    const mine = run, halt = mine.halt.signal, first = !j.page; j.state = 'busy'; running++; if (first) begun++; turns.take(j.host); const give = takes(waits); let lent = false, live = false; const lend = o.lendMs ? setTimeout(() => { lent = true; if (mine === run && !ended) { away++; since--; } turns.lend(); give(); pump(); }, o.lendMs) : undefined; const page = j.page + 1; const got: Voice[] = []; let more = false, answered = false, size = 0, fault: unknown = null;
    try {
      await within(sole ? limit * 2 : limit, halt, async (signal) => {
        if (sole) { live = true; const list = await worksOf(j, sole, page, signal); if (list) { got.push(...list.voices); size = list.voices.length; more = list.more; answered = true; } return; }
        const plan = (j.plan ??= await planFor(j, signal)); if (!plan) return; const text = may!.h.query.text.trim(); if (!text && isDeaf(j.src)) unheeded(plan);
        for (const a of plan.asks) {
          if (signal.aborted) return; const key = (): string => `${j.src.id}@${j.src.version}|${a.how}|${a.text}|${hash(JSON.stringify([a.filters ?? 0, [...plan.met], [...plan.sure]]))}|${page}`; let list = recall(key());
          if (!list) {
            const ask = (sg: AbortSignal): Promise<EngineList> => quietly(Math.max(waits, need()) > 1 || renewing, () => (a.how === 'popular' ? engine!.popular(j.src.id, page, sg) : a.how === 'latest' ? engine!.latest(j.src.id, page, sg) : engine!.search(j.src.id, a.text, page, a.filters, sg)));
            const seen = j.seen, read = async (r: EngineList, sg: AbortSignal): Promise<Answer | null> => {
              // (Most of a page does not hold the words: what it has of them it has given, further pages are the rest of the site.)
              let sure = a.text && a.text === text ? heard(r.items, text, seen > 0 || undefined, j.src.lang) : null;
              // (Nothing on its first page has the words: names in another language, or all the site has. The second is no answer.)
              if (page === 1 && sure?.includes('open') && !sure.includes('yes') && await itsShelf(engine!, j.src, r.items.map((m) => m.url), sg)) sure = sure.map(() => 'doubt' as const); if (sg.aborted) return null;
              const met = new Set([...plan.met].filter((x) => x !== 'text')); if (page === 1 && !a.text && a.filters?.length && !listens(j.src, plan.met, r.items.map((m) => m.url))) unheeded(plan); const as = { yes: plan, open: { ...plan, met }, doubt: { ...plan, met, sure: new Set([...plan.sure, 'text']) } };
              return remember(key(), { voices: await inBites(r.items.slice(0, 100), (m, i) => sourceVoice(m, j.src, as[sure?.[i] ?? 'yes'], seen + i)), more: r.more && r.items.length > 0 && !(sure && sure.filter((x) => x !== 'doubt').length * 4 < sure.length) });
            };
            // (What it said to this very question not long ago is there at once, and it is asked again when nobody else is left to ask.)
            const where = `${j.src.id}@${j.src.version}|${a.how}|${page}|${hash(JSON.stringify([a.text, a.filters ?? 0]))}`, had = await answerKept(where); if (signal.aborted) return; const age = had ? Date.now() - had.at : 0, was = had && (age < FRESH || o.renews || o.heard) ? had.list : null;
            if (was && age >= FRESH && !o.heard) old.push({ j, run: async (sg) => { const r = await ask(sg); keepAnswer(where, r, j.src); const v = await read(r, sg); if (v && mine === run && !ended) { add(v.voices, j.src); paint(); } } });
            const r = was ?? await ask(signal); if (signal.aborted) return; if (!was) { live = true; keepAnswer(where, r, j.src); } list = await read(r, signal); if (!list || signal.aborted) return;
          }
          got.push(...list.voices); size = Math.max(size, list.voices.length); more ||= list.more; answered = true;
        }
      });
    } catch (e) { fault = e; }
    clearTimeout(lend); turns.give(j.host, lent); give(); if (mine !== run || ended) return; running--; if (lent) away--;
    // (Called off, for the section was left: as if it had not been asked.)
    if (halt.aborted && !answered) { if (first) { j.state = 'new'; begun--; } else j.state = 'ok'; paint(); return; }
    if (answered) { j.state = 'ok'; delete j.stuck; delete j.why; delete j.url; j.page = page; j.seen += size; j.more = more; /* (One of its lists did not come: the other goes on.) */ j.vain = got.some(canShow) ? 0 : (j.vain ?? 0) + 1; j.hit ||= !!may!.h.query.text.trim() && got.some((v) => canShow(v) && fits(conditions, { ...evidenceOf([v]), inLibrary: false }).fits === 'yes'); add(got, j.src); if (live) { proven(); went(j.src, 'ok'); } }
    else if (!fault) { j.state = 'unable'; j.more = false; }
    // (It has given what it could, and that stays. Of a site that wants to see him the next page is not asked for before he was there.)
    else if (!first) { const d = detailOf(fault); j.state = 'ok'; j.why = kindOf(fault); j.stuck = wantsReader(j.why) ? STUCK : (j.stuck ?? 0) + 1; if (d.url || wantsReader(j.why)) j.url = d.url ?? j.src.home; }
    else {
      const why = kindOf(fault), d = detailOf(fault); j.why = why; if (why === 'no-engine') { noEngine = true; jobs = jobs.filter((x) => x.state !== 'new' && x !== j); } else blame(j.src, why, d.retryAfter);
      j.state = wantsReader(why) ? 'waiting' : 'failed'; if (d.url || j.state === 'waiting') j.url = d.url ?? j.src.home;
    }
    paint(); pump();
  };

  /* ---- beginning ---- */
  const jobOf = (src: EngineSource): Job => { const r = resting(src), ask = !r || (Array.isArray(q.sources) && r.why !== 'limited'); return { src, host: hostOf(src), state: ask ? 'new' : wantsReader(r.why) ? 'waiting' : 'resting', ...(r && !ask ? { why: r.why, ...(wantsReader(r.why) ? { url: src.home } : {}) } : {}), page: 0, seen: 0, more: false }; };
  const begin = async (): Promise<void> => {
    const mine = run; await ready(); const named = q.people.length > 0 || [q.magazines, q.groups].some((x) => Object.keys(x).length > 0);
    // (A tag that was learned means nothing before that is read; how else a name is written is good to know, not needed.)
    const learned = loadLearned().catch(() => undefined); if (Object.keys(q.tags).some((id) => id.startsWith('~'))) await learned; if (named) await Promise.race([openBook().catch(() => undefined), new Promise((ok) => { setTimeout(ok, 800); })]);
    if (mine !== run || ended) return; may = heldNow(q, o.mine); if (!may) { known = true; draw(); return; }
    const also = (p: { name: string; key?: string }): readonly string[] => inBook('person', p.name, p.key)?.spellings ?? []; conditions = conditionsOf(may.h, q, also); sole = soleName(may.h, conditions); const pins = mangaPrefs().sources; if (!o.heard) board = new Board(may.h, q, handLinks(), (id) => { const i = pins.indexOf(id); return i < 0 ? 1e6 : i; }, also); cats = o.catalogues === false ? [] : cataloguesFor(may.h, may.ratings);
    if (board && q.sources === 'all' && (q.text.trim() || q.inLibrary === 1)) board.addMine(mangaLibrary().map((e) => e.work));
    for (const c of cats) void askCatalogue(c); // (They need no engine.)
    try {
      const e = o.engine === undefined ? mangaEngine() : typeof o.engine === 'function' ? await o.engine() : o.engine; const list = e ? await e.sources() : []; if (mine !== run || ended) return;
      engine = e; noEngine = !e; const who = whomToAsk(o.only ? list.filter(o.only) : list, q); jobs = who.now.map(jobOf); others = who.rest; if (everyLang) { jobs.push(...others.map(jobOf)); }
    } catch { if (mine !== run || ended) return; noEngine = true; }
    wave = Math.min(atOnce, jobs.filter((j) => j.state === 'new').length); known = true; pump(); paint();
  };
  const reset = (): void => { run.stop.abort(); run.halt.abort(); run = { stop: new AbortController(), halt: new AbortController() }; round.further(0); jobs = []; others = []; cats = []; board = null; known = false; running = begun = fitting = wave = since = 0; looking = false; lookups = LOOKUPS; pages = 2 * atOnce; goal = fill; round.all = false; away = 0; looked.clear(); tapped.clear(); blamed = []; clearTimeout(timer); clearTimeout(judge); calm(); timer = judge = undefined; waits = []; metAt.clear(); old.length = 0; };
  // What may be seen has changed: nothing of before stays, and it is asked anew (mostly out of the answers kept).
  const off = onPolicyChange(() => { if (ended) return; reset(); draw(); void begin(); });
  // (A card put together before somebody said who its work is for.)
  // (With the switch on as well: a catalogue may say of a card that it is one of those that are never shown.)
  const unrated = onRated(() => { if (known && ((waits.length && !adultOn()) || last.some((c) => !mayShow(c.work, 'library')))) draw(); });
  // (Those whose last pages held nothing to show give one more, not page after page.)
  const refill = (): void => { goal = fitting + fill; lookups = LOOKUPS; pages = 2 * atOnce; for (const j of jobs) if (j.vain) j.vain = 1; for (const c of cats) c.left = PAGES; backTo(); };
  /** (A catalogue that could not be reached gets another chance when the reader asks for more.) */
  const backTo = (): void => { for (const c of cats) if (c.off && !c.busy) { c.off = false; void askCatalogue(c); } };
  const retry = (ids?: readonly string[]): void => { if (ended) return; const again = jobs.filter((j) => (j.state === 'waiting' || j.state === 'failed' || j.state === 'resting') && (!ids || ids.includes(j.src.id))); const at = jobs.filter((j) => j.stuck && j.state === 'ok' && (!ids || ids.includes(j.src.id))); wake(ids ?? [...again, ...at].map((j) => j.src.id)); for (const j of at) { delete j.stuck; void askSource(j); } for (const j of again) { j.state = 'new'; tapped.add(j.src.id); delete j.why; delete j.url; } wave = begun + Math.min(again.length, atOnce); pump(); paint(); };
  // The reader has been at a site, from wherever its page was opened: its sources are asked now.
  const offPassed = onPassed((stands) => { const ids = jobs.filter((j) => (j.state === 'waiting' || j.stuck) && j.why === 'needs-page' && (stands(j.src.home) || stands(j.url ?? ''))).map((j) => j.src.id); if (ids.length) retry(ids); });
  const unwatch = o.turns?.watch(() => pump());
  const stop = (): void => { if (ended) return; ended = true; notWaiting(pump); notWaiting(more); notWaiting(renew); off(); unrated(); unwatch?.(); offPassed(); round.end(); run.stop.abort(); run.halt.abort(); clearTimeout(timer); clearTimeout(judge); calm(); jobs = []; cats = []; others = []; last = []; board = null; o.signal?.removeEventListener('abort', stop); };
  if (o.signal?.aborted) stop(); else { o.signal?.addEventListener('abort', stop); void begin(); }
  return {
    more: () => { if (ended || !known || !left()) return; if (fitting >= goal) round.further(begun); if (fitting >= goal || !running) refill(); if (!running) for (const j of jobs) if (j.stuck && j.stuck < STUCK && j.state === 'ok' && running < atOnce && turns.free(j.host)) void askSource(j); pump(); paint(); },
    askTheRest: (every = false) => { if (ended) return; round.all = true; if (every && !everyLang) { everyLang = true; jobs.push(...others.map(jobOf)); } backTo(); pump(); paint(); },
    retry,
    back: (there) => { round.back(there); goOn(); },
    stop,
  };
}

/** The search field: waits until nobody has typed for a moment, calls off the search before, and does not ask the same
 *  thing twice running. */
export function makeAsker(on: (a: Asking, q: MangaQuery) => void, o: AskOptions & { restMs?: number } = {}): { ask(q: MangaQuery, atOnce?: boolean): void; now(): AskHandle | null; stop(): void } {
  let h: AskHandle | null = null, link = '', t: ReturnType<typeof setTimeout> | undefined;
  return {
    ask(q, atOnce = false) { const l = toLink(clean(q)) || '-'; if (l === link) return; link = l; clearTimeout(t); h?.stop(); h = null; const go = (): void => { h = askAll(q, (a) => on(a, q), o); }; if (atOnce) go(); else t = setTimeout(go, o.restMs ?? 400); },
    now: () => h, stop() { clearTimeout(t); h?.stop(); h = null; link = ''; },
  };
}

/** How many there are, for the filter panel's button: as a catalogue counts them that could be told everything. Null: none
 *  can. */
export async function countAll(q: MangaQuery, signal?: AbortSignal): Promise<{ n: number; more: boolean } | null> {
  await ready(); const may = heldNow(q); if (!may) return { n: 0, more: false }; if (may.h.query.sources !== 'all') return null; const { h, ratings } = may; const net = { signal, quick: true };
  const md = planMangaDex(h, ratings), mb = planMangaBaka(h, ratings), k = `n|${hash(JSON.stringify([md, mb]))}`; const had = recall(k); if (had?.total !== undefined) return { n: had.total, more: true };
  const count = async (): Promise<number | null> => { if (md) { const n = await countMangaDex(md, net).catch(() => null); if (n !== null) return n; } return mb && !mb.untold ? (await askMangaBaka(mb, 1, net).catch(() => null))?.total ?? null : null; };
  // (Other places have works of their own: there are at least so many.)
  const n = await count(); if (n === null || signal?.aborted) return null; remember(k, { voices: [], more: true, total: n }); return { n, more: true };
}
