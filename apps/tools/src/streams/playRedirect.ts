// An add-on's play link that only redirects to the file (debridio, MediaFusion): followed once before the player gets
// it, so each seek — a range request — goes straight to the file instead of through the add-on's 302 every time. One
// byte asked for, as a player would (its user agent, Range 0-0, no compression); the file's address is taken only when
// the answer is a 206 of a real video with a size, set no cookie, and stayed on https without a user or password.
// Anything else — a slow add-on (2.5 s at most), a page, a cookie — plays the add-on's own link as before. Nothing is
// kept: signed links expire. Ported from Harbor's src/lib/streams/playback-redirect.ts and
// src-tauri/src/playback_redirect.rs (MIT), on our own request().
import { request, header } from '../http';

const HOSTS = new Set(['addon.debridio.com', 'mediafusion.elfhosted.com']);
const BUDGET_MS = 2500;
export const PLAYER_UA = 'VLC/3.0.20 LibVLC/3.0.20';

/** Whether `url` is one of the add-on links measured to redirect (plain https, no port, no user). */
export function redirectCandidate(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && !u.port && HOSTS.has(u.hostname); } catch { return false; }
}
const MEDIA = /^(video\/|audio\/)|^application\/(octet-stream|force-download|x-matroska)$/;
/** The file's address from the answer to the one-byte ask, or null (pure: the rules above). */
export function fileFromAnswer(asked: string, r: { status: number; url: string; headers: Record<string, string> }): string | null {
  if (!r.url || r.url === asked || r.status !== 206 || header(r, 'set-cookie') !== undefined) return null;
  const size = /^bytes 0-0\/(\d+)$/.exec((header(r, 'content-range') ?? '').trim());
  const type = (header(r, 'content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!size || !(Number(size[1]) > 0) || !MEDIA.test(type)) return null;
  try { const u = new URL(r.url); return u.protocol === 'https:' && !u.username && !u.password ? r.url : null; } catch { return null; }
}
/** The link to hand the player: the file behind an add-on's redirect, or `url` itself. */
export async function resolvePlayRedirect(url: string, headers?: Record<string, string>): Promise<string> {
  if ((headers && Object.keys(headers).length) || !redirectCandidate(url)) return url;
  try {
    const r = await request(url, { headers: { 'User-Agent': PLAYER_UA, Range: 'bytes=0-0', 'Accept-Encoding': 'identity' }, timeoutMs: BUDGET_MS, maxBytes: 1, isolated: true });
    return fileFromAnswer(url, r) ?? url;
  } catch { return url; }
}
