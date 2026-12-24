// The end-of-video card's frame (the next episode's card in src/streams/nextUp.ts, «Still watching?», a film's
// post-play in nextHost.ts): a small dark pill-family card in the one stack at the bottom end corner above the controls
// (the skip pill and «Undo skip» under it), never over the whole picture; always closable — its X, Esc on a computer and
// Back on a phone (before the player's own), a swipe down or sideways on a phone. Fades and rises in, 200 ms.
import { h, icon, placeToast } from '../ui/dom';
import { t } from '../i18n';
import { pushLayer } from '../ui/backstack';
import { zoomOf } from '../ui/zoomOf';

/** How far a finger takes the card before it is put away (px). */
export const SWIPE_PX = 60;
/** The leave animation (ms). */
const LEAVE_MS = 200;
export interface EndCard { el: HTMLElement; eyebrow: HTMLElement; title: HTMLElement; sub: HTMLElement; acts: HTMLElement; bar: HTMLElement; remove: (now?: boolean) => void; live: () => boolean }

/** The one place at the bottom end corner shared by the end card, the skip pill and «Undo skip» (a column, newest on top). */
export function pillStack(root: HTMLElement): HTMLElement {
  return root.querySelector<HTMLElement>(':scope > .kt-pillstack') ?? root.appendChild(h('div', { class: 'kt-pillstack' }));
}

/** A pill button: the hit area ≥ 48 px on a phone (40 on a computer), the visible pill slimmer. */
export function pillBtn(cls: string, primary: boolean, label: string, onclick: () => void, ic?: string, title?: string): HTMLButtonElement {
  return h('button', { type: 'button', class: `kt-next-btn ${primary ? 'primary ' : ''}${cls}`, onclick, ...(title ? { title } : {}) },
    h('span', { class: 'kt-next-pill' }, ic ? icon(ic) : null, h('span', null, label))) as HTMLButtonElement;
}

/** `thumb`: the picture's column (a still, or '' for its placeholder reading `thumbText`); absent: none. */
export function endCard(host: HTMLElement, o: { cls: string; label: string; thumb?: string; thumbText?: string; onRemove?: () => void }): EndCard {
  let gone = false;
  const eyebrow = h('div', { class: 'kt-next-eyebrow' }); const title = h('div', { class: 'kt-next-title', dir: 'auto' }); const sub = h('div', { class: 'kt-next-sub', dir: 'auto' });
  const acts = h('div', { class: 'kt-next-actions' });
  const bar = h('div', { class: 'kt-next-bar', dir: 'ltr', hidden: true, 'aria-hidden': 'true' }, h('i'));
  const x = h('button', { type: 'button', class: 'kt-next-close', 'aria-label': t('close'), title: t('close'), onclick: () => remove() }, h('span', null, icon('close')));
  const thumb = o.thumb === undefined ? null : h('div', { class: 'kt-next-thumb' },
    o.thumb ? h('img', { src: o.thumb, alt: '', draggable: 'false', loading: 'lazy', onerror: (e: Event) => { const i = e.target as HTMLElement; i.closest('.kt-next')?.classList.add('nothumb'); i.replaceWith(h('span', { dir: 'auto' }, o.thumbText ?? '')); } }) : h('span', { dir: 'auto' }, o.thumbText ?? ''));
  const el = h('div', { class: `kt-next enter ${o.cls}`, role: 'dialog', 'aria-label': o.label },
    thumb, h('div', { class: 'kt-next-body' }, h('div', { class: 'kt-next-text' }, eyebrow, title, sub), x, acts), bar);
  // (Taps on the card are the card's: not a tap on the picture that shows or hides the controls.)
  for (const ev of ['pointerdown', 'pointerup', 'click', 'dblclick', 'touchstart', 'touchend']) el.addEventListener(ev, (e) => e.stopPropagation());
  // (Esc before the player's own, which would close it; Back through the one stack, the newest layer first.)
  const onEsc = (e: KeyboardEvent) => { if (e.key !== 'Escape' || gone) return; if (!el.isConnected) { remove(true); return; } if (document.querySelector('.sheet')) return; e.preventDefault(); e.stopImmediatePropagation(); remove(); };
  window.addEventListener('keydown', onEsc, true);
  const unLayer = pushLayer({ kind: 'overlay', name: 'end card', on: () => !gone && el.isConnected, back: () => { remove(); return true; } });
  function remove(now = false): void {
    if (gone) return; gone = true; window.removeEventListener('keydown', onEsc, true); unLayer(); o.onRemove?.();
    if (now || !el.isConnected) { el.remove(); return; }
    el.classList.add('leaving'); window.setTimeout(() => el.remove(), LEAVE_MS);
  }
  // (A swipe down or sideways on a phone past 60 px: it follows the finger, and comes back when let go short. The
  // buttons stay the buttons: a drag starts only off them.)
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || (e.target as Element).closest('button')) return;
    const x0 = e.clientX, y0 = e.clientY; let dx = 0, dy = 0; try { el.setPointerCapture(e.pointerId); } catch { /* a pointer the page made */ } el.classList.add('dragging');
    const mv = (ev: PointerEvent) => { dx = ev.clientX - x0; dy = Math.max(0, ev.clientY - y0); const side = Math.abs(dx) > dy; const z = zoomOf(el); el.style.transform = side ? `translateX(${dx / z}px)` : `translateY(${dy / z}px)`; el.style.opacity = String(Math.max(0.3, 1 - Math.abs(side ? dx : dy) / 200)); };
    const up = (ev: Event) => {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.classList.remove('dragging');
      const away = ev.type === 'pointerup' && (dy > SWIPE_PX || Math.abs(dx) > SWIPE_PX);
      if (!away) { el.style.transform = ''; el.style.opacity = ''; return; }
      el.style.transform = Math.abs(dx) > dy ? `translateX(${Math.sign(dx) * 120}%)` : 'translateY(120%)'; el.style.opacity = '0';
      window.setTimeout(() => remove(true), 180);
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  pillStack(host).prepend(el); document.querySelectorAll<HTMLElement>('body > .toast').forEach(placeToast);   // (a message showing already: over the card, off its buttons)
  window.requestAnimationFrame(() => window.requestAnimationFrame(() => el.classList.remove('enter')));
  return { el, eyebrow, title, sub, acts, bar, remove, live: () => !gone && el.isConnected };
}
