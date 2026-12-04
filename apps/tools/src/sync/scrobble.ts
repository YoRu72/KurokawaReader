// What is playing, told to the tracking services the profile is signed into: «start» once it has played 30 s, «pause»
// when paused, «stop» at the player's watched mark (the service counts it as a play) or when the player closes. Never
// in the way of playback: every call is sent in the background, nothing waits for it, nothing is shown but one quiet
// line in the Sync card. Offline (or the service busy): a pause or a stop waits in a bounded queue (the oldest dropped
// past 50, said in that line) and is sent with the next sync or when the device is back online.
import { call, SyncError } from './net';
import { enqueue, type Queued } from './core';
import { state, patchState, signedIn, queue, putQueue, creds, rewatchNew } from './store';
import { parseKey, SERVICES, type SvcId, type ScrobbleAction, type ServiceDef } from './types';
import { trakt } from './trakt';
import { simkl } from './simkl';

const DEF: Record<SvcId, ServiceDef> = { trakt, simkl };
export const START_AFTER_S = 30;

/** The services this play goes to, and for what: scrobbles (start/pause/stop) and/or resume positions (pause, and the
 *  stop on close that keeps the place). */
function targets(): { svc: SvcId; scrobble: boolean; resume: boolean }[] {
  return SERVICES.filter((s) => signedIn(s) && !!creds(s).id).map((s) => { const p = state(s).prefs; return { svc: s, scrobble: p.scrobble, resume: p.resume }; }).filter((x) => x.scrobble || x.resume);
}
const line = (svc: SvcId, text: string): void => patchState(svc, { line: { at: Date.now(), text } });
/** A stop the service counted as a play (at or past 80 %, the services' own mark): the sync need not send that mark
 *  again (the mark the player makes in the same minutes is covered). */
export const COUNTED_PCT = 80;
function counted(svc: SvcId, action: ScrobbleAction, key: string, progress: number): void {
  if (action !== 'stop' || progress < COUNTED_PCT) return; const st = state(svc);
  patchState(svc, { memo: { ...st.memo, synced: { ...st.memo.synced, [key]: Date.now() + 5 * 60_000 } } });
}

async function send(svc: SvcId, action: ScrobbleAction, key: string, progress: number): Promise<void> {
  try { await call(DEF[svc], DEF[svc].scrobble(action, key, progress), { tries: 2, maxWaitMs: 5000 }); counted(svc, action, key, progress); }
  catch (e) {
    const why = e instanceof SyncError ? e.why : 'bad';
    // (A start is only worth its moment; a pause or a stop is kept for later.)
    if ((why === 'offline' || why === 'server' || why === 'busy') && action !== 'start') {
      const { q, dropped } = enqueue(queue(svc), { svc, action, key, progress, at: Date.now() }); putQueue(svc, q);
      line(svc, dropped ? `dropped:${dropped}` : `queued:${q.length}`);
    } else if (why === 'auth') line(svc, 'auth');
    else if (why !== 'offline') line(svc, 'failed');
  }
}
/** The plays that waited, sent in order (those that still fail stay). */
export async function flushQueue(svc: SvcId): Promise<number> {
  const q = queue(svc); if (!q.length || !signedIn(svc)) return 0; const left: Queued[] = []; let n = 0;
  for (const x of q) {
    try { await call(DEF[svc], DEF[svc].scrobble(x.action, x.key, x.progress), { tries: 1, maxWaitMs: 5000 }); counted(svc, x.action, x.key, x.progress); n++; }
    catch (e) { if (e instanceof SyncError && (e.why === 'offline' || e.why === 'server' || e.why === 'busy')) left.push(x); }
  }
  putQueue(svc, left); if (n) line(svc, `flushed:${n}`); return n;
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', () => { for (const s of SERVICES) void flushQueue(s).catch(() => undefined); });

export interface Scrobbler { play(): void; pause(): void; watched(): void; close(): void }
const NONE: Scrobbler = { play() {}, pause() {}, watched() {}, close() {} };

/** One playback's scrobbler. `progress()`: percent played now; `seenBefore`: the title was marked watched before this
 *  play (with «Count a rewatch as a new play» off, a rewatch is not sent at all). */
export function scrobbler(meta: { imdbId?: string; season?: number; episode?: number } | undefined, o: { progress: () => number; seenBefore: boolean; now?: () => number; /** (Tests: a shorter first wait.) */ startAfterS?: number }): Scrobbler {
  if (!meta?.imdbId) return NONE;
  const key = meta.season !== undefined && meta.episode !== undefined ? `${meta.imdbId}:${meta.season}:${meta.episode}` : meta.imdbId;
  if (!parseKey(key)) return NONE;
  if (o.seenBefore && !rewatchNew()) return NONE;
  const ts = targets(); if (!ts.length) return NONE;
  const now = o.now ?? (() => performance.now()); const after = (o.startAfterS ?? START_AFTER_S) * 1000;
  let played = 0; let since: number | null = null; let started = false; let stopped = false; let timer: ReturnType<typeof setTimeout> | null = null;
  const pct = () => { const p = o.progress(); return Number.isFinite(p) ? Math.max(0, Math.min(100, p)) : 0; };
  const out = (action: ScrobbleAction, which: 'scrobble' | 'resume' | 'any') => { const p = pct(); for (const t of ts) if (which === 'any' ? t.scrobble || t.resume : t[which]) void send(t.svc, action, key, p); };
  const due = () => { timer = null; if (stopped || started || since === null) return; started = true; out('start', 'scrobble'); };
  return {
    play() {
      if (stopped || since !== null) return; since = now();
      if (started) { out('start', 'scrobble'); return; }
      timer = setTimeout(due, Math.max(0, after - played));
    },
    pause() {
      if (since !== null) { played += now() - since; since = null; } if (timer) { clearTimeout(timer); timer = null; }
      if (!stopped && started) out('pause', 'any');
      else if (!stopped && played >= after) out('pause', 'resume');
    },
    watched() { if (stopped) return; stopped = true; if (timer) { clearTimeout(timer); timer = null; } out('stop', 'scrobble'); },
    close() {
      if (timer) { clearTimeout(timer); timer = null; } if (stopped) return; stopped = true;
      if (since !== null) { played += now() - since; since = null; }
      // (Left before the watched mark: a stop under the mark keeps the place on the service, not a play.)
      if (started || played >= after) out('stop', 'any');
    },
  };
}
