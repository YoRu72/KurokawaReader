// A site that wants to see that its reader is a person. The app never passes such a check: it does not solve, click, script,
// hide or time anything on it, and says nothing to the site about it. What it does is about the order of things:
//   · other extensions answer first, and nothing waits for the site (`firstAnswer`);
//   · its page is shown only for what the reader has just tapped, when nobody else has it — one page, never two;
//   · once the reader has come through, the call they made is made again, once. Refused again, the page is not shown by
//     itself a second time: they choose (views/manga/sitePage.ts);
//   · refused twice though they passed, the site is left alone for a day.
// Work in the background has no way in here: it notes that the site waits, and goes on elsewhere.
import type { EngineError, EngineSource, EngineWaiting, MangaEngine, PageWords } from './engine';
import { hostOf } from './extList';

export const wantsPage = (e: unknown): boolean => (e as Partial<EngineError>)?.kind === 'needs-page';

/* ---------- what is known of a site (of this device: never in a backup) ---------- */
const KEY = 'kt.cache.mangaSites'; const DAY = 86_400_000;
interface Known { /** The reader came through at this time, and the site has kept it so far. */ ok?: number; /** Refused, though the reader came through. */ no?: number; /** Left alone until then. */ rest?: number }
const all = (): Record<string, Known> => { try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, Known>) : {}; } catch { return {}; } };
function put(host: string, k: Known | null): void { const j = all(); if (k) j[host] = k; else delete j[host]; try { localStorage.setItem(KEY, JSON.stringify(j)); } catch { /* only a hint is lost */ } }
/** When the reader passed this site's check, as long as it has not asked again. */
export const passedAt = (host: string): number | undefined => all()[host]?.ok;
export const restsUntil = (host: string, now = Date.now()): number | undefined => { const r = all()[host]?.rest; return r && r > now ? r : undefined; };
/** The site asks again: what was kept has run out. */
export function noteWaits(host: string): void { const k = all()[host]; if (k?.ok) put(host, { ...k, ok: undefined }); }
function notePass(host: string, now: number): void { put(host, { ok: now }); }
function noteNo(host: string, now: number): Known { const k: Known = { no: (all()[host]?.no ?? 0) + 1 }; if (k.no! >= 2) { k.no = 0; k.rest = now + DAY; } put(host, k); return k; }
/** «Forget this site», or «Try again» on one that rests. */
export const forgetKnown = (host: string): void => put(host, null);

/* ---------- others first ---------- */
export type Got<S, T> = { from: S; got: T } | { waiting: { source: S; error: EngineError }[]; failed: { source: S; error: unknown }[] };
/** Asks those that have what was tapped one after another, those whose site waits or rests last; the first answer is
 *  taken. No page is ever opened from here. */
export async function firstAnswer<S extends Pick<EngineSource, 'id' | 'home'>, T>(have: readonly S[], call: (s: S) => Promise<T>, waits: readonly Pick<EngineWaiting, 'sourceIds'>[] = [], signal?: AbortSignal): Promise<Got<S, T>> {
  const late = new Set(waits.flatMap((w) => w.sourceIds)); const behind = (s: S): number => (restsUntil(hostOf(s.home)) ? 2 : late.has(s.id) ? 1 : 0);
  const waiting: { source: S; error: EngineError }[] = [], failed: { source: S; error: unknown }[] = [];
  for (const source of have.map((s, i) => ({ s, i, b: behind(s) })).sort((a, b) => a.b - b.b || a.i - b.i).map((x) => x.s)) {
    signal?.throwIfAborted();
    try { return { from: source, got: await call(source) }; }
    catch (error) { if (signal?.aborted || (error as Error)?.name === 'AbortError') throw error; if (wantsPage(error)) { noteWaits(hostOf(source.home)); waiting.push({ source, error: error as EngineError }); } else failed.push({ source, error }); }
  }
  return { waiting, failed };
}

/* ---------- the page, for what was tapped ---------- */
export type Through<T> = { got: T } | { /** The reader closed the page; the site still refuses; it is left alone for a day; another extension was chosen on the page. */ stop: 'closed' | 'refused' | 'rests' | 'other' };
let open = false;
/** One page is on the screen at a time, whoever asks. */
export const pageOpen = (): boolean => open;
/** Shows the site's page once and makes the call again once. Any other fault of that call is the caller's. */
export async function through<T>(o: { engine: Pick<MangaEngine, 'openPage'>; sourceId: string; url: string; words?: PageWords; call: () => Promise<T>; now?: () => number }): Promise<Through<T>> {
  const host = hostOf(o.url), now = o.now ?? Date.now; if (open) return { stop: 'closed' };
  if (restsUntil(host, now())) return { stop: 'rests' };
  open = true; let r; try { r = await o.engine.openPage(o.sourceId, o.url, o.words); } finally { open = false; }
  if (r?.other) return { stop: 'other' }; if (!r?.passed) return { stop: 'closed' };
  try { const got = await o.call(); notePass(host, now()); return { got }; }
  catch (e) { if (!wantsPage(e)) throw e; return { stop: noteNo(host, now()).rest ? 'rests' : 'refused' }; }
}
