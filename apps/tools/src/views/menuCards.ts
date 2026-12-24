// The app's one menu: rows in cards by what they do, a short heading over each, the commonest actions as tiles, real
// switches for what is on or off, the dangerous action last in a card of its own (the parts of views/optCards.ts, for
// a menu). A phone draws the cards in a sheet; a computer the same groups in a small menu at the button or the pointer,
// a hairline between them (openSheet's `at`). Loaded with the menu that uses it, never at start.
import css from '../styles/menucards.css' with { type: 'text' };
import { h, icon, type openSheet } from '../ui/dom';

type Sheet = ReturnType<typeof openSheet>;
export interface MenuItemOpts {
  /** The row's data-act (its icon's name by default): what the tests and the keys find it by. */
  act?: string;
  /** A second line under the name. */
  sub?: string;
  /** What it is set to, at the row's end. */
  value?: string;
  danger?: boolean; disabled?: boolean; cls?: string; dir?: 'auto';
  /** Lit: the thing is on (aria-pressed). */
  on?: boolean;
  /** The menu stays open after it. */
  keep?: boolean;
}
type Run = (e: Event) => void;
export interface MenuCard {
  el: HTMLElement;
  row(ic: string, label: string, run: Run, o?: MenuItemOpts): HTMLButtonElement;
  /** An icon over its name, in the row of tiles at the card's top. */
  tile(ic: string, label: string, run: Run, o?: MenuItemOpts): HTMLButtonElement;
  /** On or off, with a switch: the menu stays open. */
  toggle(ic: string, label: string, get: () => boolean, set: (v: boolean) => void, o?: MenuItemOpts): HTMLElement;
  /** One of a few, under its name: the menu stays open. */
  choice<T extends string>(ic: string, label: string, options: [T, string][], get: () => T, set: (v: T) => void, o?: MenuItemOpts): HTMLElement;
  put(...nodes: Node[]): void;
}

/** The sheet's body as cards: `card(title?)` adds one, in order, out of sight while it is empty (what arrives later —
 *  «Install», «Convert» — goes to its own card without moving the rest). */
export function menuCards(sh: Sheet): { card(title?: string, name?: string): MenuCard } {
  if (!document.getElementById('kt-menucards-css')) document.head.append(h('style', { id: 'kt-menucards-css' }, css));
  sh.el.classList.add('menu-sheet'); sh.body.classList.add('menu-cards'); const h3 = sh.el.querySelector('h3'); if (h3) h3.dir = 'auto';
  // (←/→ go along a row of tiles, the way the page reads; ↑/↓ are openSheet's.)
  sh.body.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.menu-tile'); if (!at) return;
    const all = [...at.parentElement!.children] as HTMLElement[]; const step = (e.key === 'ArrowRight') === (document.documentElement.dir !== 'rtl') ? 1 : -1;
    e.preventDefault(); all[(all.indexOf(at) + step + all.length) % all.length].focus();
  });
  const card = (title?: string, name?: string): MenuCard => {
    const head = title ? h('h4', { class: 'menu-card-title' }, title) : null;
    const el = h('section', { class: 'menu-card', role: 'group', 'aria-label': title, 'data-card': name, hidden: true }, head);
    let tiles: HTMLElement | null = null;
    sh.body.append(el);
    const add = <T extends HTMLElement>(x: T): T => { el.hidden = false; el.append(x); return x; };
    const act = (cls: string, ic: string, run: Run, o: MenuItemOpts, ...kids: (Node | null)[]) => h('button', { type: 'button', role: 'menuitem', class: `dest-row ${cls}${o.danger ? ' danger' : ''}${o.on ? ' is-on' : ''}${o.cls ? ` ${o.cls}` : ''}`, 'data-act': o.act ?? ic, disabled: !!o.disabled, 'aria-pressed': o.on === undefined ? undefined : String(o.on),
      onclick: (e: Event) => { if (!o.keep) sh.close(); run(e); } }, ...kids) as HTMLButtonElement;
    return {
      el,
      row: (ic, label, run, o = {}) => add(act('menu-row', ic, run, o, icon(ic), h('span', { class: 'grow', dir: o.dir }, label, o.sub ? h('small', { class: 'src' }, o.sub) : null), o.value ? h('span', { class: 'menu-val', dir: 'auto' }, o.value) : null)),
      tile: (ic, label, run, o = {}) => {
        if (!tiles) { tiles = h('div', { class: 'menu-tiles' }); el.hidden = false; if (head) head.after(tiles); else el.prepend(tiles); }
        const b = act('menu-tile', ic, run, o, h('span', { class: 'menu-tile-ic' }, icon(ic)), h('span', { class: 'menu-tile-label' }, label)); tiles.append(b); tiles.style.setProperty('--n', String(Math.min(4, tiles.children.length))); return b;
      },
      toggle: (ic, label, get, set, o = {}) => {
        const i = h('input', { type: 'checkbox', role: 'switch', checked: get(), disabled: !!o.disabled, 'aria-label': label, onchange: () => { set(i.checked); i.checked = get(); } }) as HTMLInputElement;
        return add(h('label', { class: `switch-row menu-row menu-sw${o.cls ? ` ${o.cls}` : ''}`, 'data-act': o.act ?? ic }, icon(ic), h('span', { class: 'grow' }, label, o.sub ? h('small', { class: 'src' }, o.sub) : null), i));
      },
      choice: (ic, label, options, get, set, o = {}) => {
        const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
        const paint = () => { for (const b of seg.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.v === get())); };
        seg.append(...options.map(([v, text]) => h('button', { type: 'button', 'data-v': v, onclick: () => { set(v); paint(); } }, text))); paint();
        return add(h('div', { class: 'menu-choice', 'data-act': o.act ?? ic }, icon(ic), h('span', { class: 'grow' }, label), seg));
      },
      put: (...nodes) => { for (const n of nodes) { el.hidden = false; el.append(n); } },
    };
  };
  return { card };
}
