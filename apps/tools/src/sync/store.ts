// What the app keeps for the tracking services. The owner's application values (client id, and the secret where the
// service's sign-in needs one) are kept once for the device under «kt.sync.secret.<service>»; each profile has its own
// account: «kt.sync.<service>.<profile>.token» (the sign-in), «.state» (switches, the last sync, its memory and the
// one error line) and «.queue» (plays waiting to be sent). Keys that hold «token» or «secret» never travel in a
// settings backup (backup.ts) and none of these is part of a profile's export (PROFILE_KEYS); deleting a profile
// empties them (profiles.ts). Nothing here is ever written to a log.
import { activeId } from '../library/profiles';
import { emptyMemo, type Memo, type Queued } from './core';
import type { SvcId, Stamps } from './types';

const ls = (): Storage => globalThis.localStorage;
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(ls().getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown): void => { try { if (v === null) ls().removeItem(k); else ls().setItem(k, JSON.stringify(v)); } catch { /* full */ } };
const listeners = new Set<() => void>();
/** Told when anything of a service changes (the card redraws). */
export function onSync(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
/** (Also told by the Stremio account's own store, sync/stremio.ts: the card redraws.) */
export const changed = (): void => { listeners.forEach((f) => { try { f(); } catch { /* a closed view */ } }); };

/* ---------- the owner's application ---------- */
export interface Creds { id: string; secret: string }
const CREDS = (svc: SvcId): string => `kt.sync.secret.${svc}`;
const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/[^\x21-\x7e]/g, '').slice(0, 200) : '');
export const creds = (svc: SvcId): Creds => { const c = read<Partial<Creds>>(CREDS(svc), {}); return { id: clean(c.id), secret: clean(c.secret) }; };
/** Kept (`quiet`: the card that typed them is not redrawn — it updates its own button). */
export function setCreds(svc: SvcId, c: Partial<Creds>, quiet = false): void { const n = { ...creds(svc), ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, clean(v)])) }; write(CREDS(svc), n.id || n.secret ? n : null); if (!quiet) changed(); }

/* ---------- the profile's account ---------- */
export interface Tok { access: string; refresh?: string; exp?: number; name: string; at: number }
const base = (svc: SvcId, pid = activeId()): string => `kt.sync.${svc}.${pid}`;
const TOK = (svc: SvcId, pid?: string): string => `${base(svc, pid)}.token`;
export const tok = (svc: SvcId): Tok | null => { const t = read<Tok | null>(TOK(svc), null); return t && typeof t.access === 'string' && t.access ? t : null; };
export function keepTok(svc: SvcId, t: Tok | null): void { write(TOK(svc), t); changed(); }
export const signedIn = (svc: SvcId): boolean => !!tok(svc);

/* ---------- switches, the last sync, its memory ---------- */
export interface Prefs { scrobble: boolean; history: boolean; watchlist: boolean; watchlistPush: boolean; resume: boolean }
export const DEFAULT_PREFS: Prefs = { scrobble: true, history: true, watchlist: true, watchlistPush: true, resume: false };
export interface Result { brought: number; sent: number; skipped: number }
export interface State {
  prefs: Prefs;
  /** The last sync that went through: when, and its result line. */
  last?: { at: number; result: Result };
  memo: Memo;
  /** The service's last-activity stamps at the last sync (unchanged: nothing to bring). */
  stamps?: Stamps;
  /** The service's watchlist titles already brought into the library (one taken out here is not brought again). */
  wlIn?: string[];
  /** Watchlist titles already sent (so each is sent once). */
  wlSent?: string[];
  /** The one error shown in the card (with «Try again»), until a sync goes through. */
  error?: { at: number; why: string };
  /** The one quiet line of the player's plays (never a toast). */
  line?: { at: number; text: string };
}
const STATE = (svc: SvcId, pid?: string): string => `${base(svc, pid)}.state`;
export function state(svc: SvcId): State {
  const s = read<Partial<State>>(STATE(svc), {});
  return { ...s, prefs: { ...DEFAULT_PREFS, ...(s.prefs ?? {}) }, memo: { ...emptyMemo(), ...(s.memo ?? {}) } } as State;
}
export function patchState(svc: SvcId, p: Partial<State>): void { write(STATE(svc), { ...state(svc), ...p }); changed(); }
export function setPrefs(svc: SvcId, p: Partial<Prefs>): void { const s = state(svc); patchState(svc, { prefs: { ...s.prefs, ...p } }); }
/** Signed out: the account and everything synced with it forgotten (the switches stay). */
export function forget(svc: SvcId): void { const s = state(svc); write(TOK(svc), null); write(STATE(svc), { prefs: s.prefs, memo: emptyMemo() }); write(QUEUE(svc), null); changed(); }

/* ---------- the profile's own choice for rewatches (all services) ---------- */
const OPTS = (pid = activeId()): string => `kt.sync.all.${pid}.opts`;
export const rewatchNew = (): boolean => !!read<{ rewatch?: boolean }>(OPTS(), {}).rewatch;
export function setRewatchNew(on: boolean): void { write(OPTS(), { ...read<object>(OPTS(), {}), rewatch: on }); changed(); }

/* ---------- plays waiting to be sent ---------- */
const QUEUE = (svc: SvcId, pid?: string): string => `${base(svc, pid)}.queue`;
export const queue = (svc: SvcId): Queued[] => read<Queued[]>(QUEUE(svc), []);
export function putQueue(svc: SvcId, q: Queued[]): void { write(QUEUE(svc), q.length ? q : null); }
