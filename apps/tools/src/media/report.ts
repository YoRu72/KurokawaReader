// A media server's video in the app's player: the server told how far it got (Plex's timeline, Jellyfin's playing
// session) as it plays, on a pause and on closing, and marked watched there when the player counts it watched — so
// the server's own apps resume it at the same place. Never in playback's way: a failed report is dropped.
import { getSettings } from '../settings';
import { request } from '../http';
import * as P from './plex';
import { jfAuth, noteProgress } from './index';

const EVERY_MS = 10_000;
export function attachServerReport(video: HTMLVideoElement, meta: { srv?: string; srvItem?: string }): { watched(): void; close(): void } | null {
  const s = (getSettings().mediaServers ?? []).find((x) => x.id === meta.srv); const id = meta.srvItem;
  if (!s || !id || (s.type !== 'plex' && s.type !== 'jellyfin')) return null;
  const at = () => (Number.isFinite(video.currentTime) ? video.currentTime * 1000 : 0); const len = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration * 1000 : undefined);
  const jf = (path: string, body: unknown) => request(`${s.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-emby-authorization': jfAuth(s.token), authorization: jfAuth(s.token) }, body: JSON.stringify(body) });
  const tell = (state: 'playing' | 'paused' | 'stopped') => {
    const p = s.type === 'plex' ? P.plexTimeline(s, id, state, at(), len())
      : jf(state === 'stopped' ? '/Sessions/Playing/Stopped' : '/Sessions/Playing/Progress', { ItemId: id, PositionTicks: Math.round(at() * 1e4), IsPaused: state === 'paused', CanSeek: true });
    void Promise.resolve(p).catch(() => undefined);
  };
  // (Nothing told before it really plays: a video that never started must not move the server's resume point to 0.)
  let started = false; let played = false;
  const onPlay = () => { played = true; if (!started && s.type === 'jellyfin') { started = true; void jf('/Sessions/Playing', { ItemId: id, PositionTicks: Math.round(at() * 1e4), CanSeek: true }).catch(() => undefined); } tell('playing'); };
  const onPause = () => { if (played) tell('paused'); };
  video.addEventListener('playing', onPlay); video.addEventListener('pause', onPause);
  const tm = setInterval(() => { if (played && !video.paused) tell('playing'); }, EVERY_MS);
  let closed = false; let done = false;
  return {
    watched: () => { done = true; void noteProgress(s.id, id, { played: true }); const p = s.type === 'plex' ? P.plexScrobble(s, id, true) : request(`${s.url}/Users/${encodeURIComponent(s.userId ?? '')}/PlayedItems/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'x-emby-authorization': jfAuth(s.token), authorization: jfAuth(s.token) } }); void Promise.resolve(p).catch(() => undefined); },
    close: () => { if (closed) return; closed = true; clearInterval(tm); video.removeEventListener('playing', onPlay); video.removeEventListener('pause', onPause); if (!played) return; tell('stopped'); if (!done) void noteProgress(s.id, id, { pos: at(), dur: len() }); },
  };
}
/** A server's video handed to another app: what that app told back (seconds) reported the same way once it is back —
 *  where it stopped (Plex's timeline «stopped», Jellyfin's stopped session) and the watched mark. Nothing when nothing
 *  came back (no position, not watched): the server's resume point is left alone. */
export async function reportExternal(meta: { srv?: string; srvItem?: string } | undefined, r: { pos?: number; dur?: number; watched: boolean }): Promise<void> {
  const s = (getSettings().mediaServers ?? []).find((x) => x.id === meta?.srv); const id = meta?.srvItem;
  if (!s || !id || (s.type !== 'plex' && s.type !== 'jellyfin')) return;
  const hd = { 'content-type': 'application/json', 'x-emby-authorization': jfAuth(s.token), authorization: jfAuth(s.token) };
  try {
    if (r.watched) {
      await noteProgress(s.id, id, { played: true });
      if (s.type === 'plex') await P.plexScrobble(s, id, true);
      else await request(`${s.url}/Users/${encodeURIComponent(s.userId ?? '')}/PlayedItems/${encodeURIComponent(id)}`, { method: 'POST', headers: hd });
      return;
    }
    if (!r.pos || r.pos <= 0) return;
    const ms = r.pos * 1000; const len = r.dur && r.dur > 0 ? r.dur * 1000 : undefined;
    await noteProgress(s.id, id, { pos: ms, dur: len });
    if (s.type === 'plex') await P.plexTimeline(s, id, 'stopped', ms, len);
    else await request(`${s.url}/Sessions/Playing/Stopped`, { method: 'POST', headers: hd, body: JSON.stringify({ ItemId: id, PositionTicks: Math.round(ms * 1e4) }) });
  } catch { /* the server unreachable: the copy kept here still says where it was left */ }
}
