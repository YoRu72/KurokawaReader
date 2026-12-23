// What the section asks of the engine that runs the sources, the same on Android and Windows: a server on 127.0.0.1 with a
// key made for the session. Pages and covers are addresses on that server, fetched through the source's own client.
// The engine's side is core/kt-manga; tests answer with tests/helpers/mangaFake.cjs.

/** `needs-page`: the site wants to see the reader's own browser — the page is shown and the reader passes it; never the app. */
export type EngineErrorKind = 'needs-page' | 'untrusted' | 'unsupported' | 'own-solver' | 'network' | 'limited' | 'locked' | 'gone' | 'source-error' | 'crashed' | 'no-engine';
export class EngineError extends Error {
  constructor(public kind: EngineErrorKind, message: string, public detail: { url?: string; ua?: string; retryAfter?: number } = {}) { super(message); this.name = 'EngineError'; }
}

export interface EngineSource { id: string; name: string; lang: string; home: string; repo: string; pkg: string; version: number; warning: 'safe' | 'mixed' | 'adult'; ownServer: boolean; supported: boolean; why?: string; filters: boolean; prefs: boolean; latest: boolean }
export interface EngineManga { sourceId: string; url: string; title: string; cover?: string; author?: string; artist?: string; description?: string; genres?: string[]; status?: string; altTitles?: string[] }
export interface EngineChapter { url: string; name: string; number?: number; volume?: string; scanlator?: string; at?: number; lang?: string; access?: 'open' | 'locked' | 'external'; /** Few sources say. */ pages?: number }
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
export interface EnginePref { key: string; kind: 'text' | 'switch' | 'list' | 'multi'; title: string; summary?: string; values?: { value: string; label: string }[]; value: string | boolean | string[] }
export interface EngineList { items: EngineManga[]; more: boolean }

export interface MangaEngine {
  /** Fetches the engine the first time (`progress`: 0–1), starts it, and answers when it is ready. */
  start(progress?: (part: number) => void): Promise<void>;
  stop(): Promise<void>;
  sources(): Promise<EngineSource[]>;
  popular(sourceId: string, page: number, signal?: AbortSignal): Promise<EngineList>;
  latest(sourceId: string, page: number, signal?: AbortSignal): Promise<EngineList>;
  search(sourceId: string, q: string, page: number, filters?: EngineField[], signal?: AbortSignal): Promise<EngineList>;
  filters(sourceId: string): Promise<EngineField[]>;
  details(sourceId: string, url: string, signal?: AbortSignal): Promise<EngineManga>;
  chapters(sourceId: string, url: string, signal?: AbortSignal): Promise<EngineChapter[]>;
  pages(sourceId: string, chapterUrl: string, signal?: AbortSignal): Promise<EnginePage[]>;
  prefs(sourceId: string): Promise<EnginePref[]>;
  setPref(sourceId: string, key: string, value: string | boolean | string[]): Promise<void>;
  /** Shows the site's page to the reader; answers when they close it. */
  openPage(sourceId: string, url: string): Promise<void>;
}
