// Finding a font by name: what the shared finder (shared/font-ts) needs of the Reader — its requests, its fonts, its
// database for the sources' lists —, and what the reader chose about it. Only the font's name is sent; a redirect is
// handed back unfollowed, so that no host off a source's own list is ever asked. Loaded with the font sheet, or when a
// book lacks a font; nothing of it at start.
import { http, bodyBytes, isWebOnly } from '../net';
import { db } from '../db';
import { fontsSync, listFonts } from '../fonts';
import { makeEngine, type Engine } from '../../../../shared/font-ts/engine';
import { SOURCES } from '../../../../shared/font-ts/sources';
import { libassNames } from '../../../../shared/font-ts/fontSet';
import { matchScore, STRONG } from '../../../../shared/font-ts/match';
import type { Net } from '../../../../shared/font-ts/fetcher';
import type { SourceDef } from '../../../../shared/font-ts/source';
import type { KeptList } from '../../../../shared/font-ts/lists';
import { tryFont, type TryResult } from '../../../../shared/font-ts/tryout';

/* ---------- what the reader chose ---------- */
export interface FindPrefs {
  /** Sources on the internet asked at all; only over Wi-Fi; a book's missing fonts looked for by themselves. */
  enabled: boolean; wifiOnly: boolean; auto: boolean; sources: { id: string; on: boolean }[];
  /** The folder of fonts picked last (src/fontfind/folder.ts): under a key of its own, for it means this device only. */
  folder?: { uri: string; name: string };
}
export const PREFS_KEY = 'kr.fontFind'; const FOLDER_KEY = 'kr.fontFolder';
const stored = <T extends object>(k: string): Partial<T> => { try { const j: unknown = JSON.parse(localStorage.getItem(k) ?? '{}'); return j && typeof j === 'object' ? (j as Partial<T>) : {}; } catch { return {}; } };
let prefs: FindPrefs | null = null;
export function findPrefs(): FindPrefs {
  if (!prefs) { const v = stored<FindPrefs>(PREFS_KEY); const f = stored<{ uri: string; name: string }>(FOLDER_KEY);
    prefs = { enabled: v.enabled !== false, wifiOnly: v.wifiOnly === true, auto: v.auto === true, sources: Array.isArray(v.sources) ? v.sources : [], ...(f.uri ? { folder: { uri: f.uri, name: f.name ?? '' } } : {}) }; }
  return prefs;
}
export function setFindPrefs(p: Partial<FindPrefs>): FindPrefs {
  prefs = { ...findPrefs(), ...p }; const { folder, ...rest } = prefs; try { localStorage.setItem(PREFS_KEY, JSON.stringify(rest)); if (folder) localStorage.setItem(FOLDER_KEY, JSON.stringify(folder)); } catch { /* full: kept for this session */ } return prefs;
}
/** Over mobile data (or asked to save data), as far as the device tells. */
export const metered = (): boolean => { const c = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection; return !!(c?.type === 'cellular' || c?.saveData); };

/* ---------- the engine ---------- */
async function readerNet(): Promise<Net> {
  return {
    text: async (url) => { const r = await http(url, { timeoutMs: 20000, maxBytes: 1 << 20, noRedirect: true }); return { status: r.status, body: r.body, url: r.url, location: r.headers.location, headers: r.headers }; },
    bytes: async (url, max, part) => {
      const cap = max ?? (40 << 20) + 1;
      const r = await http(url, { binary: true, timeoutMs: 60000, maxBytes: cap, noRedirect: true, ...(part ? { headers: { Range: `bytes=${part.from}-${part.to}` } } : {}) });
      const bytes = await bodyBytes(r);
      // (Shorter than it says it is: broken off, never taken for the file.)
      const said = Number(r.headers['content-length'] ?? 0); if (said > bytes.length && !r.truncated && !r.headers['content-encoding'] && (r.status === 200 || r.status === 206) && bytes.length < cap) throw new Error('broken off');
      const total = Number(/\/(\d+)\s*$/.exec(r.headers['content-range'] ?? '')?.[1] ?? 0);
      return { status: r.status, bytes, url: r.url, location: r.headers.location, headers: r.headers, ...(total ? { total } : {}) };
    },
  };
}
const listKey = (id: string): string => `fontList:${id}`;
/** (A test's own sources, with made-up names and a server of its own: tests/fontfind.cjs.) */
const testSources = (): SourceDef[] | undefined => (window as unknown as { __krFontSources?: SourceDef[] }).__krFontSources;
/** In a browser's page a site must allow being read: the open catalogues and the makers' repositories do. */
const readableHere = (d: SourceDef): boolean => !isWebOnly() || d.kind === 'catalogue' || d.table === true;
type Mine = Engine & { renew(all?: boolean): Promise<number> };
let made: Promise<Mine> | null = null;
export function engine(): Promise<Mine> {
  return (made ??= makeEngine({
    sources: testSources() ?? SOURCES.filter(readableHere), origins: {}, prefs: findPrefs, metered, online: () => navigator.onLine !== false, familyNames: libassNames, net: readerNet,
    store: { here: hereFonts },
    // (The shared part's own key, under this app's name.)
    keep: { get: (k) => { try { return localStorage.getItem(k.replace(/^kt\./, 'kr.')); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k.replace(/^kt\./, 'kr.'), v); } catch { /* full */ } } },
    listStore: { get: (id) => db.getMeta<KeptList>(listKey(id)), set: (id, v) => db.setMeta(listKey(id), v), drop: (id) => db.deleteMeta(listKey(id)) },
  }).catch((e) => { made = null; throw e; }));
}
/** The reader's own fonts, each with its names and a way to read it (`ref`: its id). */
export async function hereFonts(): Promise<{ family: string; names: string[]; ref: string; size: number; read(): Promise<Uint8Array | null> }[]> {
  await listFonts();
  return fontsSync().filter((f) => !f.damaged).map((f) => ({ family: f.names?.[0] ?? f.name, names: [...new Set([...(f.names ?? []), f.name])], ref: f.id, size: f.size, read: async () => { const b = await db.getFile(`font:${f.id}`); return b ? new Uint8Array(await b.arrayBuffer()) : null; } }));
}

/* ---------- one font by its name, by itself (a book's missing one) ---------- */
export type LookResult = TryResult | { state: 'here'; id: string; family: string };
/** How long places are still gathered once one has answered well: the first may be the one that turns the app away. */
const MORE_MS = 400;
/**
 * The font of this name: the reader's own when he has it, else fetched from where the search finds it, held in memory
 * only. Every source is asked at once and by the name alone; the first good answer ends the asking.
 */
export async function lookFor(name: string, o: { subsets?: string[]; signal?: AbortSignal; on?: (percent: number | null) => void } = {}): Promise<LookResult> {
  const own = (await hereFonts()).map((f) => ({ f, s: Math.max(0, ...f.names.map((n) => matchScore(name, n))) })).sort((a, b) => b.s - a.s)[0];
  if (own && own.s >= STRONG) return { state: 'here', id: own.f.ref, family: own.f.family };
  const { searchFonts } = await import('../../../../shared/font-ts/search');
  const stop = new AbortController(); const end = (): void => stop.abort(); o.signal?.addEventListener('abort', end, { once: true }); let timer = 0;
  type Best = { family: string; places: { source: string; name: string }[] }; let best: Best | null = null; let offline = false; let checks: { host: string; label: string; source: string }[] = []; let failed = 0, total = 0;
  await searchFonts(engine, name, (l, p) => {
    offline = p.offline; checks = p.checks; failed = p.failed; total = p.total;
    const hit = l.filter((x) => x.places.length && !x.kind).map((x) => ({ x, s: Math.max(...[x.family, ...x.names].map((n) => matchScore(name, n))) })).sort((a, b) => b.s - a.s)[0];
    if (hit && hit.s >= STRONG) { best = { family: hit.x.family, places: hit.x.places.map((y) => ({ source: y.source, name: y.name })) }; if (!timer) timer = window.setTimeout(end, MORE_MS); }
  }, { signal: stop.signal }).catch(() => []);
  window.clearTimeout(timer); o.signal?.removeEventListener('abort', end); if (o.signal?.aborted) return { state: 'stopped' };
  const found = best as Best | null;
  if (found) return tryFont(engine, found, { signal: o.signal, subsets: o.subsets, on: (n) => o.on?.(n) });
  if (offline) return { state: 'offline' }; if (checks[0]) return { state: 'check', host: checks[0].host, label: checks[0].label, source: checks[0].source };
  return { state: total && failed >= total * 0.8 ? 'failed' : 'notFound' };
}
