// The engine as the page reaches it: a server on 127.0.0.1 that answers the questions of engine.ts (core/kt-manga,
// EngineServer.kt), the same on a computer and on a phone. What differs is how it is fetched, started and how a site's
// page is shown: that is its `Shell`. The computer's is here (desktop-tauri manga.rs).
import { APP_VERSION } from '../repo';
import { tellPorts } from './conductor';
import { EngineError, MANGA_WAITING, type EngineCheck, type EngineErrorKind, type EngineStopped, type EngineWaiting, type MangaEngine, type PageResult, type PageWords } from './engine';
import { noteCheck } from './siteCheck';
import { bareHost, siteOf } from './sites';

export interface Door { port: number; key: string }
/** A site's page as it is to be shown: `ua` is what the refused request called itself, `waits` whether the site refused one.
 *  How the shell knows that the reader is through: `sure`, a page of the site that loads as it should is the site's own;
 *  otherwise a new cookie that begins like one of `passes`, or the engine asks the site once more (`/again`). */
export interface SitePage { url: string; ua: string; waits: boolean; sure?: boolean; passes?: string[]; check?: EngineCheck }
export interface Shell {
  /** Starts it, or answers with the one that runs. `fetch`: its pack may be fetched first (`progress`: 0–1). */
  open(o: { fetch: boolean; progress?: (part: number) => void; adult?: boolean }): Promise<Door>;
  /** The switch for adults, said to what runs without the page (its downloads) and kept for when it is started without it. Starts nothing. */
  told(adult: boolean): Promise<void>;
  close(): Promise<void>;
  /** Ended, and everything it has kept gone with it — extensions, what sites left, the reader's repositories — but for the chapters that were downloaded. */
  wipe(): Promise<void>;
  /** Shown until the reader closes it, or the site has let them through; its cookies are the engine's by then. */
  page(p: SitePage, words: PageWords | undefined): Promise<PageResult>;
  closePage(): Promise<void>;
}

let adult: boolean | undefined;
const running = new Set<(on: boolean) => void>();
/** Whether the reader sees what is for adults: a few sources ask (policy.ts says it, at its start and when it changes). */
export function tellAdult(on: boolean): void { if (adult === on) return; adult = on; running.forEach((f) => f(on)); }
/** Said although nothing has changed since: the page has only just learned of an engine that may run already. */
export function tellAgain(): void { const on = adult; if (on !== undefined) running.forEach((f) => f(on)); }

interface Fault { error?: { kind: EngineErrorKind; message: string; detail?: EngineError['detail'] } }
const tell = (): void => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(MANGA_WAITING)); };

export function httpEngine(shell: Shell): MangaEngine {
  let door: Promise<Door> | null = null;
  /** Its doors for questions, taken in turn: a page keeps six connections to each. (An older engine names none.) It is
   *  open when they are known: else what was asked first would crowd at one of them. */
  let asks: number[] = [], turn = 0;
  const doors = async (d: Door): Promise<void> => {
    const h = (await fetch(`http://127.0.0.1:${d.port}/health`, { headers: { 'x-key': d.key }, cache: 'no-store', signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => null)) as { ports?: number[] | { ask?: number[] } } | null;
    asks = Array.isArray(h?.ports) ? h.ports.slice(0, 3) : h?.ports?.ask ?? []; tellPorts(asks.length);
  };
  const open = (o: { fetch: boolean; progress?: (part: number) => void }): Promise<Door> => {
    const d = shell.open({ ...o, adult }).then(async (x) => { await doors(x); return x; }); door = d; d.catch(() => { if (door === d) door = null; }); return d;
  };
  const send = (d: Door, path: string, body: unknown, signal?: AbortSignal): Promise<Response> => fetch(`http://127.0.0.1:${LINED.has(path) && asks.length ? asks[turn++ % asks.length] : d.port}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': d.key }, body: JSON.stringify(body ?? {}), signal, cache: 'no-store' });
  // (Which sources a site keeps waiting, by what they were answered: the pages that show it are told when that changes. A
  // site, not a host: its pictures often come from another one, and one pass opens both.)
  const waits = new Map<string, string>();
  // (What the conductor asks is asked again by it, once, together with all that ran: only it knows who still waits.)
  const LINED = new Set(['popular', 'latest', 'search', 'filters', 'details', 'chapters', 'pages', 'cover']), ended = (e: unknown): EngineError => new EngineError('crashed', String((e as Error)?.message ?? e), { ended: true });
  const waitsFor = (id: string, host: string): void => { const had = [...waits.values()].includes(host); waits.set(id, host); if (!had) tell(); };
  const waitsNot = (id: string): void => { const host = waits.get(id); if (host === undefined) return; waits.delete(id); if (![...waits.values()].includes(host)) tell(); };

  async function ask<T>(path: string, body?: { sourceId?: string } & Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const mine = door ?? open({ fetch: false }), d = await mine; let r: Response;
    try { r = await send(d, path, body, signal); }
    catch (e) {
      if (signal?.aborted) throw e; if (LINED.has(path)) { if (door === mine) { door = null; asks = []; } throw ended(e); }
      // (It has ended on its own: started again, once.)
      const again = await open({ fetch: false }); if (again.port === d.port && again.key === d.key) throw new EngineError('crashed', String((e as Error).message ?? e));
      try { r = await send(again, path, body, signal); } catch (x) { if (signal?.aborted) throw x; throw new EngineError('crashed', String((x as Error).message ?? x)); }
    }
    const said = (await r.json().catch((e: unknown) => { if (signal?.aborted) throw e; if (r.ok) throw ended(e); return {}; })) as T & Fault; const id = body?.sourceId;
    if (r.ok) { if (id && path !== 'site' && path !== 'cover') waitsNot(id); return said; }
    const f = said.error; const err = new EngineError(f?.kind ?? 'crashed', f?.message ?? `HTTP ${r.status}`, f ? f.detail ?? {} : { ended: true });
    if (err.kind === 'needs-page') { noteCheck(err.detail.url ?? '', err.detail.check); if (id) waitsFor(id, siteOf(err.detail.url ?? '')); }
    throw err;
  }
  const list = (path: string) => (sourceId: string, page: number, signal?: AbortSignal) => ask<{ items: []; more: boolean }>(path, { sourceId, page }, signal);
  // (What is asked next waits until the engine knows: it runs nothing of a source for adults while they are switched off.
  // The shell hears it too: a phone starts the engine for a download without the page, as it was started last.)
  running.add((on) => {
    if (!door) { void shell.told(on).catch(() => undefined); return; }
    const told = door.then(() => shell.open({ fetch: false, adult: on })).then(async (d) => { await send(d, 'options', { adult: on }).catch(() => undefined); return d; });
    door = told; told.catch(() => { if (door === told) door = null; });
  });

  return {
    async start(progress) { await (door ?? open({ fetch: true, progress })); },
    async stop() { door = null; await shell.close(); },
    async wipe() { door = null; await shell.wipe(); waits.clear(); tell(); },
    sources: () => ask('sources'),
    popular: list('popular'),
    latest: list('latest'),
    search: (sourceId, q, page, filters, signal) => ask('search', { sourceId, q, page, filters }, signal),
    filters: (sourceId) => ask('filters', { sourceId }),
    details: (sourceId, url, signal) => ask('details', { sourceId, url }, signal),
    cover: (sourceId, url, signal) => ask('cover', { sourceId, url }, signal),
    chapters: (sourceId, url, signal) => ask('chapters', { sourceId, url }, signal),
    pages: (sourceId, chapterUrl, signal) => ask('pages', { sourceId, chapterUrl }, signal),
    prefs: (sourceId) => ask('prefs', { sourceId }),
    async setPref(sourceId, key, value) { await ask('setPref', { sourceId, key, value }); },
    async openPage(sourceId, url, words) {
      const site = await ask<SitePage>('site', { sourceId, url }); noteCheck(site.url, site.check); const r = await shell.page(site, words);
      if (r.passed) { const host = siteOf(site.url); for (const [id, h] of [...waits]) if (id === sourceId || h === host) waits.delete(id); tell(); }
      return r;
    },
    closePage: () => shell.closePage(),
    repos: (refresh) => ask('repos', { refresh: !!refresh }),
    lookRepo: (url, signal) => ask('lookRepo', { url }, signal),
    addRepo: (url, key, replace) => ask('addRepo', { url, key, replace }),
    async removeRepo(id) { await ask('removeRepo', { id }); },
    async setRepo(id, set) { await ask('setRepo', { id, on: set.on }); },
    waiting: () => ask<EngineWaiting[]>('waiting'),
    stopped: () => ask<EngineStopped[]>('stopped'),
    async forgetSite(host) { await ask('forgetSite', { host }); for (const [id, h] of [...waits]) if (h === siteOf(host)) waits.delete(id); tell(); },
  };
}

/* ---------- the computer's ---------- */
interface Desk {
  mangaStart(o: { ua: string; version: string; code: number; adult?: boolean; again?: boolean; told?: boolean }): Promise<Door>; mangaStop(o?: { wipe?: boolean }): Promise<void>;
  mangaPage(o: SitePage & { line: string; top: number }): Promise<{ passed: boolean; on?: string[] }>; mangaPageClose(): Promise<void>;
}
/** «0.28.3» as the number extensions compare: 2803. */
export const codeOf = (v: string): number => { const [a = 0, b = 0, c = 0] = v.split(/[.-]/).map((x) => parseInt(x, 10) || 0); return a * 10000 + b * 100 + c; };

/** The pack, or a newer one of this release: looked for once in a run of the app, or again when it was `lost`. */
export function packFetcher(): { get(progress?: (part: number) => void): Promise<void>; lost(): void } {
  let looked = false;
  async function get(progress?: (part: number) => void): Promise<void> {
    if (looked) return; const { packsToFetch, fetchPacks } = await import('../packs');
    try { const l = await packsToFetch(['manga']); if (l.length) await fetchPacks(l, (_, done, total) => progress?.(total ? Math.min(1, done / total) : 0)); looked = true; }
    catch (e) { const why = String((e as Error).message ?? e); throw why === 'cancelled' ? new DOMException(why, 'AbortError') : new EngineError('network', why); }
  }
  return { get, lost: () => { looked = false; } };
}
export function deskShell(desk: Desk): Shell {
  const pack = packFetcher(); let often = false;
  return {
    async open({ fetch, progress, adult }) {
      if (fetch) await pack.get(progress);
      // (It has ended by itself over and over and is left alone: started again only when the reader asks for it.)
      const again = often && fetch;
      try { const d = await desk.mangaStart({ ua: navigator.userAgent, version: APP_VERSION, code: codeOf(APP_VERSION), adult, ...(again ? { again } : {}) }); often = false; return d; }
      catch (e) { const why = String((e as Error).message ?? e); if (why === 'noPack') pack.lost(); often = why === 'tooOften'; const off = why === 'noPack' || often; throw new EngineError(off ? 'no-engine' : 'crashed', why, off ? {} : { ended: true }); }
    },
    async told(adult) { await desk.mangaStart({ ua: navigator.userAgent, version: APP_VERSION, code: codeOf(APP_VERSION), adult, told: true }); },
    close: () => desk.mangaStop(),
    wipe: () => desk.mangaStop({ wipe: true }),
    async page(p, words) {
      // (The site's page is a window of its own over the app's: what the app has to say stands above it.)
      const { pageBar } = await import('./pageBar'); const bar = pageBar(bareHost(p.url), words, () => void desk.mangaPageClose());
      try { const r = await desk.mangaPage({ ...p, line: words?.line ?? '', top: Math.round(bar.bottom() * devicePixelRatio) }); return { ...r, ...bar.chose() }; }
      finally { bar.close(); }
    },
    closePage: () => desk.mangaPageClose(),
  };
}
