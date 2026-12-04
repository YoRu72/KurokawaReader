// Collections: the reader's own lists of titles (a series, a film, an anime), per profile. Made, renamed, ordered and
// deleted here (the views offer Undo through `snapshot`/`restore`); shown as home rows on a computer and in the library
// on a phone when the list says so. A file out and in: a versioned JSON, read strictly — unknown fields dropped, sizes
// capped, pictures' links never kept (nothing in the file is fetched or run); a bad file changes nothing and says why.
import { pk } from './profiles';

export type ColKind = 'tv' | 'anime';
export interface ColItem { kind: ColKind; id: string; type?: 'movie' | 'series'; name: string; poster?: string; year?: string; rating?: string; added: number }
export interface Collection { id: string; name: string; items: ColItem[]; home: boolean; created: number }
interface Store { v: 1; lists: Collection[] }
export const COL_LIMITS = { fileBytes: 1024 * 1024, lists: 50, items: 500, name: 80, title: 200 } as const;
export const COL_FORMAT = 'kurokawa-collections';

const key = (): string => pk('kt.collections');
const read = (): Store => { try { const j = JSON.parse(localStorage.getItem(key()) ?? 'null') as Store | null; if (j && j.v === 1 && Array.isArray(j.lists)) return j; } catch { /* none */ } return { v: 1, lists: [] }; };
const write = (s: Store): void => { try { localStorage.setItem(key(), JSON.stringify(s)); } catch { /* full */ } listeners.forEach((f) => f()); };
const listeners = new Set<() => void>();
export function onCollections(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
const newId = (): string => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const itemKey = (x: Pick<ColItem, 'kind' | 'id'>): string => `${x.kind}:${x.id}`;
const text = (s: unknown, max: number): string => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export const collections = (): Collection[] => read().lists;
export const collectionOf = (id: string): Collection | undefined => collections().find((c) => c.id === id);
/** The whole store as it is now (for Undo). */
export const snapshot = (): string => JSON.stringify(read());
export function restore(snap: string): void { try { const j = JSON.parse(snap) as Store; if (j?.v === 1) write(j); } catch { /* not one */ } }

export function createCollection(name: string): Collection | null {
  const s = read(); if (s.lists.length >= COL_LIMITS.lists) return null;
  const c: Collection = { id: newId(), name: text(name, COL_LIMITS.name) || '…', items: [], home: true, created: Date.now() };
  write({ ...s, lists: [...s.lists, c] }); return c;
}
export function renameCollection(id: string, name: string): void { const n = text(name, COL_LIMITS.name); if (!n) return; const s = read(); write({ ...s, lists: s.lists.map((c) => (c.id === id ? { ...c, name: n } : c)) }); }
export function setOnHome(id: string, on: boolean): void { const s = read(); write({ ...s, lists: s.lists.map((c) => (c.id === id ? { ...c, home: on } : c)) }); }
export function deleteCollection(id: string): void { const s = read(); write({ ...s, lists: s.lists.filter((c) => c.id !== id) }); }
/** A list moved by `by` places (−1 up, +1 down); false at an end. */
export function moveCollection(id: string, by: number): boolean {
  const s = read(); const i = s.lists.findIndex((c) => c.id === id); const j = i + by; if (i < 0 || j < 0 || j >= s.lists.length) return false;
  const l = [...s.lists]; const [x] = l.splice(i, 1); l.splice(j, 0, x); write({ ...s, lists: l }); return true;
}
export const inCollection = (id: string, x: Pick<ColItem, 'kind' | 'id'>): boolean => !!collectionOf(id)?.items.some((y) => itemKey(y) === itemKey(x));
/** The lists a title is in. */
export const collectionsWith = (x: Pick<ColItem, 'kind' | 'id'>): Collection[] => collections().filter((c) => c.items.some((y) => itemKey(y) === itemKey(x)));
/** Added at the front (or taken out when it is there and `toggle`); answers whether it is in the list now. */
export function addToCollection(id: string, item: Omit<ColItem, 'added'>, toggle = true): boolean {
  const s = read(); const c = s.lists.find((y) => y.id === id); if (!c) return false;
  const clean = cleanItem({ ...item, added: Date.now() }, true); if (!clean) return false;
  const has = c.items.some((y) => itemKey(y) === itemKey(clean));
  if (has && !toggle) return true;
  const items = has ? c.items.filter((y) => itemKey(y) !== itemKey(clean)) : [clean, ...c.items].slice(0, COL_LIMITS.items);
  write({ ...s, lists: s.lists.map((y) => (y.id === id ? { ...y, items } : y)) }); return !has;
}
export function removeFromCollection(id: string, x: Pick<ColItem, 'kind' | 'id'>): void { const s = read(); write({ ...s, lists: s.lists.map((c) => (c.id === id ? { ...c, items: c.items.filter((y) => itemKey(y) !== itemKey(x)) } : c)) }); }

/** One title checked: only known fields, each of a known shape; `keepPoster` only for titles added here (a file's links are never kept). */
function cleanItem(x: unknown, keepPoster: boolean): ColItem | null {
  const o = x as Record<string, unknown> | null; if (!o || typeof o !== 'object') return null;
  const kind = o.kind === 'tv' || o.kind === 'anime' ? o.kind : null; if (!kind) return null;
  const id = typeof o.id === 'string' && /^[A-Za-z0-9:._-]{1,64}$/.test(o.id) ? o.id : typeof o.id === 'number' && Number.isInteger(o.id) && o.id > 0 ? String(o.id) : null; if (!id) return null;
  if (kind === 'tv' && !/^[A-Za-z0-9:._-]+$/.test(id)) return null; if (kind === 'anime' && !/^\d{1,9}$/.test(id)) return null;
  const name = text(o.name, COL_LIMITS.title); if (!name) return null;
  const out: ColItem = { kind, id, name, added: typeof o.added === 'number' && Number.isFinite(o.added) && o.added > 0 ? Math.min(o.added, Date.now()) : Date.now() };
  if (o.type === 'movie' || o.type === 'series') out.type = o.type;
  const year = text(o.year, 12); if (/^\d{4}(\s?[-–]\s?(\d{4})?)?$/.test(year)) out.year = year;
  const rating = typeof o.rating === 'number' ? String(o.rating) : text(o.rating, 4); if (/^\d{1,2}(\.\d)?$/.test(rating) && Number(rating) <= 10) out.rating = rating;
  if (keepPoster && typeof o.poster === 'string' && /^https:\/\/[^\s"'<>]{1,500}$/.test(o.poster)) out.poster = o.poster;
  return out;
}

/** The lists as a file (all of them, or those named). */
export function exportCollections(ids?: string[]): string {
  const lists = collections().filter((c) => !ids || ids.includes(c.id)).map((c) => ({ name: c.name, home: c.home, items: c.items.map(({ poster: _p, ...rest }) => { void _p; return rest; }) }));
  return JSON.stringify({ format: COL_FORMAT, v: 1, lists }, null, 1);
}
export type ImportWhy = 'size' | 'json' | 'format' | 'version' | 'empty' | 'full';
export type ImportResult = { ok: true; lists: Collection[]; dropped: number } | { ok: false; why: ImportWhy };
/** A file read and checked; nothing is written (see `applyImport`). */
export function parseImport(raw: string): ImportResult {
  if (typeof raw !== 'string' || raw.length > COL_LIMITS.fileBytes) return { ok: false, why: 'size' };
  let j: unknown; try { j = JSON.parse(raw); } catch { return { ok: false, why: 'json' }; }
  const o = j as { format?: unknown; v?: unknown; lists?: unknown } | null;
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.format !== COL_FORMAT || !Array.isArray(o.lists)) return { ok: false, why: 'format' };
  if (o.v !== 1) return { ok: false, why: 'version' };
  const lists: Collection[] = []; let dropped = 0;
  for (const l of o.lists.slice(0, COL_LIMITS.lists)) {
    const x = l as { name?: unknown; home?: unknown; items?: unknown } | null;
    const name = text(x?.name, COL_LIMITS.name); if (!x || !name || !Array.isArray(x.items)) { dropped++; continue; }
    const seen = new Set<string>(); const items: ColItem[] = [];
    for (const it of x.items.slice(0, COL_LIMITS.items)) { const c = cleanItem(it, false); if (!c || seen.has(itemKey(c))) { dropped++; continue; } seen.add(itemKey(c)); items.push(c); }
    dropped += Math.max(0, x.items.length - COL_LIMITS.items);
    lists.push({ id: newId() + lists.length, name, items, home: x.home !== false, created: Date.now() });
  }
  dropped += Math.max(0, o.lists.length - COL_LIMITS.lists);
  if (!lists.length) return { ok: false, why: 'empty' };
  return { ok: true, lists, dropped };
}
/** The checked lists added after the reader's own (as many as there is room for); how many were added. */
export function applyImport(lists: Collection[]): number {
  const s = read(); const room = Math.max(0, COL_LIMITS.lists - s.lists.length); const add = lists.slice(0, room);
  if (add.length) write({ ...s, lists: [...s.lists, ...add] }); return add.length;
}
