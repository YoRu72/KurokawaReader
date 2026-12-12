// New episodes fetched by themselves — what both runners (TV & Movies follows, src/tv/auto.ts; anime rules,
// src/anime/auto.ts) share: the stop rule (until stopped, until the season ends, for N more episodes), the status
// kept on each entry (fetched so far, the last one, the last error, when checked, when the next episode airs), the
// episodes due in a check, and the runners' own state (checking which, running, the next check) for the manager
// (src/views/autoManager.ts). Pure: no DOM, no engine. Ported from Harbor's lib/auto-download.ts,
// lib/auto-download/episodes.ts and lib/auto-download/runner.ts (MIT).

export type AutoStop = { kind: 'off' } | { kind: 'seasonEnd'; value?: number } | { kind: 'count'; value: number; from?: number };
/** What an entry keeps besides its own rule. */
export interface AutoStatus {
  stop?: AutoStop;
  /** Episodes fetched since the entry was made, their keys, the last one («S1E4», «E12»). */
  grabbed?: number; grabbedKeys?: string[]; lastGrabbed?: string;
  /** Why the last check fetched nothing: 'none' no sources found, 'meta' the episodes could not be read. */
  lastError?: 'none' | 'meta' | null;
  lastCheckedAt?: number; nextAir?: number | null;
}
export interface Ep { season: number; episode: number }

export const FIRST_DELAY_MS = 30_000;
export const RUN_BUDGET_MS = 8 * 60_000;
export const MAX_CONCURRENT = 2;
export const ENQUEUE_TIMEOUT_MS = 60_000;

export const grabKey = (id: string | number, season: number | null, episode: number): string => `${id}:${season != null ? `S${season}` : ''}E${episode}`;
export const epLabel = (e: Ep | { season?: number | null; episode: number }): string => (e.season != null ? `S${e.season}E${e.episode}` : `E${e.episode}`);
export const normalStop = (s: unknown): AutoStop => {
  const x = s as AutoStop | undefined;
  return x && (x.kind === 'seasonEnd' || (x.kind === 'count' && Number(x.value) > 0)) ? x : { kind: 'off' };
};
/** Episodes still allowed by a count rule (Infinity otherwise). */
export function remaining(st: AutoStatus): number {
  const s = normalStop(st.stop); if (s.kind !== 'count') return Infinity;
  const g = st.grabbed ?? 0; return Math.max(0, s.value - (g - (s.from ?? g)));
}
/** A count rule used up, or the season of a season rule over (the cursor in a later season). */
export function limitReached(st: AutoStatus, cursorSeason?: number): boolean {
  const s = normalStop(st.stop);
  if (s.kind === 'count') return remaining(st) <= 0;
  return s.kind === 'seasonEnd' && s.value != null && cursorSeason != null && cursorSeason > s.value;
}
/** The stop rule made concrete at its first check: a count counts from what was fetched by then; a season rule
 *  keeps the season being fetched. Unchanged when it already is. */
export function anchorStop(st: AutoStatus, season: number | null): AutoStop {
  const s = normalStop(st.stop);
  if (s.kind === 'count' && s.from == null) return { ...s, from: st.grabbed ?? 0 };
  if (s.kind === 'seasonEnd' && s.value == null && season != null) return { ...s, value: season };
  return s;
}
/** The episodes a check fetches, in order: aired ones (the caller's list), not fetched yet (`had`), only the rule's
 *  season for a season rule, no more than a count rule leaves. */
export function eligible<E extends { season?: number | null; episode: number }>(id: string | number, aired: E[], st: AutoStatus, had: (e: E) => boolean): E[] {
  const s = normalStop(st.stop); const keys = new Set(st.grabbedKeys ?? []);
  let pool = [...aired].sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || a.episode - b.episode);
  if (s.kind === 'seasonEnd' && s.value != null) pool = pool.filter((e) => e.season == null || e.season === s.value);
  const left = remaining(st); const out: E[] = []; const seen = new Set<string>();
  for (const e of pool) {
    if (out.length >= left) break;
    const k = grabKey(id, e.season ?? null, e.episode); if (seen.has(k) || keys.has(k) || had(e)) continue;
    seen.add(k); out.push(e);
  }
  return out;
}
/** When the next episode airs (ms), from a list of release dates; null when none is known ahead. */
export function nextUnaired(dates: (string | number | undefined | null)[], now = Date.now()): number | null {
  let soonest: number | null = null;
  for (const d of dates) { const at = typeof d === 'number' ? d : d ? Date.parse(d) : NaN; if (Number.isFinite(at) && at > now && (soonest == null || at < soonest)) soonest = at; }
  return soonest;
}
/** A grab written into the status (once per key). */
export function recordGrab<T extends AutoStatus>(st: T, key: string, label: string): T {
  const keys = st.grabbedKeys ?? []; if (keys.includes(key)) return st;
  return { ...st, grabbedKeys: [...keys, key].slice(-400), grabbed: (st.grabbed ?? 0) + 1, lastGrabbed: label, lastError: null };
}

/** At most `max` jobs at once, the rest waiting their turn. */
export function createLimiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0; const queue: (() => void)[] = [];
  const next = () => { active--; queue.shift()?.(); };
  return <T>(fn: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    const start = () => { active++; fn().then(resolve, reject).finally(next); };
    if (active < max) start(); else queue.push(start);
  });
}
export const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => { const tm = setTimeout(() => reject(new Error('timeout')), ms); p.then(resolve, reject).finally(() => clearTimeout(tm)); });

/* ---------- the runners' state ---------- */
type Kind = 'tv' | 'anime';
const checking = new Set<string>(); const running = new Set<Kind>(); const nextAt: Partial<Record<Kind, number>> = {};
const subs = new Set<() => void>();
const changed = () => { for (const f of [...subs]) f(); };
export const onAutoState = (fn: () => void): (() => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
export const isChecking = (key: string): boolean => checking.has(key);
export const isRunning = (): boolean => running.size > 0;
/** The next scheduled check of either runner (ms), or null. */
export const nextRunAt = (): number | null => { const xs = Object.values(nextAt).filter((x): x is number => !!x); return xs.length ? Math.min(...xs) : null; };
export function setNextRun(kind: Kind, at: number | null): void { if (at) nextAt[kind] = at; else delete nextAt[kind]; changed(); }
export function setRunning(kind: Kind, on: boolean): void { if (on) running.add(kind); else { running.delete(kind); } changed(); }
export function setChecking(key: string, on: boolean): void { if (on) checking.add(key); else checking.delete(key); changed(); }
/** A run with its 8-minute budget: the signal aborts when it is spent. */
export async function budgeted<T>(fn: (signal: AbortSignal) => Promise<T>, ms = RUN_BUDGET_MS): Promise<T | undefined> {
  const ac = new AbortController(); let tm: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<undefined>((r) => { tm = setTimeout(() => { ac.abort(); r(undefined); }, ms); });
  try { return await Promise.race([fn(ac.signal), deadline]); } finally { clearTimeout(tm); }
}
