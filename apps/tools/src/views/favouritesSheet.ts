// «Favourite releases»: the starred groups in their order, the first taken first (releases/favourites.ts). A row is dragged by
// its handle or moved with its arrows (ui/reorder.ts), taken out, and says where it counts — in Manga, in Anime and series,
// or in all —, which a tap on its name changes. One is added by its name.
import { t } from '../i18n';
import { addFavourite, favourites, MOST, onFavourites, setFavourites, type Favourite, type Shelf } from '../releases/favourites';
import { sameGroup } from '../releases/groups';
import { h, icon, iconButton, openSheet, pickSheet, toast } from '../ui/dom';
import { favStyles } from '../ui/favStar';
import { reorderList } from '../ui/reorder';
import { offerUndo } from '../ui/undo';

const iso = (s: string): string => `\u2068${s}\u2069`;
const where = (o: Shelf | undefined): string => t(o === 'manga' ? 'favManga' : o === 'anime' ? 'favAnime' : 'favBoth');
/** The first of those that count in a section, for a line in Settings; with none, what the list is for. */
export const favouritesLine = (shelf: Shelf): string => favourites().filter((f) => !f.only || f.only === shelf).slice(0, 4).map((f) => iso(f.name)).join(' · ') || t('favRow');
/** The row of Settings that leads to the list, for Anime, series and streaming: Manga's own looks the same (views/manga/settings.ts). */
export function favouritesRow(): HTMLElement {
  favStyles(); const names = h('small', { class: 'src' }), say = (): void => { names.textContent = favouritesLine('anime'); }; say();
  return h('button', { type: 'button', class: 'row fav-set', onclick: () => openFavourites('anime', say) }, icon('star'), h('span', { class: 'grow' }, h('span', null, t('favTitle')), names), icon('chevronRight'));
}
/** `from`: the section it is opened from; one added here counts there. `changed`: after every change in it. */
export function openFavourites(from: Shelf, changed: () => void = () => undefined): void {
  favStyles(); let off = (): void => undefined; const sh = openSheet(t('favTitle'), t('close'), { stack: true, onClose: () => off() }); sh.el.classList.add('fav-sheet');
  const full = (): void => toast(t('errNoSpaceHint'), 'error', 4000), put = (next: Favourite[]): void => { if (!setFavourites(next)) full(); }, none = h('div', { class: 'fav-none' }, icon('star'), h('h4', null, t('favNoneTitle')), h('p', null, t('favNone'))), hint = h('p', { class: 'fav-hint' }, t('favHint'));
  const ro = reorderList({ listClass: 'fav-list', rowClass: 'fav-row', moveLabel: (n) => t('homeRowMove', { name: iso(n) }), move: (key, to) => { const list = [...favourites()], [x] = list.splice(list.findIndex((f) => f.name === key), 1); if (x) { list.splice(to, 0, x); put(list); } } });
  const scope = (f: Favourite): void => pickSheet<Shelf | 'both'>(t('favIn'), [['both', where(undefined)], ['manga', where('manga')], ['anime', where('anime')]], f.only ?? 'both', (v) => put(favourites().map((x) => (x.name === f.name ? { name: x.name, ...(v === 'both' ? {} : { only: v }) } : x))), t('close'));
  const draw = (): void => {
    const list = favourites(); hint.hidden = !list.length; none.hidden = list.length > 0; ro.el.hidden = !list.length;
    ro.set(list.map((f) => ({ key: f.name, label: f.name,
      body: [h('button', { type: 'button', class: 'fav-name', 'aria-haspopup': 'dialog', onclick: () => scope(f) }, h('b', { dir: 'auto' }, f.name), h('small', null, where(f.only), icon('chevronDown')))],
      tail: [iconButton('close', `${t('remove')}: ${iso(f.name)}`, () => { const was = [...favourites()]; put(was.filter((x) => x.name !== f.name)); offerUndo(t('plItemRemoved', { name: iso(f.name) }), () => put(back(was, f))); })] })));
  };
  // (Only the one comes back, to its place among those still there: what was changed since stays.)
  const back = (was: readonly Favourite[], f: Favourite): Favourite[] => { const now = [...favourites()]; if (now.some((x) => sameGroup(x.name, f.name))) return now; const before = was.slice(0, was.findIndex((x) => x.name === f.name)).reverse().find((x) => now.some((y) => y.name === x.name)); now.splice(before ? now.findIndex((x) => x.name === before.name) + 1 : 0, 0, f); return now; };
  const input = h('input', { type: 'text', class: 'input', dir: 'auto', autocomplete: 'off', maxlength: 80, enterkeyhint: 'done', 'aria-label': t('favName'), placeholder: t('favName') }) as HTMLInputElement;
  const add = (e: Event): void => {
    e.preventDefault(); const name = input.value.trim(); if (!/[\p{L}\p{N}]/u.test(name)) { input.focus(); return; }
    if (addFavourite(name, from)) { input.value = ''; ro.el.lastElementChild?.scrollIntoView({ block: 'nearest' }); return; }
    const had = favourites().find((f) => sameGroup(f.name, name)); if (had) toast(t('favHas', { name: iso(had.name) }), 'info', 3000); else if (favourites().length < MOST) full(); else toast(t('favFull'), 'info', 3000); input.select();
  };
  draw(); off = onFavourites(() => { draw(); changed(); }); sh.body.append(hint, none, ro.el, h('form', { class: 'fav-add', onsubmit: add }, input, h('button', { type: 'submit', class: 'btn tonal' }, icon('plus'), t('favAdd'))));
}
