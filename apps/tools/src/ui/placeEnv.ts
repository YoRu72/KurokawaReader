// What ui/placeTabs.ts needs to know of this device, read when it is asked: the add-ons, the accounts, the storages of
// Files (asked of the phone once, then kept), the searches made before.
import { getSettings } from '../settings';
import { nativePlatform, ktPlugin } from '../native';
import { t } from '../i18n';
import { historyOf } from './searchHistory';
import { innerPlaces, type InnerPlace, type PlaceEnv } from './placeTabs';

const got = (k: string): boolean => { try { return !!localStorage.getItem(k); } catch { return false; } };
type Root = { kind: string; path: string; name: string; readable: boolean };
let volumes: PlaceEnv['volumes']; let asked: Promise<void> | null = null;
/** The storages of Files, for its part of the table; at once when known. */
export function loadVolumes(): Promise<void> {
  const p = ktPlugin() as unknown as { filesRoots?(): Promise<{ roots?: Root[] }> } | null;
  if (!p?.filesRoots) return Promise.resolve();
  // (Asked again each time: a card put in or taken out shows the next time.)
  asked ??= p.filesRoots().then((r) => {
    volumes = (Array.isArray(r?.roots) ? r.roots : []).filter((x) => x && typeof x.path === 'string' && x.readable && !/^(remote|saf|root)$/.test(x.kind)).map((x) => ({ name: x.kind === 'phone' ? t('filesInternalStorage') : x.name, path: x.path, removable: x.kind !== 'phone' }));
  }).catch(() => undefined).then(() => { asked = null; });
  return volumes ? Promise.resolve() : asked;
}
export const placeEnv = (): PlaceEnv => ({ addons: getSettings().addons, platform: nativePlatform(), anilist: got('kt.anilist.user') && got('kt.anilist.token'), mal: got('kt.mal.token'), volumes, recent: { torrents: historyOf('torrents'), subs: historyOf('subs') } });
export const placesIn = (id: string): InnerPlace[] => innerPlaces(id, placeEnv());
export const placeLabel = (x: InnerPlace): string => x.text ?? t(x.name as 'navDownloads');
