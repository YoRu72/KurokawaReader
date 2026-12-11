// The floating player (the shell's kt-mpvpip, desktop-tauri mpvwin/pip.rs; opened by the player's «Picture in picture»
// while mpv plays on Windows): mpv's own picture is under this see-through page, the controls over it — shown while the
// pointer moves or the video is paused, faded out 2.2 s later. Dragged by the picture (double-click: full screen),
// resized at its edges. Top: the title, back to the app, close (the picture goes back into the player, paused).
// Bottom: play or pause, 10 s back and on, the sound, the seek bar and the time, full screen. Every control speaks to the
// same mpv the player does (the «kt:mpv» event and the shell's mpv methods), so the player follows. Laid out left to
// right in every language (a floating transport), its labels in the reader's language.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { pcIcon } from '../player/pc/icons';
import css from '../styles/mpvpipwin.css' with { type: 'text' };

type Ev = { prop?: string; value?: unknown; event?: string; on?: boolean };
type Bridge = {
  mpvGet(o: { name: string }): Promise<{ value: string | null }>; mpvSet(o: { name: string; value: string }): Promise<void>; mpvCommand(o: { args: string[] }): Promise<void>;
  onMpv(cb: (e: Ev) => void): () => void; mpvPipExit(o: { show: boolean; why?: string }): Promise<void>; mpvPipFullscreen(): Promise<boolean>;
};
const bridge = (): Bridge | null => (window as unknown as { kurokawaTools?: Bridge }).kurokawaTools ?? null;
const IDLE_MS = 2200;

/** 0:00, 4:05, 1:02:03 — the reader's digits. */
export const clock = (s: number): string => { if (!Number.isFinite(s) || s < 0) s = 0; const w = Math.floor(s); const hh = Math.floor(w / 3600), m = Math.floor((w % 3600) / 60), x = w % 60; return localDigits(`${hh ? `${hh}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}`); };

export function mpvPipView(): HTMLElement {
  document.documentElement.classList.add('kt-mpvpip-doc'); document.head.append(h('style', { id: 'kt-mpvpipwin-css' }, css as string));
  const b = bridge();
  let pos = 0, dur = 0, paused = false, vol = 100, muted = false, full = false, scrubbing = false, idle = 0;
  const btn = (cls: string, label: string, run: () => void) => h('button', { type: 'button', class: `kt-vp-btn ${cls}`, title: label, 'aria-label': label, onclick: (e: Event) => { e.stopPropagation(); run(); wake(); } }) as HTMLButtonElement;
  const set = (name: string, value: string) => void b?.mpvSet({ name, value }).catch(() => undefined);
  const seekTo = (s: number) => void b?.mpvCommand({ args: ['seek', s.toFixed(3), 'absolute'] }).catch(() => undefined);
  const seekBy = (d: number) => void b?.mpvCommand({ args: ['seek', String(d), 'relative'] }).catch(() => undefined);
  const back = (why = 'back') => void b?.mpvPipExit({ show: true, why }).catch(() => undefined);
  const close = () => { set('pause', 'yes'); void b?.mpvPipExit({ show: false, why: 'close' }).catch(() => undefined); };
  const toggleFull = () => void b?.mpvPipFullscreen().then((on) => { full = !!on; paint(); }).catch(() => undefined);

  const title = h('span', { class: 'kt-vp-title', dir: 'auto', 'data-tauri-drag-region': '' });
  const backBtn = btn('kt-vp-back', t('mpvPipBack'), () => back()); backBtn.append(pcIcon('moveDiag', 15, 2.2));
  const closeBtn = btn('kt-vp-close', t('mpvPipClose'), close); closeBtn.append(pcIcon('x', 15, 2.4));
  const top = h('div', { class: 'kt-vp-top', 'data-tauri-drag-region': '' }, title, h('div', { class: 'kt-vp-acts' }, backBtn, closeBtn));
  const playBtn = btn('kt-vp-play', '', () => set('pause', paused ? 'no' : 'yes'));
  const rewBtn = btn('kt-vp-rew', t('mpvPipBack10'), () => seekBy(-10)); rewBtn.append(pcIcon('chevronsLeft', 16, 2.2));
  const fwdBtn = btn('kt-vp-fwd', t('mpvPipFwd10'), () => seekBy(10)); fwdBtn.append(pcIcon('chevronsRight', 16, 2.2));
  const muteBtn = btn('kt-vp-mute', t('scMute'), () => set('mute', muted ? 'no' : 'yes'));
  const volIn = h('input', { type: 'range', min: '0', max: '100', step: '1', class: 'kt-vp-vol', 'aria-label': t('volume'), oninput: () => { vol = Number(volIn.value); set('volume', String(vol)); if (muted && vol > 0) set('mute', 'no'); paintSound(); } }) as HTMLInputElement;
  const fill = h('div', { class: 'kt-vp-fill' });
  const seekIn = h('input', { type: 'range', min: '0', max: '1', step: '0.1', value: '0', class: 'kt-vp-seek', 'aria-label': t('seekBar'),
    onpointerdown: () => { scrubbing = true; }, onpointerup: () => { scrubbing = false; seekTo(Number(seekIn.value)); }, onpointercancel: () => { scrubbing = false; },
    oninput: () => { pos = Number(seekIn.value); paintTime(); if (!scrubbing) seekTo(pos); } }) as HTMLInputElement;
  const time = h('span', { class: 'kt-vp-time' }); const fullBtn = btn('kt-vp-full', '', toggleFull);
  const bottom = h('div', { class: 'kt-vp-bottom' }, playBtn, rewBtn, fwdBtn, h('div', { class: 'kt-vp-sound' }, muteBtn, volIn), h('div', { class: 'kt-vp-scrub' }, h('div', { class: 'kt-vp-rail' }, fill), seekIn), time, fullBtn);
  // (The picture itself drags the window; the controls do not.)
  const surface = h('div', { class: 'kt-vp-drag', 'data-tauri-drag-region': '', ondblclick: () => toggleFull() });
  const root = h('div', { class: 'kt-vp', dir: 'ltr' }, surface, h('div', { class: 'kt-vp-chrome' }, top, bottom));

  const paintTime = () => { const p = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0; fill.style.width = `${p}%`; if (!scrubbing) seekIn.value = String(pos); time.textContent = `${clock(pos)} / ${clock(dur)}`; };
  const paintSound = () => { const off = muted || vol === 0; const l = off ? t('mpvPipUnmute') : t('scMute'); muteBtn.title = l; muteBtn.ariaLabel = l; muteBtn.replaceChildren(pcIcon(off ? 'volumeX' : 'volume', 16, 2.2)); volIn.value = String(Math.min(100, vol)); };
  const paint = () => {
    const l = paused ? t('play') : t('pause'); playBtn.title = l; playBtn.ariaLabel = l; playBtn.replaceChildren(pcIcon(paused ? 'play' : 'pause', 17, 2.2));
    const f = full ? t('fullscreenExit') : t('fullscreen'); fullBtn.title = f; fullBtn.ariaLabel = f; fullBtn.replaceChildren(pcIcon(full ? 'minimize' : 'maximize', 15, 2.2));
    seekIn.max = String(Math.max(1, dur)); seekIn.disabled = !(dur > 0); paintTime(); paintSound(); awake();
  };
  const awake = () => { if (idle || paused || document.activeElement?.closest('.kt-vp-chrome')) root.dataset.awake = ''; else delete root.dataset.awake; };
  function wake() { window.clearTimeout(idle); idle = window.setTimeout(() => { idle = 0; awake(); }, IDLE_MS); awake(); }
  root.addEventListener('pointermove', wake); root.addEventListener('pointerleave', () => { window.clearTimeout(idle); idle = 0; awake(); }); root.addEventListener('focusin', wake);
  root.addEventListener('wheel', (e) => { if (!e.deltaY) return; e.preventDefault(); vol = Math.max(0, Math.min(100, vol + (e.deltaY < 0 ? 5 : -5))); set('volume', String(vol)); paintSound(); wake(); }, { passive: false });

  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : NaN);
  const take = (name: string, v: unknown) => {
    if (name === 'time-pos') { const n = num(v); if (Number.isFinite(n) && !scrubbing) { pos = n; paintTime(); } }
    else if (name === 'duration') { const n = num(v); if (Number.isFinite(n) && n > 0) { dur = n; paint(); } }
    else if (name === 'pause') { paused = v === true || v === 'yes'; paint(); }
    else if (name === 'mute') { muted = v === true || v === 'yes'; paintSound(); }
    else if (name === 'volume') { const n = num(v); if (Number.isFinite(n)) { vol = Math.round(n); paintSound(); } }
    else if (name === 'media-title' && typeof v === 'string') title.textContent = v;
  };
  const read = () => { for (const n of ['media-title', 'pause', 'time-pos', 'duration', 'volume', 'mute']) void b?.mpvGet({ name: n }).then((r) => take(n, r?.value ?? null)).catch(() => undefined); };
  b?.onMpv((e) => { if (e.prop) take(e.prop, e.value); else if (e.event === 'loaded') read(); });
  read(); paint(); wake();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); if (full) toggleFull(); else back('escape'); return; }
    const on = e.target as HTMLElement | null; if (on?.closest?.('input') || (e.key === ' ' && on?.closest?.('button'))) return;
    const k = e.key.toLowerCase(); let done = true;
    if (e.key === ' ' || k === 'k') set('pause', paused ? 'no' : 'yes');
    else if (e.key === 'ArrowLeft') seekBy(-10); else if (e.key === 'ArrowRight') seekBy(10);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { vol = Math.max(0, Math.min(100, vol + (e.key === 'ArrowUp' ? 5 : -5))); set('volume', String(vol)); paintSound(); }
    else if (k === 'm') set('mute', muted ? 'no' : 'yes'); else if (k === 'f') toggleFull(); else done = false;
    if (done) { e.preventDefault(); wake(); }
  });
  return root;
}
