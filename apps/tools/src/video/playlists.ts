// The Videos page's playlists, without the DOM (tests/rexlibrary.cjs runs them in node): the person's own lists (a
// watch order, a mix across folders) — made, renamed, deleted, items added and dragged into order, a picture of their
// own, and the item last played in each, to carry on from —; M3U lists read from an address or a file (refreshed from
// the address again); the two kept by themselves (Recently added, Most played); and the links played lately («Play a
// link»), with the check of whether a typed address is one mpv can open. Each profile keeps its own.
import { keyFor, activeProfile } from '../library/profiles';
import type { M3uItem } from './m3u';

/** One video of a list: a file on the device (`path`) or an address (`url`). */
export interface PlItem { path?: string; url?: string; name: string; logo?: string; group?: string; duration?: number; added: number }
export interface Playlist {
  id: string; name: string; kind: 'user' | 'm3u'; items: PlItem[]; created: number; updated: number;
  /** A picture chosen for it (a small JPEG); none: its first video's. */ cover?: string;
  /** An M3U list's address (refreshed from it) or its file's name. */ src?: string;
  /** A long M3U list: how many items it has — they are in the database (video/bigLists.ts), only the first here. */ big?: number;
  /** The item last played (its key) and when: «Resume» starts from it. */ last?: string; lastAt?: number;
}

const KEY = 'kt.playlists'; const LINKS = 'kt.videos.links'; const AUTO = 'kt.videos.autoPl';
const store = (base: string): string => { try { return keyFor(base, activeProfile().id); } catch { return base; } };
const read = <T>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(store(k)) ?? 'null') as T | null; return v ?? d; } catch { return d; } };
const write = (k: string, v: unknown): void => { try { localStorage.setItem(store(k), JSON.stringify(v)); } catch { /* full */ } listeners.forEach((f) => f()); };
const listeners = new Set<() => void>();
export const onPlaylistsChange = (f: () => void): (() => void) => { listeners.add(f); return () => listeners.delete(f); };

export const itemKey = (x: Pick<PlItem, 'path' | 'url'>): string => x.path ?? x.url ?? '';
export const playlists = (): Playlist[] => read<Playlist[]>(KEY, []).filter((p) => p && typeof p.id === 'string' && Array.isArray(p.items));
export const playlistOf = (id: string): Playlist | undefined => playlists().find((p) => p.id === id);
const put = (all: Playlist[]): void => write(KEY, all);
const edit = (id: string, f: (p: Playlist) => void): Playlist | undefined => { const all = playlists(); const p = all.find((x) => x.id === id); if (!p) return undefined; f(p); p.updated = Date.now(); put(all); return p; };
export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function createPlaylist(name: string, items: PlItem[] = [], kind: Playlist['kind'] = 'user', src?: string, o: { id?: string; big?: number } = {}): Playlist {
  const now = Date.now(); const p: Playlist = { id: o.id ?? newId(), name: name.trim() || 'Playlist', kind, items: dedupe(items), created: now, updated: now, ...(src ? { src } : {}), ...(o.big ? { big: o.big } : {}) };
  put([...playlists(), p]); return p;
}
export const renamePlaylist = (id: string, name: string): void => { if (name.trim()) edit(id, (p) => { p.name = name.trim(); }); };
export const deletePlaylist = (id: string): void => put(playlists().filter((p) => p.id !== id));
/** A deleted list given back (Undo), at its place. */
export const restorePlaylist = (p: Playlist, at: number): void => { const all = playlists().filter((x) => x.id !== p.id); all.splice(Math.max(0, Math.min(at, all.length)), 0, p); put(all); };
export const dedupe = (xs: PlItem[]): PlItem[] => { const seen = new Set<string>(); return xs.filter((x) => { const k = itemKey(x); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
/** Videos added at the end (one already in the list stays where it is); → how many were new. */
export function addToPlaylist(id: string, xs: PlItem[]): number {
  let n = 0; edit(id, (p) => { const have = new Set(p.items.map(itemKey)); for (const x of dedupe(xs)) if (!have.has(itemKey(x))) { p.items.push({ ...x, added: x.added || Date.now() }); n++; } }); return n;
}
/** What is said of `n` new ones out of `of` given: one alone in the words of its own menu, several with their numbers. */
export const addedSay = (n: number, of: number): 'plAdded' | 'plAlready' | 'plAddedN' | 'plAddedSome' | 'plAlreadyN' => (of <= 1 ? (n ? 'plAdded' : 'plAlready') : !n ? 'plAlreadyN' : n < of ? 'plAddedSome' : 'plAddedN');
export const removeFromPlaylist = (id: string, key: string): void => { edit(id, (p) => { p.items = p.items.filter((x) => itemKey(x) !== key); }); };
/** An item dragged from one place to another. */
export function moveItem(id: string, from: number, to: number): void {
  edit(id, (p) => { if (from < 0 || from >= p.items.length) return; const [x] = p.items.splice(from, 1); p.items.splice(Math.max(0, Math.min(to, p.items.length)), 0, x); });
}
export const setCover = (id: string, cover: string | undefined): void => { edit(id, (p) => { if (cover) p.cover = cover; else delete p.cover; }); };
/** The item that began to play (from the list): «Resume» starts from it next time. */
export function markPlayed(id: string, key: string): void { const all = playlists(); const p = all.find((x) => x.id === id); if (!p) return; p.last = key; p.lastAt = Date.now(); put(all); }
/** A file renamed or moved (a folder: everything in it): its items and the item last played follow it. `re` maps a
 *  path to its new one (the same path when it did not move). */
export function pathMoved(re: (p: string) => string): void {
  const all = playlists(); let changed = false;
  for (const p of all) {
    for (const x of p.items) if (x.path) { const to = re(x.path); if (to !== x.path) { x.path = to; changed = true; } }
    if (p.last && !/^[a-z][a-z0-9+.-]*:\/\//i.test(p.last)) { const to = re(p.last); if (to !== p.last) { p.last = to; changed = true; } }
  }
  if (changed) put(all);
}
/** Where «Resume» starts: the list's item the player remembers playing last (`mem`: the player's memory, keyed by a
 *  file's path or an address — the player went on through the list by itself too), else the one last started from
 *  the list, else the first; -1 when none of it was played. */
export function resumeIndex(p: Playlist, mem: Record<string, { at: number }> = {}): number {
  let best = -1, at = 0; p.items.forEach((x, i) => { const m = mem[itemKey(x)]; if (m && m.at > at) { at = m.at; best = i; } });
  if (best >= 0 && (!p.lastAt || at >= p.lastAt - 60_000)) return best;
  const i = p.last ? p.items.findIndex((x) => itemKey(x) === p.last) : -1; return i >= 0 ? i : best;
}

/** An M3U list's items as a playlist's. */
export const fromM3u = (items: M3uItem[]): PlItem[] => items.map((x) => ({ url: x.url, name: x.title, ...(x.logo ? { logo: x.logo } : {}), ...(x.group ? { group: x.group } : {}), ...(x.duration > 0 ? { duration: x.duration } : {}), added: Date.now() }));
/** An M3U list read again from its address: its items replaced, its name, picture and place kept. */
export const refreshM3u = (id: string, items: M3uItem[]): void => setItems(id, dedupe(fromM3u(items)), undefined);
export const setItems = (id: string, items: PlItem[], big: number | undefined): void => { edit(id, (p) => { p.items = items; if (big) p.big = big; else delete p.big; }); };

/* ---------- the lists kept by themselves ---------- */
export interface AutoOn { recent: boolean; most: boolean }
export const autoOn = (): AutoOn => ({ recent: true, most: true, ...read<Partial<AutoOn>>(AUTO, {}) });
export const setAutoOn = (o: Partial<AutoOn>): void => write(AUTO, { ...autoOn(), ...o });
/** The newest videos of the device, newest first. */
export function recentlyAdded<T extends { mtime: number }>(vids: T[], n = 100): T[] { return [...vids].sort((a, b) => b.mtime - a.mtime).slice(0, n); }
/** The videos played most (the player's memory counts each time one is opened: player/prefs.ts remember), most first. */
export function mostPlayed(mem: Record<string, { plays?: number; at: number }>, n = 100): string[] {
  // (Only what can be opened again from its key: a file or an address — not a download's stream or an online
  // episode, whose keys, «stream:/…» and «online:…», are the player's own names for them.)
  return Object.entries(mem).filter(([k, m]) => (m.plays ?? 0) > 0 && !/^(stream|online):/.test(k)).sort((a, b) => (b[1].plays ?? 0) - (a[1].plays ?? 0) || b[1].at - a[1].at).slice(0, n).map(([k]) => k);
}

/* ---------- «Play a link» ---------- */
/** The kinds of address mpv opens itself (a web page's video needs the video downloader instead). */
export const LINK_SCHEMES = ['http', 'https', 'rtsp', 'rtsps', 'rtmp', 'rtmps', 'rtp', 'srt', 'udp', 'tcp', 'mms', 'mmsh', 'mmst', 'ftp', 'sftp', 'smb'];
/** Whether `u` is an address mpv can be given: a known kind, with a host or a path. */
export function linkValid(u: string): boolean {
  const s = u.trim(); if (!s || /\s/.test(s)) return false;
  const m = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(s); if (!m || !LINK_SCHEMES.includes(m[1].toLowerCase())) return false;
  try { const x = new URL(s); return !!(x.hostname || x.pathname.replace(/^\/+/, '')); } catch { return /^\/\/[^/]/.test(m[2]); }
}
/** What a typed link is: one the player opens, a page of a video site (`site` knows them; the downloader's work — a stream's
 *  own list on such a site is still the player's), or neither. */
export function linkKind(u: string, site: (u: string) => boolean): 'play' | 'page' | 'bad' {
  const s = u.trim(); if (!linkValid(s)) return 'bad';
  return /^https?:/i.test(s) && site(s) && !/\.(m3u8?|mpd)$/i.test(new URL(s).pathname) ? 'page' : 'play';
}
export const recentLinks = (): string[] => read<string[]>(LINKS, []).filter((x) => typeof x === 'string');
/** A link played: first in the list (once), the list kept to twenty. */
export const pushLink = (u: string): void => write(LINKS, [u, ...recentLinks().filter((x) => x !== u)].slice(0, 20));
export const removeLink = (u: string): void => write(LINKS, recentLinks().filter((x) => x !== u));
export const clearLinks = (): void => write(LINKS, []);
/** A link's name for the player's title: its file name, else its host. */
export function linkName(u: string): string { try { const x = new URL(u); return decodeURIComponent(x.pathname.split('/').filter(Boolean).pop() ?? '') || x.hostname || u; } catch { return u; } }
