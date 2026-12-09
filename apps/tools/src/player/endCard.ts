// The end-of-video card's frame (the next episode's card in src/streams/nextUp.ts, «Still watching?», a film's
// post-play in nextHost.ts): small, at the bottom end corner above the controls, never over the whole picture; always
// closable — its X, Esc on a computer and Back on a phone (before the player's own), a swipe down or sideways on a phone.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';
import { pushLayer } from '../ui/backstack';

/** How far a finger takes the card before it is put away (px). */
export const SWIPE_PX = 60;
export interface EndCard { el: HTMLElement; text: HTMLElement; acts: HTMLElement; remove: () => void; live: () => boolean }

export function endCard(host: HTMLElement, o: { cls: string; label: string; thumb?: string; onRemove?: () => void }): EndCard {
  let gone = false;
  const text = h('div', { class: 'kt-next-text' }); const acts = h('div', { class: 'kt-next-actions' });
  const x = h('button', { type: 'button', class: 'kt-next-close', 'aria-label': t('close'), title: t('close'), onclick: () => remove() }, icon('close'));
  const el = h('div', { class: `kt-next ${o.cls}`, role: 'dialog', 'aria-label': o.label },
    o.thumb ? h('img', { class: 'kt-next-thumb', src: o.thumb, alt: '', draggable: 'false', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).remove() }) : null,
    h('div', { class: 'kt-next-main' }, h('div', { class: 'kt-next-head' }, text, x), acts));
  // (Taps on the card are the card's: not a tap on the picture that shows or hides the controls.)
  for (const ev of ['pointerdown', 'pointerup', 'click', 'dblclick', 'touchstart', 'touchend']) el.addEventListener(ev, (e) => e.stopPropagation());
  // (Esc before the player's own, which would close it; Back through the one stack, the newest layer first.)
  const onEsc = (e: KeyboardEvent) => { if (e.key !== 'Escape' || gone) return; if (!el.isConnected) { remove(); return; } if (document.querySelector('.sheet')) return; e.preventDefault(); e.stopImmediatePropagation(); remove(); };
  window.addEventListener('keydown', onEsc, true);
  const unLayer = pushLayer({ kind: 'overlay', name: 'end card', on: () => !gone && el.isConnected, back: () => { remove(); return true; } });
  function remove(): void { if (gone) return; gone = true; window.removeEventListener('keydown', onEsc, true); unLayer(); el.remove(); o.onRemove?.(); }
  // (A swipe down or sideways on a phone past 60 px: it follows the finger, and comes back when let go short. The
  // buttons stay the buttons: a drag starts only off them.)
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || (e.target as Element).closest('button')) return;
    const x0 = e.clientX, y0 = e.clientY; let dx = 0, dy = 0; try { el.setPointerCapture(e.pointerId); } catch { /* a pointer the page made */ } el.classList.add('dragging');
    const mv = (ev: PointerEvent) => { dx = ev.clientX - x0; dy = Math.max(0, ev.clientY - y0); const side = Math.abs(dx) > dy; el.style.transform = side ? `translateX(${dx}px)` : `translateY(${dy}px)`; el.style.opacity = String(Math.max(0.3, 1 - Math.abs(side ? dx : dy) / 200)); };
    const up = (ev: Event) => {
      el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.classList.remove('dragging');
      const away = ev.type === 'pointerup' && (dy > SWIPE_PX || Math.abs(dx) > SWIPE_PX);
      if (!away) { el.style.transform = ''; el.style.opacity = ''; return; }
      el.style.transform = Math.abs(dx) > dy ? `translateX(${Math.sign(dx) * 120}%)` : 'translateY(120%)'; el.style.opacity = '0'; el.classList.add('leaving');
      window.setTimeout(remove, 180);
    };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  host.append(el);
  return { el, text, acts, remove, live: () => !gone && el.isConnected };
}
