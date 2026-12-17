// Links of cached streams asked for ahead, so the one played starts at once (Harbor's playback-preparation.ts, MIT):
// only streams a service answered «cached», the first two of a list, one at a time per service, six a minute and
// thirty an hour at most; a link kept two minutes (64 at most), a request under way shared, a bad link let go.
import { magnetFromHash, type Debrid, type DebridLink, type EpisodeHint } from './index';

type Stream = { infoHash?: string; fileIdx?: number; libraryFile?: string; url?: string; cached?: Partial<Record<Debrid['id'], boolean>> };
const PREPARED_LINK_TTL_MS = 2 * 60 * 1000;
const MAX_PREPARES_PER_MINUTE = 6;
const MAX_PREPARES_PER_HOUR = 30;
const MAX_CACHE_ENTRIES = 64;

const prepared = new Map<string, { data: DebridLink; expiresAt: number }>();
const inFlight = new Map<string, Promise<DebridLink | null>>();
const activeProviders = new Set<Debrid['id']>();
const prepareStarts: number[] = [];
const clientIds = new WeakMap<Debrid, number>(); let nextClientId = 0;
const clientId = (d: Debrid): number => { let id = clientIds.get(d); if (id == null) clientIds.set(d, (id = ++nextClientId)); return id; };

/** A stream from the account's library asks its file by name (../streams/library.ts). */
const hintFor = (s: Stream, hint?: EpisodeHint): EpisodeHint | undefined => (s.libraryFile ? { season: hint?.season ?? null, episode: hint?.episode ?? null, file: s.libraryFile } : hint);
function preparationKey(s: Stream, d: Debrid, hint?: EpisodeHint): string | null {
  const hash = s.infoHash?.trim().toLowerCase(); if (!hash) return null;
  return [d.id, clientId(d), hash, s.fileIdx ?? '', hint?.season ?? '', hint?.episode ?? '', s.libraryFile ?? ''].join('|');
}
const isVerifiedFor = (s: Stream, d: Debrid): boolean => s.cached?.[d.id] === true;

function prune(now = Date.now()): void {
  for (const [k, e] of prepared) if (e.expiresAt <= now) prepared.delete(k);
  const hourAgo = now - 60 * 60 * 1000; while (prepareStarts.length && prepareStarts[0] < hourAgo) prepareStarts.shift();
  while (prepared.size > MAX_CACHE_ENTRIES) prepared.delete(prepared.keys().next().value as string);
}
function reservePreparation(now = Date.now()): boolean {
  prune(now); const minuteAgo = now - 60 * 1000; let inMinute = 0;
  for (let i = prepareStarts.length - 1; i >= 0 && prepareStarts[i] >= minuteAgo; i--) inMinute++;
  if (inMinute >= MAX_PREPARES_PER_MINUTE || prepareStarts.length >= MAX_PREPARES_PER_HOUR) return false;
  prepareStarts.push(now); return true;
}
function cachedLink(key: string): DebridLink | null {
  prune(); const e = prepared.get(key); if (!e) return null;
  prepared.delete(key); prepared.set(key, e); return e.data;
}
function waitForPending(pending: Promise<DebridLink | null>, signal: AbortSignal): Promise<DebridLink | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: DebridLink | null) => { if (settled) return; settled = true; signal.removeEventListener('abort', onAbort); resolve(v); };
    const onAbort = () => finish(null);
    signal.addEventListener('abort', onAbort, { once: true }); void pending.then(finish, () => finish(null));
  });
}
async function prepareOne(s: Stream, d: Debrid, hint: EpisodeHint | undefined, signal: AbortSignal): Promise<DebridLink | null> {
  if (signal.aborted || s.url || !isVerifiedFor(s, d)) return null;
  const key = preparationKey(s, d, hint); if (!key) return null;
  const have = cachedLink(key); if (have) return have;
  const existing = inFlight.get(key); if (existing) return waitForPending(existing, signal);
  if (activeProviders.has(d.id) || !reservePreparation()) return null;
  activeProviders.add(d.id);
  const pending = (async () => {
    try {
      const r = await d.playableUrl(magnetFromHash(s.infoHash!), s.fileIdx, signal, hintFor(s, hint));
      if (!r.ok || signal.aborted) return null;
      prepared.set(key, { data: r.data, expiresAt: Date.now() + PREPARED_LINK_TTL_MS }); prune(); return r.data;
    } catch { return null; } finally { activeProviders.delete(d.id); inFlight.delete(key); }
  })();
  inFlight.set(key, pending);
  return waitForPending(pending, signal);
}
function selectPreparationCandidates(streams: Stream[], debrids: Debrid[], hint?: EpisodeHint): { stream: Stream; debrid: Debrid }[] {
  const selected: { stream: Stream; debrid: Debrid }[] = []; const seen = new Set<string>();
  for (const stream of streams) {
    if (selected.length >= 2) break;
    if (stream.url || !stream.infoHash) continue;
    const debrid = debrids.find((d) => isVerifiedFor(stream, d)); if (!debrid) continue;
    const key = preparationKey(stream, debrid, hint); if (!key || seen.has(key)) continue;
    seen.add(key); selected.push({ stream, debrid });
  }
  return selected;
}

/** Which links the list would prepare now ('' none): asked again only when it changes. */
export const preparationSignature = (streams: Stream[], debrids: Debrid[], hint?: EpisodeHint): string =>
  selectPreparationCandidates(streams, debrids, hint).map(({ stream, debrid }) => preparationKey(stream, debrid, hint)).filter(Boolean).join('||');

/** The first two cached streams' links prepared, each service's one after the other. */
export async function prepareCached(streams: Stream[], debrids: Debrid[], hint: EpisodeHint | undefined, signal: AbortSignal): Promise<void> {
  const byProvider = new Map<Debrid['id'], { stream: Stream; debrid: Debrid }[]>();
  for (const c of selectPreparationCandidates(streams, debrids, hint)) byProvider.set(c.debrid.id, [...(byProvider.get(c.debrid.id) ?? []), c]);
  await Promise.all([...byProvider.values()].map(async (list) => { for (const c of list) { if (signal.aborted) return; await prepareOne(c.stream, c.debrid, hint, signal); } }));
}
/** A prepared link (or the one being prepared) for this stream on this service. */
export async function preparedLink(s: Stream, d: Debrid, hint: EpisodeHint | undefined, signal: AbortSignal): Promise<DebridLink | null> {
  const key = preparationKey(s, d, hint); if (!key) return null;
  const have = cachedLink(key); if (have) return have;
  const pending = inFlight.get(key); return pending ? waitForPending(pending, signal) : null;
}
/** A prepared link that turned out bad, let go. */
export function dropPrepared(s: Stream, d: Debrid, hint?: EpisodeHint): void { const key = preparationKey(s, d, hint); if (key) prepared.delete(key); }
