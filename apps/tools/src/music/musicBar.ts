// (A computer) The music engine's bar: a queue played by the shell's sound-only mpv (desktop-tauri mpvwin/music.rs),
// not the video player — what is playing, previous / play-pause / next, the place, the volume, ReplayGain
// (off / track / album) and the queue. Opened from Files («Play as music»); a video starting pauses it (the shell).
import { h, icon } from '../ui/dom';
import { pcIcon } from '../player/pc/icons';
import { t, localDigits } from '../i18n';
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

let bar: { el: HTMLElement; off: () => void } | null = null;

/** The queue played from `index` in the music engine; the bar shown (one at a time). */
export async function playMusic(urls: string[], index = 0): Promise<boolean> {
  const b = bridge(); if (!b || !urls.length) return false;
  if (!document.getElementById('kt-musicbar-css')) document.head.append(h('style', { id: 'kt-musicbar-css' }, css as string));
  closeBar(false);
  const P = prefs(); let pos = 0, dur = 0, paused = false, at = Math.min(index, urls.length - 1), title = '', vol = P.volume, failed = false;
  const name = h('b', { class: 'kt-mb-title', dir: 'auto' }); const sub = h('small', { class: 'kt-mb-sub', dir: 'auto' });
  const btn = (ic: string, label: string, act: string, fn: () => void) => h('button', { type: 'button', class: 'kt-mb-btn', 'data-act': act, title: label, 'aria-label': label, onclick: fn }, ic === 'prev' ? pcIcon('chevronsLeft', 18, 2.2) : ic === 'next' ? pcIcon('chevronsRight', 18, 2.2) : ic === 'x' ? pcIcon('x', 16, 2.2) : icon(ic));
  const playBtn = btn('pause', t('pause'), 'play', () => { void b.musicCommand({ op: 'pause', paused: !paused }); });
  const seek = h('input', { type: 'range', class: 'kt-mb-seek', min: '0', max: '1000', value: '0', dir: 'ltr', 'aria-label': t('musicPlace'), onchange: () => { if (dur > 0) void b.musicCommand({ op: 'seek', pos: (Number(seek.value) / 1000) * dur }); } }) as HTMLInputElement;
  const time = h('span', { class: 'kt-mb-time', dir: 'ltr' });
  const volIn = h('input', { type: 'range', class: 'kt-mb-vol', min: '0', max: '100', value: String(vol), dir: 'ltr', 'aria-label': t('volume'), oninput: () => { vol = Number(volIn.value); save({ volume: vol }); void b.musicCommand({ op: 'volume', volume: vol }); } }) as HTMLInputElement;
  const rg = h('select', { class: 'kt-mb-rg', 'aria-label': t('musicReplayGain'), title: t('musicReplayGainHint'), onchange: () => { const v = rg.value as Prefs['replayGain']; save({ replayGain: v }); void b.musicCommand({ op: 'audio', replayGain: v }); } },
    ...([['off', t('musicRgOff')], ['track', t('musicRgTrack')], ['album', t('musicRgAlbum')]] as const).map(([v, l]) => h('option', { value: v, selected: v === P.replayGain }, `${t('musicReplayGain')}: ${l}`))) as HTMLSelectElement;
  const list = h('ol', { class: 'kt-mb-queue', hidden: true, 'aria-label': t('musicQueue') });
  const queueBtn = btn('list', t('musicQueue'), 'queue', () => { list.hidden = !list.hidden; queueBtn.setAttribute('aria-pressed', String(!list.hidden)); paint(); });
  queueBtn.setAttribute('aria-pressed', 'false');
  const el = h('section', { class: 'kt-musicbar', role: 'region', 'aria-label': t('musicTitle') }, list,
    h('div', { class: 'kt-mb-row' }, h('span', { class: 'kt-mb-icon', 'aria-hidden': 'true' }, icon('music')), h('div', { class: 'kt-mb-text' }, name, sub),
      h('div', { class: 'kt-mb-transport', dir: 'ltr' }, btn('prev', t('previous'), 'prev', () => void b.musicCommand({ op: 'prev' })), playBtn, btn('next', t('next'), 'next', () => void b.musicCommand({ op: 'next' }))),
      h('div', { class: 'kt-mb-place', dir: 'ltr' }, seek, time), volIn, rg, queueBtn, btn('x', t('close'), 'close', () => closeBar(true))));
  const paint = () => {
    name.textContent = failed ? t('musicFailed') : title || baseName(urls[at] ?? ''); sub.textContent = t('musicOf', { n: localDigits(at + 1), all: localDigits(urls.length) });
    playBtn.replaceChildren(icon(paused ? 'play' : 'pause')); playBtn.title = playBtn.ariaLabel = paused ? t('play') : t('pause');
    if (document.activeElement !== seek) seek.value = String(dur > 0 ? Math.round((pos / dur) * 1000) : 0); time.textContent = `${clock(pos)} / ${clock(dur)}`;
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
  bar = { el, off }; document.body.append(el); paint();
  try { await b.musicPlay({ urls, index: at, volume: vol, replayGain: P.replayGain }); return true; } catch { failed = true; paint(); return false; }
}
/** The bar closed; `stop`: the queue let go too. */
export function closeBar(stop: boolean): void { if (!bar) return; bar.off(); bar.el.remove(); bar = null; if (stop) void bridge()?.musicStop().catch(() => undefined); }
