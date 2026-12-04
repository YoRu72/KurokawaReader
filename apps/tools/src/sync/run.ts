// One sync with a tracking service, for the profile in use: its history both ways (core.ts's rules), its watchlist
// into a collection of its own, its resume positions into the player's memory, and the plays that waited sent. The
// result line «Brought · Sent · Skipped» and the time kept; a failure kept as the card's one error.
import { plan, after } from './core';
import { call, SyncError } from './net';
import { state, patchState, creds, tok, rewatchNew, type Result } from './store';
import { flushQueue } from './scrobble';
import { iso, parseKey, type ServiceDef, type SvcId, type Watch, type ListTitle, type Stamps } from './types';
import { trakt } from './trakt';
import { simkl } from './simkl';
import * as lib from '../tv/library';
import { collections, createCollection, addToCollection, collectionOf } from '../library/collections';
import { memories, remember } from '../player/prefs';

export const DEFS: Record<SvcId, ServiceDef> = { trakt, simkl };
/** How far back an incremental pull reaches before the last sync (clocks differ). */
const MARGIN_MS = 10 * 60_000;
const CHUNK = 100;
const running = new Map<SvcId, Promise<Result>>();
export const syncing = (svc: SvcId): boolean => running.has(svc);

export interface RunOpts { /** The collection's name for the service's watchlist («From <service>»). */ colName?: (service: string) => string; now?: () => number }

/** One sync (a second call while one runs gets the same one). */
export function syncNow(svc: SvcId, o: RunOpts = {}): Promise<Result> {
  const r = running.get(svc); if (r) return r;
  const p = run(DEFS[svc], o).finally(() => running.delete(svc));
  running.set(svc, p); return p;
}

async function run(def: ServiceDef, o: RunOpts): Promise<Result> {
  const now = o.now ?? Date.now;
  patchState(def.id, {}); // (the card shows «Syncing…»)
  try {
    if (!creds(def.id).id) throw new SyncError('creds');
    if (!tok(def.id)) throw new SyncError('auth');
    const st = state(def.id); const res: Result = { brought: 0, sent: 0, skipped: 0 };
    let stamps: Stamps = {};
    try { stamps = def.readActivities(await call(def, def.activities)); } catch (e) { if (e instanceof SyncError && (e.why === 'auth' || e.why === 'offline' || e.why === 'busy')) throw e; /* else: everything is pulled */ }
    let memo = st.memo; let touched = false;
    if (st.prefs.history || st.prefs.scrobble) {
      // (Unchanged on the service since the last sync: nothing to pull; only what was marked here is sent.)
      const fresh = !memo.at || !stamps.watched || stamps.watched !== st.stamps?.watched;
      const remote: Watch[] = []; let rSkipped = 0;
      if (fresh) {
        const since = memo.at ? iso(memo.at - MARGIN_MS) : undefined;
        for (let req of def.pull(since)) {
          for (let guard = 0; req && guard < 200; guard++) { const a = await call(def, req); const got = def.readPull(req, a); remote.push(...got.items); rSkipped += got.skipped; req = got.next!; }
        }
      }
      const local = lib.seen();
      const p = plan(local, remote, rSkipped, memo, { rewatch: rewatchNew(), now: now(), unmarked: lib.unmarked() });
      const bring = st.prefs.history ? p.bring : []; const send = st.prefs.scrobble ? p.send : []; const remove = st.prefs.scrobble ? p.remove : [];
      for (let i = 0; i < send.length; i += CHUNK) { const a = await call(def, def.add(send.slice(i, i + CHUNK))); res.skipped += def.readNotFound(a); }
      for (let i = 0; i < remove.length; i += CHUNK) await call(def, def.remove(remove.slice(i, i + CHUNK)));
      res.brought += lib.bringSeen(bring); res.sent += send.length; res.skipped += p.skipped; touched = !!(send.length || remove.length);
      memo = after(memo, { ...p, bring, send, remove }, remote, lib.seen(), now());
    }
    let wlSent = st.wlSent ?? [];
    if (st.prefs.watchlist || st.prefs.watchlistPush) {
      const remote: ListTitle[] = [];
      for (const req of def.watchlist) { const got = def.readWatchlist(req, await call(def, req)); remote.push(...got.items); if (st.prefs.watchlist) res.skipped += got.skipped; }
      if (st.prefs.watchlist) res.brought += intoCollection(def, remote, o);
      if (st.prefs.watchlistPush) {
        const have = new Set(remote.map((x) => x.imdb));
        const mine = lib.watchlist().filter((x) => parseKey(x.id) && !have.has(x.id) && !wlSent.includes(x.id));
        const out: ListTitle[] = mine.map((x) => ({ imdb: x.id, type: x.type === 'movie' ? 'movie' : 'series', name: x.name }));
        if (out.length) { await call(def, def.watchlistAdd(out)); res.sent += out.length; }
        res.skipped += lib.watchlist().filter((x) => !parseKey(x.id)).length;
        wlSent = [...new Set([...wlSent, ...out.map((x) => x.imdb), ...remote.map((x) => x.imdb)])].slice(-2000);
      }
    }
    // (What was sent changed the service's own stamps: read again, so the next sync does not pull it back for nothing.)
    if (touched || res.sent) { try { stamps = def.readActivities(await call(def, def.activities)); } catch { stamps = {}; } }
    if (st.prefs.resume) await bringPositions(def);
    await flushQueue(def.id);
    patchState(def.id, { memo, stamps, wlSent, last: { at: now(), result: res }, error: undefined });
    return res;
  } catch (e) {
    const why = e instanceof SyncError ? e.why : 'bad';
    patchState(def.id, { error: { at: now(), why: e instanceof SyncError && e.retryMs ? `${why}:${Math.ceil(e.retryMs / 1000)}` : why } });
    throw e;
  }
}

/** The service's watchlist into the profile's collection «From <service>» (made the first time; titles only added —
 *  nothing of the user's own lists is changed). How many titles were new. */
function intoCollection(def: ServiceDef, items: ListTitle[], o: RunOpts): number {
  if (!items.length) return 0;
  const name = (o.colName ?? ((s) => `From ${s}`))(def.name);
  const st = state(def.id);
  let c = st.colId ? collectionOf(st.colId) : undefined;
  c ??= collections().find((x) => x.name === name);
  c ??= createCollection(name) ?? undefined; if (!c) return 0;
  if (st.colId !== c.id) patchState(def.id, { colId: c.id });
  let n = 0; const has = new Set(c.items.map((x) => x.id));
  for (const x of [...items].reverse()) if (!has.has(x.imdb) && addToCollection(c.id, { kind: 'tv', id: x.imdb, type: x.type, name: x.name, ...(x.year ? { year: x.year } : {}) }, false)) n++;
  return n;
}

/** The service's resume positions into the player's memory of the same film or episode (when the service's is newer
 *  and the length is known there). */
async function bringPositions(def: ServiceDef): Promise<number> {
  const paused = []; for (const req of def.paused) paused.push(...def.readPaused(await call(def, req)));
  if (!paused.length) return 0; const mem = memories(); let n = 0;
  for (const [k, m] of Object.entries(mem)) {
    if (!m.imdbId || !(m.duration > 0) || m.watched) continue;
    const key = m.season !== undefined && m.episode !== undefined ? `${m.imdbId}:${m.season}:${m.episode}` : m.imdbId;
    const p = paused.find((x) => x.key === key); if (!p || p.at <= m.at) continue;
    remember(k, { pos: Math.round(m.duration * p.progress) / 100 }); n++;
  }
  return n;
}
