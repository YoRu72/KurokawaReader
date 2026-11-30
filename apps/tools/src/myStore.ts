// «My themes» in this app: their values in localStorage (kt.myThemes — so the settings backup carries them; read
// back through the same strict check as a file), their pictures in IndexedDB beside the theme packs' (not in the
// backup: a restored theme whose picture is not here shows its colour mesh until a picture is chosen again).
import type { MyStore, MyTheme } from './theme/custom';
import type { PackIO } from './theme/packs';
import { addonUrl } from './repo';

// (The packs' reader — themeIo.ts — loads on first use: at the start only the list of «My themes» is read.)
const io = () => import('./themeIo').then((m) => m.themeIo);
const lazyIo: PackIO = {
  indexUrl: addonUrl('themes/themes.json'), fetchBytes: (url, progress) => io().then((x) => x.fetchBytes(url, progress)),
  getFile: (k) => io().then((x) => x.getFile(k)), putFile: (k, b) => io().then((x) => x.putFile(k, b)), deleteFile: (k) => io().then((x) => x.deleteFile(k)),
  getMeta: <T>(k: string) => io().then((x) => x.getMeta<T>(k)), setMeta: <T>(k: string, v: T) => io().then((x) => x.setMeta(k, v)),
};

const KEY = 'kt.myThemes';
export const myStore: MyStore = {
  load: () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown; } catch { return []; } },
  save: (list: MyTheme[]) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* full */ } },
  io: lazyIo,
};
