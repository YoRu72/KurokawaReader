// A right-click on a place of the computer's sidebar (as a phone's press and hold on its menu): straight to one of its
// pages, moved up or down, taken off — with Undo —, or the whole menu edited. The app's menu of cards, at the pointer.
import { openSheet } from './dom';
import { t } from '../i18n';
import { navigate } from '../router';
import { getSettings, updateSettings } from '../settings';
import { offerUndo } from './undo';
import { menuCards } from '../views/menuCards';
import { navPlacesAll, hiddenPlaces } from './navPlaces';
import { placesIn, placeLabel } from './placeEnv';

/** The pages inside a place: the table every menu of them reads (ui/placeTabs.ts); Settings' own few. */
export function pagesOf(id: string): [icon: string, label: string, path: string][] {
  if (id === 'settings') return [['puzzle', t('addons'), '/addons'], ['moon', t('setBandAppearance'), '/settings/appearance'], ['keyboard', t('akShowKeys'), '/settings/shortcuts']];
  return placesIn(id).map((x) => [x.icon, placeLabel(x), x.path]);
}
/** `id` a step up or down among the places shown (`own`), those not shown (hidden, locked) kept where they are in `order`. */
export function railOrder(order: string[], own: string[], id: string, d: number): string[] {
  const other = own[own.indexOf(id) + d]; if (!other) return order;
  return order.map((x) => (x === id ? other : x === other ? id : x));
}
/** `ids`: the places as the sidebar shows them, in order (Settings last). */
export function railMenu(id: string, ids: string[], e: Event): void {
  const place = navPlacesAll(getSettings()).find((p) => p[0] === id); if (!place) return; const name = t(place[2] as 'navDownloads');
  const sh = openSheet(name, t('close'), { at: e }); const m = menuCards(sh);
  const go = m.card(undefined, 'go'); for (const [ic, label, path] of pagesOf(id)) go.row(ic, label, () => navigate(path));
  const edit = m.card(undefined, 'edit');
  if (id !== 'settings') {
    const own = ids.filter((x) => x !== 'settings'); const i = own.indexOf(id); const was = { navOrder: getSettings().navOrder, navHidden: getSettings().navHidden };
    const all = navPlacesAll(getSettings()).map((x) => x[0]).filter((x) => x !== 'settings'); const kept = getSettings().navOrder ?? [];
    const rank = (x: string): number => { const n = kept.indexOf(x); return n < 0 ? 100 + all.indexOf(x) : n; };
    const move = (d: number): void => { updateSettings({ navOrder: railOrder([...all].sort((a, b) => rank(a) - rank(b)), own, id, d) }); };
    if (i > 0) edit.row('arrowUp', t('moveUp'), () => move(-1)); if (i >= 0 && i < own.length - 1) edit.row('arrowDown', t('moveDown'), () => move(1));
    if (own.length > 1) edit.row('eyeOff', t('railHide'), () => { const next = { navHidden: [...new Set([...hiddenPlaces(getSettings()), id])] }; updateSettings(next); offerUndo(t('railHidden', { name }), () => updateSettings(was), () => updateSettings(next)); });
  }
  edit.row('pen', t('railEdit'), () => void import('../views/navCustomize').then((x) => x.navCustomizeSheet()));
}
