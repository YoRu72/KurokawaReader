// Film lists shipped with the app (each a JSON file of its own, fetched only when opened): the Criterion Collection, the
// AFI's hundred, the Sight and Sound poll, the National Film Registry, a hundred great series, black-and-white classics,
// the National Board of Review's top tens and festival winners. Each title by its IMDb id, so its picture and page come
// from the catalogue like any other; nothing is asked of any other server.
import type { Strings } from '../i18n/en';

/** A list's entry: IMDb id, title, year (0: unknown), the award's year (0: none), «s» a series / «m» a film. */
export type ListItem = [id: string, title: string, year: number, awardYear: number, kind: 's' | 'm'];
export interface FilmList { id: string; name: keyof Strings; count: number; series?: boolean; award?: boolean }
export const LISTS: FilmList[] = [
  { id: 'criterion-collection', name: 'flCriterionCollection', count: 1518 },
  { id: 'afi-100-1998', name: 'flAfi100', count: 100 },
  { id: 'sight-and-sound-2022', name: 'flSightAndSound', count: 100 },
  { id: 'national-film-registry', name: 'flNationalFilmRegistry', count: 903 },
  { id: 'national-film-registry-latest', name: 'flNationalFilmRegistryLatest', count: 22 },
  { id: 'nyt-tv-100', name: 'flNytTv100', count: 100, series: true },
  { id: 'black-and-white', name: 'flBlackAndWhite', count: 1516 },
  { id: 'nbr-top-ten', name: 'flNbrTopTen', count: 894, award: true },
  { id: 'locarno-golden-leopard', name: 'flLocarnoGoldenLeopard', count: 82, award: true },
  { id: 'golden-horse-best-feature', name: 'flGoldenHorseBestFeature', count: 52, award: true },
  { id: 'annecy-cristal-feature', name: 'flAnnecyCristalFeature', count: 36, award: true },
  { id: 'sundance-documentary-jury', name: 'flSundanceDocumentaryJury', count: 41, award: true },
  { id: 'karlovy-vary-crystal-globe', name: 'flKarlovyVaryCrystalGlobe', count: 32, award: true },
  { id: 'san-sebastian-golden-shell', name: 'flSanSebastianGoldenShell', count: 21, award: true },
  { id: 'cannes-camera-dor', name: 'flCannesCameraDor', count: 11, award: true },
  { id: 'tiff-peoples-choice', name: 'flTiffPeoplesChoice', count: 7, award: true },
];
const LOAD: Record<string, () => Promise<{ default: unknown }>> = {
  'criterion-collection': () => import('./lists/criterion-collection.json'),
  'afi-100-1998': () => import('./lists/afi-100-1998.json'),
  'sight-and-sound-2022': () => import('./lists/sight-and-sound-2022.json'),
  'national-film-registry': () => import('./lists/national-film-registry.json'),
  'national-film-registry-latest': () => import('./lists/national-film-registry-latest.json'),
  'nyt-tv-100': () => import('./lists/nyt-tv-100.json'),
  'black-and-white': () => import('./lists/black-and-white.json'),
  'nbr-top-ten': () => import('./lists/nbr-top-ten.json'),
  'locarno-golden-leopard': () => import('./lists/locarno-golden-leopard.json'),
  'golden-horse-best-feature': () => import('./lists/golden-horse-best-feature.json'),
  'annecy-cristal-feature': () => import('./lists/annecy-cristal-feature.json'),
  'sundance-documentary-jury': () => import('./lists/sundance-documentary-jury.json'),
  'karlovy-vary-crystal-globe': () => import('./lists/karlovy-vary-crystal-globe.json'),
  'san-sebastian-golden-shell': () => import('./lists/san-sebastian-golden-shell.json'),
  'cannes-camera-dor': () => import('./lists/cannes-camera-dor.json'),
  'tiff-peoples-choice': () => import('./lists/tiff-peoples-choice.json'),
};
/** A list's titles in its own order (its rank, or its award years). */
export async function listItems(id: string): Promise<ListItem[]> {
  const f = LOAD[id]; if (!f) return [];
  const d = (await f()).default; return Array.isArray(d) ? (d as ListItem[]).filter((x) => Array.isArray(x) && /^tt\d+$/.test(x[0])) : [];
}
/** The catalogue's poster of a title (by its IMDb id). */
export const posterOf = (id: string): string => `https://images.metahub.space/poster/small/${id}/img`;
