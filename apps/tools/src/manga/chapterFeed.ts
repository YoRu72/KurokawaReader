// The chapters of one work, asked from the extensions that may be used: first those known to have it, then the others by
// its names, eight at once on a phone and sixteen on a computer, until there is enough to read from or nobody of his
// languages is left (whom.ts, the rule for everybody). What came is shown as it comes. Which extensions have it is
// remembered, their lists too (listStore.ts), so the second opening is immediate, and a list is only looked at again when
// it is old (ages.ts: a work of the library is hardly ever asked about by being opened).
// An extension that failed three times in a row rests for a day; one whose site wants to see the reader waits for him and
// stops nobody (sourceHealth.ts, the one record the search uses too); none is ever asked twice for the same thing by itself.
// Each entry is looked at alone as well (samePlace.ts): one that nothing proves to be this work is asked for its own page
// once, goes when that names another one's makers, and else is marked, so that nobody is led into it without a word. One that
// may be the reader's own choice never goes by itself.
// A work that came out in parts has an entry for each of them: all of an extension's are asked, a few at a time, and once a
// day it is looked whether there are more.
import { factsAge, listAge, noneAge } from './ages';
import { device, mayAskNow, notWaiting, quietly, takes, type Need } from './asks';
import { noteCarriers } from './carriers';
import { buildChapters, oneshot, type ChapterTable, type ChaptersIn, type Outline, type SourceList } from './chapters';
import { EngineError, mangaEngine, type EngineChapter, type EngineErrorKind, type EngineManga, type EngineSource, type MangaEngine } from './engine';
import { onFavourites } from '../releases/favourites';
import { sourceFacts } from './facts';
import { leaveOn, takeUp } from './askOn';
import { FeedPool } from './feedLater';
import { moving, whenStill } from './hands';
import { addEntries, handLinks, libraryEntry, libraryPort } from './library';
import { infoOf } from './known';
import { langMatch, langTag, UNKNOWN } from './lang';
import { dropLists, firstLists, listsBack, slim, small, writeLists, type KeptLists, type List, type Slim } from './listStore';
import { few, firstIsWhole, partQueries } from './partFind';
import { inParts, partsKnown, workOfRef, type PartsKnown } from './partPlace';
import { numbers } from './pace';
import { onPassed } from './passes';
import { asAsked, entrySays, isNever, listsShown, mayShow, sourcesFor, type Asked } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import { isRaw, langsFor, rawLang } from './raw';
import { sourceMarks } from './releaseMarks';
import { isAnother, notItsOwn, numberOf, sameList, tieOf, type Tie } from './samePlace';
import { resting, wake, wantsReader, went } from './sourceHealth';
import { normTitle, readTitle } from './titles';
import type { EditionId, Lang, SourceRef, Work, WorkFacts } from './types';
import { entryMarks } from './verTags';
import { here, inOrder, langAt, Round, wholeLists, type Got } from './whom';
import { keysOf } from './works';
import { uploadsIn } from './workRows';
import { setsOf } from './workStore';

/** `none`: it does not have the work. `check`: the site wants to see the reader. `maybe`: it has something of that name,
 *  and nothing says whether it is this work. */
export type AskState = 'waiting' | 'asking' | 'ok' | 'none' | 'maybe' | 'check' | 'failed' | 'resting';
export interface FeedSource {
  source: Slim; state: AskState; /** Switched off for this work. */ off: boolean; first: boolean;
  /** Its address of the work, and how many chapters it has in which languages. */
  url?: string; title?: string; /** Every entry it has of it, when the parts are entries of their own. */ urls?: string[]; count: number; langs: Lang[];
  /** The page to show the reader, when the site asks for him. */ page?: string; why?: EngineErrorKind;
  maybe?: { url: string; title: string }[];
}
/** `sources`: those that were asked. `of`: so many are asked by themselves; `rest` in his languages and `others` in those he
 *  does not read wait for his tap (askTheRest). */
export interface Feed { table: ChapterTable; sources: FeedSource[]; asked: number; of: number; rest: number; others: number; done: boolean; /** When the lists shown were asked for. */ at?: number; /** Extensions that are here and may not be used for this work (for adults, and they are switched off). */ barred?: ReadonlySet<string> }

interface Entry { u: string; t?: string; e: EditionId; p?: number }

const DAY = 864e5; export const KEEP = 7 * DAY; /** Opening a work asks the places it is read from for what is new, so many of them and not again before so long; everybody else once a day. */ const OWN = 3, OWN_AGE = 600_000; const LOOK = 10_000, LIST = 20_000, BUILD = 250, /** (That one more was asked, or has answered, is told so often at most.) */ SAY = 250;
/** Where the engine that runs the extensions is reached (its two shells put it there; the tests a made-up one). */
export const engineNow = (): MangaEngine | null => mangaEngine();

/** The extension as it is kept with its lists; `known`: its file is on the device (whom.ts asks). */
const brief = (s: EngineSource & { icon?: string }): Slim => ({ ...slim(s), ...(here(s) ? { known: true } : {}) });
/** (Whether it is on the device changes nothing of what is drawn.) */
const face = (s: Slim): string => JSON.stringify({ ...s, known: undefined });
const kindOf = (e: unknown): EngineErrorKind | 'aborted' => { const x = e as Partial<EngineError> & { name?: string }; return x?.kind ?? (x?.name === 'AbortError' ? 'aborted' : 'source-error'); };
const FIRST = 3; const listKey = (l: List): string => `${l.s.id}|${l.u}`;
/** Entries of one extension that are asked, searches for its missing parts, and how many at once. */
const ENTRIES = 40, LOOKS = 6, SIDE = 3;
/** The names to look for it by, the likeliest first for this extension's language: three are tried everywhere, up to three
 *  more only where the reader's languages are and the first ones found nothing. */
export function namesFor(w: Pick<Work, 'titles' | 'origin'>, lang: string): string[] {
  const main = w.titles.filter((t) => t.kind === 'main'), all = [...main, ...w.titles.filter((t) => t.kind !== 'main')]; const tag = langTag(lang); const of = (f: (l: Lang) => boolean): string[] => all.filter((t) => f(t.lang ?? UNKNOWN)).map((t) => t.text);
  const en = of((l) => langMatch(l, 'en') > 0), roma = of((l) => /-Latn$/.test(l)), own = tag === UNKNOWN || langMatch(tag, 'en') > 0 ? [] : of((l) => langMatch(l, tag) > 0);
  const latin = all.filter((t) => /\p{Script=Latin}/u.test(t.text) && (!t.lang || t.lang === UNKNOWN || langMatch(t.lang, 'en') > 0 || /-Latn$/.test(t.lang))).map((t) => t.text); const out: string[] = [], seen = new Set<string>();
  // (Initials alone find everything and nothing.)
  for (const x of [own[0], en[0], roma[0], ...own.slice(1, 3), ...en.slice(1), ...latin, ...(tag === UNKNOWN ? [] : [all[0]?.text])]) { const k = x ? normTitle(x) : ''; if (!x || k.length < 2 || (/^[A-Z]{2,4}$/.test(x) && out.length) || seen.has(k)) continue; seen.add(k); out.push(x); if (out.length >= 2 * FIRST) break; } return out;
}
/** What is known of the work as one more answer beside the extensions' (when its catalogues' own are not at hand). */
export function factsOfWork(w: Work): WorkFacts {
  const from = w.ids.al ? 'al' : w.ids.md?.length ? 'md' : w.ids.mb ? 'mb' : w.key.replace(/^src:/, '').split('|')[0];
  return { from, at: w.key, ids: w.ids, titles: w.titles, authors: w.authors, year: w.year, format: w.format, origin: w.origin, status: w.status, genres: w.genres, synopses: w.synopses, ...(w.parts ? { parts: w.parts } : {}), cover: w.cover, banner: w.banner, adult: w.adult || undefined, full: true, ...(w.doujinshi ? { doujinshi: true } : {}), ...(w.longStrip ? { longStrip: true } : {}), relations: w.relations, score: w.score, chapters: w.chapters, volumes: w.volumes, ...(w.resetsPerVolume ? { resetsPerVolume: true } : {}), ...(w.magazines ? { magazines: w.magazines } : {}), ...(w.publishers ? { publishers: w.publishers } : {}), ...(w.began ? { began: w.began } : {}), ...(w.ended ? { ended: w.ended } : {}), ...(w.books ? { books: w.books } : {}) };
}

/** The names and the makers' spellings that other databases proved to be this work's (`tie`), put to its catalogue's own entry:
 *  an extension's entry is weighed against them as well. */
function alsoCalled(facts: readonly WorkFacts[]): readonly WorkFacts[] {
  const side = facts.filter((f) => f.tie), own = [...facts].reverse().find((f) => !f.tie && /^(?:al|md|mb)$/.test(f.from)); if (!side.length || !own) return facts; const have = new Set(own.titles.map((t) => normTitle(t.text)));
  const titles = side.flatMap((f) => f.titles).filter((t) => { const k = normTitle(t.text); if (have.has(k)) return false; have.add(k); return true; }); return [...facts, { ...own, titles: [...own.titles, ...titles], authorsAlt: [...new Set([...(own.authorsAlt ?? []), ...side.flatMap((f) => [...f.authors, ...(f.authorsAlt ?? [])])])] }];
}

/** The same without what one extension said of it: its own words prove nothing of it. */
function lessOf(w: WorkFacts, id: string): WorkFacts { const titles = w.titles.filter((t) => t.from !== id); return { ...w, titles: titles.length ? titles : w.titles, synopses: w.synopses.filter((s) => s.from !== id) }; }

export interface FeedOpts { engine: MangaEngine; work: Work; facts?: readonly WorkFacts[]; /** A computer: more at once. */ wide?: boolean; on: (f: Feed) => void; /** A list came that brought facts of its own (another name, a synopsis). */ onFacts?: (f: WorkFacts[]) => void; /** Does a screen wait for it (asks.ts)? */ need?: () => Need; /** Is what it is for on the screen (whom.ts)? */ there?: () => boolean; /** Whether opening it looks through the extensions (it does, unless he switched that off): without, `seek` begins it. */ search?: () => boolean }
/** (`so`: when the extensions were last looked through to the end, and who they were.) */
type Kept = KeptLists & { so?: { at: number; by: string } };
/** The lists of a work: those a page has just left, with all that was asked for them and goes on being asked; those of the
 *  page the reader was opened over, which stands there still (nobody is asked twice for the two of them); or new ones. */
export function feedFor(o: FeedOpts): ChapterFeed {
  const f = takeUp<ChapterFeed>('work', keysOf(o.work)); if (f) { f.goOn(o); return f; }
  const k = keysOf(o.work), on = [...standing].find((x) => x.is(k)); if (on) { on.join(o); return on; } return new ChapterFeed(o);
}
const standing = new Set<ChapterFeed>();
export class ChapterFeed {
  private pool: FeedPool; private work: Work; private all = new Map<string, Slim>(); private state = new Map<string, AskState>(); private extra = new Map<string, Partial<FeedSource>>();
  /** By extension and address. */ private lists = new Map<string, List>(); private looked: Record<string, number> = {}; private none: Record<string, number> = {}; private outline: Outline | undefined; private table: ChapterTable = { rows: [], volumes: [], resets: false };
  private stopper = new AbortController(); private building: AbortController | null = null; private timer = 0; private done = false; private asked = new Set<string>(); /** The extensions are known: only from then on can everybody have been asked. */ private ready = false; /** Something was heard that is not written down yet. */ private news = false; private outlineAt = 0; private keeping = 0; private queue: Slim[] = []; private second: Slim[] = []; /** Asked with their first names, in vain; a second turn is due. They count as asked: each was fetched for it. */ private half = new Set<string>(); private tried = new Map<string, number>(); private busy = 0; private at?: number;
  private get mine(): boolean { return !!libraryPort.get(this.work.key); }
  /** In languages he does not read, and nobody knows that they have it. */ private foreign: Slim[] = []; private tapped = new Set<string>(); private round: Round; /** What runs is called off with it, and goes back to the front of the line. */ private halt = new AbortController();
  constructor(private o: FeedOpts) { standing.add(this); this.whole = o.work; this.work = this.without(o.work); this.round = new Round({ there: this.there, go: () => this.pump(), hold: () => { if (!this.busy) return; this.halt.abort(); this.halt = new AbortController(); if (this.news) void this.save(); } }); this.pool = new FeedPool(handLinks(), () => keysOf(this.work)).add(...(o.facts?.length ? alsoCalled(o.facts) : [factsOfWork(o.work)]));
    // (Every extension of a site goes on after one pass, from wherever its page was opened.)
    this.offPassed = onPassed((stands) => { for (const s of [...this.all.values()]) { const x = this.extra.get(s.id); if (x?.why === 'needs-page' && (stands(s.home) || stands(x.page ?? ''))) this.again(s.id); } });
  }
  private offPassed: () => void; /** (A group starred now: who has it here is known at once.) */ private offStars = onFavourites(() => noteCarriers(this.table.rows));
  /** Those above the page it was begun for, the last one in front. */ private above: FeedOpts[] = [];
  private there = (): boolean => [this.o, ...this.above].some((o) => o.there?.() ?? true);
  private get need(): Need { return (this.above.at(-1) ?? this.o).need?.() ?? 1; }
  is(keys: readonly string[]): boolean { return keysOf(this.work).some((k) => keys.includes(k)); }
  join(o: FeedOpts): void { this.above.push(o); this.heard = { at: -Infinity }; if (o.facts?.length) this.learn(o.facts, this.whole); this.round.look(); }

  now(): Feed {
    const sets = setsOf(this.work), off = new Set([...(sets.off ?? []), ...mangaPrefs().off]);
    // (18+ switched off while the page is open: what it hides goes at once.)
    const may = this.allowed(), asked = [...this.asked, ...this.half].filter((x) => may.has(x)).length, rest = this.queue.filter((s) => !this.half.has(s.id)).length + this.held.length; const sources = [...this.all.values()].filter((s) => may.has(s.id) && (this.state.get(s.id) !== 'waiting' || this.tapped.has(s.id) || this.fresh.has(s.id))).map((source): FeedSource => { const ls = this.of(source.id), l = ls[0]; return { source, state: this.state.get(source.id) ?? 'waiting', off: off.has(source.id), first: !!sets.first?.includes(source.id), count: ls.reduce((n, x) => n + x.c.length, 0), langs: this.langsOf(ls), ...(l ? { url: l.u, title: l.t } : {}), ...(ls.length > 1 ? { urls: ls.map((x) => x.u) } : {}), ...this.extra.get(source.id) }; })
      .map((f) => { if (!f.maybe) return f; const maybe = f.maybe.filter((m) => { const as = this.rated.get(`src:${f.source.id}|${m.url}`); return !!as && mayShow(as, 'library'); }); return maybe.length ? { ...f, maybe } : { ...f, maybe: undefined, state: f.state === 'maybe' ? 'none' as const : f.state }; });
    return { table: this.table, sources, asked, of: this.done ? asked : Math.min(may.size, Math.max(asked + this.busy, this.round.limit(this.got))), rest, others: this.foreign.length, done: this.done, ...(this.at ? { at: this.at } : {}), barred: new Set([...this.barred, ...[...this.all.keys()].filter((x) => !may.has(x))]) };
  }
  private barred: string[] = []; private rated = new Map<string, Asked>();
  private allowed(): Set<string> { return new Set(sourcesFor(this.work, [...this.all.values()] as EngineSource[]).map((s) => s.id)); }
  /** An extension's lists: one, or one for each part or edition it has as an entry of its own. */
  private of(id: string): List[] { const out: List[] = []; for (const l of this.lists.values()) if (l.s.id === id) out.push(l); return out; }
  private has(id: string): boolean { for (const l of this.lists.values()) if (l.s.id === id) return true; return false; }
  private known: { w: Work; is: PartsKnown | undefined } | null = null;
  private get parts(): PartsKnown | undefined { return (this.known?.w === this.work ? this.known : (this.known = { w: this.work, is: partsKnown(this.work) })).is; }
  /** Which part of the work an entry is: as the page's work says, or what was found out here. */
  private partAt(id: string, u: string): number | undefined { const f = (r: { sourceId: string; url: string }): boolean => r.sourceId === id && r.url === u; return this.work.sourceRefs.find(f)?.part ?? this.pool.get(this.work.key)?.sourceRefs.find(f)?.part; }
  /* ---------- is it this work? ---------- */
  private hand = handLinks(); private not = new Set<string>(); private paged = new Set<string>(); private ties = new Map<string, { tie: Tie; of: WorkFacts | undefined; w: Work; n: number }>();
  /** Entries he said are another work, or that turned out to be. */
  private split(): Set<string> { const its = new Set(keysOf({ ...this.whole, sourceRefs: [] })), out = new Set(this.not); for (const p of this.hand.apart) for (const [a, b] of [p, [p[1], p[0]]]) if (its.has(a) && b.startsWith('src:')) out.add(b.slice(4)); return out; }
  /** What the catalogues say of the work; without them, what is known of it from elsewhere than this extension. */
  private others(id: string): WorkFacts[] {
    const own = this.pool.factsOf(this.work.key).filter((f) => /^(?:al|md|mb)$/.test(f.from) || f.tie), w = factsOfWork(this.work); if (own.length) return this.parts ? [...own, { ...own[0], titles: this.parts.parts.flatMap((p) => p.names.map((text) => ({ text, kind: 'alt' as const, from: own[0].from }))) }] : own; return [lessOf(w, id)];
  }
  /** How surely an entry is this work, by what itself says. */
  private tie(id: string, u: string, title?: string): Tie {
    const at = `src:${id}|${u}`, ref = this.work.sourceRefs.find((r) => r.sourceId === id && r.url === u); if (at === this.work.key || ref?.linkedBy === 'user' || ref?.linkedBy === 'id') return 'sure';
    const f = this.pool.said(at)[0], had = this.ties.get(at); if (had && had.of === f && had.w === this.work && had.n === this.pool.weighed) return had.tie;
    const name = title ?? ref?.title, tie = this.joinedByHand(at) ? 'sure' : tieOf(f ?? { from: id, at, ids: {}, titles: name ? [{ text: name, kind: 'main', from: id }] : [], authors: [], synopses: [] }, this.others(id)); this.ties.set(at, { tie, of: f, w: this.work, n: this.pool.weighed }); return tie;
  }
  /** His joins and splits as they are now. */
  private relink(): void { this.pool.link((this.hand = handLinks())); this.ties.clear(); this.work = this.without(this.whole); }
  private joinedByHand(at: string): boolean { const its = new Set(keysOf({ ...this.work, sourceRefs: [] })); return this.hand.same.some(([a, b]) => (a === at && its.has(b)) || (b === at && its.has(a))); }
  /** The entries that stay: those that nothing proves yet are asked for their own page, once. One that names others goes, and
   *  is taken from the library too; what was read, and the downloads, belong to the work and stay. */
  private async weighed(s: Slim, list: readonly Entry[]): Promise<Entry[]> {
    const out: Entry[] = [], signal = this.halt.signal;
    for (const x of list) {
      const at = `src:${s.id}|${x.u}`, l = this.lists.get(`${s.id}|${x.u}`); let tie: Tie = l?.w === 1 ? 'sure' : this.tie(s.id, x.u, x.t);
      if (tie !== 'sure' && !l?.w && !this.paged.has(at)) {
        const page = await this.within(LOOK, (sg) => this.o.engine.details(s.id, x.u, sg, workOfRef({ title: x.t }))).catch((e: unknown) => { if (['needs-page', 'own-solver', 'limited', 'aborted'].includes(kindOf(e))) throw e; /* (One that has no page to show is not asked for it again.) */ if (kindOf(e) !== 'network') this.paged.add(at); return null; }); if (signal.aborted) return [];
        if (page) { this.paged.add(at); this.pool.add(sourceFacts({ ...page, sourceId: s.id, url: x.u, title: page.title || x.t || '' }, s, { full: true })); await this.pool.seen(); if (signal.aborted) return []; tie = this.tie(s.id, x.u, x.t); }
      }
      if (tie === 'other' && !this.joinedAlone(at) && !(l && this.agrees(l))) { if (!this.mayBeHis(s.id, x.u) || (this.another(at) && this.otherSure(s.id, x.u))) { this.leaveOut(s.id, x.u); continue; } if (this.another(at)) this.strays.set(at, [s.id, x.u]); }
      if (l && (tie === 'sure' || this.paged.has(at))) l.w = tie === 'sure' ? 1 : 2; out.push(x);
    }
    return out;
  }
  /** The first place the library has of the work: he added it from there or moved it there (what is found by itself is put
   *  behind it), and until such a move was marked as his nothing told the two apart. (A work opened from a catalogue and added has
   *  the longest list first, his choice or not: what is another work by its maker and by its story goes once another place is proven.) */
  private mayBeHis(id: string, u: string): boolean { const r = libraryEntry(this.work.key)?.work.sourceRefs[0]; return r?.sourceId === id && r.url === u; }
  private another(at: string): boolean { const f = this.pool.said(at)[0]; return !!f && isAnother(f, this.others(f.from)); }
  private otherSure(id: string, u: string): boolean { return this.work.sourceRefs.some((r) => (r.sourceId !== id || r.url !== u) && (r.sure === true || r.linkedBy !== 'title')) || [...this.lists.values()].some((l) => (l.s.id !== id || l.u !== u) && this.isSure(l)); }
  /** Another work's, and no place was proven yet when it was looked at. */ private strays = new Map<string, [string, string]>();
  /** … now one is: it goes, and its extension is looked through for the work itself. */
  private letGo(): boolean { const go = [...this.strays].filter(([, [id, u]]) => this.lists.has(`${id}|${u}`) && this.otherSure(id, u)); for (const [at, [id, u]] of go) { this.strays.delete(at); this.leaveOut(id, u); this.later(); } for (const id of new Set(go.map(([, [x]]) => x))) if (!this.has(id)) this.again(id); return go.some(([, [id]]) => !this.has(id)); }
  /** Whether it would be joined for what is said of it (and not because it stands in the library already). */
  private joinedAlone(at: string): boolean { const out = this.pool.out(), its = out.of.get(at); return !!its && keysOf({ ...this.work, sourceRefs: [] }).some((k) => out.of.get(k) === its); }
  private leaveOut(id: string, u: string): void { const k = `${id}|${u}`; this.odd.push({ id, l: this.lists.get(k) }); this.not.add(k); this.lists.delete(k); this.proved.set(id, (this.proved.get(id) ?? []).filter((x) => x.u !== u)); this.work = this.without(this.work); void addEntries(this.work.key, [], [k]).catch(() => undefined); }
  /** Places let go in this visit; most of them before their list was asked for. */ private odd: { id: string; l?: List }[] = [];
  /** What the library learned of the work from a place that has another one is forgotten (known.ts), so that the work's own next
   *  chapter is news when it comes. */
  private async unlearn(): Promise<void> {
    const e = libraryEntry(this.work.key), all = [...this.lists.values()], sure = all.filter((l) => this.proven(l)), odd = [...this.odd, ...all.filter((l) => !sure.includes(l)).map((l) => ({ id: l.s.id, l }))]; if (!e || !sure.length || !odd.length) return;
    const K = await import('./known'), from = (await K.infoOf(e.workKey)).from ?? {}, of = (ls: readonly (List | undefined)[]): number[] => ls.flatMap((l) => l?.c.map(numberOf) ?? []).filter((n) => n !== undefined), its = new Set(of(odd.map((x) => x.l))), upTo = Math.max(-1, ...odd.map((x) => (x.l ? -1 : from[x.id]?.top ?? -1)));
    // (A place that could not be asked now may have them too: as far as it went when it last could.)
    const others = this.work.sourceRefs.flatMap((r) => (odd.some((x) => x.id === r.sourceId) ? [] : [from[r.sourceId]?.top ?? -1])); await K.unlearn(e, e.lang, (n) => its.has(n) || n <= upTo, [...of(sure), ...others].reduce((a, b) => Math.max(a, b), 0));
  }
  /** The work as it was given; without what is another work's it is `work`. */ private whole: Work;
  private without(w: Work): Work { const split = this.split(), is = (r: SourceRef): boolean => split.has(`${r.sourceId}|${r.url}`); return split.size && w.sourceRefs.some(is) ? { ...w, sourceRefs: w.sourceRefs.filter((r) => !is(r)) } : w; }
  private isSure(l: List): boolean { return l.w === 1 || this.tie(l.s.id, l.u, l.t) === 'sure'; }
  private agrees(l: List): boolean { for (const x of this.lists.values()) if (x !== l && x.s.id !== l.s.id && this.isSure(x) && sameList(l.c, x.c)) return true; return false; }
  private proven(l: List): boolean { return this.isSure(l) || (this.tie(l.s.id, l.u, l.t) !== 'other' && this.agrees(l)); }
  /** What the others are measured by: the lists that are proven. As long as none is, one stands for the work: that of the
   *  extension he reads it in, else the first it was found at. */
  private measure(all: readonly List[]): List[] {
    const sure = all.filter((l) => this.isSure(l)); if (sure.length || !all.length) return sure; const sets = setsOf(this.work), from = sets.hand ?? sets.home?.source, refs = this.work.sourceRefs;
    return [all.find((l) => l.s.id === from) ?? refs.flatMap((r) => all.find((l) => l.s.id === r.sourceId && l.u === r.url) ?? [])[0] ?? all[0]];
  }
  /** What of a list may be another work's: all of it, or the chapters that cannot be this one's. */
  private doubt(l: List, sure: readonly List[]): SourceList['doubt'] {
    if (!sure.includes(l) && (this.tie(l.s.id, l.u, l.t) === 'other' || !sure.some((x) => x.s.id !== l.s.id && sameList(l.c, x.c)))) return { of: l.u }; if (l.p || this.joinedByHand(`src:${l.s.id}|${l.u}`)) return undefined;
    const only = notItsOwn(l.c, sure.flatMap((x) => (x === l || x.p || x.s.id === l.s.id ? [] : [x.c])), { began: this.work.began, ...(this.work.status === 'finished' && !this.work.parts ? { total: this.work.chapters } : {}) }); return only.length ? { of: l.u, only } : undefined;
  }

  /** Where it was found, to be kept with the work (library.ts addEntries): the best few, and whoever has a part the others lack. */
  found(): SourceRef[] {
    const off = new Set([...(setsOf(this.work).off ?? []), ...mangaPrefs().off]), pool = this.pool.get(this.work.key)?.sourceRefs ?? [], by = new Map<string, List[]>(), may = this.allowed(); const all = [...this.lists.values()].filter((l) => may.has(l.s.id) && !off.has(l.s.id)), sure = all.some((l) => this.isSure(l)); /* (One that nothing proves is not kept with the work while another is proven: the check for new chapters asks those.) */ for (const l of all) if (!sure || this.proven(l)) by.set(l.s.id, [...(by.get(l.s.id) ?? []), l]);
    const size = (ls: List[]): number => ls.reduce((n, l) => n + l.c.length, 0), parts = new Set<number>(), out: SourceRef[] = []; let n = 0;
    for (const ls of [...by.values()].sort((a, b) => Number(this.reads(b[0].s)) - Number(this.reads(a[0].s)) || size(b) - size(a))) {
      const mine = ls.map((l) => this.partAt(l.s.id, l.u) ?? l.p); if (n >= 4 && !mine.some((p) => p && !parts.has(p))) continue; n++;
      ls.slice(0, ENTRIES).forEach((l, i) => { const p = mine[i], had = pool.find((r) => r.sourceId === l.s.id && r.url === l.u); if (p) parts.add(p); out.push({ ...(had ?? { sourceId: l.s.id, url: l.u, ...(l.t ? { title: l.t } : {}), edition: l.e, linkedBy: 'title' as const, ...(l.s.warning === 'adult' ? { adult: true } : l.s.warning === 'mixed' && !this.work.rating ? { mixed: true } : {}) }), ...(p ? { part: p } : {}), ...this.said(l) }); });
    }
    return out.slice(0, 60);
  }
  private said(l: List): Pick<SourceRef, 'sure'> { return this.proven(l) ? { sure: true } : l.w === 2 ? { sure: false } : {}; }
  /** Those it has that nothing proves: they stay with it, marked, and the check for new chapters does not go by them. */
  unproven(): SourceRef[] { return this.work.sourceRefs.flatMap((r) => { const l = this.lists.get(`${r.sourceId}|${r.url}`); return l && !this.proven(l) ? [{ ...r, ...this.said(l) }] : []; }); }
  /** (Asked of it: the entries it is known to have. Where none is a part, the first of them speaks for all.) */
  private entries(id: string): Entry[] {
    const out = new Map<string, Entry>(); for (const l of this.of(id)) out.set(l.u, { u: l.u, t: l.t, e: l.e, p: this.partAt(id, l.u) ?? l.p }); const split = this.split(), refs = this.work.sourceRefs.filter((r) => r.sourceId === id && !split.has(`${id}|${r.url}`));
    if (refs.some((r) => r.part) || this.apart) for (const r of refs) if (!out.has(r.url)) out.set(r.url, { u: r.url, t: r.title, e: r.edition, p: r.part });
    for (const x of this.proved.get(id) ?? []) if (!out.has(x.u) && (!out.size || this.apart)) out.set(x.u, { ...x, p: this.partAt(id, x.u) });
    if (!out.size && refs[0]) out.set(refs[0].url, { u: refs[0].url, t: refs[0].title, e: refs[0].edition }); return [...out.values()].filter((x) => !split.has(`${id}|${x.u}`)).slice(0, ENTRIES);
  }
  /** Entries that could not be told at first, and are its own after all. */ private proved = new Map<string, Entry[]>();
  /** One chapter is all there is of a work of several parts that is called like its first: the others stand under their
   *  own names, if anywhere. */
  private get onlyFirst(): boolean { return !!this.parts && firstIsWhole(this.parts) && this.lists.size > 0 && [...this.lists.values()].every((l) => new Set(l.c.map((c) => normTitle(c.name))).size === 1); }
  /** The work's parts are entries of their own somewhere. */
  private get apart(): boolean { if (inParts(this.work)) return true; for (const l of this.lists.values()) if (l.p) return true; return false; }
  private langsOf(ls: List[]): Lang[] { return [...new Set(ls.flatMap(langsIn))].filter((x) => x !== UNKNOWN).slice(0, 12); }
  /** Which work an extension's entry is; the same one, another, or it cannot be told. */
  private verdict(at: string): 'yes' | 'maybe' | 'no' {
    const out = this.pool.out(), mine = new Set(keysOf(this.work).map((k) => out.of.get(k)).filter(Boolean)), its = out.of.get(at); if (its && mine.has(its)) return 'yes';
    return out.maybe.some((m) => (mine.has(m.a) && m.b === its) || (mine.has(m.b) && m.a === its)) ? 'maybe' : 'no';
  }

  private read!: () => void; /** What is kept of it has been read. */ readonly loaded = new Promise<void>((res) => { this.read = res; });
  private begun: Promise<void> | null = null;
  /** (Taken up from the page before: it has begun, and what it knows is told at once.) */
  start(o: { fresh?: boolean } = {}): Promise<void> { if (!this.begun || o.fresh) return (this.begun = this.begin(o)); this.tell(); this.pump(); return this.begun; }
  /** The page is left: what is asked goes on behind everything else, for whoever opens the work next — its reader, mostly.
   *  (`o`: that one of them is gone who came with it; the others stay.) */
  leaveOn(o: FeedOpts = this.o): void {
    if (this.above.length) { if (o === this.o) this.o = this.above.shift()!; else this.above = this.above.filter((x) => x !== o); this.round.look(); this.pump(); return; }
    if (this.done || this.stopper.signal.aborted) { this.stop(); return; } this.round.leave(); if (this.news) void this.save(); this.o = { ...this.o, on: () => undefined, onFacts: undefined, need: () => 2 }; standing.delete(this); leaveOn('work', this.work.key, this, () => this.stop());
  }
  goOn(o: FeedOpts): void { standing.add(this); this.o = o; this.round.back(); this.heard = { at: -Infinity }; if (o.facts?.length) this.learn(o.facts, o.work); else { this.whole = o.work; this.work = this.without(o.work); } }
  private async begin(o: { fresh?: boolean }): Promise<void> {
    if (isNever(this.work)) { this.read(); this.leave(); return; }
    const signal = this.stopper.signal; const kept = o.fresh ? null : await this.load().catch(() => null); if (signal.aborted) return;
    if (kept) {
      // (Its own list of extensions stands in until the engine has started, so a work opened before is there at once.)
      this.not = new Set((kept.not ?? []).filter((k) => !this.joinedByHand(`src:${k}`))); this.work = this.without(this.work); const split = this.split(); this.looked = kept.looked ?? {}; for (const l of sourcesOf(this.work, kept.lists)) { if (split.has(listKey(l))) continue; this.lists.set(listKey(l), l); this.all.set(l.s.id, l.s); this.state.set(l.s.id, 'ok'); } this.none = kept.none; this.at = kept.at; this.so = kept.so; if (!this.outline && (kept.o?.length || kept.oa)) { this.outline = kept.o; this.outlineAt = kept.oa ?? kept.at; } this.read();
      if (this.lists.size) { await this.build(true); if (signal.aborted) return; }
    }
    this.read(); let list: EngineSource[];
    try { await this.o.engine.start(); const able = (await this.o.engine.sources()).filter((s) => s.supported); list = sourcesFor(this.work, able); const ok = new Set(list.map((s) => s.id)); this.barred = able.filter((s) => !ok.has(s.id)).map((s) => s.id); } catch (e) { if (signal.aborted) return; this.done = true; this.tell(); if (!this.lists.size) throw e; return; }
    if (signal.aborted) return; const off = new Set([...(setsOf(this.work).off ?? []), ...mangaPrefs().off]); const known = new Set(this.work.sourceRefs.map((r) => r.sourceId));
    // (An extension that is not there now: its list goes out of sight with it, and comes back with it — listStore.ts writeLists keeps it.)
    const here = new Set(list.map((s) => s.id)), back = o.fresh ? [] : await listsBack(keysOf(this.work), here).catch(() => []); if (signal.aborted) return; let gone = false; for (const l of back) if (!this.lists.has(listKey(l)) && !this.split().has(listKey(l))) { this.lists.set(listKey(l), l); gone = true; } for (const id of [...this.all.keys()]) if (!here.has(id)) { this.all.delete(id); for (const l of this.of(id)) gone = this.lists.delete(listKey(l)) || gone; }
    const sets = setsOf(this.work), langs = langsFor(this.work), now = Date.now(), has = (s: EngineSource): boolean => this.has(s.id) || known.has(s.id), his = (s: EngineSource): boolean => has(s) || !!sets.first?.includes(s.id) || langAt(s, langs) < Infinity;
    this.firsts = new Set(list.filter((s) => langAt(s, langs) === 1).map((s) => s.id)); this.foreign = this.every ? [] : list.filter((s) => !his(s)).map(brief); const sorted = inOrder(this.every ? list : list.filter(his), { langs, first: sets.first, has }).map(brief);
    const mine = this.mine; /* (The check for new chapters looked, and saw as many as are kept: that is as good as having asked here.) */ const heard = mine ? (await infoOf(this.work.key).catch(() => undefined))?.from : undefined; if (signal.aborted) return; const stale = listAge(this.work.status, mine), without = noneAge(this.work.status, mine, this.lists.size > 0); this.all = new Map(sorted.map((s) => [s.id, s]));
    // (Found once, the chapters are there: an extension that did not have it, did not answer or was never reached is not asked at each visit.)
    this.by = `${readingLangs().join()}|${list.filter((s) => langAt(s) < Infinity).length}${this.raw ? '|raw' : ''}`; const due = this.so?.by !== this.by || now - this.so.at >= DAY; this.seeking = due && (this.o.search?.() ?? true); this.own = new Set(this.places().filter((id) => here.has(id)).slice(0, OWN)); this.held = [];
    for (const s of sorted) {
      const ls = this.of(s.id), l = ls.length > 0, own = this.own.has(s.id); for (const x of ls) { gone ||= face(x.s) !== face(s); x.s = s; } const had = heard?.[s.id], at = Math.max(Math.min(...ls.map((x) => x.at)), had && !had.fails && had.n === ls.reduce((n, x) => n + x.c.length, 0) ? had.at : 0);
      // (Lists kept from before the parts were known have one of them.)
      const all = this.looked[s.id] !== -1 && (now - (this.looked[s.id] ?? 0) < stale || this.entries(s.id).every((x) => ls.some((y) => y.u === x.u))) && ls.every((x) => !!x.w || this.isSure(x));
      if (off.has(s.id)) { this.state.set(s.id, l ? 'ok' : 'none'); this.asked.add(s.id); continue; }
      if (l ? (own ? now - at < OWN_AGE && all : this.seeking ? now - at < DAY && all : !due ? this.looked[s.id] !== -1 : true) : now - (this.none[s.id] ?? 0) < without) { this.state.set(s.id, l ? 'ok' : 'none'); this.asked.add(s.id); continue; }
      const rest = resting(s, now); if (rest) { this.state.set(s.id, l ? 'ok' : wantsReader(rest.why) ? 'check' : 'resting'); this.extra.set(s.id, { why: rest.why }); this.asked.add(s.id); continue; }
      this.state.set(s.id, l ? 'ok' : 'waiting'); if (l || own || this.seeking) this.queue.push(s); else this.held.push(s);
    }
    // (The table drawn from what is kept stands, unless an extension went or calls itself something else now.)
    this.ready = true; this.round.further(this.asked.size); if (gone) this.later(); else this.tell(); this.pump();
  }
  private firsts = new Set<string>(); private every = false;
  /** The places it is read from, asked first and whatever else is found. */ private own = new Set<string>(); /** Not asked by itself: looked through today, or he wants to be the one who begins. */ private held: Slim[] = [];
  private seeking = false; private by = ''; private so: Kept['so'];
  /** Where he reads it, then those the library has it from (of a work nobody keeps: those that were found): the furthest list first. */
  private places(): string[] {
    const sets = setsOf(this.work), top = (id: string): number => Math.max(-1, ...this.of(id).flatMap((l) => l.c.map((c) => c.number ?? -1))), had = this.work.sourceRefs.length ? this.work.sourceRefs.flatMap((r) => (r.sure !== false || !this.has(r.sourceId) ? [r.sourceId] : [])) : [...this.lists.values()].map((l) => l.s.id), refs = [...new Set(had)];
    return [...new Set([sets.hand, sets.home?.source].filter((x): x is string => !!x && (this.has(x) || refs.includes(x))).concat(refs.map((id) => ({ id, n: top(id) })).sort((a, b) => b.n - a.n).map((x) => x.id)))];
  }
  /** He opens a chapter, looks into one, wants to keep one or asks for more places: the extensions are looked through, if that was not
   *  done today. `anew`: a chapter nobody had. */
  seek(anew = false): void {
    if (!this.held.length || (!anew && this.so?.by === this.by && Date.now() - this.so.at < DAY)) return; this.queue.push(...this.held); this.held = []; this.inLine(); this.seeking = true; this.done = false; this.tell(); this.pump();
  }
  /** Of the language the work first came out in, when that is not one he reads anyway (raw.ts). */ private ofRaw = (s: Slim): boolean => isRaw(langTag(s.lang), this.work) && !(langAt(s) < Infinity);
  /** … while he wants it in that one. */ private get raw(): ((s: Slim) => boolean) | null { return langsFor(this.work).length > readingLangs().length ? this.ofRaw : null; }
  /** Somebody could still be asked for it in that language. */ get rawLeft(): boolean { return [...this.foreign, ...this.held, ...this.queue].some(this.ofRaw); }
  /** He wants it raw too, or no longer: only those of that language are asked now, and nobody else because of it. */
  rawToo(): void {
    // (What was looked through today stays so: only those are new to it.)
    const was = this.by; this.by = was.replace('|raw', '') + (this.raw ? '|raw' : ''); if (this.so?.by === was) this.so = { ...this.so, by: this.by };
    if (!this.raw) { this.queue = this.queue.filter((s) => !this.ofRaw(s)); this.tell(); return; } const more = [...this.foreign, ...this.held].filter(this.ofRaw); this.foreign = this.foreign.filter((s) => !more.includes(s)); this.held = this.held.filter((s) => !more.includes(s));
    for (const s of more) { this.all.set(s.id, s); this.state.set(s.id, 'waiting'); } this.queue.push(...more); if (!this.queue.some(this.ofRaw)) { this.tell(); return; } this.done = false; this.tell(); this.pump();
  }
  /** They wait for him: opening the page does not look through them, and nobody has today. */
  get unsought(): boolean { return this.held.length > 0 && !(this.so?.by === this.by && Date.now() - this.so.at < DAY); }
  /** Nothing is kept of it from any extension. (To be believed once `loaded`.) */ get bare(): boolean { return !this.lists.size; }
  /** The volumes as a catalogue knows them. */ get volumesKnown(): Outline | undefined { return this.outline; }
  /** The rest too, by his tap: those in his languages, and when there are none left the others. */
  askTheRest(): void { const first = !this.seeking && this.unsought; this.seek(true); if (first) return; if (!this.queue.length && !this.half.size) { this.every = true; for (const s of this.foreign) { this.all.set(s.id, s); this.state.set(s.id, 'waiting'); } this.queue.push(...this.foreign); this.foreign = []; } this.round.all = true; this.done = false; this.tell(); this.pump(); }
  /** Whether there is enough to read from: so many whole lists, one of them in the first of his languages or nobody left who
   *  could have one. (Lists that end well before the work does count only when many agree.) */
  private get got(): Got {
    // (Nor does a list count that may be another work's.)
    this.enough ??= wholeLists(this.used().filter((l) => !l.doubt || l.doubt.only), readingLangs(), { to: Math.max((this.work.status === 'finished' && this.work.chapters) || 0, this.parts?.parts.length ?? 0, 0.6 * Math.max(0, ...(this.outline ?? []).flatMap((v) => v.chapters.map(Number).filter((n) => n < 5000)))), anew: this.table.resets || this.work.resetsPerVolume });
    const { lists, short } = this.enough, l = lists.filter((x) => this.asked.has(x.id)), n = numbers(device()).enough.chapters, got = short ? (l.length >= 2 * n ? 1 : 0) : l.length >= n ? 2 : l.length ? 1 : 0; this.lacks = got > 0 && !l.some((x) => x.first) && this.queue.some((s) => this.firsts.has(s.id)); return this.lacks ? 0 : got;
  }
  private enough: ReturnType<typeof wholeLists> | null = null; /** Only the first of his languages is missing. */ private lacks = false;
  /** Where each chapter's address stands in an extension's own list. */
  orderIn(id: string): ReadonlyMap<string, number> { return new Map(this.of(id).sort((a, b) => (b.p ?? 0) - (a.p ?? 0)).flatMap((l) => l.c).map((c, i) => [c.url, i])); }
  /** Better facts of the work: another name to look by, a catalogue's id that proves an entry. */
  learn(facts: readonly WorkFacts[], work: Work): void { if (isNever(work)) { this.work = work; this.leave(); return; } this.pool.add(...alsoCalled(facts)); this.whole = work; work = this.without(work); const was = this.work, tied = !!work.ids.al && !was.ids.al, more = work.titles.length > was.titles.length || tied; this.work = work; /* (A catalogue knows it now: what was proven by less is weighed anew.) */ if (tied) for (const l of this.lists.values()) delete l.w; /* (Asked again only with a name it was not asked with.) */ const news = (id: string): boolean => tied || this.state.get(id) === 'maybe' || namesFor(work, this.all.get(id)!.lang).join('\n') !== namesFor(was, this.all.get(id)!.lang).join('\n'); if (more) for (const [id, s] of this.state) if ((s === 'none' || s === 'maybe') && !this.queue.some((q) => q.id === id) && this.all.has(id) && !(this.none[id] && !this.asked.has(id)) && this.fresh.has(id) && news(id)) { this.anew(id); if (s === 'none') this.state.set(id, 'waiting'); this.queue.push(this.all.get(id)!); this.fresh.delete(id); this.done = false; } this.inLine(); this.pool.renew(); this.pool.when(() => { this.settle(); this.pump(); }); }
  /** As if it had not been asked: what it said to other names holds no longer. */
  private anew(id: string): void { delete this.none[id]; this.asked.delete(id); this.tried.delete(id); this.half.delete(id); this.second = this.second.filter((s) => s.id !== id); }
  /** Whoever is asked once more stands where he stood (whom.ts inOrder): his own choice behind a thousand others is never reached. */
  private inLine(): void { const at = new Map([...this.all.keys()].map((x, i) => [x, i])); this.queue.sort((a, b) => at.get(a.id)! - at.get(b.id)!); }
  /** (Asked in this visit, with the names known until then.) */
  private fresh = new Set<string>();
  /** (`at`: it was told now. The kept one is old after as long as the catalogues' facts are.) */
  setOutline(x: Outline): void { /* (MangaDex knows no volumes of many works: that too is an answer, and holds as long; it never takes away those told before.) */ if (!x.length) x = this.outline ?? []; const same = JSON.stringify(x) === JSON.stringify(this.outline ?? []); this.outline = x; this.outlineAt = Date.now(); this.keepSoon(); if (!same && this.lists.size) this.later(); }
  /** Whether its volumes are to be asked for: they are not known, or were told long ago. */
  get outlineDue(): boolean { return Date.now() - this.outlineAt > (this.mine ? factsAge(this.work.status) : DAY); }
  /** His choices for this work changed: the table made anew; one just switched on is asked. */
  use(): void { const off = new Set(setsOf(this.work).off ?? []); for (const s of this.all.values()) if (!off.has(s.id) && !this.has(s.id) && this.state.get(s.id) === 'none' && !this.none[s.id] && !this.fresh.has(s.id)) { this.asked.delete(s.id); this.tapped.add(s.id); this.queue.push(s); this.done = false; } this.later(); this.pump(); }
  /** One extension, or every one of them, asked once more. */
  again(id?: string): void { /* (Where he alone begins to look through them, only those that have it are asked anew.) */ const few = !id && !this.seeking && this.unsought && this.o.search?.() === false; for (const s of this.all.values()) { if (id ? s.id !== id : this.queue.includes(s) || this.state.get(s.id) === 'asking' || (few && !this.has(s.id) && !this.own.has(s.id))) continue; this.anew(s.id); delete this.looked[s.id]; this.extra.delete(s.id); this.state.set(s.id, this.has(s.id) ? 'ok' : 'waiting'); if (id) { this.tapped.add(id); this.queue = this.queue.filter((x) => x !== s); this.queue.unshift(s); } else this.queue.push(s); } if (id) this.held = this.held.filter((x) => x.id !== id); else if (!few) { this.held = []; this.seeking = true; } if (!id) { this.inLine(); this.round.all = false; this.round.further(this.asked.size); } this.done = false; this.tell(); this.pump(); }
  /** The site's page shown to the reader (`show`: views/manga/sitePage.ts); afterwards the extension is asked again, once. */
  async letIn(id: string, show: (url: string) => Promise<unknown>): Promise<void> { const s = this.all.get(id); if (!s) return; if ((await show(this.extra.get(id)?.page ?? s.home)) !== false && !this.stopper.signal.aborted && this.state.get(id) === 'check') { wake([id]); this.again(id); } }
  /** «Yes, it is this one» (or not): remembered, and its chapters come in. */
  joined(): void { this.relink(); for (const k of [...this.not]) if (this.joinedByHand(`src:${k}`)) this.not.delete(k); this.pool.when(() => { this.settle(); for (const [id, s] of [...this.state]) if (s === 'maybe' || this.extra.get(id)?.maybe) this.again(id); this.later(); }); }
  /** What he said of an entry is taken back: found out anew. */
  undone(id: string, url?: string): void { if (url) this.lists.delete(`${id}|${url}`); for (const k of [...this.not]) if (url ? k === `${id}|${url}` : k.startsWith(`${id}|`)) this.not.delete(k); this.proved.delete(id); this.relink(); this.again(id); this.later(); }
  /** An entry that could not be told is asked again once what others have said since proves it. */
  private settle(): void {
    for (const id of [...this.state.keys()]) if (this.state.get(id) !== 'asking') { const sure = this.extra.get(id)?.maybe?.filter((m) => this.verdict(`src:${id}|${m.url}`) === 'yes') ?? []; if (!sure.length) continue; this.proved.set(id, [...(this.proved.get(id) ?? []), ...sure.map((m) => ({ u: m.url, t: m.title, e: readTitle(m.title).edition ?? 'main' }))]); if (!this.queue.some((q) => q.id === id)) this.again(id); }
  }
  /** It turned out to be another work: its chapters go. */
  drop(id: string): void { for (const l of this.of(id)) this.lists.delete(listKey(l)); this.proved.delete(id); this.state.set(id, 'none'); this.none[id] = Date.now(); this.relink(); this.later(); void this.save(); }
  /** One entry of an extension is another work (he said so, and it is remembered: library.ts splitWorks). */
  dropEntry(id: string, url: string): void { this.lists.delete(`${id}|${url}`); this.proved.delete(id); if (!this.has(id)) { this.state.set(id, 'none'); this.none[id] = Date.now(); } this.relink(); this.later(0); void this.save(); }
  stop(): void { if (this.news && !this.stopper.signal.aborted) void this.save(); this.stopper.abort(); this.halt.abort(); this.round.end(); standing.delete(this); notWaiting(this.pump); this.offPassed(); this.offStars(); this.building?.abort(); clearTimeout(this.timer); clearTimeout(this.saying); this.pool.end(); }

  private sure = (id: string): boolean => this.has(id) || this.work.sourceRefs.some((r) => r.sourceId === id);
  private pump = (): void => {
    if (this.stopper.signal.aborted) return; const most = this.o.wide ? 16 : 8;
    for (;;) {
      // (Whole lists there are, none of them in his first language: only those of it are asked on.)
      // (And those of its first language, when he wants it in that one: enough in his own says nothing of it.)
      const got = this.got, own = this.lacks ? this.queue.filter((s) => this.firsts.has(s.id) || this.own.has(s.id)) : this.queue; const next = (line: readonly Slim[], got: Got) => this.round.next(line, { out: this.busy, most, asked: this.met + this.busy, got, need: this.need, tapped: this.own.size ? new Set([...this.tapped, ...this.own]) : this.tapped, sure: this.sure }); let x = next(own, got); if (x === 'over' && got && this.raw) x = next(this.queue.filter(this.raw), 0); if (x === 'wait') return; if (x === 'over') break;
      if (!mayAskNow(x.need, this.pump)) return; const { s, need } = x, give = takes(need); this.queue.splice(this.queue.indexOf(s), 1); this.half.delete(s.id); this.round.begins(s, need); this.busy++; void this.ask(s).finally(() => { give(); this.busy--; if (!this.stopper.signal.aborted) this.pump(); });
    }
    if (this.busy) return; if (this.second.length) {
      // (With other names, or for the parts nobody has so far: when enough of them were asked, only for those.)
      const got = this.got, stop = got > 0 && this.met >= this.round.limit(got), more = this.second.filter((s) => !stop || this.lacking(s).length); if (more.length) { this.second = this.second.filter((s) => !more.includes(s)); for (const s of more) { this.asked.delete(s.id); this.half.add(s.id); this.queue.push(s); } this.pump(); return; }
    }
    if (this.ready && this.all.size && !this.done) { if (this.letGo()) return; this.vain(); this.done = true; this.sought(); if (this.fresh.size) { this.at = Date.now(); void this.save(); void this.unlearn().catch(() => undefined); } if (this.stirred) { this.stirred = false; this.later(0); } else this.tell(); }
  };
  /** Something came of what was asked: the table is made anew. (An own place with nothing new changes nothing on the page.) */ private stirred = false;
  /** Everybody was looked through who was to be. (Where most could not be reached, that was no search.) */
  private sought(): void { if (!this.seeking) return; const them = [...this.fresh].filter((id) => !this.own.has(id)), lost = them.filter((id) => this.extra.get(id)?.why === 'network').length; if (them.length ? 2 * lost < them.length : [...this.own].some((id) => this.fresh.has(id) && this.has(id))) this.so = { at: Date.now(), by: this.by }; }
  /** So many were asked by now. */
  private get met(): number { return this.asked.size + this.half.size; }
  /** The round is over before their second turn came: they do not have it, as far as anybody asked. («Ask the rest» and «Ask again» come back to them.) */
  private vain(): void { const left = this.queue.filter((s) => this.half.has(s.id)); if (left.length) { this.queue = this.queue.filter((s) => !left.includes(s)); this.second.push(...left); } for (const id of this.half) { this.state.set(id, 'none'); this.none[id] = Date.now(); this.asked.add(id); } this.half.clear(); }
  /** Ten seconds for an answer; a page left stops everything. */
  private async within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const c = new AbortController(), out = this.halt.signal; const stop = (): void => c.abort(); out.addEventListener('abort', stop); let late = false; const timer = setTimeout(() => { late = true; c.abort(); }, ms);
    try { return await quietly(this.need > 1, () => run(c.signal)); } catch (e) { if (late) throw new EngineError('network', 'no answer in time'); throw e; } finally { clearTimeout(timer); out.removeEventListener('abort', stop); }
  }
  private reads(s: Slim): boolean { return langAt(s, langsFor(this.work)) < Infinity || langMatch(langTag(s.lang), 'en') > 0; }
  /** What an extension finds by a name. `mine`: entries of this work; those of which nothing says whose they are go to
   *  `maybe`, after their own page was asked: it often says who made it. */
  private async look(s: Slim, name: string, maybe: { url: string; title: string }[]): Promise<EngineManga[]> {
    const engine = this.o.engine, signal = this.halt.signal, at = (m: EngineManga): string => `src:${s.id}|${m.url}`;
    const found = (await this.within(LOOK, (sg) => engine.search(s.id, name, 1, undefined, sg))).items.slice(0, 25), pages = new Map<string, EngineManga>(); if (signal.aborted) return [];
    this.pool.add(...found.map((m) => sourceFacts(m, s))); await this.pool.seen(); if (signal.aborted) return [];
    // (What it is called there is one more name of the work, and may tell that it is never shown.)
    const yes = (): EngineManga[] | null => {
      const mine = found.filter((m) => this.verdict(at(m)) === 'yes'); if (!mine.length) return null; const says = mine.map((m) => entrySays(this.work, pages.get(m.url) ?? m, s)); if (says.includes('work')) { this.leave(); return []; }
      return mine.filter((m, i) => !says[i] && mayShow(asAsked(pages.get(m.url) ?? m, s), 'library'));
    };
    const first = yes(); if (first) return first;
    // (Of several, the one whose title names a maker of the work before one that says nothing.)
    const names = (m: EngineManga): number => Number(this.tie(s.id, m.url, m.title) !== 'sure');
    for (const m of found.filter((x) => this.verdict(at(x)) === 'maybe' && mayShow(asAsked(x, s), 'library')).sort((a, b) => names(a) - names(b)).slice(0, 3)) {
      const page = await this.within(LOOK, (sg) => engine.details(s.id, m.url, sg)).catch((e: unknown) => { if (kindOf(e) === 'needs-page') throw e; return null; }); if (signal.aborted) return []; if (page) { pages.set(m.url, { ...m, ...page }); this.pool.add(sourceFacts({ ...m, ...page }, s, { full: true })); await this.pool.seen(); if (signal.aborted) return []; }
      const now = yes(); if (now) return now; const as = asAsked({ ...m, ...page }, s); if (!mayShow(as, 'library')) continue; this.rated.set(at(m), as);
      if (this.verdict(at(m)) === 'maybe' && !maybe.some((x) => x.url === m.url)) maybe.push({ url: m.url, title: m.title });
    }
    return [];
  }
  private entry(s: Slim, m: EngineManga): Entry { return { u: m.url, t: m.title, e: sourceFacts(m, s).edition ?? 'main', p: this.partAt(s.id, m.url) }; }
  /** The other parts it has: by the names of those that are missing there, and by the whole's name what came out since. */
  private async moreParts(s: Slim, had: readonly Entry[], searched: boolean, maybe: { url: string; title: string }[]): Promise<Entry[]> {
    const of = this.parts, out = new Map(had.map((x) => [x.u, x])), now = Date.now(); if (!of || !(this.apart || this.onlyFirst || had.some((x) => x.p)) || now - (this.looked[s.id] ?? 0) < DAY) return [...had];
    const names = [...(searched ? [] : namesFor(this.work, s.lang).slice(0, 1)), ...partQueries(of, new Set(had.flatMap((x) => x.p ?? [])), s.lang, LOOKS)];
    const signal = this.halt.signal, got = await few(names, 2, (n) => this.look(s, n, maybe), (e) => kindOf(e) !== 'source-error'); if (signal.aborted) return [...had];
    for (const g of got) if (g && 'ok' in g) for (const m of g.ok) if (!out.has(m.url)) out.set(m.url, this.entry(s, m)); if (got.every((g) => g && 'ok' in g)) this.looked[s.id] = now;
    return [...out.values()].slice(0, ENTRIES);
  }
  /** The parts nobody has so far: only they are worth looking for at an extension that has nothing else of the work. */
  private lacking(s: Slim): string[] { if (!this.parts || !(this.apart || this.onlyFirst || this.work.doujinshi || this.work.format === 'oneshot')) return []; return partQueries(this.parts, new Set([...this.table.rows.flatMap((r) => (r.number === null || !uploadsIn(r).some((x) => x.places.some((p) => this.has(p.sourceId))) ? [] : [Math.floor(r.number)])), ...[...this.lists.values()].flatMap((l) => l.p ?? [])]), s.lang, FIRST); }
  private async ask(s: Slim): Promise<void> {
    const signal = this.halt.signal, engine = this.o.engine; const had = this.has(s.id), from0 = this.tried.get(s.id); if (!had) this.state.set(s.id, 'asking'); this.fresh.add(s.id); this.tell(); let again = false, later = false, names = '', still = false; const was = this.of(s.id).map((l) => [l.u, l.w, l.c] as const);
    try {
      let entries = await this.weighed(s, this.entries(s.id)), searched = false; if (signal.aborted) return; const maybe: { url: string; title: string }[] = [];
      if (!entries.length) {
        searched = true; const own = namesFor(this.work, s.lang); names = own.join('\n'); const all = [...own, ...(this.tried.has(s.id) ? this.lacking(s) : [])], from = this.tried.get(s.id) ?? 0, some = all.slice(from, from + FIRST); this.tried.set(s.id, from + some.length);
        // (That it came out in parts is often only known when the first have answered: whoever has none of it is asked again.)
        const left = (all.length > from + some.length || (!from && (this.parts?.parts.length ?? 0) > 1)) && this.reads(s); again = left;
        for (const name of some) {
          const mine = await this.look(s, name, maybe); if (signal.aborted) return; if (!mine.length) continue;
          // (The plain edition before a coloured one: the others stay reachable under «Editions».)
          const found = mine.map((m) => this.entry(s, m)).sort((a, b) => Number(a.e !== 'main') - Number(b.e !== 'main')); entries = found.some((x) => x.p) || this.apart ? found : [found[0], ...found.slice(1).filter((x, i, l) => x.e !== found[0].e && l.findIndex((y) => y.e === x.e) === i)]; break;
        }
      }
      if (searched && entries.length) { entries = await this.weighed(s, entries); if (signal.aborted) return; }
      // (Another name was learned while it was looking for the first ones: `learn` did not find it among those that had answered.)
      if (!entries.length && namesFor(this.work, s.lang).join('\n') !== names) { went(s, 'ok'); later = true; this.anew(s.id); this.state.set(s.id, 'waiting'); this.queue.push(s); this.inLine(); return; }
      if (!entries.length) went(s, 'ok'); if (!entries.length && again && !maybe.length) { later = true; this.half.add(s.id); this.state.set(s.id, 'waiting'); this.second.push(s); return; }
      if (!entries.length) { if (maybe.length) { this.state.set(s.id, 'maybe'); this.extra.set(s.id, { maybe }); } else { this.state.set(s.id, 'none'); this.none[s.id] = Date.now(); this.extra.delete(s.id); } return; }
      entries = await this.moreParts(s, entries, searched, maybe); if (signal.aborted) return; let some = false, lost: { error: unknown } | undefined;
      const looked = (x: Entry): Pick<List, 'w'> => { const w = this.tie(s.id, x.u, x.t) === 'sure' ? 1 : this.lists.get(`${s.id}|${x.u}`)?.w ?? (this.paged.has(`src:${s.id}|${x.u}`) ? 2 : undefined); return w ? { w } : {}; };
      const take = async (all: readonly Entry[]): Promise<void> => {
        const list = await this.weighed(s, all); if (signal.aborted) return;
        // (What the first says of the site holds for the others: one that wants to see the reader is not asked for the rest.)
        const got = await few(list, SIDE, (x) => this.within(LIST, (sg) => engine.chapters(s.id, x.u, sg, workOfRef({ title: x.t }))), (e) => ['needs-page', 'own-solver', 'limited', 'no-engine', 'aborted'].includes(kindOf(e))); if (signal.aborted) return;
        lost ??= got.find((g): g is { error: unknown } => !!g && 'error' in g);
        list.forEach((x, i) => { const g = got[i]; if (!g || !('ok' in g) || !g.ok.length) return; some = true; const l: List = { s, u: x.u, ...(x.t ? { t: x.t } : {}), e: x.e, ...(x.p ? { p: x.p } : {}), ...looked(x), at: Date.now(), c: asItWas(this.lists.get(`${s.id}|${x.u}`)?.c, g.ok.map(small)) }; this.lists.set(listKey(l), l); }); this.enough = null;
      };
      await take(entries); if (signal.aborted) return;
      // (Its one chapter told that there may be more of it here.)
      if (some && !lost) { const had = new Set(entries.map((x) => x.u)), more = (await this.moreParts(s, this.entries(s.id), searched, maybe)).filter((x) => !had.has(x.u)); if (signal.aborted) return; if (more.length) await take(more); if (signal.aborted) return; }
      if (lost && !some) throw lost.error; went(s, 'ok'); this.extra.delete(s.id);
      if (!some && !had) { this.state.set(s.id, 'none'); this.none[s.id] = Date.now(); this.extra.set(s.id, { url: entries[0].u, title: entries[0].t }); return; }
      this.state.set(s.id, 'ok'); if (maybe.length) this.extra.set(s.id, { maybe });
      // (A part whose list did not come is asked for at the next visit, not a day later; one that is gone there is not.)
      const why = lost ? kindOf(lost.error) : null; if (why && why !== 'gone' && why !== 'locked') { this.looked[s.id] = -1; this.extra.set(s.id, { ...this.extra.get(s.id), why: why === 'aborted' ? 'network' : why }); } else if (this.looked[s.id] === -1) delete this.looked[s.id];
      const is = this.of(s.id); still = is.length === was.length && is.every((l, i) => l.u === was[i][0] && l.w === was[i][1] && l.c === was[i][2]); if (still) return;
      this.later(); this.o.onFacts?.(this.pool.factsOf(this.work.key).filter((f) => f.from === s.id));
    } catch (e) {
      const kind = kindOf(e); if (signal.aborted || kind === 'aborted') return;
      went(s, kind, { retryAfter: (e as EngineError).detail?.retryAfter }); const keep = this.has(s.id); const page = (e as EngineError).detail?.url;
      if (kind === 'needs-page' || kind === 'own-solver') { this.state.set(s.id, keep ? 'ok' : 'check'); this.extra.set(s.id, { why: kind, ...(page ? { page } : {}) }); }
      else { this.state.set(s.id, keep ? 'ok' : 'failed'); this.extra.set(s.id, { why: kind }); }
    } finally {
      // (Called off on the way: as if it had never been asked.)
      if (signal.aborted) { if (!this.stopper.signal.aborted) { this.state.set(s.id, had ? 'ok' : 'waiting'); if (from0 === undefined) this.tried.delete(s.id); else { this.tried.set(s.id, from0); this.half.add(s.id); } this.queue.unshift(s); this.tell(); } }
      else { if (!still) this.stirred = true; if (!later) { this.asked.add(s.id); this.tapped.delete(s.id); this.settle(); this.keepSoon(); } this.tell(); }
    }
  }

  /** The lists used: not those switched off, the extension that carries the most first. */
  private used(): SourceList[] { let sure: List[] | undefined; const sets = setsOf(this.work), off = new Set([...(sets.off ?? []), ...mangaPrefs().off]); const may = this.allowed(); return [...this.lists.values()].filter((l) => may.has(l.s.id) && !off.has(l.s.id)).sort((a, b) => b.c.length - a.c.length).map((l, _i, all) => { const doubt = this.doubt(l, (sure ??= this.measure(all))); const part = this.partAt(l.s.id, l.u) ?? l.p; return { sourceId: l.s.id, lang: l.s.lang, edition: l.e, ...(part ? { part } : {}), ...(l.t ? { title: l.t } : {}), marks: [...sourceMarks(l.s), ...entryMarks(l.t)], ...(doubt ? { doubt } : {}), chapters: l.c }; }); }
  /** (One at a time: what comes in meanwhile is in the next. That all have answered is told with the last.) */
  private making = false; private more = false;
  private async build(opens = false): Promise<void> {
    if (this.making) { this.more = true; return; } const c = (this.building = new AbortController()); const used = this.used(), lists = listsShown(this.work, used); if (used.length && !lists.length) { this.leave(); return; }
    const input: ChaptersIn = { lists, outline: this.outline, resets: this.work.resetsPerVolume, oneshot: oneshot(this.work), languages: readingLangs(), origin: rawLang(this.work), parts: this.parts };
    this.making = true; const from = performance.now(), t = input.lists.length ? await this.pool.tableOf(input, c.signal, opens) : buildChapters(input); this.making = false; if (!t || c.signal.aborted) return;
    this.took = performance.now() - from; if (this.more) { this.more = false; if (this.done) { await this.build(); return; } this.later(); } this.table = t; noteCarriers(t.rows); this.opening = opens; this.tell(); this.opening = false;
  }
  /** Something told that this work is never shown, a chapter's name for one: nothing more is asked, and what was kept of its chapters goes. (Whoever
   *  listens asks policy.ts of the work, and is told that it is not there.) */
  private leave(): void { this.left = true; this.queue = []; this.held = []; this.second = []; this.half.clear(); this.lists.clear(); this.table = buildChapters({ lists: [] }); this.done = true; for (const k of keysOf(this.work)) void dropLists(k); this.tell(); this.stop(); }
  private left = false;
  /** Made anew at most four times a second while the answers come in; less often where making it, and drawing it, is much work. */
  private took = 0; private drew = 0;
  private later(ms = Math.min(3000, Math.max(BUILD, 2 * this.took, 5 * this.drew))): void { this.enough = null; if (ms === 0) { clearTimeout(this.timer); this.timer = 0; void this.build(); return; } if (this.timer) return; this.timer = setTimeout(() => { this.timer = 0; void this.build(); }, ms) as unknown as number; }
  /** A new table, and that all have answered, is told as soon as nothing moves under the reader's hand; the rest a few times a second. */
  private tell(): void {
    if (this.stopper.signal.aborted) return; const news = this.table !== this.heard.table || this.done !== this.heard.done; if (news) { clearTimeout(this.saying); this.saying = undefined; this.say(); return; }
    this.saying ??= setTimeout(() => { this.saying = undefined; this.say(); }, Math.max(0, this.heard.at + SAY - performance.now()));
  }
  private heard: { at: number; table?: ChapterTable; done?: boolean } = { at: -Infinity }; private saying: ReturnType<typeof setTimeout> | undefined;
  /** What is kept is told at once: the hand that is still felt is the tap that opened the page, and nothing stands there yet that could move. */
  private opening = false;
  private say = (): void => {
    if (this.stopper.signal.aborted || (this.done && this.making)) return; if (moving() && !this.opening) { whenStill(this.say); return; } const at = performance.now(), fresh = this.table !== this.heard.table; this.heard = { at, table: this.table, done: this.done }; const now = this.now(); for (const o of [this.o, ...this.above]) o.on(now); if (fresh) this.drew = performance.now() - at;
  };

  private async load(): Promise<Kept | null> {
    const v = await firstLists(keysOf(this.work)); if (!v) return null; const now = Date.now(), without = noneAge(this.work.status, this.mine, v.lists.length > 0); return { ...v, none: Object.fromEntries(Object.entries(v.none).filter(([, at]) => now - at < without)) };
  }
  /** (An extension may be slow: what the others said is kept when they have said it, not when all have.) */
  private keepSoon(): void { this.news = true; clearTimeout(this.keeping); this.keeping = setTimeout(() => { if (this.news) void this.save(); }, 2500) as unknown as number; }
  private async save(): Promise<void> { this.news = false; clearTimeout(this.keeping); if (this.left) return; await writeLists(this.work.key, { v: 1, at: this.fresh.size ? Date.now() : this.at ?? Date.now(), lists: [...this.lists.values()], ...(this.not.size ? { not: [...this.not] } : {}), none: this.none, looked: this.looked, ...(this.outline?.length ? { o: this.outline } : {}), ...(this.outlineAt ? { oa: this.outlineAt } : {}), ...(this.so ? { so: this.so } : {}) } satisfies Kept as Kept).catch(() => undefined); }
}
/** One place of a work looked at alone by its own page: whether it is that work; null when the page cannot be had now. (The
 *  check for new chapters asks it once, before it tells of a chapter only that place has.) */
export async function weighPlace(w: Work, ref: SourceRef, s: Pick<EngineSource, 'id' | 'lang' | 'warning' | 'home'>, details: () => Promise<EngineManga>): Promise<Tie | null> {
  const at = `src:${ref.sourceId}|${ref.url}`, its = new Set(keysOf({ ...w, sourceRefs: [] })), hand = handLinks(), said = (l: readonly (readonly [string, string])[]): boolean => l.some(([a, b]) => (a === at && its.has(b)) || (b === at && its.has(a))); if (said(hand.same)) return 'sure'; if (said(hand.apart)) return 'other';
  const page = await details().catch((e: unknown) => { if (kindOf(e) === 'source-error' || kindOf(e) === 'gone') return ref; return null; }); if (!page) return null;
  return tieOf(sourceFacts({ ...page, sourceId: ref.sourceId, url: ref.url, title: page.title || ref.title || '' }, s, { full: page !== ref }), [lessOf(factsOfWork(w), ref.sourceId)]);
}
/** The extensions that are here; null without the engine. (Asked once by whoever looks at many works.) */
export const sourcesNow = async (): Promise<EngineSource[] | null> => (await engineNow()?.sources().catch(() => null)) ?? null;
/** What the extensions listed of a work when they were last asked: of those that are here and work, not longer ago than a
 *  week, or than its lists hold (ages.ts). Without the engine nothing is known. */
export async function listsNow(w: Pick<Work, 'key' | 'ids' | 'sourceRefs'> & Partial<Pick<Work, 'status'>>, sources = sourcesNow()): Promise<SourceList[]> {
  const here = await sources; if (!here) return []; const by = new Map(here.map((s) => [s.id, s])), now = Date.now(), holds = Math.max(KEEP, listAge(w.status, !!libraryPort.get(w.key)));
  const v = await firstLists(keysOf(w)); const all = v?.lists ?? [], sure = all.some((l) => l.w === 1); /* (Nor what may be another work's: its chapter of that number is no reason to delete this one's.) */
  return all.filter((l) => !(sure && l.w === 2) && now - l.at < holds && by.has(l.s.id) && !resting(by.get(l.s.id)!, now)).map((l) => ({ sourceId: l.s.id, lang: l.s.lang, edition: l.e, ...(l.t ? { title: l.t } : {}), chapters: l.c }));
}
/** (What was kept from an extension that may not be used now — it is for adults and they are switched off — is not there.) */
function sourcesOf(w: Work, lists: List[]): List[] { const ok = new Set(sourcesFor(w, lists.map((l) => l.s as EngineSource)).map((s) => s.id)); return lists.filter((l) => ok.has(l.s.id)); }
/** (Read once for each list: it is asked with every word of the feed.) */
const spoken = new WeakMap<EngineChapter[], Lang[]>(); function langsIn(l: List): Lang[] { let v = spoken.get(l.c); if (!v) spoken.set(l.c, (v = [...new Set([...new Set(l.c.map((c) => c.lang ?? l.s.lang))].map(langTag))])); return v; }
/** The list as it was when nothing in it is new: then nothing has to be made of it again. */
const asItWas = (was: EngineChapter[] | undefined, now: EngineChapter[]): EngineChapter[] => (was?.length === now.length && was.every((c, i) => { const d = now[i]; return c.url === d.url && JSON.stringify(c) === JSON.stringify(d); }) ? was : now);
