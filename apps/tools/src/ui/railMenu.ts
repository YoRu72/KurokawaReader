// A right-click on a place of the computer's sidebar (as a phone's press and hold on its menu): straight to one of its
// pages, moved up or down, taken off — with Undo —, or the whole menu edited. The app's menu of cards, at the pointer.
import { openSheet } from './dom';
import { t } from '../i18n';
import { navigate } from '../router';
import { getSettings, updateSettings } from '../settings';
import { offerUndo } from './undo';
import { menuCards } from '../views/menuCards';
import { navPlacesAll, hiddenPlaces } from './navPlaces';

/** The pages inside a place, as its own tabs name them. */
export function pagesOf(id: string): [icon: string, label: string, path: string][] {
  if (id === 'anime') return [['star', t('tvDiscover'), '/anime?tab=discover'], ['calendar', t('animeSeason'), '/anime?tab=season'], ['clock', t('animeSchedule'), '/anime?tab=schedule'], ['bookmark', t('animeMyList'), '/anime?tab=list']];
  if (id === 'tv') return [['star', t('tvDiscover'), '/tv?tab=discover'], ['grid', t('tvBrowse'), '/tv?tab=browse'], ['clock', t('animeSchedule'), '/tv?tab=schedule'], ['bookmark', t('tvWatchlist'), '/tv?tab=watchlist']];
  if (id === 'settings') return [['puzzle', t('addons'), '/addons'], ['moon', t('setBandAppearance'), '/settings/appearance'], ['keyboard', t('akShowKeys'), '/settings/shortcuts']];
  return [];
}
/** `ids`: the places as the sidebar shows them, in order (Settings last). */
export function railMenu(id: string, ids: string[], e: Event): void {
  const place = navPlacesAll(getSettings()).find((p) => p[0] === id); if (!place) return; const name = t(place[2] as 'navDownloads');
  const sh = openSheet(name, t('close'), { at: e }); const m = menuCards(sh);
  const go = m.card(undefined, 'go'); for (const [ic, label, path] of pagesOf(id)) go.row(ic, label, () => navigate(path));
  const edit = m.card(undefined, 'edit');
  if (id !== 'settings') {
    const own = ids.filter((x) => x !== 'settings'); const i = own.indexOf(id); const was = { navOrder: getSettings().navOrder, navHidden: getSettings().navHidden };
    const move = (d: number): void => { const next = [...own]; [next[i], next[i + d]] = [next[i + d], next[i]]; updateSettings({ navOrder: next }); };
    if (i > 0) edit.row('arrowUp', t('moveUp'), () => move(-1)); if (i >= 0 && i < own.length - 1) edit.row('arrowDown', t('moveDown'), () => move(1));
    if (own.length > 1) edit.row('eyeOff', t('railHide'), () => { const next = { navHidden: [...new Set([...hiddenPlaces(getSettings()), id])] }; updateSettings(next); offerUndo(t('railHidden', { name }), () => updateSettings(was), () => updateSettings(next)); });
  }
  edit.row('pen', t('railEdit'), () => void import('../views/navCustomize').then((x) => x.navCustomizeSheet()));
}
