// One search, put to everybody: the three catalogues and every source of every repository that may be asked. As many at a
// time as the device bears, each gets ten seconds, nobody is waited for, and what has come in is shown as it comes. Once
// the screen is full the rest wait until the reader scrolls on or says «ask the rest». A source that cannot say what is
// asked is told what it can and sorted out afterwards (askSource.ts, fits.ts); one that fails rests (sourceHealth.ts); one
// whose site wants to see the reader is put on a list and never waited for, opened or passed by itself. No request goes
// out twice: answers are kept for ten minutes.
import { alByTitles, askAniList, planAniList, TITLES_AT_ONCE, type Answer } from './askAniList';
import { Board, type Card } from './askBoard';
import { askMangaBaka, planMangaBaka } from './askMangaBaka';
import { askMangaDex, countMangaDex, planMangaDex } from './askMangaDex';
import { askName, likely, type NameSort, type Role, type Whom } from './askName';
import { heard, needsFilters, planSource, sourceVoice, unripe, vocabulary, type Spell, type SourcePlan } from './askSource';
import { kept } from './catalogue';
import { EngineError, mangaEngine, type EngineErrorKind, type EngineField, type EngineList, type EngineSource, type MangaEngine } from './engine';
import { conditionsOf, personId, type Voice } from './fits';
import { langMatch, langTag, UNKNOWN } from './lang';
import { handLinks, mangaLibrary } from './library';
import { nameByKey, nameOf, openBook, spellingsAt } from './nameBook';
import { onPolicyChange, queryNow, ratingsNow, ready, sourcesAllowed } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import { clean, toLink, type Held, type MangaQuery, type Rating } from './query';
import { didWell, resting, wake, wantsReader, went } from './sourceHealth';
import { loadLearned } from './tagLearn';
import { normTitle } from './titles';
import type { SourceRef, Work } from './types';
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
  /** (Of `asked`:) sources without a way to look for this; those that did not answer. */
  unable: number; failed: number;
  /** Sources left alone for a while after failing three times. */
  resting: number;
  /** Sources in languages the reader does not read: askTheRest(true) asks them as well. */
  otherLangs: number;
  /** Per card (Work.key): entries of the same title that nothing proves to be this work. */
  alike: Record<string, SourceRef[]>;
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
}
export interface AskHandle {
  /** The reader is near the end of the list. */
  more(): void;
  /** Everybody who was not asked yet; `everyLanguage`: also those in languages the reader does not read. */
  askTheRest(everyLanguage?: boolean): void;
  /** Ask these again (all that wait or failed): the reader has been at the site. */
  retry(ids?: readonly string[]): void;
  stop(): void;
}
const FILL = 60, LIMIT = 10_000, PAINT = 120, PER_HOST = 2, BITE = 12, /** Further pages of a catalogue, and names looked up (ten at a time), until the reader scrolls on. */ PAGES = 3, LOOKUPS = 4;

/* ---------- answers, kept for ten minutes ---------- */
const KEEP = 600_000, MOST = 15_000; const answers = new Map<string, { at: number; v: Answer }>(); let held = 0;
function recall(k: string): Answer | null { const a = answers.get(k); if (!a) return null; if (Date.now() - a.at > KEEP) { answers.delete(k); held -= a.v.voices.length + 1; return null; } answers.delete(k); answers.set(k, a); return a.v; }
function remember(k: string, v: Answer): Answer { const had = answers.get(k); if (had) held -= had.v.voices.length + 1; answers.delete(k); answers.set(k, { at: Date.now(), v }); held += v.voices.length + 1; for (const [o, a] of answers) { if (held <= MOST) break; answers.delete(o); held -= a.v.voices.length + 1; } return v; }
/** (After a source's settings were changed, or in a test.) */
export function forgetAnswers(): void { answers.clear(); held = 0; }
function hash(s: string): string { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }

/* ---------- one request ---------- */
/** An answer in time, or a fault; when it is too late or nobody wants it any more, it is called off. */
function within<T>(ms: number, stop: AbortSignal, f: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return new Promise<T>((ok, no) => {
    const c = new AbortController(); const end = (e: unknown): void => { clear(); no(e); c.abort(); }; const cut = (): void => end(new DOMException('stopped', 'AbortError')); const t = setTimeout(() => end(new EngineError('network', 'no answer in time')), ms); const clear = (): void => { clearTimeout(t); stop.removeEventListener('abort', cut); };
    if (stop.aborted) { cut(); return; } stop.addEventListener('abort', cut); f(c.signal).then((v) => { clear(); ok(v); }, (e) => { clear(); no(e); });
  });
}
const kindOf = (e: unknown): EngineErrorKind => (e as { name?: string })?.name === 'EngineError' ? (e as EngineError).kind : 'source-error';
const detailOf = (e: unknown): { url?: string; retryAfter?: number } => (e as Partial<EngineError>)?.detail ?? {};
/** A source's filter list, on the disk until the source is updated. Many fetch theirs on being opened and have half of it
 *  at first: such a one is asked for again, and not kept before it is whole. */
async function filtersOf(engine: MangaEngine, src: EngineSource, signal: AbortSignal): Promise<EngineField[]> {
  let late: EngineField[] | null = null;
  try {
    return await kept(`flt:${src.id}:${src.version}`, 30, async () => {
      let f = await engine.filters(src.id); for (const wait of [600, 2000]) { if (!unripe(f) || signal.aborted) break; await new Promise((ok) => { setTimeout(ok, wait); }); if (!signal.aborted) f = await engine.filters(src.id); }
      if (unripe(f)) { late = f; throw new Error('not whole yet'); } return f;
    });
  } catch (e) { if (late) return late; throw e; }
}

/* ---------- who is asked ---------- */
interface Job { src: EngineSource; host: string; state: 'new' | 'busy' | 'ok' | 'failed' | 'unable' | 'waiting' | 'resting'; why?: EngineErrorKind; url?: string; page: number; seen: number; more: boolean; plan?: SourcePlan | null; /** A search for one name: its works there, page after page (`at`: how many were asked for), and the tags the source has words for. */ name?: { pager: ReturnType<typeof askName>; at: number; words: ReadonlySet<string> } }
const hostOf = (s: EngineSource): string => { try { return new URL(s.home).hostname.replace(/^www\./, ''); } catch { return s.id; } };
/** Every source that may be asked, in order: the reader's own first, those that answered well lately, the first language they
 *  read, the others. `rest`: in languages they do not read. */
export function whomToAsk(list: readonly EngineSource[], q: MangaQuery): { now: EngineSource[]; rest: EngineSource[] } {
  const p = mangaPrefs(), chosen = Array.isArray(q.sources) ? q.sources : null, pinned = q.sources === 'pinned'; const mine = chosen ?? p.sources; const nth = new Map(mine.map((id, i) => [id, i])); const langs = q.readIn.length ? q.readIn : readingLangs(p);
  const lang = (s: EngineSource): number => { const l = langTag(s.lang); if (l === UNKNOWN || s.lang === 'all') return 1.5; const i = langs.findIndex((x) => langMatch(l, x)); return i < 0 ? Infinity : i + 1; };
  // (The same source from two repositories, or one site under two numbers: once.)
  const once = new Map<string, EngineSource>(), at = new Map<string, string>();
  for (const s of [...sourcesAllowed(list, 'browse', q)].sort((a, b) => Number(!nth.has(a.id)) - Number(!nth.has(b.id)) || b.version - a.version || (a.repo < b.repo ? -1 : 1))) {
    if (!s.supported || (chosen || pinned ? !nth.has(s.id) : p.off.includes(s.id) || (s.ownServer && !nth.has(s.id)))) continue;
    const k = s.home ? `${s.name.toLowerCase()}|${s.lang}|${hostOf(s)}` : s.id; if (once.has(s.id) || at.has(k)) continue; once.set(s.id, s); at.set(k, s.id);
  }
  const rank = new Map([...once.values()].map((s) => [s.id, [nth.get(s.id) ?? Infinity, didWell(s) ? 0 : 1, lang(s)] as const])); const by = (a: EngineSource, b: EngineSource): number => { const x = rank.get(a.id)!, y = rank.get(b.id)!; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1); };
  const all = [...once.values()].sort(by); const here = (s: EngineSource): boolean => nth.has(s.id) || lang(s) < Infinity; return { now: all.filter(here), rest: all.filter((s) => !here(s)) };
}
/** What may be asked now, and what of the age ratings was asked for in this very search. Null: nothing may. */
function heldNow(q: MangaQuery): { h: Held; ratings: Rating[] } | null {
  const h = queryNow(q); if (!h || !h.query.ratings.length) return null; const ratings = [...h.query.ratings]; const every = ratingsNow().every((r) => ratings.includes(r));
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
  let ended = false, run = { stop: new AbortController() }; let jobs: Job[] = [], others: EngineSource[] = [], cats: Catalogue[] = [], board: Board | null = null, engine: MangaEngine | null = null, noEngine = false, known = false;
  let running = 0, begun = 0, looking = false, lookups = LOOKUPS, pages = 2 * atOnce, goal = fill, rest = false, everyLang = false, fitting = 0, wave = 0; const hosts = new Map<string, number>(), looked = new Set<string>(); let blamed: [EngineSource, EngineErrorKind][] | null = []; let conditions: ReturnType<typeof conditionsOf> = [], may: { h: Held; ratings: Rating[] } | null = null, sole: Sole | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined, cost = 0, drawn = false, last: Card[] = [], since = 0;

  /* ---- drawing ---- */
  // (Thousands of entries take a phone a while to put together: in small bites, so that scrolling stays smooth. Answers that
  //  keep coming in meanwhile do not hold the picture up for ever.)
  const paint = (): void => {
    if (ended || timer) return; let bites = 0, took = 0; const step = (): void => { const t = Date.now(), all = !board || board.build(BITE) || ++bites > (drawn ? 80 : 4); took += Date.now() - t; if (all) { timer = undefined; cost = took; draw(); } else timer = setTimeout(step, 0); };
    timer = setTimeout(step, drawn ? Math.max(paintMs, cost * 4) : 0);
  };
  const draw = (): void => {
    if (ended) return; last = board?.cards() ?? []; drawn ||= last.length > 0; const sure = last.filter((c) => c.fits === 'yes').length; fitting = last.length; since = 0; pump(); further();
    const count = (s: Job['state']): number => jobs.filter((j) => j.state === s).length; const busy = !known || running > 0 || looking || cats.some((c) => c.busy), done = !busy && !left(); const told = Math.max(0, ...cats.map((c) => c.total ?? 0)); const any = cats.some((c) => c.answered) || jobs.some((j) => j.state === 'ok');
    const alike: Asking['alike'] = {}; for (const c of last) if (c.alike.length) alike[c.work.key] = c.alike;
    on({
      works: last.map((c) => c.work), knownTo: sure, total: any || done ? { n: done ? last.length : Math.max(last.length, told), more: !done } : null, asked: jobs.filter((j) => j.page > 0).length + count('failed') + count('unable'), of: jobs.length,
      waiting: jobs.filter((j) => j.state === 'waiting').map((j) => ({ source: j.src, why: j.why!, ...(j.url ? { url: j.url } : {}) })), done, busy, unable: count('unable'), failed: count('failed'), resting: count('resting'), otherLangs: everyLang ? 0 : others.length, alike, missing: cats.filter((c) => c.off).map((c) => c.id), noEngine,
    });
  };
  const left = (): boolean => jobs.some((j) => j.state === 'new' || (j.state === 'ok' && j.more)) || cats.some((c) => c.more && !c.off);

  /* ---- asking ---- */
  const free = (j: Job): boolean => (hosts.get(j.host) ?? 0) < PER_HOST;
  /** Those who were not asked yet, as many as there is room for. (And not many more before what they brought is counted:
   *  the screen may be full by then.) */
  const pump = (): void => {
    if (ended || !known) return; while (running < atOnce && (rest || begun < wave || (fitting < goal && since < atOnce))) { const j = jobs.find((x) => x.state === 'new' && free(x)); if (!j) break; since++; void askSource(j); }
  };
  /** Second pages and names to look up. A catalogue knows most and is asked on while the sources give their first; the
   *  sources themselves go in rounds, when everybody has answered: so it does not hang on who was first what is asked. */
  const further = (): void => {
    if (ended || !known || !board) return; const hungry = fitting < goal, quiet = !running && !looking && !cats.some((c) => c.busy), fresh = jobs.some((j) => j.state === 'new'); if (!quiet && (rest || !fresh || begun < wave)) return;
    if (hungry) for (const c of cats) if (!c.busy && c.more && !c.off && c.left > 0) void askCatalogue(c); if (!quiet) return;
    if (hungry && !fresh) { const l = jobs.filter((j) => j.state === 'ok' && j.more).sort((x, y) => x.page - y.page); for (const j of l) if (pages > 0 && running < atOnce && free(j)) { pages--; void askSource(j); } }
    const names = lookups > 0 ? board.toLearn(looked, TITLES_AT_ONCE) : []; if (names.length) void lookUp(names);
  };
  const askCatalogue = async (c: Catalogue): Promise<void> => {
    const mine = run; c.busy = true; const page = c.page + 1, k = `${c.key}|${page}`;
    try { const a = recall(k) ?? remember(k, await within(limit, mine.stop.signal, (signal) => c.ask(page, signal))); if (mine !== run || ended) return; c.page = page; c.left--; c.more = a.more; c.answered = true; if (a.total !== undefined) c.total = a.total; board!.add(a.voices); proven(); } catch { if (mine !== run || ended) return; c.off = true; }
    c.busy = false; paint();
  };
  /** Names that only sources gave, looked up: where the work is from, what it is about, who made it. */
  const lookUp = async (names: string[]): Promise<void> => {
    const mine = run; looking = true; lookups--; for (const n of names) looked.add(normTitle(n)); const k = `t|${names.map(normTitle).sort().join('|')}`;
    try { const a = recall(k) ?? remember(k, { voices: await alByTitles(names, { signal: mine.stop.signal, quick: true, prio: 2 }), more: false }); if (mine !== run || ended) return; board!.add(a.voices); } catch { if (mine !== run || ended) return; lookups = 0; }
    looking = false; paint();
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
  const askSource = async (j: Job): Promise<void> => {
    const mine = run, first = !j.page; j.state = 'busy'; running++; if (first) begun++; hosts.set(j.host, (hosts.get(j.host) ?? 0) + 1); const page = j.page + 1; const got: Voice[] = []; let more = false, answered = false, size = 0, fault: unknown = null;
    try {
      await within(sole ? limit * 2 : limit, mine.stop.signal, async (signal) => {
        if (sole) { const list = await worksOf(j, sole, page, signal); if (list) { got.push(...list.voices); size = list.voices.length; more = list.more; answered = true; } return; }
        const plan = (j.plan ??= await planFor(j, signal)); if (!plan) return; const text = may!.h.query.text.trim();
        for (const a of plan.asks) {
          if (signal.aborted) return; const k = `${j.src.id}@${j.src.version}|${a.how}|${a.text}|${hash(JSON.stringify([a.filters ?? 0, [...plan.met], [...plan.sure]]))}|${page}`; let list = recall(k);
          if (!list) {
            const r: EngineList = a.how === 'popular' ? await engine!.popular(j.src.id, page, signal) : a.how === 'latest' ? await engine!.latest(j.src.id, page, signal) : await engine!.search(j.src.id, a.text, page, a.filters, signal); if (signal.aborted) return;
            const sure = a.text && a.text === text ? heard(r.items, text, j.seen > 0 || undefined) : null, met = new Set([...plan.met].filter((x) => x !== 'text')); const as = { yes: plan, open: { ...plan, met }, doubt: { ...plan, met, sure: new Set([...plan.sure, 'text']) } };
            list = remember(k, { voices: r.items.slice(0, 100).map((m, i) => sourceVoice(m, j.src, as[sure?.[i] ?? 'yes'], j.seen + i)), more: r.more && r.items.length > 0 && !(sure && sure.every((x) => x === 'doubt')) });
          }
          got.push(...list.voices); size = Math.max(size, list.voices.length); more ||= list.more; answered = true;
        }
      });
    } catch (e) { fault = e; }
    if (mine !== run || ended) return; running--; hosts.set(j.host, hosts.get(j.host)! - 1);
    if (answered) { j.state = 'ok'; j.page = page; j.seen += size; j.more = more && !fault; board!.add(got); proven(); went(j.src, 'ok'); }
    else if (!fault) { j.state = 'unable'; j.more = false; }
    else if (!first) { j.state = 'ok'; j.more = false; } // (It has given its first page: what else it has is not worth a scene.)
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
    if (mine !== run || ended) return; may = heldNow(q); if (!may) { known = true; draw(); return; }
    const also = (p: { name: string; key?: string }): readonly string[] => inBook('person', p.name, p.key)?.spellings ?? []; conditions = conditionsOf(may.h, q, also); sole = soleName(may.h, conditions); const pins = mangaPrefs().sources; board = new Board(may.h, q, handLinks(), (id) => { const i = pins.indexOf(id); return i < 0 ? 1e6 : i; }, also); cats = cataloguesFor(may.h, may.ratings);
    if (q.sources === 'all' && (q.text.trim() || q.inLibrary === 1)) board.addMine(mangaLibrary().map((e) => e.work));
    for (const c of cats) void askCatalogue(c); // (They need no engine.)
    try {
      const e = o.engine === undefined ? mangaEngine() : typeof o.engine === 'function' ? await o.engine() : o.engine; const list = e ? await e.sources() : []; if (mine !== run || ended) return;
      engine = e; noEngine = !e; const who = whomToAsk(list, q); jobs = who.now.map(jobOf); others = who.rest; if (everyLang) { jobs.push(...others.map(jobOf)); }
    } catch { if (mine !== run || ended) return; noEngine = true; }
    wave = Math.min(atOnce, jobs.filter((j) => j.state === 'new').length); known = true; pump(); paint();
  };
  const reset = (): void => { run.stop.abort(); run = { stop: new AbortController() }; jobs = []; others = []; cats = []; board = null; known = false; running = begun = fitting = wave = since = 0; looking = false; lookups = LOOKUPS; pages = 2 * atOnce; goal = fill; rest = false; hosts.clear(); looked.clear(); blamed = []; clearTimeout(timer); timer = undefined; };
  // What may be seen has changed: nothing of before stays, and it is asked anew (mostly out of the answers kept).
  const off = onPolicyChange(() => { if (ended) return; reset(); draw(); void begin(); });
  const refill = (): void => { goal = fitting + fill; lookups = LOOKUPS; pages = 2 * atOnce; for (const c of cats) c.left = PAGES; backTo(); };
  /** (A catalogue that could not be reached gets another chance when the reader asks for more.) */
  const backTo = (): void => { for (const c of cats) if (c.off && !c.busy) { c.off = false; void askCatalogue(c); } };
  const stop = (): void => { if (ended) return; ended = true; off(); run.stop.abort(); clearTimeout(timer); jobs = []; cats = []; others = []; last = []; board = null; o.signal?.removeEventListener('abort', stop); };
  if (o.signal?.aborted) stop(); else { o.signal?.addEventListener('abort', stop); void begin(); }
  return {
    more: () => { if (ended || !known || !left()) return; if (fitting >= goal || !running) refill(); pump(); paint(); },
    askTheRest: (every = false) => { if (ended) return; rest = true; if (every && !everyLang) { everyLang = true; jobs.push(...others.map(jobOf)); } backTo(); pump(); paint(); },
    retry: (ids) => { if (ended) return; const again = jobs.filter((j) => (j.state === 'waiting' || j.state === 'failed' || j.state === 'resting') && (!ids || ids.includes(j.src.id))); wake(ids ?? again.map((j) => j.src.id)); for (const j of again) { j.state = 'new'; delete j.why; delete j.url; } wave = begun + Math.min(again.length, atOnce); pump(); paint(); },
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
