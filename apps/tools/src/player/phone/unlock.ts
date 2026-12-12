// Slide to unlock (another player's): with the screen locked, a tap shows a 200 × 64 track at the bottom with a 56 px
// knob and «Slide to unlock»; the knob dragged past 85 % of the way unlocks, let go sooner it slides back; it hides
// 2 s after the last touch. Its words fade as the knob moves. Enter or Space on the knob unlocks too (a keyboard, a
// screen reader). Mirrored in Arabic (it slides from right to left).
import { h, icon } from '../../ui/dom';
import { t } from '../../i18n';

export const UNLOCK_AT = 0.85, UNLOCK_HIDE_MS = 2000;
/** The lock opened (its shackle up), past half way. */
const OPEN = '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.8"/>';
/** How far along the knob is, 0–1, for a drag of `dx` px in the reading direction on a track `room` px long. */
export const unlockProgress = (dx: number, room: number): number => (room > 0 ? Math.max(0, Math.min(1, dx / room)) : 0);

export interface SlideUnlock { el: HTMLElement; show(): void; hide(): void }

export function slideToUnlock(onUnlock: () => void): SlideUnlock {
  const knob = h('button', { type: 'button', class: 'kt-su-knob', role: 'slider', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-label': t('slideToUnlock') }, icon('lock'));
  const words = h('span', { class: 'kt-su-text' }, t('slideToUnlock'));
  const el = h('div', { class: 'kt-slideunlock', hidden: true }, words, knob);
  let timer = 0; let from = 0; let dragging = false; let p = 0;
  const rtl = () => getComputedStyle(el).direction === 'rtl';
  const room = () => Math.max(0, el.clientWidth - 8 - knob.offsetWidth);
  const paint = (v: number) => { p = v; knob.style.transform = `translateX(${(rtl() ? -1 : 1) * v * room()}px)`; words.style.opacity = String(1 - v); knob.setAttribute('aria-valuenow', String(Math.round(v * 100))); const ic = icon('lock'); if (v > 0.5) ic.innerHTML = OPEN; knob.replaceChildren(ic); };
  const later = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { if (!dragging) api.hide(); }, UNLOCK_HIDE_MS); };
  // (Unlocked at once; the track goes a moment later, so the touch that slid it ends on it — gone under the finger, the
  // browser kept the next tap from clicking.)
  const done = () => { onUnlock(); window.setTimeout(() => api.hide(), 250); };
  knob.addEventListener('pointerdown', (e) => { e.stopPropagation(); knob.setPointerCapture(e.pointerId); dragging = true; from = e.clientX; knob.classList.add('held'); window.clearTimeout(timer); });
  knob.addEventListener('pointermove', (e) => { if (!dragging) return; paint(unlockProgress((rtl() ? -1 : 1) * (e.clientX - from), room())); });
  const up = (e: PointerEvent) => { if (!dragging) return; dragging = false; knob.classList.remove('held'); if (knob.hasPointerCapture(e.pointerId)) knob.releasePointerCapture(e.pointerId); if (e.type !== 'pointercancel' && p >= UNLOCK_AT) { done(); return; } knob.classList.add('back'); paint(0); window.setTimeout(() => knob.classList.remove('back'), 300); later(); };
  knob.addEventListener('pointerup', up); knob.addEventListener('pointercancel', up);
  knob.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); done(); } });
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  const api: SlideUnlock = {
    el,
    show() { el.hidden = false; paint(0); later(); },
    hide() { window.clearTimeout(timer); el.hidden = true; dragging = false; },
  };
  return api;
}
