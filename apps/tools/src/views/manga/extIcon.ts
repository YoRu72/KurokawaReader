// An extension's picture over the letter tile that stands for it (workUi.ts, readerUi.ts, daysUi.ts, libraryUi.ts, extUi.ts:
// each has a tile of its own). Asked for when the tile nears the screen; the letter stays when there is none.
import { iconFor, iconHere, type Iconed } from '../../manga/iconKept';
import { h } from '../../ui/dom';

const due = new WeakMap<Element, () => void>();
const near = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { near!.unobserve(e.target); const f = due.get(e.target); due.delete(e.target); f?.(); } }, { rootMargin: '300px' }) : null;
/** `tile`, with the picture put into it. Both have the class `in` from when it is there. */
export function withIcon(tile: HTMLElement, s: Iconed | undefined): HTMLElement {
  if (!s?.icon && !s?.pkg) return tile; let img: HTMLElement | null = null;
  const put = (src: string): void => {
    const old = img, el: HTMLElement = (img = h('img', { alt: '', decoding: 'async', referrerpolicy: 'no-referrer', draggable: 'false', src, onload: () => { el.classList.add('in'); tile.classList.add('in'); old?.remove(); }, onerror: () => { el.remove(); if (img === el) img = old; } })); tile.append(el);
  };
  const now = iconHere(s); if (now) put(now); else if (near) { due.set(tile, () => void iconFor(s, put)); near.observe(tile); } else void iconFor(s, put); return tile;
}
