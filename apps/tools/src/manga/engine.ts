import { getSettings } from '../settings';
import { after, conduct, MINDED, type LaneOptions } from './conductor';
import type { Lane } from './pace';

export type EngineErrorKind = 'needs-page' | 'untrusted' | 'unsupported' | 'own-solver' | 'network' | 'limited' | 'locked' | 'gone' | 'source-error' | 'crashed' | 'no-engine';
export class EngineError extends Error {
  constructor(public kind: EngineErrorKind, message: string, public detail: { url?: string; ua?: string; retryAfter?: number; repo?: RepoFault; check?: EngineCheck; why?: 'refused' | 'country'; ended?: boolean; about?: 'package' | 'site' } = {}) { super(message); this.name = 'EngineError'; }
}

export interface EngineSource { id: string; name: string; lang: string; home: string; repo: string; pkg: string; version: number; warning: 'safe' | 'mixed' | 'adult'; ownServer: boolean; supported: boolean; why?: string; filters: boolean; prefs: boolean; latest: boolean; icon?: string; known?: boolean }
export interface EngineManga { sourceId: string; url: string; title: string; cover?: string; author?: string; artist?: string; description?: string; genres?: string[]; status?: string; altTitles?: string[];
  rating?: string; origin?: string; ids?: Partial<Record<'al' | 'mal' | 'mu' | 'mb' | 'kt', string>>; reading?: string;
  note?: string }
export type EngineWork = Pick<EngineManga, 'title' | 'note'>;
export interface EngineChapter { url: string; name: string; number?: number; volume?: string; scanlator?: string; at?: number; lang?: string; access?: 'open' | 'locked' | 'external'; pages?: number; note?: string }
export interface EnginePage { index: number; src: string }
export type EngineField =
  | { kind: 'header' | 'separator'; name: string }
  | { kind: 'select'; name: string; values: string[]; state: number }
  | { kind: 'text'; name: string; state: string }
  | { kind: 'check'; name: string; state: boolean }
  | { kind: 'tri'; name: string; state: 0 | 1 | 2 }
  | { kind: 'sort'; name: string; values: string[]; state: { index: number; ascending: boolean } | null }
  | { kind: 'group'; name: string; fields: EngineField[] };
export interface EnginePref { key: string; kind: 'text' | 'switch' | 'list' | 'multi'; title: string; summary?: string; values?: { value: string; label: string }[]; value: string | boolean | string[]; secret?: boolean; kept?: boolean }

export type RepoFault = 'not-a-repo' | 'no-answer' | 'unsigned' | 'key-changed';
export interface EngineRepo {
  id: string; name: string; url: string; builtIn: boolean; on: boolean;
  key: string;
  extensions: number; adult: number; only: number; onlyAdult: number;
  langs: string[]; ownServer?: boolean;
  at: number; error?: { kind: RepoFault; message: string };
}
export interface EngineRepoLook {
  url: string; name: string; key: string; extensions: number; adult: number; langs: string[];
  fresh: number; freshAdult: number;
  has?: string;
  replaces?: number; replacesAdult?: number; replaced?: string[];
}
export interface EngineCheck { kind: string; who: 'self' | 'person' | 'either'; asks: 'browser' | 'work' | 'tap' | 'tick' | 'pictures' | 'slide' | 'code' | 'hold' | 'other' }
export interface EngineWaiting { host: string; url: string; sourceIds: string[]; since: number; check?: EngineCheck }
export interface EngineStopped { host: string; why: 'limited' | 'locked' | 'country' | 'refused'; sourceIds: string[]; until?: number }
export interface PageWords {
  line: string; note: string; close: string; other?: string;
  step?: string; skip?: string;
}
export interface PageResult {
  passed: boolean; other?: boolean;
  chose?: 'skip' | 'stop';
  on?: string[];
}
export const MANGA_WAITING = 'mangaWaiting';

export interface EngineList { items: EngineManga[]; more: boolean }

export interface EngineLook { hash?: string; same?: boolean; items?: EngineChapter[] }
export interface MangaEngine {
  start(progress?: (part: number) => void): Promise<void>;
  stop(): Promise<void>;
  wipe?(): Promise<void>;
  sources(): Promise<EngineSource[]>;
  popular(sourceId: string, page: number, signal?: AbortSignal): Promise<EngineList>;
  latest(sourceId: string, page: number, signal?: AbortSignal): Promise<EngineList>;
  search(sourceId: string, q: string, page: number, filters?: EngineField[], signal?: AbortSignal): Promise<EngineList>;
  filters(sourceId: string): Promise<EngineField[]>;
  details(sourceId: string, url: string, signal?: AbortSignal, work?: EngineWork): Promise<EngineManga>;
  cover?(sourceId: string, url: string, signal?: AbortSignal): Promise<string>;
  chapters(sourceId: string, url: string, signal?: AbortSignal, work?: EngineWork): Promise<EngineChapter[]>;
  moved?(sourceId: string, url: string, known: string, signal?: AbortSignal, work?: EngineWork): Promise<EngineLook>;
  newest?(sourceId: string, page: number, signal?: AbortSignal): Promise<{ items: { url: string }[]; more: boolean }>;
  pages(sourceId: string, chapterUrl: string, signal?: AbortSignal, row?: EngineChapter): Promise<EnginePage[]>;
  prefs(sourceId: string): Promise<EnginePref[]>;
  setPref(sourceId: string, key: string, value: string | boolean | string[]): Promise<void>;
  openPage(sourceId: string, url: string, words?: PageWords): Promise<PageResult>;
  closePage?(): Promise<void>;
  repos(refresh?: boolean): Promise<EngineRepo[]>;
  lookRepo(url: string, signal?: AbortSignal): Promise<EngineRepoLook>;
  addRepo(url: string, key: string, replace?: boolean): Promise<EngineRepo>;
  removeRepo(id: string): Promise<void>;
  setRepo(id: string, set: { on: boolean }): Promise<void>;
  waiting(): Promise<EngineWaiting[]>;
  stopped?(): Promise<EngineStopped[]>;
  forgetSite(host: string): Promise<void>;
  read?(clear?: boolean): Promise<number>;
}
export interface EngineAnswer { ask: keyof MangaEngine; sourceId: string; args: readonly unknown[]; answer: unknown }
const TOLD = new Set<PropertyKey>(['sources', 'popular', 'latest', 'search', 'filters', 'details', 'chapters', 'moved', 'removeRepo']);
const ears = new Set<(a: EngineAnswer) => void>(); let early: EngineAnswer[] | null = []; let feed = false;
export function onEngineAnswer(f: (a: EngineAnswer) => void): () => void { ears.add(f); return () => { ears.delete(f); }; }
function hear(a: EngineAnswer): void {
  if (early && early.push(a) > 300) early.shift();
  if (!feed) { feed = true; setTimeout(() => { void import('./nameFeed').then((m) => { const l = early ?? []; early = null; ears.add(m.hearEngine); for (const x of l) m.hearEngine(x); }).catch(() => { feed = false; }); }, 1500); }
  for (const f of ears) try { f(a); } catch (e) { console.warn('manga', e); }
}
export const sameSources = (a: readonly EngineSource[], b: readonly EngineSource[]): boolean => a === b || (a.length === b.length && a.every((s, i) => s === b[i]));
function listening(e: MangaEngine): MangaEngine {
  const made = new Map<PropertyKey, { from: unknown; f: unknown }>(); let known: readonly EngineSource[] = [], knownAt = 0;
  const news = (l: readonly EngineSource[] | null): boolean => { if (l?.length && sameSources(l, known) && Math.abs(Date.now() - knownAt) < 864e5) return false; known = [...(l ?? [])]; knownAt = Date.now(); return true; };
  return new Proxy(e, { get(t, k) {
    const from = Reflect.get(t, k, t) as unknown; if (typeof from !== 'function') return from; const had = made.get(k); if (had?.from === from) return had.f; const run = from as (...a: unknown[]) => unknown;
    const f = !TOLD.has(k) && !MINDED.has(k) ? run.bind(t) : (...args: unknown[]): unknown => {
      const p = run.apply(t, args); if (k === 'sources') { if (p instanceof Promise) p.then((l: EngineSource[] | null) => { if (!news(l)) return; const answer = known; after(k, args, answer); setTimeout(() => hear({ ask: k, sourceId: '', args, answer })); }, () => undefined); return p; }
      if (MINDED.has(k) && p instanceof Promise) p.then((v) => after(k, args, v), () => undefined); if (!TOLD.has(k) || getSettings().incognito) return p;
      if (p instanceof Promise) p.then((said: unknown) => { const look = k === 'moved' ? (said as EngineLook).items : null; if (look === undefined) return; setTimeout(() => hear({ ask: look ? 'chapters' : k as keyof MangaEngine, sourceId: String(args[0]), args: look ? args.slice(0, 2) : args, answer: look ?? said })); }, () => undefined); return p;
    }; made.set(k, { from, f }); return f;
  } });
}
const slot = globalThis as { __ktMangaEngine?: MangaEngine }; let eared: MangaEngine | undefined, lanes: ReturnType<typeof conduct> | undefined;
export function mangaEngine(lane?: Lane, o?: LaneOptions): MangaEngine | null {
  const e = slot.__ktMangaEngine; if (!e) return null; if (e !== eared) { slot.__ktMangaEngine = eared = listening(e); lanes = conduct(eared, { quiet: e }); } return lane ? lanes!(lane, o) : eared!;
}
