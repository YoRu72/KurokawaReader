// The playback stats over the picture (another player's stats overlay): the engine, the picture's size and rate, the
// codecs, the decoder, the bitrates, the frames dropped, the buffer, the tracks, the speed and the volume — one row
// each, read once a second (not while the window is hidden; paused, once more and then left). mpv's numbers through
// the plugin's property getter; the web view's from the element (getVideoPlaybackQuality, buffered). Never takes a
// click; a phone and a computer alike, toggled by the tool or Ctrl+I.
import { h } from '../ui/dom';
import { t } from '../i18n';

export interface StatsHost {
  video: HTMLVideoElement;
  /** 'mpv', the web view ('web'), or the web view with the sound played beside it by ffmpeg ('webff'). */ engine(): 'mpv' | 'web' | 'webff';
  /** The picture's rate measured by the web view (0 not yet). */ fps(): number;
  /** mpv's property getter (null: no mpv). */ mpvGet: ((name: string) => Promise<string | null>) | null;
  /** The audio track playing and the subtitle shown, as named in their menus (null: none / off). */ audio(): string | null; sub(): string | null;
  /** The volume as heard (past 1 with the boost). */ level(): number;
  /** The key that hides the overlay, as shown in the shortcuts list. */ key: string;
  /** The page shown first (another player's statistics pages); a tap on its name goes to the next. */ page?: StatsPage;
  /** The keys page's rows: each shortcut and what it does. */ keys?: () => [string, string][];
}
export type StatsPage = 'overview' | 'frames' | 'cache' | 'keys' | 'tracks' | 'system';
export const STATS_PAGES: StatsPage[] = ['overview', 'frames', 'cache', 'keys', 'tracks', 'system'];
/** A page's name, as its key in the strings. */
export const pageKey = (p: StatsPage): 'statsPageOverview' => `statsPage${p[0].toUpperCase()}${p.slice(1)}` as 'statsPageOverview';
type Row = [string, string];
const DASH = '—';
export const fmtBitrate = (bps: number): string => (bps >= 1_000_000 ? `${(bps / 1_000_000).toFixed(2)} Mbps` : bps >= 1_000 ? `${(bps / 1_000).toFixed(0)} kbps` : `${bps.toFixed(0)} bps`);
const num = (v: string | null): number | null => { if (v === null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

/** The rows for what was read (pure: the test reads it). */
export function statsRows(s: { engine: 'mpv' | 'web' | 'webff'; w: number; h: number; fps: number | null; vcodec?: string | null; acodec?: string | null; hwdec?: string | null; vbr?: number | null; abr?: number | null;
  dropDec?: number | null; dropVo?: number | null; dropped?: number | null; frames?: number | null; cache?: number | null; ahead: number; audio: string | null; sub: string | null; rate: number; level: number; muted: boolean }): Row[] {
  const r: Row[] = [];
  r.push([t('statsEngine'), s.engine === 'mpv' ? 'mpv' : s.engine === 'webff' ? 'HTML5 + ffmpeg' : 'HTML5']);
  r.push([t('statsResolution'), s.w && s.h ? `${s.w}×${s.h}` : DASH]);
  if (s.fps) r.push([t('statsFrameRate'), `${s.fps.toFixed(2)} fps`]);
  if (s.vcodec) r.push([t('statsVideoCodec'), s.vcodec]);
  if (s.acodec) r.push([t('statsAudioCodec'), s.acodec]);
  if (s.hwdec) r.push([t('statsHwdec'), s.hwdec]);
  if (s.vbr != null) r.push([t('statsVideoBitrate'), fmtBitrate(s.vbr)]);
  if (s.abr != null) r.push([t('statsAudioBitrate'), fmtBitrate(s.abr)]);
  if (s.dropDec != null || s.dropVo != null) r.push([t('statsDroppedDecVo'), `${s.dropDec ?? DASH} / ${s.dropVo ?? DASH}`]);
  if (s.dropped != null) r.push([t('statsDropped'), `${s.dropped} / ${s.frames ?? DASH}`]);
  if (s.cache != null) r.push([t('statsCache'), `${s.cache.toFixed(0)}%`]);
  r.push([t('statsBuffered'), `${s.ahead.toFixed(1)} s`]);
  r.push([t('statsAudioTrack'), s.audio ?? DASH]);
  r.push([t('statsSubTrack'), s.sub ?? t('statsOff')]);
  r.push([t('statsSpeed'), `${s.rate.toFixed(2)}×`]);
  r.push([t('volume'), `${Math.round(s.level * 100)}%${s.muted ? ` · ${t('statsMuted')}` : ''}`]);
  return r;
}

type Read = Parameters<typeof statsRows>[0] & { cacheSecs?: number | null; cacheBytes?: number | null };
/** A page's rows (pure: the test reads it). Overview: everything statsRows gives; the others the part they are about. */
export function pageRows(page: StatsPage, s: Read, keys: [string, string][] = [], sys: { cores?: number; memory?: number; screen?: string; platform?: string } = {}): Row[] {
  if (page === 'keys') return keys.length ? keys : [[t('statsPageKeys'), DASH]];
  const all = statsRows(s); const pick = (...ks: string[]) => all.filter(([k]) => ks.includes(k));
  if (page === 'frames') return pick(t('statsResolution'), t('statsFrameRate'), t('statsHwdec'), t('statsDroppedDecVo'), t('statsDropped'), t('statsSpeed'));
  if (page === 'cache') return [...pick(t('statsCache'), t('statsBuffered')), ...(s.cacheSecs != null ? [[t('statsCacheSecs'), `${s.cacheSecs.toFixed(1)} s`] as Row] : []), ...(s.cacheBytes != null ? [[t('statsCacheSize'), `${(s.cacheBytes / 1048576).toFixed(1)} MiB`] as Row] : []), ...pick(t('statsVideoBitrate'), t('statsAudioBitrate'))];
  if (page === 'tracks') return pick(t('statsResolution'), t('statsVideoCodec'), t('statsAudioCodec'), t('statsAudioTrack'), t('statsSubTrack'));
  if (page === 'system') return [...pick(t('statsEngine'), t('statsHwdec')), ...(sys.cores ? [[t('statsCores'), String(sys.cores)] as Row] : []), ...(sys.memory ? [[t('statsMemory'), `${sys.memory} GB`] as Row] : []), ...(sys.screen ? [[t('statsScreen'), sys.screen] as Row] : []), ...(sys.platform ? [[t('statsPlatform'), sys.platform] as Row] : [])];
  return all;
}

/** The overlay shown in `root`; the returned function takes it away. */
export function openStats(root: HTMLElement, host: StatsHost): () => void {
  const { video } = host;
  const list = h('dl', { class: 'kt-stats-list' });
  let page: StatsPage = host.page ?? 'overview';
  // (The page's name — its only part that takes a tap —: the next page; the overlay never takes the picture's taps.)
  const pageBtn = h('button', { type: 'button', class: 'kt-stats-page', onclick: (e: Event) => { e.stopPropagation(); page = STATS_PAGES[(STATS_PAGES.indexOf(page) + 1) % STATS_PAGES.length]; paintPage(); drawn = ''; void tick(); } });
  pageBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  const paintPage = () => { pageBtn.textContent = `${t(pageKey(page))} · ${STATS_PAGES.indexOf(page) + 1}/${STATS_PAGES.length}`; pageBtn.setAttribute('aria-label', t('statsPageNext', { page: t(pageKey(page)) })); };
  paintPage();
  const el = h('div', { class: 'kt-stats', role: 'status', 'aria-label': t('statsOverlay') }, h('p', { class: 'kt-stats-head' }, t('statsHead', { key: host.key })), pageBtn, list);
  root.append(el);
  let drawn = '';
  const draw = (rows: Row[]) => {
    const sig = JSON.stringify(rows); if (sig === drawn) return; drawn = sig;
    list.replaceChildren(...rows.map(([k, v]) => h('div', { class: 'kt-stats-row' }, h('dt', { dir: 'auto' }, k), h('dd', { dir: /\p{L}/u.test(v) ? 'auto' : 'ltr' }, v))));
  };
  const tick = async () => {
    if (!el.isConnected || document.hidden) return;
    let ahead = 0; try { for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= video.currentTime + 0.1) ahead = Math.max(ahead, video.buffered.end(i) - video.currentTime); } catch { /* none */ }
    const nav = navigator as Navigator & { deviceMemory?: number };
    const sys = { cores: nav.hardwareConcurrency || undefined, memory: nav.deviceMemory, screen: `${screen.width}×${screen.height} @${Math.round((window.devicePixelRatio || 1) * 100) / 100}×`, platform: (nav as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || nav.platform || undefined };
    const keys = page === 'keys' ? host.keys?.() ?? [] : [];
    const base = { engine: host.engine(), w: video.videoWidth, h: video.videoHeight, ahead, audio: host.audio(), sub: host.sub(), rate: video.playbackRate, level: host.level(), muted: video.muted };
    if (host.mpvGet) {
      const g = host.mpvGet; const [vc, ac, hw, vbr, abr, dd, dv, ef, cf, cb, cs, cz] = await Promise.all(['video-codec', 'audio-codec-name', 'hwdec-current', 'video-bitrate', 'audio-bitrate', 'decoder-frame-drop-count', 'frame-drop-count', 'estimated-vf-fps', 'container-fps', 'cache-buffering-state', 'demuxer-cache-duration', 'demuxer-cache-state/fw-bytes'].map((n) => g(n).catch(() => null)));
      if (!el.isConnected) return;
      draw(pageRows(page, { ...base, fps: num(ef) ?? num(cf), vcodec: vc, acodec: ac, hwdec: hw, vbr: num(vbr), abr: num(abr), dropDec: num(dd), dropVo: num(dv), cache: num(cb), cacheSecs: num(cs), cacheBytes: num(cz) }, keys, sys));
      return;
    }
    const q = (video as HTMLVideoElement & { getVideoPlaybackQuality?(): { totalVideoFrames: number; droppedVideoFrames: number } }).getVideoPlaybackQuality?.();
    draw(pageRows(page, { ...base, fps: host.fps() || null, dropped: q ? q.droppedVideoFrames : null, frames: q ? q.totalVideoFrames : null }, keys, sys));
  };
  let still = false; void tick();
  const timer = window.setInterval(() => { if (document.hidden) return; if (video.paused) { if (still) return; still = true; } else still = false; void tick(); }, 1000);
  return () => { window.clearInterval(timer); el.remove(); };
}
