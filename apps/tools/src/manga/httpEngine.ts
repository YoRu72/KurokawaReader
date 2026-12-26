import { APP_VERSION } from '../repo';
import { tellPorts } from './conductor';
import { chapterAt, chapterOf, toldOf } from './chapterAddress';
import { EngineError, MANGA_WAITING, type EngineChapter, type EngineCheck, type EngineErrorKind, type EngineList, type EngineLook, type EngineManga, type EngineRepo, type EngineSource, type EngineStopped, type EngineWaiting, type EngineWork, type MangaEngine, type PageResult, type PageWords } from './engine';
import { rightWork } from './rightWork';
import { setEngineRoom, shares } from './room';
import { noteCheck } from './siteCheck';
import { bareHost, siteOf } from './sites';
import { hushed } from './asks';

export interface Door { port: number; key: string }
export interface SitePage { url: string; ua: string; waits: boolean; sure?: boolean; passes?: string[]; check?: EngineCheck }
export interface Shell {
  open(o: { fetch: boolean; progress?: (part: number) => void; adult?: boolean }): Promise<Door>;
  told(adult: boolean): Promise<void>;
  close(): Promise<void>;
  wipe(): Promise<void>;
  page(p: SitePage, words: PageWords | undefined): Promise<PageResult>;
  closePage(): Promise<void>;
}

let adult: boolean | undefined;
const running = new Set<(on: boolean) => void>();
export function tellAdult(on: boolean): void { if (adult === on) return; adult = on; running.forEach((f) => f(on)); }
export function tellAgain(): void { const on = adult; if (on !== undefined) running.forEach((f) => f(on)); }

const GOOD = 10 * 60_000, WAIT = 30_000;
const HARMLESS = new Set(['sources', 'repos', 'popular', 'latest', 'search', 'filters', 'details', 'chapters', 'look', 'pages', 'cover', 'kept', 'clear', 'prefs', 'site', 'lookRepo', 'waiting', 'stopped', 'forgetSite', 'ahead', 'options']);
const NO_USE = new Set<EngineErrorKind>(['untrusted', 'unsupported', 'own-solver', 'crashed', 'gone']);
const sumOf = async (b: ArrayBuffer): Promise<string> => { try { return [...new Uint32Array(await crypto.subtle.digest('SHA-256', b))].join(); } catch { return ''; } };

interface Fault { error?: { kind: EngineErrorKind; message: string; detail?: EngineError['detail'] } }
const tell = (): void => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(MANGA_WAITING)); };

export function httpEngine(shell: Shell): MangaEngine {
  let door: Promise<Door> | null = null, at = '';
  let kept: { p: Promise<readonly EngineSource[]>; until: number } | null = null, last: readonly EngineSource[] = [], sum = '', version = '', changes = 0;
  const changed = (): void => { kept = null; changes++; };
  let asks: number[] = [], turn = 0, byWork = false;
  const doors = async (d: Door): Promise<void> => {
    const h = (await fetch(`http://127.0.0.1:${d.port}/health`, { headers: { 'x-key': d.key }, cache: 'no-store', signal: AbortSignal.timeout(3000) }).then((r) => r.json()).catch(() => null)) as { ports?: number[] | { ask?: number[] }; byWork?: boolean } | null; byWork = !!h?.byWork;
    asks = Array.isArray(h?.ports) ? h.ports.slice(0, 3) : h?.ports?.ask ?? []; tellPorts(asks.length);
  };
  const open = (o: { fetch: boolean; progress?: (part: number) => void }): Promise<Door> => {
    const d = shell.open({ ...o, adult }).then(async (x) => { const now = `${x.port} ${x.key}`; if (now !== at) { kept = null; version = ''; at = now; void send(x, 'options', bounds()).catch(() => undefined); } await doors(x); return x; }); door = d; older = false; d.catch(() => { if (door === d) door = null; }); return d;
  };
  const bounds = (): { room: { pages: number; covers: number } } => { const { pages, covers } = shares(); return { room: { pages, covers } }; };
  const send = (d: Door, path: string, body: unknown, signal?: AbortSignal): Promise<Response> => fetch(`http://127.0.0.1:${LINED.has(path) && asks.length ? asks[turn++ % asks.length] : d.port}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': d.key }, body: JSON.stringify(body ?? {}), signal, cache: 'no-store' });
  const waits = new Map<string, string>();
  const LINED = new Set(['popular', 'latest', 'search', 'filters', 'details', 'chapters', 'pages', 'cover', 'look']), ended = (e: unknown): EngineError => new EngineError('crashed', String((e as Error)?.message ?? e), { ended: true });
  const waitsFor = (id: string, host: string): void => { const had = [...waits.values()].includes(host); waits.set(id, host); if (!had) tell(); };
  const waitsNot = (id: string): void => { const host = waits.get(id); if (host === undefined) return; waits.delete(id); if (![...waits.values()].includes(host)) tell(); };

  async function ask<T>(path: string, body?: { sourceId?: string } & Record<string, unknown>, signal?: AbortSignal, read?: (r: Response) => Promise<T>): Promise<T> {
    if (HARMLESS.has(path)) return put(path, body, signal, read); try { return await put(path, body, signal, read); } finally { changed(); }
  }
  async function put<T>(path: string, body?: { sourceId?: string } & Record<string, unknown>, signal?: AbortSignal, read?: (r: Response) => Promise<T>): Promise<T> {
    signal?.throwIfAborted(); if (LINED.has(path) && hushed()) body = { ...body, calm: true };
    const mine = door ?? open({ fetch: false }), d = await mine; let r: Response;
    try { r = await send(d, path, body, signal); }
    catch (e) {
      if (signal?.aborted) throw e; if (LINED.has(path)) { if (door === mine) { door = null; asks = []; } throw ended(e); }
      const again = await open({ fetch: false }); if (again.port === d.port && again.key === d.key) throw new EngineError('crashed', String((e as Error).message ?? e));
      try { r = await send(again, path, body, signal); } catch (x) { if (signal?.aborted) throw x; throw new EngineError('crashed', String((x as Error).message ?? x)); }
    }
    const said = (await (r.ok && read ? read(r) : r.json() as Promise<T>).catch((e: unknown) => { if (signal?.aborted) throw e; if (r.ok) throw ended(e); return {}; })) as T & Fault; const id = body?.sourceId;
    if (r.ok) { if (id && path !== 'site' && path !== 'cover') waitsNot(id); return said; }
    const f = said.error; const err = new EngineError(f?.kind ?? 'crashed', f?.message ?? `HTTP ${r.status}`, f ? f.detail ?? {} : { ended: true });
    if (err.kind === 'needs-page') { noteCheck(err.detail.url ?? '', err.detail.check); if (id) waitsFor(id, siteOf(err.detail.url ?? '')); }
    if (id && err.detail.about === 'package' && NO_USE.has(err.kind) && last.some((s) => s.id === id && s.supported)) changed();
    throw err;
  }
  async function askSources(): Promise<readonly EngineSource[]> {
    const had = last;
    return ask('sources', { have: version }, undefined, async (r) => {
      const raw = await r.arrayBuffer(), now = await sumOf(raw); if (now && now === sum) return last;
      const said = JSON.parse(new TextDecoder().decode(raw)) as EngineSource[] | { version?: string; sources?: EngineSource[] }; if (!Array.isArray(said) && !said.sources) return had;
      const l = Array.isArray(said) ? said : said.sources!; for (const s of l) Object.freeze(s); last = l; sum = Array.isArray(said) ? now : ''; version = Array.isArray(said) ? '' : said.version ?? ''; return l;
    });
  }
  function copy(): Promise<readonly EngineSource[]> {
    if (kept && Date.now() < kept.until) return kept.p; const from = changes, mine = { p: askSources(), until: Date.now() + WAIT }; kept = mine;
    mine.p.then((l) => { if (l.length && changes === from && (!kept || kept === mine)) { mine.until = Date.now() + GOOD; kept = mine; } else if (kept === mine) kept = null; }, () => { if (kept === mine) kept = null; });
    return mine.p;
  }
  let shelf = '', looking: Promise<unknown> | null = null;
  const repos = async (refresh?: boolean): Promise<EngineRepo[]> => {
    const p = ask<EngineRepo[]>('repos', { refresh: !!refresh }); if (!refresh) looking = p.catch(() => undefined);
    try { const l = await p, now = JSON.stringify(l.map((r) => [r.id, r.on, r.at, r.key, r.extensions, r.error?.kind])); if (now !== shelf) { shelf = now; changed(); } return l; } finally { if (refresh) changed(); }
  };
  const works = new Map<string, EngineWork>(), rows = new Map<string, EngineChapter>();
  const note = <T>(m: Map<string, T>, most: number, at: string, v: T): void => { m.delete(at); m.set(at, v); if (m.size > most) m.delete(m.keys().next().value!); };
  const noteWork = (id: string, w: Pick<EngineManga, 'url'> & EngineWork): void => note(works, 1000, `${id}|${w.url}`, { title: w.title, ...(w.note ? { note: w.note } : {}) });
  const noteRows = <T extends EngineChapter[] | undefined>(id: string, l: T): T => { l?.slice(0, 3000).forEach((c) => note(rows, 3000, `${id}|${c.url}`, c)); return l; };
  const told = (sourceId: string, url: string): Partial<EngineWork> => works.get(`${sourceId}|${url}`) ?? {};
  const hint = (id: string, url: string, w: EngineWork | undefined): void => { if (w) noteWork(id, { ...w, ...told(id, url), url }); };
  const noted = (sourceId: string) => (l: EngineList): EngineList => { l.items?.forEach((w) => noteWork(sourceId, w)); return l; };
  const list = (path: string) => (sourceId: string, page: number, signal?: AbortSignal) => ask<EngineList>(path, { sourceId, page }, signal).then(noted(sourceId));
  let older = false; const look = async <T>(body: { sourceId: string } & Record<string, unknown>, signal: AbortSignal | undefined, or: () => Promise<T>): Promise<T> => {
    if (!older) try { return await ask<T>('look', body, signal); } catch (e) { if (!/^no such question/.test((e as Error).message ?? '')) throw e; older = true; } return or();
  };
  const right = rightWork({ chapters: (sourceId, url, signal) => ask('chapters', { sourceId, url, ...told(sourceId, url) }, signal), pages: (sourceId, chapterUrl, signal, note, of) => { const c = rows.get(`${sourceId}|${of !== undefined ? chapterOf(chapterUrl, of) : chapterUrl}`); return ask('pages', { sourceId, chapterUrl, ...(note ? { note } : {}), ...(of !== undefined ? { of } : {}), ...(c ? { row: { ...c, url: chapterUrl } } : {}) }, signal); }, byWork: async () => { await (door ?? open({ fetch: false })); return byWork; } });
  running.add((on) => {
    changed(); if (!door) { void shell.told(on).catch(() => undefined); return; }
    const told = door.then(() => shell.open({ fetch: false, adult: on })).then(async (d) => { await send(d, 'options', { adult: on }).catch(() => undefined); changed(); return d; });
    door = told; told.catch(() => { if (door === told) door = null; });
  });

  return {
    async start(progress) { await (door ?? open({ fetch: true, progress })); },
    async stop() { door = null; changed(); await shell.close(); changed(); },
    async wipe() { door = null; changed(); await shell.wipe(); setEngineRoom(0); changed(); waits.clear(); works.clear(); rows.clear(); tell(); },
    async sources() { await looking; return [...await copy()]; },
    popular: list('popular'),
    latest: list('latest'),
    search: (sourceId, q, page, filters, signal) => ask<EngineList>('search', { sourceId, q, page, filters }, signal).then(noted(sourceId)),
    filters: (sourceId) => ask('filters', { sourceId }),
    async details(sourceId, url, signal, work) { hint(sourceId, url, work); const w = await ask<EngineManga>('details', { sourceId, url, ...told(sourceId, url) }, signal); noteWork(sourceId, { ...w, url }); return w; },
    cover: (sourceId, url, signal) => ask('cover', { sourceId, url }, signal),
    async chapters(sourceId, url, signal, work) { hint(sourceId, url, work); return noteRows(sourceId, await right.chapters(sourceId, url, signal)); },
    pages(sourceId, chapterUrl, signal, row) { if (row && !rows.has(`${sourceId}|${chapterUrl}`)) noteRows(sourceId, [{ ...row, url: chapterUrl }]); return right.pages(sourceId, chapterUrl, signal); },
    async moved(sourceId, url, known, signal, work) {
      hint(sourceId, url, work); const l = await look<EngineLook>({ sourceId, url, known, ...told(sourceId, url) }, signal, async () => ({ items: await right.chapters(sourceId, url, signal) }));
      return l.items ? { ...l, items: noteRows(sourceId, toldOf(l.items, url)) } : l;
    },
    newest: async (sourceId, page, signal) => { const l = await look<{ urls?: string[]; items?: { url: string }[]; more?: boolean }>({ sourceId, page }, signal, () => ask<EngineList>('latest', { sourceId, page }, signal)); return { items: l.urls ? l.urls.map((url) => ({ url })) : l.items ?? [], more: !!l.more }; },
    prefs: (sourceId) => ask('prefs', { sourceId }),
    async setPref(sourceId, key, value) { await ask('setPref', { sourceId, key, value }); },
    async openPage(sourceId, url, words) {
      const at = chapterAt(url), site = await ask<SitePage>('site', { sourceId, url: at.url, ...(at.of !== undefined ? { of: at.of } : {}) }); noteCheck(site.url, site.check); const r = await shell.page(site, words);
      if (r.passed) { const host = siteOf(site.url); for (const [id, h] of [...waits]) if (id === sourceId || h === host) waits.delete(id); tell(); }
      return r;
    },
    closePage: () => shell.closePage(),
    repos,
    lookRepo: (url, signal) => ask('lookRepo', { url }, signal),
    addRepo: (url, key, replace) => ask('addRepo', { url, key, replace }),
    async removeRepo(id) { await ask('removeRepo', { id }); },
    async setRepo(id, set) { await ask('setRepo', { id, on: set.on }); },
    waiting: () => ask<EngineWaiting[]>('waiting'),
    stopped: () => ask<EngineStopped[]>('stopped'),
    async forgetSite(host) { await ask('forgetSite', { host }); for (const [id, h] of [...waits]) if (h === siteOf(host)) waits.delete(id); tell(); },
    read: async (clear) => { await ask('options', bounds()); if (clear) await ask('clear'); return Object.values(await ask<Record<string, number>>('kept')).reduce((a, n) => a + n, 0); },
  };
}

interface Desk {
  mangaStart(o: { ua: string; version: string; code: number; adult?: boolean; again?: boolean; told?: boolean }): Promise<Door>; mangaStop(o?: { wipe?: boolean }): Promise<void>;
  mangaPage(o: SitePage & { line: string; top: number }): Promise<{ passed: boolean; on?: string[] }>; mangaPageClose(): Promise<void>;
}
export const codeOf = (v: string): number => { const [a = 0, b = 0, c = 0] = v.split(/[.-]/).map((x) => parseInt(x, 10) || 0); return a * 10000 + b * 100 + c; };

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
      const again = often && fetch;
      try { const d = await desk.mangaStart({ ua: navigator.userAgent, version: APP_VERSION, code: codeOf(APP_VERSION), adult, ...(again ? { again } : {}) }); often = false; return d; }
      catch (e) { const why = String((e as Error).message ?? e); if (why === 'noPack') pack.lost(); often = why === 'tooOften'; const off = why === 'noPack' || often; throw new EngineError(off ? 'no-engine' : 'crashed', why, off ? {} : { ended: true }); }
    },
    async told(adult) { await desk.mangaStart({ ua: navigator.userAgent, version: APP_VERSION, code: codeOf(APP_VERSION), adult, told: true }); },
    close: () => desk.mangaStop(),
    wipe: () => desk.mangaStop({ wipe: true }),
    async page(p, words) {
      const { pageBar } = await import('./pageBar'); const bar = pageBar(bareHost(p.url), words, () => void desk.mangaPageClose());
      try { const r = await desk.mangaPage({ ...p, line: words?.line ?? '', top: Math.round(bar.bottom() * devicePixelRatio) }); return { ...r, ...bar.chose() }; }
      finally { bar.close(); }
    },
    closePage: () => desk.mangaPageClose(),
  };
}
