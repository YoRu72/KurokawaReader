// What the text reader's search and the PDF's have alike: the list of what was found, drawn forty rows at a time — a
// common word has thousands, and all of them at once held the page for a second —, and the bar over the page that goes
// from one to the next with the panel shut.
import { h, iconButton } from './dom';
import { keepAboveAll } from './pill';
import { t, localDigits } from '../i18n';

const PAGE = 40;
export interface HitRows {
  /** So many hits now: the first rows are drawn, the rest as the list is scrolled to its end. */ set(count: number): void;
  /** The hit gone to: its row marked and brought into view, the rows before it drawn first. */ mark(i: number): void;
  clear(): void; dispose(): void;
}
/** `row`: the nodes of the i-th hit, its own row the last of them. `tail`: shown under the last row, while `more()`. */
export function hitRows(list: HTMLElement, root: Element, row: (i: number) => HTMLElement[], tail?: { el: HTMLElement; more(): boolean }): HitRows {
  const end = h('li', { class: 'hit-more', hidden: true });
  let made: HTMLElement[] = [], count = 0, now = -1;
  const draw = (to: number) => {
    const frag = document.createDocumentFragment();
    while (made.length < Math.min(to, count)) { const els = row(made.length), li = els[els.length - 1]; if (made.length === now) li.classList.add('current'); made.push(li); frag.append(...els); }
    end.before(frag); end.hidden = made.length >= count;
    if (tail) tail.el.hidden = !end.hidden || !tail.more();
  };
  // (Watched anew after each forty: still in sight then, it would not be told of again.)
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { draw(made.length + PAGE); io.unobserve(end); io.observe(end); } }, { root, rootMargin: '200px' });
  const clear = () => { made = []; count = 0; now = -1; list.replaceChildren(end); draw(0); if (tail) tail.el.hidden = true; };
  clear(); io.observe(end);
  return {
    set(n) { count = n; draw(Math.max(made.length, PAGE)); },
    mark(i) { made[now]?.classList.remove('current'); now = i; if (i < 0) return; if (i >= made.length) draw(i + 10); made[i]?.classList.add('current'); made[i]?.scrollIntoView({ block: 'center' }); },
    clear, dispose: () => io.disconnect(),
  };
}

/** The bar stands low, above the reader's bars and the way back, where it hides neither the first line nor what is gone to:
 *  a hit that lies there (a book's last lines) sends it to the top. `hit`: where the hit is on the screen. */
export interface HitBar { show(at: number, total: number, where: string, hit?: () => DOMRect | undefined): void; hide(): void; el(): HTMLElement | null }
export function hitBar(root: HTMLElement, o: { open(): void; step(by: 1 | -1): void; close(): void }): HitBar {
  let el: HTMLElement | null = null, off: (() => void) | undefined, timers: number[] = [];
  const hide = () => { timers.forEach((x) => window.clearTimeout(x)); off?.(); off = undefined; el?.remove(); el = null; };
  return {
    show(at, total, where, hit) {
      if (!el) { el = h('div', { class: 'search-nav', role: 'toolbar', 'aria-label': t('searchInBook') }); root.appendChild(el); off = keepAboveAll(el); }
      // (Its buttons stay the same ones, so the focus stays on the arrow pressed.)
      // (The count first, as the interface reads; the name in a box of its own direction, so that a long one is cut at its end,
      // Arabic or not.)
      const text = h('span', { class: 'search-nav-text' }, h('b', null, h('bdi', null, `${localDigits(at + 1)} / ${localDigits(total)}`), ' · '), h('span', { dir: 'auto' }, where));
      const old = el.querySelector('.search-nav-text');
      if (old) old.replaceWith(text);
      else el.append(iconButton('search', t('searchInBook'), o.open), text, iconButton('chevronUp', t('searchPrev'), () => o.step(-1)), iconButton('chevronDown', t('searchNext'), () => o.step(1)), iconButton('close', t('close'), () => { hide(); o.close(); }));
      // (Once the page has come to the hit, and again when the bars and the way back stand where they will.)
      timers.forEach((x) => window.clearTimeout(x));
      if (hit) timers = [200, 600].map((ms) => window.setTimeout(() => {
        const r = hit(); if (!el || !r) return; el.classList.remove('up');
        const b = el.getBoundingClientRect(); el.classList.toggle('up', r.bottom > b.top - 4 && r.top < b.bottom + 4 && r.left < b.right && r.right > b.left);
      }, ms));
    },
    hide, el: () => el,
  };
}

/** Enter in the search field: the next one, with Shift the one before. On a phone the words are searched for as they are
 *  typed and its key only puts the keyboard away, off the list. `now`: the search still waiting for the typing to pause. */
export function enterSteps(input: HTMLInputElement, o: { now(): boolean; step(by: 1 | -1): void }): void {
  input.enterKeyHint = 'search';
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault(); const begun = o.now();
    if (matchMedia('(pointer: coarse)').matches) input.blur(); else if (!begun) o.step(e.shiftKey ? -1 : 1);
  });
}
