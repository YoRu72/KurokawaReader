// An M3U list of any length: a channel list of thousands does not fit where the other playlists are kept (the web
// view's small storage, a few megabytes for everything), so a long one's items live in the app's database, its own
// record — name, picture, address, the item last played — staying with the others. And the channels marked as
// favourites, kept apart from the lists: a list read again, or deleted, leaves them.
import { db } from '../db';
import { keyFor, activeProfile } from '../library/profiles';
import * as P from './playlists';
import type { PlItem, Playlist } from './playlists';

/** Longer than this, a list's items go to the database. */
export const BIG = 300;
const key = (id: string): string => `m3u.items:${id}`;
const mem = new Map<string, PlItem[]>();
/** One long list at a time in memory (tens of thousands of channels each). */
const hold = (id: string, all: PlItem[]): void => { mem.clear(); mem.set(id, all); };
export const countOf = (p: Playlist): number => p.big ?? p.items.length;

/** A list made of what was read. */
export async function createList(name: string, items: PlItem[], src: string): Promise<Playlist> {
  const all = P.dedupe(items); if (all.length <= BIG) return P.createPlaylist(name, all, 'm3u', src);
  const id = P.newId(); await db.setMeta(key(id), all); hold(id, all); return P.createPlaylist(name, all.slice(0, 1), 'm3u', src, { id, big: all.length });
}
/** Its items read again (from its address): kept the same way; the favourites follow a channel whose address changed. */
export async function replaceItems(p: Playlist, items: PlItem[]): Promise<number> {
  const all = P.dedupe(items); const was = await itemsOf(p).catch(() => []); keepFavs(followFavs(favourites(), was, all));
  if (all.length > BIG) { await db.setMeta(key(p.id), all); hold(p.id, all); P.setItems(p.id, all.slice(0, 1), all.length); } else { P.setItems(p.id, all, undefined); await dropItems(p.id); }
  return all.length;
}
/** A list's items, wherever they are; null: a long list whose items are not on this device (a backup put back). */
export async function itemsOf(p: Playlist): Promise<PlItem[]> { const x = await itemsHere(p); return x ?? []; }
export async function itemsHere(p: Playlist): Promise<PlItem[] | null> {
  if (!p.big) return p.items; const had = mem.get(p.id); if (had) return had;
  const got = await db.getMeta<PlItem[]>(key(p.id)); if (!Array.isArray(got) || !got.length) return null; hold(p.id, got); return got;
}
export async function dropItems(id: string): Promise<void> { mem.delete(id); await db.setMeta(key(id), null).catch(() => undefined); }

// ---- favourites
const FAV = 'kt.m3u.fav'; const favKey = (): string => { try { return keyFor(FAV, activeProfile().id); } catch { return FAV; } };
export const favourites = (): PlItem[] => { try { const v = JSON.parse(localStorage.getItem(favKey()) ?? '[]') as PlItem[]; return Array.isArray(v) ? v.filter((x) => x && typeof x.url === 'string') : []; } catch { return []; } };
const keepFavs = (xs: PlItem[]): void => { try { localStorage.setItem(favKey(), JSON.stringify(xs)); } catch { /* full */ } };
/** A channel marked or let go; → whether it is marked now. */
export function toggleFav(x: PlItem): boolean { const xs = favourites(); const i = xs.findIndex((y) => y.url === x.url); if (i >= 0) xs.splice(i, 1); else xs.push({ url: x.url, name: x.name, ...(x.logo ? { logo: x.logo } : {}), ...(x.group ? { group: x.group } : {}), added: Date.now() }); keepFavs(xs); return i < 0; }
/** The favourites after a list was read again: one of its channels whose address is gone takes the new address of the
 *  channel with its name (and group, when two share a name). */
export function followFavs(favs: PlItem[], was: PlItem[], now: PlItem[]): PlItem[] {
  const old = new Set(was.map((x) => x.url)), here = new Set(now.map((x) => x.url)); const names = new Map<string, PlItem[]>(); for (const x of now) { const l = names.get(x.name); if (l) l.push(x); else names.set(x.name, [x]); }
  return favs.map((f) => { if (!old.has(f.url) || here.has(f.url)) return f; const same = names.get(f.name) ?? []; const to = same.find((x) => x.group === f.group) ?? same[0]; return to ? { ...f, url: to.url, ...(to.logo ? { logo: to.logo } : {}), ...(to.group ? { group: to.group } : {}) } : f; });
}

// ---- looking in a list
export interface Look { group: string; q: string; fav: boolean }
const plain = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '');
/** The list's groups with how many each has, in the list's order. */
export function groupsOf(items: PlItem[]): [string, number][] { const m = new Map<string, number>(); for (const x of items) if (x.group) m.set(x.group, (m.get(x.group) ?? 0) + 1); return [...m]; }
/** The items a look shows, in the list's order: every word typed in the name or the group. */
export function look(items: PlItem[], o: Look, favs: Set<string>): PlItem[] {
  const words = plain(o.q).split(/\s+/).filter(Boolean);
  return items.filter((x) => (!o.fav || favs.has(x.url ?? '')) && (!o.group || x.group === o.group) && (!words.length || ((s) => words.every((w) => s.includes(w)))(plain(`${x.name} ${x.group ?? ''}`))));
}
