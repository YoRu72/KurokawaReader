// The rules of two-way history sync, pure (no storage, no network): what to bring in, send, take away and skip;
// the waits between tries; the bounded queue of plays that could not be sent.
import { parseKey, type Watch } from './types';

/** What the app remembers of a service between syncs (per profile). */
export interface Memo {
  /** When the last sync ended (ms; absent: never synced — the first sync never takes anything away). */
  at?: number;
  /** The keys both sides had at the last sync, with the local watched time they were synced at. */
  synced: Record<string, number>;
  /** Keys the user un-marked here after a sync (when): taken away from the service, never brought back by an older play. */
  tomb: Record<string, number>;
}
export const emptyMemo = (): Memo => ({ synced: {}, tomb: {} });

export interface Plan { bring: Watch[]; send: Watch[]; remove: Watch[]; skipped: number }

/**
 * The plan of one sync.
 * - `local`: the app's seen marks (key → when). `remote`: what the service gave (everything on the first sync, what
 *   changed since the last one after). `remoteSkipped`: the service's items with no id the app understands.
 * - Brought: a remote play the app lacks — unless the user un-marked it here after the last sync (a tombstone) and the
 *   play is not newer than that (watched elsewhere since: watched wins).
 * - Sent: a local mark the service lacks (not synced before, not in what it gave); with `rewatch`, a mark made again
 *   since the last sync is sent as a new play.
 * - Taken away: a key synced before that the user un-marked here (only after a first sync).
 * - Skipped: local keys and remote items with no id both sides understand.
 */
export function plan(local: Record<string, number>, remote: Watch[], remoteSkipped: number, memo: Memo, o: { rewatch?: boolean; now?: number; /** When the user un-marked keys here (tv/library.ts keeps it); else the sync's time. */ unmarked?: Record<string, number> } = {}): Plan {
  const now = o.now ?? Date.now(); const first = !memo.at;
  const tomb: Record<string, number> = { ...memo.tomb };
  // (Un-marked here since the last sync: kept as a tombstone from now on.)
  if (!first) for (const k of Object.keys(memo.synced)) if (!(k in local) && !(k in tomb)) tomb[k] = o.unmarked?.[k] ?? now;
  const remoteAt = new Map<string, number>();
  for (const w of remote) if (parseKey(w.key)) remoteAt.set(w.key, Math.max(remoteAt.get(w.key) ?? 0, w.at));
  const bring: Watch[] = []; const send: Watch[] = []; const remove: Watch[] = []; let skipped = remoteSkipped;
  for (const w of remote) if (!parseKey(w.key)) skipped++;
  for (const [k, at] of remoteAt) {
    if (k in local) continue;
    const t = tomb[k];
    if (t !== undefined && at <= t) continue;
    bring.push({ key: k, at });
  }
  for (const [k, at] of Object.entries(local)) {
    if (!parseKey(k)) { skipped++; continue; }
    const was = memo.synced[k];
    if (was === undefined) { if (!remoteAt.has(k)) send.push({ key: k, at }); }
    else if (o.rewatch && at > was && !remoteAt.has(k)) send.push({ key: k, at });
  }
  for (const [k, t] of Object.entries(tomb)) {
    if (k in local) continue;
    const r = remoteAt.get(k);
    if (r !== undefined && r > t) continue; // (watched again elsewhere since: brought, not taken away)
    if (memo.synced[k] !== undefined || r !== undefined) remove.push({ key: k, at: t });
  }
  bring.sort((a, b) => a.at - b.at); send.sort((a, b) => a.at - b.at);
  return { bring, send, remove, skipped };
}

/** The memory after a sync that went through: everything brought, sent and given is synced; what was taken away is
 *  forgotten (its tombstone too); tombstones of keys the service no longer had are dropped. */
export function after(memo: Memo, p: Plan, remote: Watch[], local: Record<string, number>, now = Date.now()): Memo {
  const synced = { ...memo.synced };
  for (const w of remote) if (parseKey(w.key) && w.key in local) synced[w.key] = local[w.key];
  for (const w of p.bring) synced[w.key] = w.at;
  for (const w of p.send) synced[w.key] = w.at;
  // (Every removal was sent, so no tombstone is needed any more; a key neither here nor brought is not synced.)
  for (const k of Object.keys(synced)) if (!(k in local) && !p.bring.some((w) => w.key === k)) delete synced[k];
  return { at: now, synced, tomb: {} };
}

/* ---------- waits ---------- */
export const BACKOFF = { baseMs: 1000, capMs: 60_000, tries: 4 } as const;
/** The wait before try `n` (0 first retry): doubled each time, capped. */
export const backoff = (n: number, base: number = BACKOFF.baseMs, cap: number = BACKOFF.capMs): number => Math.min(cap, base * 2 ** Math.max(0, n));
/** A Retry-After header read (seconds or an HTTP date) as ms; undefined when absent or unreadable. */
export function retryAfterMs(v: string | undefined | null, now = Date.now()): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const s = Number(v); if (Number.isFinite(s) && s >= 0) return s * 1000;
  const d = Date.parse(v); return Number.isFinite(d) ? Math.max(0, d - now) : undefined;
}

/* ---------- the device code's polling ---------- */
/** The next wait after an answer (seconds): unchanged while pending, five more after «slow down». */
export const nextInterval = (interval: number, kind: string): number => (kind === 'slow' ? interval + 5 : interval);

/* ---------- plays that could not be sent ---------- */
export interface Queued { svc: string; action: 'start' | 'pause' | 'stop'; key: string; progress: number; at: number }
export const QUEUE_MAX = 50;
/** One more in the queue; the oldest dropped past the bound (how many were). A newer action on the same key replaces
 *  an older pause/start (only its last state matters); a stop is kept. */
export function enqueue(q: Queued[], x: Queued, max = QUEUE_MAX): { q: Queued[]; dropped: number } {
  const out = q.filter((y) => !(y.svc === x.svc && y.key === x.key && y.action !== 'stop'));
  out.push(x); const dropped = Math.max(0, out.length - max);
  return { q: dropped ? out.slice(dropped) : out, dropped };
}
