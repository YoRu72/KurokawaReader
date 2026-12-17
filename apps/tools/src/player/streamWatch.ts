// Three watches on a stream while it plays (another player's), loaded with the player for a stream only:
//   · the wake: a tick that comes 30 s or more after the last one means the device slept — a network stream's
//     connection has most likely expired, so it is asked again where it was (the player's `reconnect`);
//   · the pill, a small card at the top that never stops the video: «Stream is taking a while — Probably not cached.
//     Pick another?» when no picture has come 8 s after the open; and, when Settings → Player → Recovery & stats →
//     «Does this stream look right?» is on, that question once per app run as a picked stream starts playing (gone
//     after 5.5 s). Its buttons: Dismiss (Looks good) and Pick another (the stream switcher);
//   · the stub: a known film or episode whose auto-picked stream turns out to last under 3 minutes (shouldFlagAsStub) is a
//     «not available» clip, a trailer or a sample — kept as dead for 4 hours (picking passes it over) and left for
//     another stream (the player's `stub`).
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import type { PlayerSource } from './source';
import { getPrefs } from './prefs';

export const WAKE_GAP_MS = 30_000; const TICK_MS = 2_000;
/** No picture this long after the open: the «taking a while» pill (before the stream guard asks again at 10 s and
 *  recovery gives up at 20 s — a way out while it still tries). */
export const SLOW_MS = 8_000;
/** The «does this look right?» question: once the video has played this far, and on screen this long. */
const CHECK_AT_S = 1.5; const CHECK_MS = 5_500;
let checkShown = false;

export interface WatchHost {
  root: HTMLElement; video: HTMLVideoElement; src: PlayerSource;
  gone(): boolean;
  /** A stream from the network (not a file here, not this device's own torrent server): the wake applies. */
  network: boolean;
  /** Any stream (not a file on this device): the «taking a while» pill applies. */
  stream: boolean;
  /** The stream switcher, where there is another stream to pick; null: no pill. */
  pickAnother: (() => void) | null;
  /** Asked again at `at` (the wake). */
  reconnect(at: number): void;
  /** The stream is a stub: another one taken. */
  stub(): void;
  /** Where the pill goes (below the top bar). */
  top(): number;
}
export interface StreamWatch { stop(): void; pill(): string | null }

/** Whether a gap between two ticks is a sleep. */
export const slept = (gapMs: number): boolean => gapMs >= WAKE_GAP_MS;

export function watchStream(o: WatchHost): StreamWatch {
  const v = o.video; let stopped = false; let framed = false; let pill: { el: HTMLElement; kind: 'stalled' | 'check'; timer: number } | null = null; let dismissed = false;
  const offs: (() => void)[] = [];
  const on = (tg: EventTarget, ty: string, fn: EventListener) => { tg.addEventListener(ty, fn); offs.push(() => tg.removeEventListener(ty, fn)); };

  // ---- the wake
  // (Counted only from a tick taken with the page on screen: a hidden page's timers are slowed by the browser on
  // purpose — a long gap there is no sleep.)
  let last = Date.now(); let lastSeen = !document.hidden;
  const wake = window.setInterval(() => {
    const now = Date.now(); const gap = now - last; const seen = lastSeen; last = now; lastSeen = !document.hidden;
    if (stopped || o.gone() || !seen || document.hidden || !slept(gap) || !o.network || v.ended) return;
    if (!(v.duration > 0) && !(v.currentTime > 0)) return;
    toast(t('wakeReconnect'), 'info', 3000);
    o.reconnect(v.currentTime || 0);
  }, TICK_MS);

  // ---- the pill
  const hide = () => { if (!pill) return; window.clearTimeout(pill.timer); const el = pill.el; pill = null; el.classList.remove('on'); window.setTimeout(() => el.remove(), 200); };
  function show(kind: 'stalled' | 'check') {
    if (stopped || dismissed || !o.pickAnother || pill?.kind === kind) return; hide();
    const check = kind === 'check';
    const dismiss = h('button', { type: 'button', class: 'kt-spill-btn', onclick: () => { dismissed = true; hide(); } }, t(check ? 'spillLooksGood' : 'spillDismiss'));
    const pick = h('button', { type: 'button', class: 'kt-spill-btn main', onclick: () => { dismissed = true; hide(); o.pickAnother?.(); } }, t('spillPick'));
    // (A row of player controls: left to right in every language, its words their own way.)
    const el = h('div', { class: `kt-spill ${kind}`, role: 'status', dir: 'ltr', style: { top: `${o.top()}px` } },
      h('span', { class: 'kt-spill-ic', 'aria-hidden': 'true' }, icon(check ? 'check' : 'alert')),
      h('span', { class: 'kt-spill-t' }, h('b', { dir: 'auto' }, t(check ? 'spillCheckTitle' : 'spillSlowTitle')), h('small', { dir: 'auto' }, t(check ? 'spillCheckSub' : 'spillSlowSub'))),
      h('span', { class: 'kt-spill-acts' }, dismiss, pick));
    // (A press on the pill is its own, not the picture's: no play/pause, no controls toggled.)
    for (const ty of ['pointerdown', 'click', 'dblclick'] as const) el.addEventListener(ty, (e) => e.stopPropagation());
    o.root.append(el); requestAnimationFrame(() => el.classList.add('on'));
    pill = { el, kind, timer: check ? window.setTimeout(hide, CHECK_MS) : 0 };
  }
  const slow = o.stream ? window.setTimeout(() => { if (!framed && !o.gone()) show('stalled'); }, SLOW_MS) : 0;
  const metaOf = () => o.src.task?.meta ?? o.src.meta;
  const checkWanted = (): boolean => { const m = metaOf(); return !!m && !!(m.anilistId || m.imdbId) && !checkShown; };
  on(v, 'playing', () => { framed = true; if (pill?.kind === 'stalled') hide(); });
  on(v, 'timeupdate', () => {
    if (v.currentTime >= CHECK_AT_S && !v.paused && !pill && checkWanted() && streamCheckOn()) { checkShown = true; show('check'); }
    stubTick();
  });

  // ---- the stub
  let stubAsked = false;
  function stubTick() {
    if (stubAsked || v.paused || !(v.duration > 0) || v.duration >= 180 || !stubOn()) return;
    // (A stream picked by itself only, as another player checks it: one the reader chose from the list is seen for what it is.)
    const m = metaOf(); if (!o.src.startup || (!m?.anilistId && !m?.imdbId)) return;
    if (/\.m3u8(\?|#|$)/i.test(o.src.url)) return;
    stubAsked = true; const dur = v.duration;
    void (async () => {
      const D = await import('../streams/deadStreams');
      const isAnime = !!m.anilistId;
      const runtimeMinutes = await runtimeOf(m).catch(() => null);
      if (stopped || o.gone() || !D.shouldFlagAsStub({ durationSec: dur, runtimeMinutes, isAnime, bytesAdvertised: m.videoSize ?? null })) return;
      D.markDead({ infoHash: m.hash, fileIdx: m.fileIdx, url: o.src.url }, `stub_${Math.round(dur)}s`);
      toast(t('stubFound'), 'info', 5000);
      o.stub();
    })();
  }
  return {
    stop() { stopped = true; window.clearInterval(wake); window.clearTimeout(slow); for (const off of offs.splice(0)) off(); if (pill) { window.clearTimeout(pill.timer); pill.el.remove(); pill = null; } },
    pill: () => pill?.kind ?? null,
  };
}
// (The prefs read when asked: a change in Settings counts at once.)
const streamCheckOn = (): boolean => !!getPrefs().streamCheck;
const stubOn = (): boolean => getPrefs().stubCheck !== false;
/** The episode's or film's runtime in minutes, when the title data has it. */
async function runtimeOf(m: NonNullable<PlayerSource['meta']>): Promise<number | null> {
  if (m.anilistId) { const al = await import('../anilist'); return (await al.media(m.anilistId)).duration ?? null; }
  if (m.imdbId) { const cm = await import('../tv/cinemeta'); const x = await cm.meta(m.episode ? 'series' : 'movie', m.imdbId); const n = parseInt(String(x.runtime ?? ''), 10); return Number.isFinite(n) && n > 0 ? n : null; }
  return null;
}
