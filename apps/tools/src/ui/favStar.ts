// The star of a release group: pressed, the group is one of the favourite releases (releases/favourites.ts). The same star
// wherever a release is shown — a chapter's uploads, a manga's groups, the results of an episode, a season's packs —, so
// every one of the same group on the screen changes with it. The list it stands in is not put in another order under the
// finger: that is so from its next drawing on.
import { t } from '../i18n';
import { favourites, isFavourite, onFavourites, star, type Shelf } from '../releases/favourites';
import css from '../styles/favourites.css' with { type: 'text' };
import { h, iconButton, toast } from './dom';

export function favStyles(): void { if (!document.getElementById('fav-css')) document.head.append(h('style', { id: 'fav-css' }, css as string)); }
interface Of { shelf: Shelf; groups: readonly string[] }
const stars = new WeakMap<Element, Of>(); let wired = false;
const show = (el: Element, o: Of): void => { const on = isFavourite(o.shelf, o.groups); if (el.matches('.fav-tag')) el.classList.toggle('on', on); else el.setAttribute('aria-pressed', String(on)); };
function follow(el: Element, shelf: Shelf, groups: readonly string[]): void {
  favStyles(); if (!wired) { wired = true; onFavourites(() => { for (const x of document.querySelectorAll('.fav-star, .fav-tag')) { const o = stars.get(x); if (o) show(x, o); } }); }
  const o = { shelf, groups: [...groups] }; stars.set(el, o); show(el, o);
}
const called = (groups: readonly string[]): string => `\u2068${groups.join(' + ')}\u2069`;
/** A group starred or not, and said. (The way to the list only until he knows it: with a few in it.) */
export function press(shelf: Shelf, groups: readonly string[]): void {
  const on = !isFavourite(shelf, groups); if (!star(shelf, groups, on)) { toast(t('errNoSpaceHint'), 'error', 4000); return; } if (!on) return;
  const said = t('favAdded', { name: called(groups) }); if (favourites().length > 3) toast(said); else toast(said, 'info', 4000, { label: t('favSee'), run: () => void import('../views/favouritesSheet').then((m) => m.openFavourites(shelf)) });
}
/** The group a release's row is of, as its first tag: whose the star beside it is. */
export function favTag(shelf: Shelf, groups: readonly string[]): HTMLElement | null { if (!groups.length) return null; const el = h('span', { class: 'rel-tag fav-tag' }, h('bdi', null, groups.join(' + '))); follow(el, shelf, groups); return el; }
/** The star beside a release row's other button, if it has one. */
export const withStar = (star: HTMLElement | null, other: HTMLElement | null): HTMLElement | null => (star && other ? h('span', { class: 'fav-acts' }, star, other) : star ?? other);
/** Null for a release that names no group: there is nothing to star. */
export function favStar(shelf: Shelf, groups: readonly string[]): HTMLElement | null {
  if (!groups.length) return null; const el = iconButton('star', t('favStar', { name: called(groups) }), (e) => { e.stopPropagation(); press(shelf, groups); }); el.classList.add('fav-star'); follow(el, shelf, groups); return el;
}
