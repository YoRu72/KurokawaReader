// A torrent cached on a debrid service played from the service (Settings → Streaming, on by default once a service
// has a key): the services that hold it asked for the file's direct link — a link prepared ahead used when there is
// one —, a link too small to be the video refused and the next service tried (Harbor's streams/resolve.ts, MIT). A
// stream not checked yet (the last link, a pick made before the answers) is checked first. The open list prepares
// its first two cached links, and the next episode's are prepared with its streams found early.
import { debridMessage, debridServices, magnetFromHash, type Debrid, type DebridFail, type DebridId, type DebridLink, type EpisodeHint } from '../debrid';
import { dropPrepared, preparationSignature, prepareCached, preparedLink } from '../debrid/prepare';
import { pickPrefs } from './pick';
import type { Session, Target } from './gather';
export { dropPrepared };

type Stream = { infoHash?: string; fileIdx?: number; libraryFile?: string; inLibrary?: Partial<Record<DebridId, boolean>>; url?: string; cached?: Partial<Record<DebridId, boolean>>; size?: number; release?: unknown };
export type ResolveResult = { ok: true; data: DebridLink; via: Debrid } | { ok: false; code: string; tried: { debrid: Debrid; fail: DebridFail }[] };
const ERROR_VIDEO_MAX_BYTES = 80 * 1024 * 1024;
/** How long a stream not checked yet waits for the services' answer (ms). */
const CHECK_MS = 5000;

/** A link whose size the service gave under 80 MiB is a stub or an error video (unless the stream itself said it was
 *  that small); one under 40 % of the size the stream said (over 100 MB) is another file — Harbor's validateLink. */
export function validateLink(l: DebridLink, expected?: number | null): boolean {
  if (!(l.size != null && l.size > 0)) return true;
  if (l.size < ERROR_VIDEO_MAX_BYTES && (expected == null || expected > ERROR_VIDEO_MAX_BYTES)) return false;
  return !(expected != null && expected > 100 * 1024 * 1024 && l.size < expected * 0.4);
}
/** The size a stream says its file is: none when it is unknown or the size of the whole pack. */
const expectedOf = (s: Stream): number | null => (s.size && s.size > 0 && s.size !== (s.release as { packSize?: number } | undefined)?.packSize ? s.size : null);

/** Harbor's debrid streak: a service failing on its side (not a refused key) twice in a row is taken as down for a
 *  while — torrents then go peer to peer at once —; a success sets it back. A transient failure is tried once more. */
export const DEBRID_TRANSIENT = new Set(['network', 'timeout', 'stalled', 'error', 'parse', 'upstream-unavailable', 'stub-or-error-video', 'still-downloading', 'all-debrids-failed', 'no-debrid-could-play']);
export const debridSide = (r: ResolveResult): boolean => !r.ok && r.code !== 'aborted' && (DEBRID_TRANSIENT.has(r.code) || /^http-5\d\d$/.test(r.code) || (r.tried.length > 0 && r.tried.every((x) => DEBRID_TRANSIENT.has(x.fail.code) || /^http-5\d\d$/.test(x.fail.code))));
export class DebridStreak {
  streak = 0; downUntil = 0;
  constructor(readonly downMs = 10 * 60_000, readonly now: () => number = Date.now) {}
  get down(): boolean { return this.now() < this.downUntil; }
  /** One resolve's end: true when this failure makes the services down. */
  note(r: ResolveResult): boolean {
    if (r.ok) { this.streak = 0; this.downUntil = 0; return false; }
    // (A failure of another kind — a refused key, a file not there — breaks the run, as Harbor's does.)
    if (!debridSide(r)) { this.streak = 0; return false; }
    if (++this.streak >= 2) { this.streak = 0; this.downUntil = this.now() + this.downMs; return true; }
    return false;
  }
}
export const debridStreak = new DebridStreak();
/** The services cached streams play through: none when the setting is off. */
export const streamServices = async (): Promise<Debrid[]> => (pickPrefs().streamDebridCached ? debridServices() : []);
/** Which file of a pack is the episode. */
export const hintOf = (x: Target | { season?: number; episode?: number }): EpisodeHint | undefined => {
  const t = 'kind' in x ? (x.kind === 'title' ? x : null) : x;
  return t?.season != null && t.episode != null ? { season: t.season, episode: t.episode } : undefined;
};

/** The services not asked yet asked about this one stream; the «cached» answers put on it. A torrent the account
 *  holds is cached there: the only way to know it on Real-Debrid, which answers no cache check (a last link kept
 *  without its answers, a pick made before the list's arrived). */
export async function checkCached(s: Stream, services: Debrid[], signal: AbortSignal): Promise<void> {
  const hash = s.infoHash?.toLowerCase();
  for (const d of services) if (s.inLibrary?.[d.id] && s.cached?.[d.id] === undefined) (s.cached ??= {})[d.id] = true;
  const ask = services.filter((d) => s.cached?.[d.id] === undefined); if (!hash || !ask.length) return;
  const ac = new AbortController(); const stop = () => ac.abort(); signal.addEventListener('abort', stop, { once: true }); const tm = setTimeout(stop, CHECK_MS);
  try {
    await Promise.all(ask.map(async (d) => {
      const r = await d.cacheCheck([hash], ac.signal).catch(() => null); if (r?.ok && r.data[hash] === true) { (s.cached ??= {})[d.id] = true; return; }
      // (Its account's torrents: one listing, kept a while, shared with the list's cache checks.)
      const l = await Promise.resolve().then(() => d.listLibrary(ac.signal)).catch(() => null);
      if (l?.ok && l.data.some((e) => e.hash?.toLowerCase() === hash)) (s.cached ??= {})[d.id] = true;
    }));
  } finally { clearTimeout(tm); signal.removeEventListener('abort', stop); }
}

/** The link of a cached stream from the services that hold it, in their order. */
export async function resolveViaDebrids(s: Stream, debrids: Debrid[], signal: AbortSignal, hint?: EpisodeHint): Promise<ResolveResult> {
  const tried: { debrid: Debrid; fail: DebridFail }[] = [];
  const holding = debrids.filter((d) => s.cached?.[d.id] === true);
  if (!s.infoHash || !holding.length) return { ok: false, code: 'not-cached', tried };
  // (A stream from the account's library: its file asked by name.)
  if (s.libraryFile) hint = { season: hint?.season ?? null, episode: hint?.episode ?? null, file: s.libraryFile };
  for (const d of holding) {
    if (signal.aborted) return { ok: false, code: 'aborted', tried };
    const ready = await preparedLink(s, d, hint, signal);
    const r = ready ? { ok: true as const, data: ready } : await d.playableUrl(magnetFromHash(s.infoHash), s.fileIdx, signal, hint);
    if (!r.ok) { tried.push({ debrid: d, fail: r }); if (r.code === 'aborted') return { ok: false, code: 'aborted', tried }; continue; }
    if (validateLink(r.data, expectedOf(s))) return { ok: true, data: r.data, via: d };
    dropPrepared(s, d, hint); tried.push({ debrid: d, fail: { ok: false, code: 'stub-or-error-video', status: 0 } });
  }
  return { ok: false, code: tried[tried.length - 1]?.fail.code ?? 'all-debrids-failed', tried };
}

const ACCOUNT_CODES = new Set(['unauthorized', 'not-premium', 'rate-limited']);
/** What the user must hear of a failed resolve (a refused key, an account not premium, too many requests), or null. */
export function accountTrouble(r: ResolveResult): string | null {
  const bad = r.ok ? undefined : r.tried.find((x) => ACCOUNT_CODES.has(x.fail.code));
  return bad ? debridMessage(bad.debrid.name, bad.fail) : null;
}

// (Preparing is not stopped when the list closes: the stream tapped is very likely one of the two.)
const forever = new AbortController().signal; let lastSig = '';
/** The first two cached streams of a list prepared, when they change. */
export async function prepareTop(items: Stream[], hint?: EpisodeHint): Promise<void> {
  const services = await streamServices(); if (!services.length) return;
  const sig = preparationSignature(items, services, hint); if (!sig || sig === lastSig) return; lastSig = sig;
  await prepareCached(items, services, hint, forever);
}
/** A search found ahead (the next episode): its streams checked while it runs, then its first two cached links prepared. */
export async function warmSession(s: Session, hint?: EpisodeHint): Promise<void> {
  if (!(await streamServices()).length) return;
  const off = s.subscribe(() => undefined);
  // (The services' last answers come a moment after the sources'.)
  try { await s.done; await new Promise((r) => setTimeout(r, 3000)); } finally { off(); }
  await prepareTop(s.items(), hint);
}
