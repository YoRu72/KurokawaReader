// (A computer) The music engine's bar: a queue played by the shell's sound-only mpv (desktop-tauri mpvwin/music.rs),
// not the video player — what is playing, previous / play-pause / next, the place, the volume, ReplayGain
// (off / track / album) and the queue. Opened from Files («Play as music»); a video starting pauses it (the shell).
// The transport, the place and the volume stay left to right in Arabic; the rest mirrors.
import { h, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { pcIcon } from '../player/pc/icons';
import css from '../styles/musicbar.css' with { type: 'text' };

type Ev = { prop?: string; value?: unknown; event?: string; error?: boolean };
type Bridge = { musicPlay(o: Record<string, unknown>): Promise<void>; musicCommand(o: Record<string, unknown>): Promise<void>; musicStop(): Promise<boolean>; onMusic(cb: (e: Ev) => void): () => void };
const bridge = (): Bridge | null => { const k = (window as unknown as { kurokawaTools?: Partial<Bridge> }).kurokawaTools; return k?.musicPlay && k.onMusic ? (k as Bridge) : null; };
export const musicHere = (): boolean => !!bridge();
/** Audio files by their name. */
export const isAudioName = (n: string): boolean => /\.(mp3|flac|m4a|aac|ogg|oga|opus|wav|wv|ape|alac|aiff?|wma|mka|dsf|dff)$/i.test(n);

type Prefs = { volume: number; replayGain: 'off' | 'track' | 'album' };
const KEY = 'kt.music';
const prefs = (): Prefs => { try { return { volume: 82, replayGain: 'track', ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) }; } catch { return { volume: 82, replayGain: 'track' }; } };
const save = (p: Partial<Prefs>) => { try { localStorage.setItem(KEY, JSON.stringify({ ...prefs(), ...p })); } catch { /* full */ } };
const clock = (s: number): string => { if (!Number.isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60); return localDigits(`${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`); };
const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p;

/** A left-to-right slider (0…1) as the player's: a rail, its fill, a knob; dragged, clicked, or the arrow keys. */
function slider(label: string, cls: string, onSet: (v: number, done: boolean) => void): { el: HTMLElement; set(v: number): void; busy(): boolean } {
  const fill = h('i', { class: 'kt-mb-fill' }); const knob = h('i', { class: 'kt-mb-knob' });
  const el = h('div', { class: `kt-mb-slider ${cls}`, role: 'slider', tabindex: '0', dir: 'ltr', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('div', { class: 'kt-mb-rail' }, fill, knob));
  let v = 0; let drag = false;
  const paint = () => { const pc = `${(v * 100).toFixed(2)}%`; fill.style.width = pc; knob.style.left = pc; el.setAttribute('aria-valuenow', String(Math.round(v * 100))); };
  const at = (x: number) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width))); };
  el.addEventListener('pointerdown', (e) => { drag = true; el.setPointerCapture(e.pointerId); v = at(e.clientX); paint(); onSet(v, false); });
  el.addEventListener('pointermove', (e) => { if (!drag) return; v = at(e.clientX); paint(); onSet(v, false); });
  el.addEventListener('pointerup', (e) => { if (!drag) return; drag = false; v = at(e.clientX); paint(); onSet(v, true); });
  el.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0; if (!d) return; e.preventDefault(); v = Math.max(0, Math.min(1, v + d)); paint(); onSet(v, true); });
  return { el, set: (x) => { if (drag) return; v = Math.max(0, Math.min(1, x)); paint(); }, busy: () => drag };
}

let bar: { el: HTMLElement; off: () => void } | null = null;

/** The queue played from `index` in the music engine; the bar shown (one at a time). */
export async function playMusic(urls: string[], index = 0): Promise<boolean> {
  const b = bridge(); if (!b || !urls.length) return false;
  if (!document.getElementById('kt-musicbar-css')) document.head.append(h('style', { id: 'kt-musicbar-css' }, css as string));
  closeBar(false);
  const P = prefs(); let pos = 0, dur = 0, paused = false, at = Math.min(index, urls.length - 1), title = '', failed = false;
  const name = h('b', { class: 'kt-mb-title', dir: 'auto' }); const sub = h('small', { class: 'kt-mb-sub' });
  const btn = (ic: Parameters<typeof pcIcon>[0], size: number, label: string, act: string, fn: () => void) => h('button', { type: 'button', class: 'kt-mb-btn', 'data-act': act, title: label, 'aria-label': label, onclick: fn }, pcIcon(ic, size, 2.2));
  const playBtn = btn('pause', 18, t('pause'), 'play', () => { void b.musicCommand({ op: 'pause', paused: !paused }); });
  const seek = slider(t('musicPlace'), 'kt-mb-seek', (v, done) => { if (done && dur > 0) void b.musicCommand({ op: 'seek', pos: v * dur }); });
  const time = h('span', { class: 'kt-mb-time', dir: 'ltr' });
  const vol = slider(t('volume'), 'kt-mb-vol', (v) => { const n = Math.round(v * 100); save({ volume: n }); void b.musicCommand({ op: 'volume', volume: n }); }); vol.set(P.volume / 100);
  const rg = pickButton(t('musicReplayGain'), ([['off', t('musicRgOff')], ['track', t('musicRgTrack')], ['album', t('musicRgAlbum')]] as const).map(([v, l]) => [v, t('musicRgLabel', { v: l })] as ['off' | 'track' | 'album', string]), P.replayGain,
    (v) => { save({ replayGain: v }); void b.musicCommand({ op: 'audio', replayGain: v }); }, t('close'));
  rg.classList.add('kt-mb-rg'); rg.title = t('musicReplayGainHint');
  const list = h('ol', { class: 'kt-mb-queue', hidden: true, 'aria-label': t('musicQueue') });
  const queueBtn = btn('listMusic', 18, t('musicQueue'), 'queue', () => { list.hidden = !list.hidden; queueBtn.setAttribute('aria-pressed', String(!list.hidden)); paint(); });
  queueBtn.setAttribute('aria-pressed', 'false');
  const el = h('section', { class: 'kt-musicbar', role: 'region', 'aria-label': t('musicTitle') }, list,
    h('div', { class: 'kt-mb-row' }, h('span', { class: 'kt-mb-icon', 'aria-hidden': 'true' }, pcIcon('music', 18, 2)), h('div', { class: 'kt-mb-text' }, name, sub),
      h('div', { class: 'kt-mb-transport', dir: 'ltr' }, btn('chevronsLeft', 18, t('previous'), 'prev', () => void b.musicCommand({ op: 'prev' })), playBtn, btn('chevronsRight', 18, t('next'), 'next', () => void b.musicCommand({ op: 'next' }))),
      h('div', { class: 'kt-mb-place', dir: 'ltr' }, seek.el, time), h('div', { class: 'kt-mb-volbox', dir: 'ltr' }, pcIcon('volume', 16, 2), vol.el), rg, queueBtn, btn('x', 16, t('close'), 'close', () => closeBar(true))));
  const paint = () => {
    name.textContent = failed ? t('musicFailed') : title || baseName(urls[at] ?? ''); sub.textContent = t('musicOf', { n: localDigits(at + 1), all: localDigits(urls.length) });
    playBtn.replaceChildren(pcIcon(paused ? 'play' : 'pause', 18, 2.2)); playBtn.title = playBtn.ariaLabel = paused ? t('play') : t('pause');
    seek.set(dur > 0 ? pos / dur : 0); time.textContent = `${clock(pos)} / ${clock(dur)}`;
    if (!list.hidden) list.replaceChildren(...urls.map((u, i) => h('li', null, h('button', { type: 'button', class: i === at ? 'on' : '', 'aria-current': i === at ? 'true' : null, dir: 'auto', onclick: () => void b.musicCommand({ op: 'index', index: i }) }, baseName(u)))));
  };
  const off = b.onMusic((e) => {
    if (e.prop === 'time-pos' && typeof e.value === 'number') pos = e.value;
    else if (e.prop === 'duration' && typeof e.value === 'number') dur = e.value;
    else if (e.prop === 'pause' && typeof e.value === 'boolean') paused = e.value;
    else if (e.prop === 'playlist-pos' && typeof e.value === 'number' && e.value >= 0) { at = e.value; title = ''; pos = 0; failed = false; }
    else if (e.prop === 'media-title' && typeof e.value === 'string') title = /[\\/]/.test(e.value) ? '' : e.value;
    else if (e.event === 'end' && e.error) failed = true;
    else return;
    paint();
  });
  bar = { el, off }; document.body.append(el); document.documentElement.classList.add('kt-music-open'); paint();
  try { await b.musicPlay({ urls, index: at, volume: P.volume, replayGain: P.replayGain }); return true; } catch { failed = true; paint(); return false; }
}
/** The bar closed; `stop`: the queue let go too. */
export function closeBar(stop: boolean): void { if (!bar) return; bar.off(); bar.el.remove(); bar = null; document.documentElement.classList.remove('kt-music-open'); if (stop) void bridge()?.musicStop().catch(() => undefined); }
