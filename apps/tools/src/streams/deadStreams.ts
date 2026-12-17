// The player's side of the dead-stream list (./dead.ts keeps it): a short clip where an episode was asked for (the
// player's stub check, player/streamWatch.ts) is marked there, so picking by itself passes it over.
import { fingerprint as fp, isDead as dead, markDead as mark, shortIsStub, STUB_TTL_MS, SHORT_PLAYBACK_SEC } from './dead';
export { STUB_TTL_MS, SHORT_PLAYBACK_SEC };
export type StreamLike = { infoHash?: string | null; fileIdx?: number | null; url?: string | null };
/** (This device's own address is the app's relay, not a stream to remember.) */
const like = (s: StreamLike) => ({ infoHash: s.infoHash ?? undefined, fileIdx: s.fileIdx ?? undefined, url: s.url && !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(s.url) ? s.url : undefined });
export const fingerprint = (s: StreamLike): string | null => fp(like(s));
export const isDead = (s: StreamLike, now = Date.now()): boolean => dead(like(s), now);
export function markDead(s: StreamLike, reason: string, ttl = STUB_TTL_MS, now = Date.now()): boolean { if (!fingerprint(s)) return false; mark(like(s), reason, ttl, now); return true; }
export const shouldFlagAsStub = (o: { durationSec: number; runtimeMinutes?: number | null; isAnime?: boolean; bytesAdvertised?: number | null }): boolean =>
  shortIsStub({ durationSec: o.durationSec, runtimeMinutes: o.runtimeMinutes ?? undefined, anime: o.isAnime, bytes: o.bytesAdvertised ?? undefined });
