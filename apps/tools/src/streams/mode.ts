// Which kind of stream is wanted (Settings → Streaming): both, direct and debrid links only (no peer to peer), or
// peer to peer first and only. A kind that is not there leaves every stream in, so the list is never empty because
// of it; outside watch pages alone do not count as direct links. Ported from Harbor's src/lib/streams/mode.ts (MIT).
import type { StreamItem } from './parse';
import { cachedOn, DEBRID_TAG_RX, CACHED_MARKER_RX } from './cached';

export type StreamMode = 'both' | 'addons' | 'p2p';
type Item = Pick<StreamItem, 'infoHash' | 'url' | 'cached' | 'name' | 'title' | 'description' | 'filename' | 'videoSize' | 'notWebReady' | 'headers' | 'responseHeaders'>;
const VIDEO_EXT_RX = /\.(?:mkv|mp4|avi|mov|m4v|webm|ts|m3u8|mpd|flv|wmv|m2ts|mpg|mpeg|ogv|3gp)(?:[?#]|$)/i;

/** A torrent played from its peers: a hash, not cached on a service, no service tag or cached marker in its text. */
export function isP2p(s: Item): boolean {
  if (!s.infoHash || s.url || cachedOn(s).length) return false;
  const x = `${s.name ?? ''} ${s.title ?? ''} ${s.description ?? ''}`; return !DEBRID_TAG_RX.test(x) && !CACHED_MARKER_RX.test(x);
}
/** Whether a stream that is not peer to peer looks like a video the app plays itself: a video file's name or
 *  address, a size, request headers, or a hash a service holds. A plain web address alone is not enough. */
export function directEvidence(s: Item): boolean {
  if (VIDEO_EXT_RX.test(s.url?.trim() ?? '') || VIDEO_EXT_RX.test(s.filename ?? '')) return true;
  if ((s.videoSize ?? 0) > 0 || s.notWebReady || s.headers || s.responseHeaders) return true;
  return !!s.infoHash && !isP2p(s);
}
/** The streams the mode keeps (all of them when it would keep none). */
export function byMode<T extends Item>(items: readonly T[], mode: StreamMode | string | undefined): T[] {
  if (mode === 'p2p') { const p = items.filter(isP2p); return p.length ? p : [...items]; }
  if (mode !== 'addons') return [...items];
  const rest = items.filter((s) => !isP2p(s)); return rest.some(directEvidence) ? rest : [...items];
}
