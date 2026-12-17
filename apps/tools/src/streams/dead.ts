// Streams that did not play, remembered for a while so a pick made by itself passes them by the next time too: a
// link that answered as a stub (15 minutes), one picked by itself that did not start or ended within its first three
// minutes (4 hours), anything else marked (7 days). Kept by the torrent's hash and file, else the address. Settings →
// Streaming can forget them all. Ported from Harbor's src/lib/dead-streams.ts and its stub detection (MIT).
import type { StreamItem } from './parse';

const KEY = 'kt.streams.dead';
export const DEFAULT_TTL_MS = 7 * 24 * 3600e3;
export const STUB_TTL_MS = 4 * 3600e3;
export const PREFLIGHT_STUB_TTL_MS = 15 * 60e3;
export const SHORT_PLAYBACK_SEC = 180;
const SHORT_RUNTIME_FLOOR_SEC = 90;
type Entry = { ts: number; reason: string; ttl?: number };
type Like = Pick<StreamItem, 'infoHash' | 'fileIdx' | 'url'> & { sourceId?: string; title?: string };

const load = (): Record<string, Entry> => { try { return (JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}) as Record<string, Entry>; } catch { return {}; } };
const save = (m: Record<string, Entry>): void => { try { if (Object.keys(m).length) localStorage.setItem(KEY, JSON.stringify(m)); else localStorage.removeItem(KEY); } catch { /* full or private */ } };

/** A stream's key: «h:<hash>:<file>», «u:<address>», or «t:<source>:<title>»; null when it has none. */
export function fingerprint(s: Like): string | null {
  if (s.infoHash) return `h:${s.infoHash.toLowerCase()}:${s.fileIdx ?? ''}`;
  if (s.url) return `u:${s.url}`;
  return s.sourceId && s.title ? `t:${s.sourceId}:${s.title}` : null;
}
/** Whether a stream is marked and its mark not expired (an expired one is dropped). A torrent marked as a whole
 *  (no file) counts for every file of it. */
export function isDead(s: Like, now = Date.now()): boolean {
  const keys = [fingerprint(s), s.infoHash ? `h:${s.infoHash.toLowerCase()}:` : null].filter((k): k is string => !!k); if (!keys.length) return false;
  const m = load(); let dirty = false; let dead = false;
  for (const k of keys) { const e = m[k]; if (!e) continue; if (now - e.ts > (e.ttl ?? DEFAULT_TTL_MS)) { delete m[k]; dirty = true; continue; } dead = true; }
  if (dirty) save(m); return dead;
}
export function markDead(s: Like, reason: string, ttlMs?: number, now = Date.now()): void {
  const id = fingerprint(s); if (!id) return; const m = load(); m[id] = { ts: now, reason, ...(ttlMs ? { ttl: ttlMs } : {}) };
  // (At most 500 kept: the oldest go.)
  const ks = Object.keys(m); if (ks.length > 500) for (const k of ks.sort((a, b) => m[a].ts - m[b].ts).slice(0, ks.length - 500)) delete m[k];
  save(m);
}
/** How many marks are kept (expired ones too, until they are next looked at). */
export const deadCount = (): number => Object.keys(load()).length;
export const clearDead = (): void => { try { localStorage.removeItem(KEY); } catch { /* private */ } };
/** Whether a stream picked by itself that played only this long was a stub (an add-on's «not available» clip): under
 *  three minutes, unless the title itself is that short (under 90 s), an anime under ten minutes or of no known
 *  length, or the source said its file is under 100 MB. */
export function shortIsStub(o: { durationSec: number; runtimeMinutes?: number; anime?: boolean; bytes?: number }): boolean {
  if (!(o.durationSec > 0) || o.durationSec >= SHORT_PLAYBACK_SEC) return false;
  const rt = o.runtimeMinutes ? o.runtimeMinutes * 60 : null;
  if (rt != null && rt < SHORT_RUNTIME_FLOOR_SEC) return false;
  if (o.anime && (rt == null || rt < 600)) return false;
  if (o.bytes != null && o.bytes > 0 && o.bytes < 100 * 1024 * 1024) return false;
  return true;
}
