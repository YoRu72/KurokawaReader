// A site that wants to see that its reader is a person. The app never passes such a check: it does not solve, click, script,
// hide or time anything on it, and says nothing to the site about it. What it does is about the order of things:
//   · other extensions answer first, and nothing waits for the site (`firstAnswer`);
//   · its page is shown only for what the reader has just tapped, when nobody else has it — one page, never two;
//   · once the reader has come through, the call they made is made again, once. Refused again, the page is not shown by
//     itself a second time: they choose (views/manga/sitePage.ts);
//   · refused twice though they passed, the site is left alone for a day, and its page is offered in the browser.
// Work in the background has no way in here: it notes that the site waits, and goes on elsewhere.
// What is known is kept per site (manga/sites.ts): one pass is good for every source that stands on it (manga/passes.ts).
import { MANGA_WAITING, type EngineCheck, type EngineError, type EngineSource, type EngineWaiting, type MangaEngine, type PageResult, type PageWords } from './engine';
import { bareHost, reaches, siteOf } from './sites';

export const wantsPage = (e: unknown): boolean => (e as Partial<EngineError>)?.kind === 'needs-page';

/* ---------- what is known of a site (of this device: never in a backup) ---------- */
const KEY = 'kt.cache.mangaSites'; const DAY = 86_400_000;
interface Known { /** The reader came through at this time, and the site has kept it so far. */ ok?: number; /** Refused, though the reader came through: how often, and when last. */ no?: number; noAt?: number; /** Left alone until then. */ rest?: number; /** How far a pass reaches here, where that is known: `.site.example`, or one host of it. */ on?: string[] }
const all = (): Record<string, Known> => { try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, Known>) : {}; } catch { return {}; } };
function put(host: string, k: Known | null): void { const j = all(); if (k) j[host] = k; else delete j[host]; try { localStorage.setItem(KEY, JSON.stringify(j)); } catch { /* only a hint is lost */ } }
/** Under which name an address is known: its site, or its own host where the site's pass is known not to reach it.
 *  Many are asked with one look at what is kept: `const key = siteKeys(); list.map((s) => key(s.home))`. */
export function siteKeys(): (address: string) => string { const k = all(); return (address) => {
  const h = bareHost(address), s = siteOf(h), on = k[s]?.on; if (!on?.length) return s; const d = on.find((x) => reaches(x, h)); if (!d) return h;
  // (A pass of one host below is not the site's own: `site.example` itself still waits, and must not share its name.)
  return on.some((x) => reaches(x, s)) ? s : bareHost(d.replace(/^\./, '')); }; }
export const siteKey = (address: string): string => siteKeys()(address);
const known = (address: string): Known | undefined => all()[siteKey(address)];
/** When the reader passed this site's check, as long as it has not asked again. */
export const passedAt = (address: string): number | undefined => known(address)?.ok;
export const restsUntil = (address: string, now = Date.now()): number | undefined => { const r = known(address)?.rest; return r && r > now ? r : undefined; };
/** The site asks again: what was kept has run out. */
export function noteWaits(address: string): void { const k = known(address); if (k?.ok) put(siteKey(address), { ...k, ok: undefined }); }
/** The domains the pass was given for, as the engine could tell. */
export function noteReach(address: string, on?: string[]): void { const s = siteOf(address), far = on?.filter((d) => siteOf(d.replace(/^\./, '')) === s); if (far?.length) put(s, { ...all()[s], on: far }); }
/** The reader came through, and the site kept its word. */
export function notePass(address: string, now = Date.now()): void { const key = siteKey(address); put(key, { ok: now, on: all()[key]?.on }); }
/** The site let this host in and still refuses another one of its own: a pass reaches no further than its host. */
export function noteNarrow(address: string): void { const h = bareHost(address), s = siteOf(h); put(s, { ...all()[s], on: [h], ...(h === s ? {} : { ok: undefined }) }); }
/** Refused though the reader came through; the second time (within a day) it is left alone for a day, and then no longer waits for them. */
export function noteNo(address: string, now = Date.now()): Known { const key = siteKey(address), was = all()[key]; const k: Known = { no: (was?.no && now - (was.noAt ?? now) < DAY ? was.no : 0) + 1, noAt: now, on: was?.on }; if (k.no! >= 2) { k.no = 0; k.rest = now + DAY; } put(key, k); if (k.rest && typeof window !== 'undefined') window.dispatchEvent(new Event(MANGA_WAITING)); return k; }
/** «Forget this site», or «Try again» on one that rests: every host of it. */
export const forgetKnown = (address: string): void => { const s = siteOf(address); for (const h of Object.keys(all())) if (siteOf(h) === s) put(h, null); };

/* ---------- which check it was ---------- */
/** By site, as long as the app runs: what is said around a site's page goes by it (checkWords.ts). */
const checks = new Map<string, EngineCheck>();
export function noteCheck(address: string, c: EngineCheck | undefined): void { const s = siteOf(address); if (c && s) checks.set(s, c); }
export const checkAt = (address: string): EngineCheck | undefined => checks.get(siteOf(address));

/** The reader opens the site themselves: it is no longer left alone. A pass that it keeps stays known. */
export const wake = (address: string): void => { const key = siteKey(address), k = all()[key]; if (k?.no || k?.rest) put(key, k.ok || k.on ? { ok: k.ok, on: k.on } : null); };

/* ---------- others first ---------- */
export type Got<S, T> = { from: S; got: T } | { waiting: { source: S; error: EngineError }[]; failed: { source: S; error: unknown }[] };
/** Asks those that have what was tapped one after another, those whose site waits or rests last (a site that refused one
 *  source refuses its others as well); the first answer is taken. No page is ever opened from here. */
export async function firstAnswer<S extends Pick<EngineSource, 'id' | 'home'>, T>(have: readonly S[], call: (s: S) => Promise<T>, waits: readonly Pick<EngineWaiting, 'host' | 'sourceIds'>[] = [], signal?: AbortSignal): Promise<Got<S, T>> {
  const key = siteKeys(); const late = new Set(waits.flatMap((w) => w.sourceIds)), shut = new Set(waits.map((w) => key(w.host))); const behind = (s: S): number => (restsUntil(s.home) ? 2 : late.has(s.id) || shut.has(key(s.home)) ? 1 : 0);
  const waiting: { source: S; error: EngineError }[] = [], failed: { source: S; error: unknown }[] = [];
  for (const source of have.map((s, i) => ({ s, i, b: behind(s) })).sort((a, b) => a.b - b.b || a.i - b.i).map((x) => x.s)) {
    signal?.throwIfAborted();
    try { return { from: source, got: await call(source) }; }
    catch (error) { if (signal?.aborted || (error as Error)?.name === 'AbortError') throw error; if (wantsPage(error)) { noteWaits(source.home); waiting.push({ source, error: error as EngineError }); } else failed.push({ source, error }); }
  }
  return { waiting, failed };
}

/* ---------- the page, for what was tapped ---------- */
export type Through<T> = { got: T } | { /** The reader closed the page; the site still refuses; it is left alone for a day; another extension was chosen on the page. */ stop: 'closed' | 'refused' | 'rests' | 'other' };
let open = false;
/** One page is on the screen at a time, whoever asks. */
export const pageOpen = (): boolean => open;
/** The only way to a site's page: from a tap of the reader's. Null: another one is on the screen. */
export async function showPage(engine: Pick<MangaEngine, 'openPage'>, sourceId: string, url: string, words?: PageWords): Promise<PageResult | null> {
  if (open) return null; open = true; try { return (await engine.openPage(sourceId, url, words)) ?? { passed: false }; } finally { open = false; }
}
/** Told when the reader has come through and the site answered: what else waited for it goes on (manga/passes.ts). */
let then: ((address: string) => void) | null = null;
export const whenThrough = (f: (address: string) => void): void => { then = f; };
/** Shows the site's page once and makes the call again once. Any other fault of that call is the caller's. */
export async function through<T>(o: { engine: Pick<MangaEngine, 'openPage'>; sourceId: string; url: string; words?: PageWords; call: () => Promise<T>; now?: () => number }): Promise<Through<T>> {
  const now = o.now ?? Date.now; if (open) return { stop: 'closed' }; if (restsUntil(o.url, now())) return { stop: 'rests' };
  const r = await showPage(o.engine, o.sourceId, o.url, o.words); if (r?.other) return { stop: 'other' }; if (!r?.passed) return { stop: 'closed' }; noteReach(o.url, r.on);
  let got: T; try { got = await o.call(); } catch (e) { if (!wantsPage(e)) throw e; return { stop: noteNo(o.url, now()).rest ? 'rests' : 'refused' }; }
  notePass(o.url, now()); then?.(o.url); return { got };
}
