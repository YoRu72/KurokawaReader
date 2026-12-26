import { MANGA_WAITING, type EngineCheck, type EngineError, type EngineSource, type EngineWaiting, type MangaEngine, type PageResult, type PageWords } from './engine';
import { bareHost, reaches, siteOf } from './sites';

export const wantsPage = (e: unknown): boolean => (e as Partial<EngineError>)?.kind === 'needs-page';

const KEY = 'kt.cache.mangaSites'; const DAY = 86_400_000;
interface Known { ok?: number; no?: number; noAt?: number; rest?: number; on?: string[] }
const all = (): Record<string, Known> => { try { const j: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, Known>) : {}; } catch { return {}; } };
function put(host: string, k: Known | null): void { const j = all(); if (k) j[host] = k; else delete j[host]; try { localStorage.setItem(KEY, JSON.stringify(j)); } catch { } }
export function siteKeys(): (address: string) => string { const k = all(); return (address) => {
  const h = bareHost(address), s = siteOf(h), on = k[s]?.on; if (!on?.length) return s; const d = on.find((x) => reaches(x, h)); if (!d) return h;
  return on.some((x) => reaches(x, s)) ? s : bareHost(d.replace(/^\./, '')); }; }
export const siteKey = (address: string): string => siteKeys()(address);
const known = (address: string): Known | undefined => all()[siteKey(address)];
export const passedAt = (address: string): number | undefined => known(address)?.ok;
export const restsUntil = (address: string, now = Date.now()): number | undefined => { const r = known(address)?.rest; return r && r > now ? r : undefined; };
export function noteWaits(address: string): void { const k = known(address); if (k?.ok) put(siteKey(address), { ...k, ok: undefined }); }
export function noteReach(address: string, on?: string[]): void { const s = siteOf(address), far = on?.filter((d) => siteOf(d.replace(/^\./, '')) === s); if (far?.length) put(s, { ...all()[s], on: far }); }
export function notePass(address: string, now = Date.now()): void { const key = siteKey(address); put(key, { ok: now, on: all()[key]?.on }); }
export function noteNarrow(address: string): void { const h = bareHost(address), s = siteOf(h); put(s, { ...all()[s], on: [h], ...(h === s ? {} : { ok: undefined }) }); }
export function noteNo(address: string, now = Date.now()): Known { const key = siteKey(address), was = all()[key]; const k: Known = { no: (was?.no && now - (was.noAt ?? now) < DAY ? was.no : 0) + 1, noAt: now, on: was?.on }; if (k.no! >= 2) { k.no = 0; k.rest = now + DAY; } put(key, k); if (k.rest && typeof window !== 'undefined') window.dispatchEvent(new Event(MANGA_WAITING)); return k; }
export const forgetKnown = (address: string): void => { const s = siteOf(address); for (const h of Object.keys(all())) if (siteOf(h) === s) put(h, null); };

const checks = new Map<string, EngineCheck>();
export function noteCheck(address: string, c: EngineCheck | undefined): void { const s = siteOf(address); if (c && s) checks.set(s, c); }
export const checkAt = (address: string): EngineCheck | undefined => checks.get(siteOf(address));

export const wake = (address: string): void => { const key = siteKey(address), k = all()[key]; if (k?.no || k?.rest) put(key, k.ok || k.on ? { ok: k.ok, on: k.on } : null); };

export type Got<S, T> = { from: S; got: T } | { waiting: { source: S; error: EngineError }[]; failed: { source: S; error: unknown }[] };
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

export type Through<T> = { got: T } | { stop: 'closed' | 'refused' | 'rests' | 'other' };
let open = false;
export const pageOpen = (): boolean => open;
export async function showPage(engine: Pick<MangaEngine, 'openPage'>, sourceId: string, url: string, words?: PageWords): Promise<PageResult | null> {
  if (open) return null; open = true; try { return (await engine.openPage(sourceId, url, words)) ?? { passed: false }; } finally { open = false; }
}
let then: ((address: string) => void) | null = null;
export const whenThrough = (f: (address: string) => void): void => { then = f; };
export async function through<T>(o: { engine: Pick<MangaEngine, 'openPage'>; sourceId: string; url: string; words?: PageWords; call: () => Promise<T>; now?: () => number }): Promise<Through<T>> {
  const now = o.now ?? Date.now; if (open) return { stop: 'closed' }; if (restsUntil(o.url, now())) return { stop: 'rests' };
  const r = await showPage(o.engine, o.sourceId, o.url, o.words); if (r?.other) return { stop: 'other' }; if (!r?.passed) return { stop: 'closed' }; noteReach(o.url, r.on);
  let got: T; try { got = await o.call(); } catch (e) { if (!wantsPage(e)) throw e; return { stop: noteNo(o.url, now()).rest ? 'rests' : 'refused' }; }
  notePass(o.url, now()); then?.(o.url); return { got };
}
