// The user's own Stremio account, per profile: signed into with its email and password (the password goes to Stremio
// only and is never kept; the session key it gives is kept under «kt.sync.stremio.<profile>.token», which never travels
// in a backup), its library read — watched films and episodes into the seen marks, part-watched titles into Continue
// watching, saved titles into a collection «From Stremio» — and the marks made here written back to it, two ways by
// the same rules as the tracking services (core.ts). A write that cannot go waits (by title, the newest kept) and is
// sent with the next sync, when the device is back online, or every minute while any waits; one Stremio has newer is
// dropped. The account's add-ons can be listed to install here.
import { request } from '../http';
import { activeId } from '../library/profiles';
import { changed } from './store';
import { plan, after, emptyMemo, type Memo } from './core';
import { parseKey, type Watch } from './types';
import * as C from './stremioCore';
import type { LibraryItem } from './stremioCore';

export const API = 'https://api.strem.io/api';
export type Why = 'offline' | 'auth' | 'server' | 'bad' | 'login';
export class StremioError extends Error { constructor(public why: Why) { super(why); } }

/* ---------- what is kept ---------- */
const ls = (): Storage => globalThis.localStorage;
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(ls().getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown): void => { try { if (v === null) ls().removeItem(k); else ls().setItem(k, JSON.stringify(v)); } catch { /* full */ } };
const base = (pid = activeId()): string => `kt.sync.stremio.${pid}`;
export const TOKEN_KEY = (pid?: string): string => `${base(pid)}.token`;
export interface Tok { access: string; name: string; at: number }
export const tok = (): Tok | null => { const t = read<Tok | null>(TOKEN_KEY(), null); return t && typeof t.access === 'string' && t.access ? t : null; };
export const signedIn = (): boolean => !!tok();

export interface Prefs { history: boolean; push: boolean; cw: boolean; library: boolean }
export const DEFAULT_PREFS: Prefs = { history: true, push: true, cw: true, library: true };
export interface Result { brought: number; sent: number; skipped: number }
export interface State {
  prefs: Prefs; last?: { at: number; result: Result }; memo: Memo; error?: { at: number; why: Why };
  /** Each library item's change time when it was last read (unchanged: not read again). */
  pulled: Record<string, string>;
  colId?: string;
}
const STATE = (pid?: string): string => `${base(pid)}.state`;
export function state(): State { const s = read<Partial<State>>(STATE(), {}); return { ...s, prefs: { ...DEFAULT_PREFS, ...(s.prefs ?? {}) }, memo: { ...emptyMemo(), ...(s.memo ?? {}) }, pulled: s.pulled ?? {} } as State; }
export function patchState(p: Partial<State>): void { write(STATE(), { ...state(), ...p }); changed(); }
/** A switch: one turned on reads the whole library again at the next sync (what it brings was skipped before). */
export function setPrefs(p: Partial<Prefs>): void { const s = state(); const on = Object.entries(p).some(([k, v]) => v && !s.prefs[k as keyof Prefs]); patchState({ prefs: { ...s.prefs, ...p }, ...(on ? { pulled: {} } : {}) }); }
const QUEUE = (pid?: string): string => `${base(pid)}.queue`;
export const queued = (): Record<string, C.Waiting> => read<Record<string, C.Waiting>>(QUEUE(), {});
const putQueue = (q: Record<string, C.Waiting>): void => { write(QUEUE(), Object.keys(q).length ? q : null); retryTimer(); };

/* ---------- the API ---------- */
async function call<T>(path: string, body: object, login = false): Promise<T> {
  let a; try { a = await request(`${API}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body), timeoutMs: 30000 }); }
  catch { throw new StremioError('offline'); }
  if (a.status >= 500) throw new StremioError('server');
  let j: { error?: { message?: string; code?: number } | string; result?: unknown } | null = null; try { j = JSON.parse(a.body); } catch { /* below */ }
  if (j?.error) { const m = typeof j.error === 'string' ? j.error : `${j.error.message ?? ''} ${j.error.code ?? ''}`; throw new StremioError(login ? 'login' : /session|auth|token|\b1\b/i.test(m) ? 'auth' : 'bad'); }
  if (a.status === 401 || a.status === 403) throw new StremioError(login ? 'login' : 'auth');
  if (a.status >= 400 || !j) throw new StremioError('bad');
  return j.result as T;
}
const key = (): string => { const t = tok(); if (!t) throw new StremioError('auth'); return t.access; };
const getItems = (authKey: string, ids: string[], all: boolean): Promise<LibraryItem[]> => call<LibraryItem[]>('datastoreGet', { authKey, collection: 'libraryItem', ids, all }).then((r) => (Array.isArray(r) ? r : []));
async function getOne(authKey: string, id: string): Promise<LibraryItem | null> { return (await getItems(authKey, [id], false)).find((x) => x._id === id) ?? null; }
const put = (authKey: string, item: LibraryItem): Promise<unknown> => call('datastorePut', { authKey, collection: 'libraryItem', changes: [item] });

/* ---------- signing in and out ---------- */
export async function signIn(email: string, password: string): Promise<string> {
  const r = await call<{ authKey?: string; user?: { email?: string } }>('login', { email: email.trim(), password, facebook: false }, true);
  if (!r?.authKey) throw new StremioError('login');
  const name = (r.user?.email || email).trim().slice(0, 120); write(TOKEN_KEY(), { access: r.authKey, name, at: Date.now() } satisfies Tok);
  patchState({ error: undefined }); return name;
}
/** Signed out: the session ended at Stremio when it answers, and everything of the account forgotten here (the
 *  switches stay). */
export async function signOut(): Promise<void> {
  const t = tok(); if (t) await call('logout', { authKey: t.access }).catch(() => undefined);
  const s = state(); write(TOKEN_KEY(), null); write(STATE(), { prefs: s.prefs, memo: emptyMemo(), pulled: {} }); write(QUEUE(), null); changed();
}

/* ---------- the catalogue's episode lists ---------- */
type Meta = { name: string; poster?: string; videos?: { id: string; season: number; episode: number; released?: string }[] };
let metaOf = async (type: 'movie' | 'series', id: string): Promise<Meta> => (await import('../tv/cinemeta')).meta(type, id);
/** (Tests: the catalogue answered by a stand-in.) */
export function setMetaSource(f: typeof metaOf): void { metaOf = f; }
async function limited<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]); } }));
  return out;
}

/* ---------- writes ---------- */
/** One write sent; one that cannot go now waits. False when it waits. */
async function send(authKey: string, item: LibraryItem, base: number): Promise<boolean> {
  try { await put(authKey, item); const q = queued(); if (q[item._id] && C.mtimeMs(q[item._id].item) <= C.mtimeMs(item)) { delete q[item._id]; putQueue(q); } return true; }
  catch (e) { if (e instanceof StremioError && e.why === 'auth') throw e; putQueue(C.enqueueWrite(queued(), item, base)); return false; }
}
/** The writes that waited, sent (dropped where Stremio has something newer). How many went. */
export async function flushWrites(): Promise<number> {
  const t = tok(); const q = queued(); if (!t || !Object.keys(q).length) return 0; let n = 0;
  for (const [id, w] of Object.entries(q)) {
    let remote: LibraryItem | null; try { remote = await getOne(t.access, id); } catch { break; }
    const drop = () => { const now = queued(); if (now[id] && C.mtimeMs(now[id].item) <= C.mtimeMs(w.item)) { delete now[id]; putQueue(now); } };
    if (C.staleWrite(w, remote)) { drop(); continue; }
    try { await put(t.access, w.item); drop(); n++; } catch { break; }
  }
  return n;
}
let timer: ReturnType<typeof setInterval> | null = null;
function retryTimer(): void {
  const any = Object.keys(queued()).length > 0;
  if (any && !timer && typeof setInterval === 'function') timer = setInterval(() => void flushWrites().catch(() => undefined), 60_000);
  else if (!any && timer) { clearInterval(timer); timer = null; }
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', () => void flushWrites().catch(() => undefined));
// (Writes left waiting when the app last closed: retried as soon as this module is here.)
if (Object.keys(queued()).length) { retryTimer(); void Promise.resolve().then(() => flushWrites()).catch(() => undefined); }

/** The marks sent (watched) and taken away (no longer watched), written title by title: a film's flag, a series'
 *  watched field merged with what Stremio has. How many titles' writes went (the rest wait). */
async function writeMarks(authKey: string, sendW: Watch[], removeW: Watch[], now: number): Promise<{ wrote: string[] }> {
  const by = new Map<string, { film?: boolean; add: Set<string>; del: Set<string> }>();
  const slot = (id: string) => { let x = by.get(id); if (!x) by.set(id, (x = { add: new Set(), del: new Set() })); return x; };
  for (const [ws, on] of [[sendW, true], [removeW, false]] as const) for (const w of ws) {
    const k = parseKey(w.key); if (!k) continue; const x = slot(k.imdb);
    if (k.season === undefined) x.film = on; else (on ? x.add : x.del).add(`${k.season}:${k.episode}`);
  }
  const wrote: string[] = [];
  for (const [id, x] of by) {
    const remote = await getOne(authKey, id);
    let item: LibraryItem;
    if (x.film !== undefined) {
      const m = remote ? null : await metaOf('movie', id).catch(() => null); if (!remote && !m) continue;
      item = C.writeItem(remote, { id, type: 'movie', name: m?.name ?? '', poster: m?.poster }, C.moviePatch(x.film, remote?.state), now);
    } else {
      const m = await metaOf('series', id).catch(() => null); if (!m?.videos?.length) continue;
      const have = await C.decodeWatched(remote?.state?.watched, m.videos);
      for (const k of x.add) have.add(k); for (const k of x.del) have.delete(k);
      const field = await C.encodeWatched(have, m.videos); if (field === null) continue;
      item = C.writeItem(remote, { id, type: 'series', name: m.name, poster: m.poster }, { watched: field }, now);
    }
    if (!item.name) continue;
    await send(authKey, item, C.mtimeMs(remote)); wrote.push(id);
  }
  return { wrote };
}

/** The memory after a sync, with the marks whose titles could not be written (no episode list, no name) left to try
 *  again: one to send stays unsent, one to take away keeps its tombstone. */
function settle(next: Memo, prev: Memo, sendW: Watch[], removeW: Watch[], wrote: string[]): Memo {
  const ok = (w: Watch) => wrote.includes(parseKey(w.key)?.imdb ?? '');
  const synced = { ...next.synced }; const tomb = { ...next.tomb };
  for (const w of sendW) if (!ok(w)) delete synced[w.key];
  for (const w of removeW) if (!ok(w)) { synced[w.key] = prev.synced[w.key] ?? w.at; tomb[w.key] = w.at; }
  return { ...next, synced, tomb };
}

/* ---------- a sync ---------- */
let chain: Promise<unknown> = Promise.resolve();
let running = false;
export const syncing = (): boolean => running;
const serial = <T>(f: () => Promise<T>): Promise<T> => { const p = chain.then(f, f); chain = p.catch(() => undefined); return p; };

export interface SyncOpts { /** The library's collection («From Stremio»). */ colName?: string; now?: () => number }
/** One sync both ways (a second call waits for the first). */
export function syncNow(o: SyncOpts = {}): Promise<Result> {
  return serial(async () => { running = true; changed(); try { return await run(o); } finally { running = false; changed(); } });
}
async function run(o: SyncOpts): Promise<Result> {
  const now = o.now ?? Date.now;
  try {
    const authKey = key(); const st = state(); const res: Result = { brought: 0, sent: 0, skipped: 0 };
    await flushWrites().catch(() => 0);
    const lib = await import('../tv/library');
    // (Only the items changed since they were last read: the list of change times is small.)
    const list = await call<[string, string | number][]>('datastoreMeta', { authKey, collection: 'libraryItem' });
    const stamps = new Map((Array.isArray(list) ? list : []).filter((x) => Array.isArray(x) && typeof x[0] === 'string').map(([id, mt]) => [id, String(mt)] as const));
    const ids = [...stamps.keys()].filter((id) => st.pulled[id] !== stamps.get(id));
    const items: LibraryItem[] = [];
    for (let i = 0; i < ids.length; i += 100) items.push(...await getItems(authKey, ids.slice(i, i + 100), false));
    const pulled: Record<string, string> = {}; for (const [id, mt] of stamps) if (st.pulled[id] === mt) pulled[id] = mt;
    // ---- what Stremio marks watched
    const remote: Watch[] = []; let rSkipped = 0;
    const series = items.filter((i) => C.isSeriesType(i.type) && C.IMDB_ID.test(i._id) && C.alive(i) && i.state?.watched);
    for (const i of items) { const w = C.movieWatch(i); if (w) remote.push(w); if (!C.IMDB_ID.test(i._id) && C.alive(i) && (C.movieWatched(i) || i.state?.watched)) rSkipped++; }
    const failed = new Set<string>();
    await limited(series, 3, async (i) => { const m = await metaOf('series', i._id).catch(() => null); if (!m?.videos?.length) { failed.add(i._id); return; } remote.push(...await C.episodeWatches(i, m.videos)); });
    for (const i of items) if (!failed.has(i._id) && stamps.has(i._id)) pulled[i._id] = stamps.get(i._id)!;
    // ---- both ways
    let memo = st.memo;
    if (st.prefs.history || st.prefs.push) {
      const local = lib.seen();
      const p = plan(local, remote, rSkipped, memo, { now: now(), unmarked: lib.unmarked() });
      const bring = st.prefs.history ? p.bring : []; const sendW = st.prefs.push ? p.send : []; const removeW = st.prefs.push ? p.remove : [];
      const { wrote } = sendW.length || removeW.length ? await writeMarks(authKey, sendW, removeW, now()) : { wrote: [] as string[] }; for (const id of wrote) delete pulled[id];
      res.brought += lib.bringSeen(bring); res.sent += sendW.filter((w) => wrote.includes(parseKey(w.key)!.imdb)).length; res.skipped += p.skipped;
      memo = settle(after(memo, { ...p, bring, send: sendW, remove: removeW }, remote, lib.seen(), now()), memo, sendW, removeW, wrote);
    }
    // ---- where titles were left
    if (st.prefs.cw) {
      // (Under the key the player uses for a film or an episode streamed online (player/source.ts keysOf): playing it
      // starts where Stremio stopped.)
      const { bringMemory } = await import('../player/prefs');
      for (const i of items) { const r = C.resumeOf(i); if (r && bringMemory(`online:${r.imdbId}:${r.season ?? ''}:${r.episode ?? ''}`, { pos: r.pos, duration: r.duration, at: r.at, imdbId: r.imdbId, ...(r.season !== undefined ? { season: r.season, episode: r.episode } : {}), show: r.name, ...(r.poster ? { cover: r.poster } : {}) })) res.brought++; }
    }
    // ---- the library into its collection
    let colId = st.colId;
    if (st.prefs.library) {
      const saved = items.filter((i) => C.inLibrary(i) && C.IMDB_ID.test(i._id)).sort((a, b) => C.mtimeMs(a) - C.mtimeMs(b));
      res.skipped += items.filter((i) => C.inLibrary(i) && !C.IMDB_ID.test(i._id)).length;
      if (saved.length) {
        const col = await import('../library/collections'); const name = o.colName ?? 'From Stremio';
        let c = colId ? col.collectionOf(colId) : undefined; c ??= col.collections().find((x) => x.name === name); c ??= col.createCollection(name) ?? undefined;
        if (c) { colId = c.id; const has = new Set(c.items.map((x) => x.id)); for (const i of saved) if (!has.has(i._id) && col.addToCollection(c.id, { kind: 'tv', id: i._id, type: C.isSeriesType(i.type) ? 'series' : 'movie', name: i.name || i._id, ...(i.poster ? { poster: i.poster } : {}) }, false)) res.brought++; }
      }
    }
    patchState({ memo, pulled, colId, last: { at: now(), result: res }, error: undefined });
    return res;
  } catch (e) {
    patchState({ error: { at: now(), why: e instanceof StremioError ? e.why : 'bad' } });
    throw e;
  }
}

/** A mark made here (tv/library.ts): sent a few seconds later, after any other made meanwhile (only once the account
 *  has synced: the first sync decides what both sides have). */
let soon: ReturnType<typeof setTimeout> | null = null;
export const PUSH_DELAY_MS = 4000;
export function pushSoon(delay = PUSH_DELAY_MS): void { if (soon) clearTimeout(soon); soon = setTimeout(() => { soon = null; void pushNow().catch(() => undefined); }, delay); }
export function pushNow(now = Date.now()): Promise<number> {
  return serial(async () => {
    const st = state(); const t = tok(); if (!t || !st.prefs.push || !st.memo.at) return 0;
    const lib = await import('../tv/library'); const local = lib.seen();
    const p = plan(local, [], 0, st.memo, { now, unmarked: lib.unmarked() }); if (!p.send.length && !p.remove.length) return 0;
    try {
      const { wrote } = await writeMarks(t.access, p.send, p.remove, now);
      const pulled = { ...st.pulled }; for (const id of wrote) delete pulled[id];
      patchState({ memo: settle(after(st.memo, { ...p, bring: [] }, [], lib.seen(), now), st.memo, p.send, p.remove, wrote), pulled });
      return wrote.length;
    } catch (e) { if (e instanceof StremioError && e.why === 'auth') patchState({ error: { at: now, why: 'auth' } }); return 0; }
  });
}

/* ---------- the account's add-ons ---------- */
export async function addons(): Promise<C.AccountAddon[]> { return C.accountAddons(await call('addonCollectionGet', { authKey: key(), type: 'user', update: false })); }
