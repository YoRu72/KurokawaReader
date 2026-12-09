// The online font sources, in their default order. Each is one definition (source.ts); its hosts appear here only.
import { fileByPath, licenceFromText, resultByName, type CatalogueSourceDef, type PageSourceDef, type SourceDef } from './source';

const PAGE_1 = /-font-download\.html$/i;
const FILE_1 = /\/wp-content\/fonts\/.+\.(ttf|otf|ttc|zip)$/i;
/** Tier 1, first: search `/search/<name>`, a result's page `/<slug>-font-download.html`, its direct file link under
 *  `/wp-content/fonts/`. (The Arabic placeholder's source, placeholderFont.ts.) */
export const SOURCE_1: PageSourceDef = {
  id: 's1', label: 'arbfonts.com', origin: 'https://arbfonts.com', hosts: ['arbfonts.com', 'www.arbfonts.com'],
  search: (name, page) => `/search/${encodeURIComponent(name)}${page > 1 ? `/page/${page}` : ''}`, pages: 1,
  pickResult: (html, family, base) => resultByName(html, family, base, PAGE_1),
  pickFile: (html, base) => fileByPath(html, base, FILE_1),
  licence: licenceFromText,
};
/** (The placeholder's own shapes, as placeholderFont.ts has always exported them.) */
export const SOURCE_1_SHAPES = { page: PAGE_1, file: /\/wp-content\/fonts\/.+\.(ttf|otf)$/i };

/** Tier 2, an open catalogue (JSON): the list `/v1/fonts?family=<Family>`, one entry `/v1/fonts/<id>` with its files
 *  by weight → style → subset → format; the files on its second host. Its `type` 'google' is an open licence. */
export const CATALOGUE_1: CatalogueSourceDef = {
  kind: 'catalogue', id: 'c1', label: 'fontsource.org', origin: 'https://api.fontsource.org', hosts: ['api.fontsource.org', 'cdn.jsdelivr.net'],
  list: (family) => `/v1/fonts?family=${encodeURIComponent(family)}`,
  one: (id) => `/v1/fonts/${encodeURIComponent(id)}`,
  licenceOf: (type) => (type === 'google' ? 'free' : 'unknown'),
};

/** The page sources first, then the catalogues (the user may reorder them). */
export const SOURCES: SourceDef[] = [SOURCE_1, CATALOGUE_1];
