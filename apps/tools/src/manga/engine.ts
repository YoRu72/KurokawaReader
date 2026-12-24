// What the section asks of the engine that runs the sources, the same on Android and Windows: a server on 127.0.0.1 with a
// key made for the session. Pages and covers are addresses on that server, fetched through the source's own client.
// The engine's side is core/kt-manga; tests answer with tests/helpers/mangaFake.cjs.

import { getSettings } from '../settings';
import { after, conduct, MINDED, type LaneOptions } from './conductor';
import type { Lane } from './pace';

/** `needs-page`: the site wants to see the reader's own browser — the page is shown and the reader passes it; never the app. */
export type EngineErrorKind = 'needs-page' | 'untrusted' | 'unsupported' | 'own-solver' | 'network' | 'limited' | 'locked' | 'gone' | 'source-error' | 'crashed' | 'no-engine';
export class EngineError extends Error {
  constructor(public kind: EngineErrorKind, message: string, public detail: { url?: string; ua?: string; retryAfter?: number; /** What is wrong with a repository (`repos` … `setRepo`). */ repo?: RepoFault; /** `needs-page`: which check stands there. */ check?: EngineCheck; /** `source-error`: the site turns this connection, or this country, away. */ why?: 'refused' | 'country'; /** The engine itself ended or did not start. */ ended?: boolean; /** Whose fault: the extension's file could not be had, or its site. */ about?: 'package' | 'site' } = {}) { super(message); this.name = 'EngineError'; }
}

export interface EngineSource { id: string; name: string; lang: string; home: string; repo: string; pkg: string; version: number; warning: 'safe' | 'mixed' | 'adult'; ownServer: boolean; supported: boolean; why?: string; filters: boolean; prefs: boolean; latest: boolean; icon?: string; /** Its file is on the device; `known`: it was asked before, and said then what it can. */ here?: boolean; known?: boolean }
export interface EngineManga { sourceId: string; url: string; title: string; cover?: string; author?: string; artist?: string; description?: string; genres?: string[]; status?: string; altTitles?: string[];
  /** What few sources say in fields of their own: «everyone», «teen», «mature» or «adults»; the language it was made in; its
   *  numbers in catalogues; and that it is one long strip. */
  rating?: string; origin?: string; ids?: Partial<Record<'al' | 'mal' | 'mu' | 'mb' | 'kt', string>>; reading?: string;
  /** What the extension wrote to itself about it, and needs again. */ note?: string }
/** What was told of a work, for an engine that has been started since: some extensions go by the name, or by their note. */
export type EngineWork = Pick<EngineManga, 'title' | 'note'>;
export interface EngineChapter { url: string; name: string; number?: number; volume?: string; scanlator?: string; at?: number; lang?: string; access?: 'open' | 'locked' | 'external'; /** Few sources say. */ pages?: number; /** What the extension wrote to itself about it: whose chapter it is, at many sites (chapterAddress.ts). */ note?: string }
/** `src` is shown or downloaded as it is; it is signed, lives for minutes, and is asked for again when it has run out. */
export interface EnginePage { index: number; src: string }
/** A source's own filters and settings, drawn by the section. */
export type EngineField =
  | { kind: 'header' | 'separator'; name: string }
  | { kind: 'select'; name: string; values: string[]; state: number }
  | { kind: 'text'; name: string; state: string }
  | { kind: 'check'; name: string; state: boolean }
  | { kind: 'tri'; name: string; state: 0 | 1 | 2 }
  | { kind: 'sort'; name: string; values: string[]; state: { index: number; ascending: boolean } | null }
  | { kind: 'group'; name: string; fields: EngineField[] };
/** `secret`: a password, a token. The engine keeps it (encrypted by the system) and never writes it back: `value` is then
 *  empty and `kept` says that there is one. */
export interface EnginePref { key: string; kind: 'text' | 'switch' | 'list' | 'multi'; title: string; summary?: string; values?: { value: string; label: string }[]; value: string | boolean | string[]; secret?: boolean; kept?: boolean }

/** Where extensions come from. The built-in ones are switched off, never removed; the reader's own come by their link. */
export type RepoFault = 'not-a-repo' | 'no-answer' | 'unsigned' | 'key-changed';
export interface EngineRepo {
  id: string; name: string; url: string; builtIn: boolean; on: boolean;
  /** The fingerprint its extensions are signed with (SHA-256, lower-case hex): pinned when it was added, never read from an extension. */ key: string;
  /** How many extensions it lists, those for adults among them, and how many no other repository has. */ extensions: number; adult: number; only: number; onlyAdult: number;
  langs: string[]; /** For a server of the reader's own (Kavita, Komga, Suwayomi). */ ownServer?: boolean;
  /** The last look at its list; 0: none yet. With `error` the list of the look before stays in use, but for a changed key: nothing of it is loaded then. */ at: number; error?: { kind: RepoFault; message: string };
}
/** A repository looked at before it is added: nothing is kept or loaded by the look. */
export interface EngineRepoLook {
  /** The address that answered, as it is kept. */ url: string; name: string; key: string; extensions: number; adult: number; langs: string[];
  /** How many (and how many for adults) no repository here has yet. */ fresh: number; freshAdult: number;
  /** The repository here with the same address or the same key and list. */ has?: string;
  /** How many would be used in place of one that is here (how many of those for adults), and the names of the others. */ replaces?: number; replacesAdult?: number; replaced?: string[];
}
/** A site's check: `who` passes it (its page by itself, the reader, or either), and what it `asks` for. */
export interface EngineCheck { /** Its name in site-checks.json; for the log, never shown. */ kind: string; who: 'self' | 'person' | 'either'; asks: 'browser' | 'work' | 'tap' | 'tick' | 'pictures' | 'slide' | 'code' | 'hold' | 'other' }
/** A site that wants to see its reader; nothing waits for it. */
export interface EngineWaiting { host: string; url: string; sourceIds: string[]; since: number; check?: EngineCheck }
/** A site that does not answer and has nothing to pass; `until`: when it may be asked again (`limited`). */
export interface EngineStopped { host: string; why: 'limited' | 'locked' | 'country' | 'refused'; sourceIds: string[]; until?: number }
/** What the engine's own page says around the site's: written by the app, in its language (views/manga/sitePage.ts). */
export interface PageWords {
  line: string; note: string; close: string; other?: string;
  /** Several sites in one go (manga/passes.ts): «1 of 3», and a button for the next one. `close` is then «Stop». */ step?: string; skip?: string;
}
export interface PageResult {
  /** The site let the reader through. */ passed: boolean; /** «Read it from another extension» was pressed. */ other?: boolean;
  /** Which button closed the page, when it was one of them: `words.skip`, `words.close`. */ chose?: 'skip' | 'stop';
  /** The domains of the pass as the site wrote them (`.site.example`; without the dot: that host only), when the engine can tell. */ on?: string[];
}
/** On `window` when a site begins to wait, or no longer does. */
export const MANGA_WAITING = 'mangaWaiting';

export interface EngineList { items: EngineManga[]; more: boolean }

/** What a look for new chapters brings (core/kt-manga, Look.kt). `hash`: the mark of what there is now (an engine of before
 *  gives none); `same`: it is the one that was asked with, nothing changed and nothing more is said. */
export interface EngineLook { hash?: string; same?: boolean; items?: EngineChapter[] }
export interface MangaEngine {
  /** Fetches the engine the first time (`progress`: 0–1), starts it, and answers when it is ready. */
  start(progress?: (part: number) => void): Promise<void>;
  stop(): Promise<void>;
  /** Everything it keeps on this machine deleted — extensions, their settings, what sites left, the reader's own
   *  repositories — but for the chapters that were downloaded. The next question starts it anew. */
  wipe?(): Promise<void>;
  sources(): Promise<EngineSource[]>;
  popular(sourceId: string, page: number, signal?: AbortSignal): Promise<EngineList>;
  latest(sourceId: string, page: number, signal?: AbortSignal): Promise<EngineList>;
  search(sourceId: string, q: string, page: number, filters?: EngineField[], signal?: AbortSignal): Promise<EngineList>;
  filters(sourceId: string): Promise<EngineField[]>;
  details(sourceId: string, url: string, signal?: AbortSignal, work?: EngineWork): Promise<EngineManga>;
  /** An address of a cover kept from another day, as one that is good now and fetched through the source's own client. */
  cover?(sourceId: string, url: string, signal?: AbortSignal): Promise<string>;
  chapters(sourceId: string, url: string, signal?: AbortSignal, work?: EngineWork): Promise<EngineChapter[]>;
  /** The chapters, unless they are as they were when they had the mark `known`. */
  moved?(sourceId: string, url: string, known: string, signal?: AbortSignal, work?: EngineWork): Promise<EngineLook>;
  /** `latest` by its addresses alone. */
  newest?(sourceId: string, page: number, signal?: AbortSignal): Promise<{ items: { url: string }[]; more: boolean }>;
  /** `row`: the chapter as it was told, from a list kept on another day: some extensions read more of it than its address. */
  pages(sourceId: string, chapterUrl: string, signal?: AbortSignal, row?: EngineChapter): Promise<EnginePage[]>;
  prefs(sourceId: string): Promise<EnginePref[]>;
  setPref(sourceId: string, key: string, value: string | boolean | string[]): Promise<void>;
  /** Shows the site's own page to the reader, who passes its check or signs in there; answers when it closes. The app and
   *  the engine only show it: nothing solves, clicks, scripts, hides or times what is on it. */
  openPage(sourceId: string, url: string, words?: PageWords): Promise<PageResult>;
  /** Takes the page away; `openPage` then answers. */
  closePage?(): Promise<void>;
  /** `refresh`: their lists are asked for again first. */
  repos(refresh?: boolean): Promise<EngineRepo[]>;
  /** Reads the list at exactly this address (manga/repos.ts finds the addresses); the look is thrown away afterwards. */
  lookRepo(url: string, signal?: AbortSignal): Promise<EngineRepoLook>;
  /** `key`: the one shown in the look. The list is read again, and one signed otherwise is refused (`key-changed`).
   *  `replace` (true): what it has now may be used in place of another repository's; what comes later never is by itself. */
  addRepo(url: string, key: string, replace?: boolean): Promise<EngineRepo>;
  /** One of the reader's own; adding it again with the same key brings it back as it was. */
  removeRepo(id: string): Promise<void>;
  setRepo(id: string, set: { on: boolean }): Promise<void>;
  /** Sites waiting for the reader, the longest first. */
  waiting(): Promise<EngineWaiting[]>;
  /** Sites that do not answer now, with nothing for the reader to pass there. */
  stopped?(): Promise<EngineStopped[]>;
  /** Clears what this site left here (cookies, storage, a sign-in): it asks again next time. */
  forgetSite(host: string): Promise<void>;
  /** What the engine's own copies take on the disk, in bytes — covers, the chapters read online today, answers of sites; `clear`: they go first. */
  read?(clear?: boolean): Promise<number>;
}
/** One answer of the engine, as it passed: to `ask`, of this source, asked with `args`. */
export interface EngineAnswer { ask: keyof MangaEngine; sourceId: string; args: readonly unknown[]; answer: unknown }
const TOLD = new Set<PropertyKey>(['sources', 'popular', 'latest', 'search', 'filters', 'details', 'chapters', 'moved', 'removeRepo']);
const ears = new Set<(a: EngineAnswer) => void>(); let early: EngineAnswer[] | null = []; let feed = false;
/** Hears every answer that passes, whoever asked, after he has it: what the app learns by itself (names, tags) is learned
 *  here, and no screen has to think of it. Not told while reading in private, except of which sources there are. */
export function onEngineAnswer(f: (a: EngineAnswer) => void): () => void { ears.add(f); return () => { ears.delete(f); }; }
function hear(a: EngineAnswer): void {
  if (early && early.push(a) > 300) early.shift();
  if (!feed) { feed = true; setTimeout(() => { void import('./nameFeed').then((m) => { const l = early ?? []; early = null; ears.add(m.hearEngine); for (const x of l) m.hearEngine(x); }).catch(() => { feed = false; }); }, 1500); }
  for (const f of ears) try { f(a); } catch (e) { console.warn('manga', e); }
}
/** Whether it is the very list of before: its entries are shared by everybody (httpEngine.ts), so a list that came anew has others. */
export const sameSources = (a: readonly EngineSource[], b: readonly EngineSource[]): boolean => a === b || (a.length === b.length && a.every((s, i) => s === b[i]));
/** The engine with ears: the very promises it gives are handed on, so that nothing waits for what is learned from them. */
function listening(e: MangaEngine): MangaEngine {
  const made = new Map<PropertyKey, { from: unknown; f: unknown }>(); let known: readonly EngineSource[] = [], knownAt = 0;
  /** (Which sources there are is asked by nearly every screen, and is thousands long: it is told when it is another list than
   *  the last one, and once a day, since a source that is gone is forgotten in time.) */
  const news = (l: readonly EngineSource[] | null): boolean => { if (l?.length && sameSources(l, known) && Math.abs(Date.now() - knownAt) < 864e5) return false; known = [...(l ?? [])]; knownAt = Date.now(); return true; };
  return new Proxy(e, { get(t, k) {
    const from = Reflect.get(t, k, t) as unknown; if (typeof from !== 'function') return from; const had = made.get(k); if (had?.from === from) return had.f; const run = from as (...a: unknown[]) => unknown;
    const f = !TOLD.has(k) && !MINDED.has(k) ? run.bind(t) : (...args: unknown[]): unknown => {
      const p = run.apply(t, args); if (k === 'sources') { if (p instanceof Promise) p.then((l: EngineSource[] | null) => { if (!news(l)) return; const answer = known; after(k, args, answer); setTimeout(() => hear({ ask: k, sourceId: '', args, answer })); }, () => undefined); return p; }
      if (MINDED.has(k) && p instanceof Promise) p.then((v) => after(k, args, v), () => undefined); if (!TOLD.has(k) || getSettings().incognito) return p;
      // (Chapters that are as they were have been heard before.)
      if (p instanceof Promise) p.then((said: unknown) => { const look = k === 'moved' ? (said as EngineLook).items : null; if (look === undefined) return; setTimeout(() => hear({ ask: look ? 'chapters' : k as keyof MangaEngine, sourceId: String(args[0]), args: look ? args.slice(0, 2) : args, answer: look ?? said })); }, () => undefined); return p;
    }; made.set(k, { from, f }); return f;
  } });
}
const slot = globalThis as { __ktMangaEngine?: MangaEngine }; let eared: MangaEngine | undefined, lanes: ReturnType<typeof conduct> | undefined;
/** Where the engine is reached: its two shells put it there, the tests a made-up one. (Put back with its ears on, for
 *  whoever takes it from there.) With a lane: in the one line for all questions (conductor.ts); without one, straight. */
export function mangaEngine(lane?: Lane, o?: LaneOptions): MangaEngine | null {
  const e = slot.__ktMangaEngine; if (!e) return null; if (e !== eared) { slot.__ktMangaEngine = eared = listening(e); lanes = conduct(eared, { quiet: e }); } return lane ? lanes!(lane, o) : eared!;
}
