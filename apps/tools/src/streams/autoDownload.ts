// What a new episode is downloaded from, found without the user: the streams gathered for it scored (./score.ts),
// at most the wanted height, files under 10 MB and samples left out, the trust filter applied (./trust.ts); then up
// to eight cached ones tried through the debrid services (the episode's file as one direct download), then — when
// torrents are allowed — up to four torrents with seeders. Ported from Harbor's lib/auto-download/resolve.ts (MIT).
import type { StreamItem } from './parse';
import { placeOf } from '../releases/favourites';
import { favouredFirst, scoreStream } from './score';
import { untrusted } from './trust';
import { markerCached } from './cached';
import type { Debrid, DebridLink, EpisodeHint } from '../debrid';
import { debridLinkFor, downloadServices } from '../downloads/viaDebrid';

export const MIN_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_CACHED_TRIES = 8;
export const MAX_P2P_TRIES = 4;
export type DownloadPick<T> = { kind: 'debrid'; stream: T; link: DebridLink; via: Debrid } | { kind: 'direct'; stream: T } | { kind: 'p2p'; stream: T; others: T[] };
type Item = Pick<StreamItem, 'name' | 'title' | 'description' | 'filename' | 'url' | 'infoHash' | 'fileIdx' | 'resolution' | 'codec' | 'seeders' | 'cached' | 'size' | 'videoSize' | 'ytId' | 'externalUrl' | 'nzbUrl'> & { release?: Pick<StreamItem['release'], 'type'> | null };

const passesMaxHeight = (s: Item, max?: number | null): boolean => !max || (s.resolution || 480) <= max;
/** A sample, or a file under 10 MB. */
export const isStubFile = (s: Item): boolean => /\bsample\b/i.test(s.filename ?? '') || ((s.videoSize || s.size) > 0 && (s.videoSize || s.size) < MIN_FILE_BYTES);
const onService = (s: Item, services: Debrid[]): boolean => services.some((d) => s.cached?.[d.id] === true);

/** The services asked once, in one batch each, about the hashes not asked yet; their answers put on the streams. */
export async function askServices(items: Item[], services: Debrid[], signal: AbortSignal): Promise<void> {
  const byHash = new Map<string, Item[]>(); for (const s of items) if (s.infoHash) { const h = s.infoHash.toLowerCase(); byHash.set(h, [...(byHash.get(h) ?? []), s]); }
  await Promise.all(services.map(async (d) => {
    const hashes = [...byHash].filter(([, xs]) => xs.some((x) => x.cached?.[d.id] === undefined)).map(([h]) => h); if (!hashes.length) return;
    const r = await d.cacheCheck(hashes, signal).catch(() => null); if (!r?.ok) return;
    for (const h of hashes) for (const x of byHash.get(h) ?? []) (x.cached ??= {})[d.id] = r.data[h] === true;
  }));
}

/** By the score, his favourite groups' ahead (./score.ts). */
function byScore<T extends Item>(items: T[]): T[] { const all = items.map((s) => scoreStream(s)).sort((a, b) => b.score - a.score); return (favouredFirst(all, placeOf('anime')) ?? all).map((x) => x.s); }

/** The download for an episode among its streams, or null. */
export async function resolveBestDownload<T extends Item>(items: T[], o: { allowP2p: boolean; maxHeight?: number | null; hint?: EpisodeHint; services?: Debrid[]; signal?: AbortSignal; /** The items' own order kept (a rule ranked them), not the score's. */ ordered?: boolean; /** A pack with no file named is not fetched whole by torrent (one episode wanted, not its season). */ noWholePacks?: boolean }): Promise<DownloadPick<T> | null> {
  const signal = o.signal ?? new AbortController().signal;
  const kept = items.filter((s) => passesMaxHeight(s, o.maxHeight) && !isStubFile(s) && !untrusted(s));
  const cands = o.ordered ? kept : byScore(kept);
  const services = o.services ?? (await downloadServices());
  if (services.length) await askServices(cands, services, signal).catch(() => undefined);
  // (Cached: held by a service asked here, or a direct link its add-on marks cached — a debrid key in the add-on.)
  const cached = cands.filter((s) => (s.infoHash && onService(s, services)) || (s.url && markerCached(s))).slice(0, MAX_CACHED_TRIES);
  for (const s of cached) {
    if (signal.aborted) return null;
    if (s.url) return { kind: 'direct', stream: s };
    const l = await debridLinkFor(s, { hint: o.hint, services, signal }); if (l) return { kind: 'debrid', stream: s, ...l };
  }
  if (!o.allowP2p || signal.aborted) return null;
  const p2p = cands.filter((s) => !!s.infoHash && !onService(s, services) && s.seeders !== 0 && !(o.noWholePacks && s.release?.type === 'batch' && s.fileIdx === undefined)).slice(0, MAX_P2P_TRIES);
  return p2p.length ? { kind: 'p2p', stream: p2p[0], others: p2p.slice(1) } : null;
}
