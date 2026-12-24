// The player on a computer's own surfaces (the Tauri shell's playbar.rs and discord.rs; loaded by player.ts only
// there): the watch progress on the taskbar button and, on Windows, its thumbnail's buttons; the system's media
// controls when mpv plays (outside the page, so the web view tells the system nothing); the cover as the window's icon
// (Settings → Window); Discord's «Watching», when the person turned it on with an application ID of their own. The
// shell's buttons and media keys come back through the same actions as the page's media session.
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { sessionMeta, type SessionControls } from './mediaSession';
import type { PlayerSource } from './source';
import { shownRate } from './shownRate';
import type { DiscordPrefs } from '../views/deskWindow';

interface Bridge {
  playbar?(o: Record<string, unknown>): Promise<unknown>;
  playbarArt?(o: { rgba?: string; size?: number }): Promise<unknown>;
  onPlaybar?(cb: (e: { action: string; to?: number }) => void): () => void;
  discord?(o: { appId: string; presence: DiscordPresence | null }): Promise<unknown>;
}
export interface DiscordPresence { details: string; state: string; image: string; paused: boolean; start?: number; end?: number }

/** What Discord is told (null: nothing — off, no ID, or paused with «keep it while paused» off). */
export function discordPresence(p: DiscordPrefs, meta: { show: string; episode: string; name: string; cover: string }, v: { paused: boolean; pos: number; dur: number }, nowS: number): DiscordPresence | null {
  if (!p.on || !/^\d{15,22}$/.test((p.appId ?? '').trim())) return null;
  if (v.paused && p.showPaused === false) return null;
  const details = p.hideTitle ? t('discordWatching') : meta.show || meta.name;
  const state = p.hideTitle ? '' : (meta.show ? meta.episode : '');
  const timed = p.time !== false && !v.paused && Number.isFinite(v.dur) && v.dur > 0;
  return { details, state: v.paused ? (state ? `${state} · ${t('pause')}` : t('pause')) : state, image: p.poster !== false && !p.hideTitle && /^https:\/\//.test(meta.cover) ? meta.cover : '', paused: v.paused,
    ...(timed ? { start: Math.round(nowS - v.pos), end: Math.round(nowS - v.pos + v.dur) } : {}) };
}

/** A picture drawn square (cropped to its middle) as straight RGBA, base64 — the window's icon. */
async function coverRgba(url: string, size = 64): Promise<string | null> {
  const img = new Image(); img.crossOrigin = 'anonymous'; img.decoding = 'async';
  const loaded = new Promise<boolean>((res) => { img.onload = () => res(true); img.onerror = () => res(false); });
  img.src = url; if (!(await loaded) || !img.naturalWidth) return null;
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); if (!g) return null;
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  let px: Uint8ClampedArray; try { px = g.getImageData(0, 0, size, size).data; } catch { return null; /* (another site's picture without leave to read it) */ }
  let s = ''; for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode(...px.subarray(i, i + 0x8000));
  return btoa(s);
}

export function deskSessionOn(src: PlayerSource, video: HTMLVideoElement, c: SessionControls, keys: boolean): () => void {
  const d = window.kurokawaTools as unknown as Bridge | undefined;
  if (!d?.playbar) return () => undefined;
  const m = sessionMeta(src); const raw = src.task?.meta ?? src.meta;
  const meta = { show: raw?.title ?? '', episode: raw?.episode ? t('episodeN', { n: localDigits(raw.episode) }) : '', name: src.name, cover: raw?.cover ?? '' };
  const words = { play: t('play'), pause: t('pause'), previous: t('pbPrev'), next: t('pbNext'), back: t('pbBack'), forward: t('pbForward'), mute: t('pbMute'), unmute: t('pbUnmute') };
  // (In the corner while the app is browsed: mpv's still, the page no longer see-through.)
  const mpv = () => document.documentElement.classList.contains('kt-mpv-on') || !!document.querySelector('.kt-mini.kt-corner .kt-mpv-video');
  // (A silence played faster — silence.ts — is not a change of speed: the viewer's own is what is told.)
  let gone = false; let last = ''; let rate = shownRate(video);
  const send = (force = false) => {
    if (gone) return;
    const o = { active: true, playing: !video.paused, muted: video.muted, hasPrev: keys && !!c.previous, hasNext: keys && !!c.next, pos: video.currentTime || 0, dur: Number.isFinite(video.duration) ? video.duration : 0, mpv: keys && mpv(), title: m.title, subtitle: m.album || m.artist, art: m.artwork[0]?.src ?? '', words };
    // (Only what changed, or the place every few seconds — not each timeupdate.)
    const key = JSON.stringify({ ...o, pos: 0 }); if (!force && key === last) return; last = key;
    void d.playbar!(o).catch(() => undefined);
    tellDiscord();
  };
  // (Discord: what the person chose, at each change; the time it ends moves only with a jump or a pause.)
  let dLast = '';
  const tellDiscord = () => {
    const p: DiscordPrefs = getSettings().discord ?? {};
    if (!d.discord || (!p.on && !dLast)) return;
    const pr = discordPresence(p, meta, { paused: video.paused, pos: video.currentTime || 0, dur: video.duration }, Date.now() / 1000);
    const k = JSON.stringify(pr && { ...pr, start: Math.round((pr.start ?? 0) / 5), end: Math.round((pr.end ?? 0) / 5) });
    if (k === dLast) return; dLast = k;
    void d.discord({ appId: p.on ? (p.appId ?? '').trim() : '', presence: pr }).catch(() => undefined);
  };
  const evs: [string, () => void][] = [['play', () => send()], ['pause', () => send()], ['volumechange', () => send()], ['durationchange', () => send()], ['seeked', () => send(true)], ['ratechange', () => { const r = shownRate(video); if (r !== rate) { rate = r; send(true); } }]];
  for (const [e, f] of evs) video.addEventListener(e, f);
  const tick = window.setInterval(() => { if (!video.paused) send(true); }, 5000);
  send(true);
  // (The taskbar's buttons and the media keys.)
  const offBar = d.onPlaybar?.((e) => {
    if (gone || !e) return;
    switch (e.action) {
      case 'play': void video.play(); break;
      case 'pause': video.pause(); break;
      case 'toggle': if (video.paused) void video.play(); else video.pause(); break;
      case 'stop': c.stop(); break;
      case 'next': c.next?.(); break;
      case 'previous': c.previous?.(); break;
      case 'back': c.seekBy(-c.step); break;
      case 'forward': c.seekBy(c.step); break;
      case 'mute': video.muted = !video.muted; break;
      case 'seek': if (typeof e.to === 'number' && Number.isFinite(e.to)) c.seekTo(e.to); break;
    }
  });
  // (The cover as the window's icon, unless turned off.)
  let art = false;
  if (getSettings().deskArt !== false && d.playbarArt && meta.cover) void coverRgba(meta.cover).then((b) => { if (b && !gone) { art = true; return d.playbarArt!({ rgba: b, size: 64 }); } }).catch(() => undefined);
  return () => {
    gone = true; window.clearInterval(tick); for (const [e, f] of evs) video.removeEventListener(e, f); if (typeof offBar === 'function') offBar();
    void d.playbar!({ active: false }).catch(() => undefined);
    if (art) void d.playbarArt?.({}).catch(() => undefined);
    if (dLast && dLast !== 'null') void d.discord?.({ appId: (getSettings().discord?.appId ?? '').trim(), presence: null }).catch(() => undefined);
  };
}
