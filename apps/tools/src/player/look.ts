// The player's look beyond the bars (another player's appearance page): the full-screen clock — the time and when the
// video ends at its speed, in a glass, plain, solid or accent style, its size and 12/24-hour format —, the seek bar's
// own measures (the track's height, the dot's size and shape, the dot only under the pointer, its colour, the buffered
// part and how strong it is), the title's size, and the HDR / HDR10+ / Dolby Vision chip beside the quality.
// The clock stays on screen while the bars are hidden; with the bars shown it sits just under the top bar. It is on
// the right in every language, as the top bar's own buttons are. Its digits are 0–9, as the pause overlay's.
import { h } from '../ui/dom';
import { t } from '../i18n';
import type { PlayerPrefs } from './prefs';
import { shownRate } from './shownRate';

export type ClockFormat = PlayerPrefs['fsClockFormat'];
export type ClockStyle = PlayerPrefs['fsClockStyle'];
export const CLOCK_SIZE = { min: 11, max: 24, def: 13 } as const;
export const SEEK_LIMITS = { h: [3, 14], d: [8, 64], buf: [5, 100] } as const;

const clampN = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const FMT = new Map<string, Intl.DateTimeFormat>();
/** The time as the reader's language writes it, digits 0–9; 12-hour, 24-hour or the language's own way. */
export function clockText(d: Date, format: ClockFormat = 'system', seconds = false, lang = document.documentElement.lang || 'en'): string {
  const k = `${lang}|${format}|${seconds}`; let f = FMT.get(k);
  if (!f) {
    const cycle = format === '12h' ? 'h12' : format === '24h' ? 'h23' : undefined;
    try { f = new Intl.DateTimeFormat(`${lang}-u-nu-latn`, { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' as const } : {}), ...(cycle ? { hourCycle: cycle } : {}) }); }
    catch { f = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }); }
    FMT.set(k, f);
  }
  return f.format(d);
}
/** The wait until the clock's next change (the next second or minute). */
export const msToTick = (now: number, seconds: boolean): number => { const i = seconds ? 1000 : 60000; return i - (((now % i) + i) % i); };
/** When playback ends from here at this speed; null with no length, past the end or a speed of 0. */
export function endsAt(now: number, duration: number, position: number, rate = 1): Date | null {
  if (![now, duration, position, rate].every(Number.isFinite) || duration <= 0 || position < 0 || rate <= 0) return null;
  const left = (duration - position) / rate; return left > 0 ? new Date(now + left * 1000) : null;
}
export const clockSize = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? clampN(Math.round(v), CLOCK_SIZE.min, CLOCK_SIZE.max) : CLOCK_SIZE.def);

export interface FsClock { refresh(): void; dispose(): void; el: HTMLElement }
/** The full-screen clock on the player's root: shown in full screen (and in a window when asked) while switched on. */
export function attachFsClock(o: { root: HTMLElement; top: HTMLElement; video: HTMLVideoElement; prefs: () => PlayerPrefs; full: () => boolean; gone: () => boolean }): FsClock {
  const time = h('time', { class: 'kt-fsclock-t', dir: 'ltr' }); const endT = h('time', { class: 'kt-fsclock-et', dir: 'ltr' });
  const end = h('span', { class: 'kt-fsclock-e', dir: 'auto' }, h('span', null, t('fsClockEndsAt')), ' ', endT);
  const el = h('div', { class: 'kt-fsclock', 'aria-hidden': 'true', hidden: true }, time, end);
  o.root.append(el);
  let timer = 0;
  const shown = () => { const p = o.prefs(); return !!p.fsClock && (o.full() || !!p.fsClockWindowed) && !o.gone(); };
  const paint = () => {
    const p = o.prefs(); const now = Date.now();
    time.textContent = clockText(new Date(now), p.fsClockFormat, !!p.fsClockSeconds);
    const e = p.fsClockEnds !== false ? endsAt(now, o.video.duration, o.video.currentTime, shownRate(o.video)) : null;
    end.hidden = !e; if (e) { endT.textContent = clockText(e, p.fsClockFormat); endT.dateTime = e.toISOString(); }
  };
  const tick = () => { window.clearTimeout(timer); timer = 0; if (!shown() || document.hidden) return; paint();
    // (The ends-at line follows the playback each second while it plays; the clock alone each minute.)
    const p = o.prefs(); const sec = !!p.fsClockSeconds || (p.fsClockEnds !== false && !o.video.paused);
    timer = window.setTimeout(tick, msToTick(Date.now(), sec) + 25); };
  const refresh = () => {
    const p = o.prefs(); const on = shown(); el.hidden = !on;
    el.dataset.style = p.fsClockStyle || 'glass'; el.style.setProperty('--fsc-size', `${clockSize(p.fsClockSize)}px`);
    // (Under the top bar while it shows: never over its buttons.)
    // (The top bar's lowest part — a phone's tools capsule sits under its title row —, measured from the root's top.)
    const r0 = o.root.getBoundingClientRect().top; const low = Math.max(0, ...[o.top, ...o.top.querySelectorAll<HTMLElement>('*')].map((e) => { const r = e.getBoundingClientRect(); return r.height ? r.bottom - r0 : 0; }));
    el.style.setProperty('--fsc-top', `${Math.round(low || o.top.offsetHeight || 64) + 10}px`);
    if (on) tick(); else { window.clearTimeout(timer); timer = 0; }
  };
  const onVid = () => { if (!el.hidden) tick(); };
  for (const ev of ['play', 'pause', 'ratechange', 'seeked', 'durationchange']) o.video.addEventListener(ev, onVid);
  const onVis = () => refresh(); document.addEventListener('visibilitychange', onVis);
  refresh();
  return { el, refresh, dispose: () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); for (const ev of ['play', 'pause', 'ratechange', 'seeked', 'durationchange']) o.video.removeEventListener(ev, onVid); el.remove(); } };
}

/** The seek bar's own measures and the title's size as the root's variables and markers (0: the style's own). */
export function applyLook(root: HTMLElement, p: Partial<PlayerPrefs>): void {
  const st = root.style; const ds = root.dataset;
  const set = (on: boolean, flag: string, v?: [string, string]) => { if (on) { ds[flag] = '1'; if (v) st.setProperty(v[0], v[1]); } else { delete ds[flag]; if (v) st.removeProperty(v[0]); } };
  const sh = Number(p.seekHeight) || 0; const sd = Number(p.seekDot) || 0;
  set(sh > 0, 'seekh', ['--kt-seek-h', `${clampN(sh, SEEK_LIMITS.h[0], SEEK_LIMITS.h[1])}px`]);
  set(sd > 0, 'seekd', ['--kt-seek-d', `${clampN(sd, SEEK_LIMITS.d[0], SEEK_LIMITS.d[1])}px`]);
  ds.dot = p.seekDotShape && p.seekDotShape !== 'circle' ? p.seekDotShape : 'circle';
  set(p.seekDotHover === false, 'dotalways');
  set(!!p.seekColor && /^#[0-9a-f]{3,8}$/i.test(p.seekColor), 'seekc', ['--kt-seek-c', p.seekColor ?? '']);
  set(p.seekBuffered === false, 'nobuf');
  st.setProperty('--kt-buf-a', String(clampN(Number(p.seekBufOpacity ?? 35), SEEK_LIMITS.buf[0], SEEK_LIMITS.buf[1]) / 100));
  st.setProperty('--kt-title-scale', String(clampN(Number(p.titleScale ?? 1) || 1, 0.8, 1.6)));
}

/** The title's two lines: the show first (the default), or the episode first. */
export function titleOrder(show: string, episode: string, seriesFirst: boolean): [string, string] { return seriesFirst || !episode ? [show, episode] : [episode, show]; }

const DV = /dolby\s*vision|\bdovi\b|\bdv\b/; const HDR10P = /hdr10\s*\+|hdr10plus/; const HDR = /\bhdr10\+?\b|hdr10plus|\bhdr\b|\bhlg\b/;
/** HDR, HDR10+ or DV from the picture's transfer (mpv's gamma: pq, hlg) and the stream's or the file's name; null for SDR. */
export function hdrLabel(gamma: string | null | undefined, ...names: (string | null | undefined)[]): 'HDR' | 'HDR10+' | 'DV' | null {
  const q = names.filter(Boolean).join(' ').toLowerCase().replace(/[._]/g, ' ');
  const dv = DV.test(q); const plus = HDR10P.test(q);
  if (gamma === 'pq' || gamma === 'hlg') return dv ? 'DV' : plus ? 'HDR10+' : 'HDR';
  if (gamma) return null;
  return dv ? 'DV' : plus ? 'HDR10+' : HDR.test(q) ? 'HDR' : null;
}
