// The phone's options sheets (Downloads, Files) as grouped cards: a card with its title (and a small chip at its end —
// the sort's direction), icon tiles for one-of choices, switch rows, toggle chips, and a card that folds («Fields»).
// Loaded with those sheets, never at start.
import { h, icon } from '../ui/dom';

export type Tile<T extends string> = [T, string, string];

/** A card: its title, an optional thing at the title's end, then its contents. */
export const optCard = (title: string, trail: HTMLElement | null, ...kids: (Node | null)[]): HTMLElement =>
  h('section', { class: 'opt-card' }, h('div', { class: 'opt-card-head' }, h('h4', { class: 'opt-card-title' }, title), trail), ...kids);

/** One of a few, each an icon over its name; `name` is the group's data-seg, each tile's value its data-v. */
export function optTiles<T extends string>(tiles: Tile<T>[], cur: () => T, set: (v: T) => void, name: string, label?: string): HTMLElement {
  const box = h('div', { class: 'opt-tiles', role: 'group', 'data-seg': name, 'aria-label': label });
  const paint = () => box.replaceChildren(...tiles.map(([v, text, ic]) => h('button', { type: 'button', class: 'opt-tile', 'aria-pressed': String(cur() === v), 'data-v': v, onclick: () => { set(v); paint(); } },
    h('span', { class: 'opt-tile-ic' }, icon(ic)), h('span', { class: 'opt-tile-label' }, text))));
  paint(); return box;
}
/** Two groups of tiles side by side in one card, a line between them (the view and the rows' size). */
export const optPair = (a: [string, HTMLElement], b: [string, HTMLElement] | null): HTMLElement =>
  h('div', { class: 'opt-pair' }, h('div', { class: 'opt-pair-part' }, h('small', { class: 'opt-sub' }, a[0]), a[1]),
    b ? h('div', { class: 'opt-pair-part opt-pair-b' }, h('small', { class: 'opt-sub' }, b[0]), b[1]) : null);

/** The sort's direction: a small chip with its arrow, at the sort card's corner. */
export const optDir = (text: string, down: boolean, flip: () => void): HTMLElement =>
  h('button', { type: 'button', class: 'opt-dir', 'data-dir': down ? 'down' : 'up', onclick: flip }, h('span', null, text), icon(down ? 'arrowDown' : 'arrowUp'));

/** A row with a switch (role=switch); `name` its data-sw. */
export function optSwitch(text: string, get: () => boolean, set: (v: boolean) => void, name: string): HTMLElement {
  const i = h('input', { type: 'checkbox', role: 'switch', checked: get(), 'data-sw': name, onchange: () => set(i.checked) }) as HTMLInputElement;
  return h('label', { class: 'switch-row opt-sw' }, h('span', { class: 'grow' }, text), i);
}

/** Toggle chips in a wrapping row (each on or off); `name` each chip's data-field. */
export function optChips(chips: [string, string, () => boolean, (v: boolean) => void][]): HTMLElement {
  const box = h('div', { class: 'opt-chips' });
  const paint = () => box.replaceChildren(...chips.map(([k, text, get, set]) => h('button', { type: 'button', class: 'opt-chip', 'data-field': k, 'aria-pressed': String(get()), onclick: () => { set(!get()); paint(); } },
    get() ? icon('check') : null, h('span', null, text))));
  paint(); return box;
}

/** A card that folds: its head a button with a chevron; open or shut kept under `key`. */
export function optFold(title: string, key: string, ...kids: Node[]): HTMLElement {
  let open = false; try { open = localStorage.getItem(key) === '1'; } catch { /* private */ }
  const body = h('div', { class: 'opt-fold-body', hidden: !open }, ...kids);
  const chev = h('span', { class: 'opt-fold-chev', 'aria-hidden': 'true' }, icon('chevronDown'));
  const head: HTMLButtonElement = h('button', { type: 'button', class: 'opt-card-head opt-fold-head', 'aria-expanded': String(open), onclick: () => {
    open = !open; body.hidden = !open; head.setAttribute('aria-expanded', String(open)); card.classList.toggle('open', open);
    try { localStorage.setItem(key, open ? '1' : '0'); } catch { /* private */ }
  } }, h('h4', { class: 'opt-card-title' }, title), chev) as HTMLButtonElement;
  const card = h('section', { class: 'opt-card opt-fold' + (open ? ' open' : '') }, head, body);
  return card;
}
