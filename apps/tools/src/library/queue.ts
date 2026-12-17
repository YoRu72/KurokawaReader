// The play queue, per profile: titles and episodes lined up across shows to play one after another. Added from a
// card's menu, an episode's row or a title's page; put in order, taken off, cleared (the views offer Undo through
// `snapshot`/`restore`). At a video's natural end the player starts the item after the one playing (player.ts), and
// its previous/next buttons follow the queue. What was watched since it was queued leaves the queue by itself — never
// the one playing.
import { pk } from './profiles';

export type QueueKind = 'tv' | 'anime';
export interface QueueItem {
  id: string; kind: QueueKind;
  /** The show's or the film's id: «tt…» for a film or a series, AniList's number for an anime. */ mid: string;
  type?: 'movie' | 'series'; name: string; poster?: string;
  /** No episode on a series or an anime: its next episode to watch when its turn comes. */ season?: number; episode?: number;
  added: number;
}
export type QueueNew = Omit<QueueItem, 'id' | 'added'>;
/** What the player remembers of a video, the fields the pruning reads (player/prefs.ts VideoMemory). */
export interface Watched { watched?: boolean; at: number; anilistId?: number; imdbId?: string; season?: number; episode?: number }
export const QUEUE_MAX = 200;

const key = (): string => pk('kt.queue');
const clean = (s: unknown, max: number): string => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
function read(): QueueItem[] {
  try {
    const j = JSON.parse(localStorage.getItem(key()) ?? '[]') as unknown; if (!Array.isArray(j)) return [];
    return j.filter((x): x is QueueItem => !!x && typeof x === 'object' && typeof x.id === 'string' && (x.kind === 'tv' || x.kind === 'anime') && typeof x.mid === 'string' && !!x.mid);
  } catch { return []; }
}
const listeners = new Set<() => void>();
function write(items: QueueItem[]): void { try { localStorage.setItem(key(), JSON.stringify(items)); } catch { /* full */ } listeners.forEach((f) => f()); }
export function onQueue(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
const rid = (): string => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** «Stop when the queue ends»: armed, the natural end of what plays with no queue item after it closes the player
 *  (no next episode, no card) and disarms it. Once, so a later video is not stopped by a forgotten switch. */
const STOP = (): string => pk('kt.queue.stopAtEnd'); // (each profile's own, as the queue is)
export const stopAtEnd = (): boolean => { try { return localStorage.getItem(STOP()) === '1'; } catch { return false; } };
export function setStopAtEnd(on: boolean): void { try { if (on) localStorage.setItem(STOP(), '1'); else localStorage.removeItem(STOP()); } catch { /* full */ } listeners.forEach((f) => f()); }

/** One key per title and episode: the same one is never queued twice. */
export const keyOf = (x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'>): string => `${x.kind}:${x.mid}${x.episode !== undefined ? `:${x.season ?? 1}:${x.episode}` : ''}`;
export const queue = (): QueueItem[] => read();
/** The queue as it is now (for Undo). */
export const snapshot = (): string => JSON.stringify(read());
export function restore(snap: string): void { try { const j = JSON.parse(snap) as unknown; if (Array.isArray(j)) write(j as QueueItem[]); } catch { /* not one */ } }

export function indexOf(x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'>): number { const k = keyOf(x); return read().findIndex((i) => keyOf(i) === k); }
export const isQueued = (x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'>): boolean => indexOf(x) >= 0;
/** Put at the end; false when it was there already or the queue is full. */
export function add(x: QueueNew, now = Date.now()): boolean {
  const items = read(); const k = keyOf(x); if (items.some((i) => keyOf(i) === k) || items.length >= QUEUE_MAX) return false;
  const it: QueueItem = { id: rid(), kind: x.kind, mid: clean(x.mid, 40), name: clean(x.name, 200) || '…', added: now,
    ...(x.type ? { type: x.type } : {}), ...(x.poster ? { poster: clean(x.poster, 1000) } : {}), ...(num(x.season) !== undefined ? { season: x.season } : {}), ...(num(x.episode) !== undefined ? { episode: x.episode } : {}) };
  write([...items, it]); return true;
}
export function remove(id: string): void { const items = read(); const n = items.filter((i) => i.id !== id); if (n.length !== items.length) write(n); }
/** In or out; true when it is in now. */
export function toggle(x: QueueNew): boolean { const i = read().find((y) => keyOf(y) === keyOf(x)); if (i) { remove(i.id); return false; } return add(x); }
export function clear(): void { if (read().length) write([]); }
/** One item moved to place `to` (0 first). */
export function move(id: string, to: number): void {
  const l = read(); const from = l.findIndex((i) => i.id === id); if (from < 0) return; const dest = Math.max(0, Math.min(l.length - 1, to)); if (dest === from) return;
  const [x] = l.splice(from, 1); l.splice(dest, 0, x); write(l);
}
/** The whole order given by ids (ids not named keep their place at the end). */
export function reorder(ids: string[]): void { const pos = new Map(ids.map((id, i) => [id, i] as const)); write([...read()].sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6))); }
/** The item after (before) the one playing; null at an end or when it is not queued. */
export function after(x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'>): QueueItem | null { const l = read(); const it = itemOf(x); const i = it ? l.findIndex((y) => y.id === it.id) : -1; return i < 0 ? null : l[i + 1] ?? null; }
export function before(x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'>): QueueItem | null { const l = read(); const it = itemOf(x); const i = it ? l.findIndex((y) => y.id === it.id) : -1; return i <= 0 ? null : l[i - 1] ?? null; }
/** The player's previous/next buttons: the queue's neighbours of what plays — or, when it is not queued, the queue's
 *  first item as the next one. Both null with an empty queue. */
export function navOf(x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'> | null): { prev: QueueItem | null; next: QueueItem | null } {
  const l = read(); if (!l.length) return { prev: null, next: null };
  const it = x ? itemOf(x) : null; if (!it) return { prev: null, next: l[0] };
  const i = l.findIndex((y) => y.id === it.id); return { prev: l[i - 1] ?? null, next: l[i + 1] ?? null };
}
/** (Shuffle) A queued item other than the one playing, at random; null when there is none. */
export function randomOther(x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'> | null, rnd: () => number = Math.random): QueueItem | null {
  const it = x ? itemOf(x) : null; const rest = read().filter((y) => y.id !== it?.id); return rest.length ? rest[Math.floor(rnd() * rest.length)] ?? null : null;
}
/** Whether shuffle has something to shuffle (the phone's media controls show it then): a playlist of two or more
 *  files, or — what plays being a known title, the only kind the play queue goes on from — a play queue of two or
 *  more items. */
export const shuffles = (playlistLength: number, known: boolean): boolean => playlistLength > 1 || (known && read().length > 1);
/** What plays, as a queue item's key («tv:tt1:1:2»); null none. An item without an episode matches any episode of
 *  its show while that plays. */
let playing: string | null = null;
export const playingKey = (): string | null => playing;
/** The queue item that is the video playing now (exact episode first, else its show queued without one). */
export function itemOf(x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'>): QueueItem | null {
  const l = read(); return l.find((y) => keyOf(y) === keyOf(x)) ?? l.find((y) => y.episode === undefined && y.kind === x.kind && y.mid === x.mid) ?? null;
}
/** The player says what plays (null: nothing); what was watched leaves the queue, the one playing kept. */
export function setPlaying(x: Pick<QueueItem, 'kind' | 'mid' | 'season' | 'episode'> | null, seen: Watched[] = []): void {
  const it = x ? itemOf(x) : null; playing = it ? keyOf(it) : x ? keyOf(x) : null; pruneWatched(seen);
}
/** A video's memory as a queue key, or null when it is not a known title's. */
export function seenKey(m: Watched): string | null {
  if (m.anilistId) return keyOf({ kind: 'anime', mid: String(m.anilistId), season: 1, episode: m.episode });
  if (m.imdbId) return keyOf({ kind: 'tv', mid: m.imdbId, season: m.season, episode: m.episode });
  return null;
}
/** The items watched to their end after they were queued taken off (an item without an episode stays: it is the
 *  show's next one each time). The one playing stays. How many went. */
export function pruneWatched(seen: Watched[]): number {
  const done = new Map<string, number>(); for (const m of seen) { if (!m.watched) continue; const k = seenKey(m); if (k) done.set(k, Math.max(done.get(k) ?? 0, m.at)); }
  const l = read(); const n = l.filter((i) => { const k = keyOf(i); if (k === playing || (i.episode === undefined && i.type !== 'movie' && i.kind === 'tv') || (i.episode === undefined && i.kind === 'anime')) return true; const at = done.get(k); return !(at && at >= i.added); });
  if (n.length !== l.length) write(n); return l.length - n.length;
}
