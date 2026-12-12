// A computer's volume (another player's): the speaker to mute, a 128 px track beside it that grows under the pointer
// and is dragged or clicked; the wheel ±5 %, with Shift ±50 %. With the boost (Settings → Audio), the track runs past
// 100 % — the first 64 % of it to 100 %, the rest to the boost's top — marked where 100 % is.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { pcIcon } from './icons';
import type { Tips } from './tooltip';
import type { PlayerApi } from '../core';

export const NORMAL_FRACTION = 0.64;
export const fractionFromValue = (v: number, max: number): number => { const c = Math.max(0, Math.min(max, v)); return c <= 1 || max <= 1 ? c * (max > 1 ? NORMAL_FRACTION : 1) : NORMAL_FRACTION + ((c - 1) / (max - 1)) * (1 - NORMAL_FRACTION); };
export const valueFromFraction = (f: number, max: number): number => { const c = Math.max(0, Math.min(1, f)); if (max <= 1) return c; return c <= NORMAL_FRACTION ? c / NORMAL_FRACTION : 1 + ((c - NORMAL_FRACTION) / (1 - NORMAL_FRACTION)) * (max - 1); };

export function pcVolume(api: PlayerApi, tips: Tips): HTMLElement {
  const { video } = api;
  const mute = h('button', { type: 'button', class: 'pcx-btn pcx-mute' }) as HTMLButtonElement;
  const fill = h('i', { class: 'pcx-vol-fill' }); const knob = h('i', { class: 'pcx-vol-knob' }); const brk = h('i', { class: 'pcx-vol-break' }); const over = h('i', { class: 'pcx-vol-over' });
  const track = h('div', { class: 'pcx-vol-track', role: 'slider', tabindex: '0', 'aria-label': t('scVolume'), 'aria-valuemin': '0' }, h('div', { class: 'pcx-vol-rail' }, over, fill, brk, knob));
  const box = h('div', { class: 'pcx-vol' }, mute, track);
  const now = () => (video.muted ? 0 : Math.max(0, Math.min(api.volMax(), api.level())));
  const set = (v: number) => { const max = api.volMax(); video.muted = false; api.setVolume(Math.round(Math.max(0, Math.min(max, v)) * 100) / 100); paint(); };
  const paint = () => {
    const max = api.volMax(); const v = now(); const boost = max > 1; const f = fractionFromValue(v, max) * 100;
    fill.style.width = `${f}%`; knob.style.left = `${f}%`; box.classList.toggle('boost', boost); box.classList.toggle('boosting', boost && v > 1.001);
    brk.hidden = over.hidden = !boost; if (boost) { brk.style.left = over.style.left = `${NORMAL_FRACTION * 100}%`; fill.style.setProperty('--brk', `${(NORMAL_FRACTION * 100 * 100) / Math.max(f, 0.01)}%`); }
    const muted = video.muted || v === 0; mute.replaceChildren(pcIcon(muted ? 'volumeX' : 'volume', 24, 1.75)); mute.setAttribute('aria-label', t(muted ? 'pcxUnmute' : 'scMute'));
    track.setAttribute('aria-valuemax', String(Math.round(max * 100))); track.setAttribute('aria-valuenow', String(Math.round(v * 100))); track.setAttribute('aria-valuetext', `${localDigits(Math.round(v * 100))}%`);
  };
  mute.addEventListener('click', () => { video.muted = !video.muted; paint(); });
  tips.tip(mute, { label: () => t(video.muted || now() === 0 ? 'pcxUnmute' : 'scMute'), keys: () => 'mute' });
  const fromX = (x: number) => { const r = track.getBoundingClientRect(); let next = valueFromFraction((x - r.left) / r.width, api.volMax()); if (Math.abs(next - 1) < 0.06) next = 1; else if (next < 0.03) next = 0; set(next); };
  track.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; track.setPointerCapture(e.pointerId); box.classList.add('pinned'); fromX(e.clientX); api.holdChrome(true); });
  track.addEventListener('pointermove', (e) => { if (e.buttons & 1 && box.classList.contains('pinned')) fromX(e.clientX); });
  const up = (e: PointerEvent) => { if (!box.classList.contains('pinned')) return; try { track.releasePointerCapture(e.pointerId); } catch { /* gone */ } box.classList.remove('pinned'); api.holdChrome(false); };
  track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
  track.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); set(now() + d * (e.shiftKey ? 0.5 : 0.05)); });
  box.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); set(now() + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.5 : 0.05)); }, { passive: false });
  video.addEventListener('volumechange', paint); queueMicrotask(paint);
  return box;
}
