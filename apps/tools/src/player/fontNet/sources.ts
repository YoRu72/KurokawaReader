// The online font sources, in their default order. Each is one definition (source.ts); its hosts appear here only.
// Sources that state an open licence and hand whole files come first; the page sources after them; the catalogue with
// files split per script last (index.ts asks it after every other whatever the order).
import { fileByPath, licenceFromName, licenceFromText, linkOn, resultByName, resultBySlug, type CatalogueSourceDef, type IndexSourceDef, type Licence, type PageSourceDef, type SourceDef } from './source';
import { normFamily, weightOf } from './normalise';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const json = (body: string): unknown => { try { return JSON.parse(body); } catch { return undefined; } };
const same = (a: unknown, family: string): boolean => typeof a === 'string' && !!normFamily(family) && normFamily(a) === normFamily(family);
/** A page's text around its own words (tags out), for a label's regex. */
const words = (html: string): string => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

const PAGE_1 = /-font-download\.html$/i;
const FILE_1 = /\/wp-content\/fonts\/.+\.(ttf|otf|ttc|zip)$/i;
/** A page source: search `/search/<name>`, a result's page `/<slug>-font-download.html`, its direct file link under
 *  `/wp-content/fonts/`. (The Arabic placeholder's source, placeholderFont.ts.) */
export const SOURCE_1: PageSourceDef = {
  id: 's1', label: 'arbfonts.com', origin: 'https://arbfonts.com', hosts: ['arbfonts.com', 'www.arbfonts.com'], scripts: ['arabic'],
  search: (name, page) => `/search/${encodeURIComponent(name)}${page > 1 ? `/page/${page}` : ''}`, pages: 1,
  pickResult: (html, family, base) => resultByName(html, family, base, PAGE_1),
  pickFile: (html, base) => fileByPath(html, base, FILE_1),
  licence: licenceFromText,
};
/** (The placeholder's own shapes, as placeholderFont.ts has always exported them.) */
export const SOURCE_1_SHAPES = { page: PAGE_1, file: /\/wp-content\/fonts\/.+\.(ttf|otf)$/i };

/** An open catalogue (JSON): the list `/v1/fonts?family=<Family>`, one entry `/v1/fonts/<id>` with its files by weight →
 *  style → subset → format; the files on its second host. Its `type` 'google' is an open licence. Its files are split
 *  per script (an Arabic file and a Latin file under one name): asked last. */
export const CATALOGUE_1: CatalogueSourceDef = {
  kind: 'catalogue', id: 'c1', label: 'fontsource.org', origin: 'https://api.fontsource.org', hosts: ['api.fontsource.org', 'cdn.jsdelivr.net'], scripts: ['arabic', 'latin'], split: true,
  list: (family) => `/v1/fonts?family=${encodeURIComponent(family)}`,
  one: (id) => `/v1/fonts/${encodeURIComponent(id)}`,
  licenceOf: (type) => (type === 'google' ? 'free' : 'unknown'),
};

/* ---------- the Google Fonts repository: whole files of every open family (Arabic ones too) ---------- */
const GF_DIRS = ['ofl', 'apache', 'ufl'];
const gfSlug = (family: string): string => family.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The files of a family's METADATA.pb (protobuf text): 400 and 700 when there (else the weight nearest 400), normal
 *  and italic, each file once (a variable file holds every weight). */
export function gfFiles(body: string, family: string, asked?: string): { files: string[]; licence: Licence } | null {
  const name = /^name:\s*"([^"]*)"/m.exec(body)?.[1]; if (!same(name, family)) return null;
  const lic = /^license:\s*"([^"]*)"/m.exec(body)?.[1] ?? '';
  const faces = [...body.matchAll(/^fonts\s*\{([\s\S]*?)^\}/gm)].map((m) => ({ style: /style:\s*"([^"]*)"/.exec(m[1])?.[1] ?? 'normal', weight: Number(/weight:\s*(\d+)/.exec(m[1])?.[1] ?? 400), file: /filename:\s*"([^"]+)"/.exec(m[1])?.[1] ?? '' })).filter((f) => /\.(ttf|otf)$/i.test(f.file) && !/[\\/]/.test(f.file));
  if (!faces.length) return null;
  const ws = [...new Set(faces.map((f) => f.weight))]; const want = asked ? weightOf(asked) : null;
  let pick = want ? [[...ws].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0]] : [400, 700].filter((w) => ws.includes(w));
  if (!pick.length) pick = [[...ws].sort((a, b) => Math.abs(a - 400) - Math.abs(b - 400) || a - b)[0]];
  const files = [...new Set(faces.filter((f) => pick.includes(f.weight) && (f.style === 'normal' || f.style === 'italic')).map((f) => encodeURIComponent(f.file)))];
  return files.length ? { files, licence: /^(OFL|APACHE2|UFL)$/i.test(lic) ? 'free' : licenceFromName(lic) } : null;
}
/** The Google Fonts repository's raw files: a family's `METADATA.pb` under `ofl/`, else `apache/`, else `ufl/` (its
 *  folder is the family's name in lower case, letters and digits only); the files beside it. Licence from its field. */
export const INDEX_GF: IndexSourceDef = {
  kind: 'index', id: 'g1', label: 'github.com/google/fonts', origin: 'https://raw.githubusercontent.com', hosts: ['raw.githubusercontent.com'], scripts: ['arabic', 'latin'],
  // (The CJK Noto families are one variable file there whose default face is Thin: their static Regular and Bold are
  // taken from the Noto CJK repository on the same host instead, region subsets, OFL.)
  direct: (family) => {
    const m = /^\s*noto\s+(sans|serif)\s+(jp|kr|sc|tc|hk)\s*$/i.exec(family); if (!m) return null;
    const k = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(); const r = m[2].toUpperCase();
    return { files: ['Regular', 'Bold'].map((w) => `/notofonts/noto-cjk/main/${k}/SubsetOTF/${r}/Noto${k}${r}-${w}.otf`), licence: 'free' };
  },
  first: (family) => (gfSlug(family) ? `/google/fonts/main/${GF_DIRS[0]}/${gfSlug(family)}/METADATA.pb` : null),
  step: (a, family, n, _url, asked) => (a.status === 404 ? (n + 1 < GF_DIRS.length ? { next: `/google/fonts/main/${GF_DIRS[n + 1]}/${gfSlug(family)}/METADATA.pb` } : null) : gfFiles(a.body, family, asked)),
};

/* ---------- Font Squirrel: fonts free for commercial use, a JSON index ---------- */
const fqSlug = (family: string): string => family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** `/api/familyinfo/<name>` (the family's own address name: lower case, words joined by «-»): its faces; the family's
 *  whole archive `/fonts/download/<name>`. Everything it lists is free for commercial use. */
export const INDEX_FQ: IndexSourceDef = {
  kind: 'index', id: 'fq', label: 'fontsquirrel.com', origin: 'https://www.fontsquirrel.com', hosts: ['www.fontsquirrel.com', 'fontsquirrel.com'], scripts: ['latin'],
  first: (family) => (fqSlug(family) ? `/api/familyinfo/${fqSlug(family)}` : null), steps: 1,
  step: (a, family) => {
    const j = json(a.body); if (!Array.isArray(j)) return null;
    const hit = j.find((x): x is Obj => isObj(x) && same(x.family_name, family) && typeof x.family_urlname === 'string' && /^[\w-]+$/.test(x.family_urlname));
    return hit ? { files: [`/fonts/download/${hit.family_urlname as string}`], licence: 'free' } : null;
  },
};

/* ---------- Fontshare: a type foundry's free fonts, a JSON index ---------- */
/** `/v2/fonts?q=<name>`: the families matching; the exact one's whole archive `/v2/fonts/download/<slug>`. Its licence
 *  codes: the foundry's free font licence and the SIL OFL, both free for commercial use. */
export const INDEX_FS: IndexSourceDef = {
  kind: 'index', id: 'fs', label: 'fontshare.com', origin: 'https://api.fontshare.com', hosts: ['api.fontshare.com'], scripts: ['latin'],
  first: (family) => `/v2/fonts?q=${encodeURIComponent(family)}`, steps: 1,
  step: (a, family) => {
    const j = json(a.body); const list = isObj(j) && Array.isArray(j.fonts) ? j.fonts : [];
    const hit = list.find((x): x is Obj => isObj(x) && same(x.name, family) && typeof x.slug === 'string' && /^[\w-]+$/.test(x.slug));
    return hit ? { files: [`/v2/fonts/download/${hit.slug as string}`], licence: /^(itf_ffl|sil_ofl)$/.test(String(hit.license_type)) ? 'free' : licenceFromName(hit.license_type) } : null;
  },
};

/* ---------- Open Font Library: open-licence fonts (Arabic ones too), a JSON index ---------- */
/** `/api/catalogue?q=<name>`: the families matching; the exact one's entry `/api/catalogue/<project>`, its licence
 *  and its whole archive (`download_url`). */
export const INDEX_FL: IndexSourceDef = {
  kind: 'index', id: 'fl', label: 'fontlibrary.org', origin: 'https://fontlibrary.org', hosts: ['fontlibrary.org'], scripts: ['arabic', 'latin'],
  first: (family) => `/api/catalogue?q=${encodeURIComponent(family)}`, steps: 2,
  step: (a, family, n) => {
    const j = json(a.body); if (!isObj(j)) return null;
    if (n === 0) {
      const hit = (Array.isArray(j.families) ? j.families : []).find((x): x is Obj => isObj(x) && same(x.family_name, family) && typeof x.project_name === 'string' && /^[\w-]+$/.test(x.project_name));
      return hit ? { next: `/api/catalogue/${hit.project_name as string}` } : null;
    }
    const fam = isObj(j.family) ? j.family : {}; const dl = j.download_url;
    return same(fam.family_name, family) && typeof dl === 'string' && dl.startsWith('/') ? { files: [dl], licence: licenceFromName(fam.license) } : null;
  },
};

/* ---------- King Fahd Glorious Qur'an Printing Complex: its own Arabic fonts ---------- */
/** One page (`/fonts`) lists every font with its family name and its file; asked only for a family of its own (its
 *  names start with «KFGQPC»). The page states no licence. */
export const INDEX_KF: IndexSourceDef = {
  kind: 'index', id: 'kf', label: 'qurancomplex.gov.sa', origin: 'https://qurancomplex.gov.sa', hosts: ['qurancomplex.gov.sa', 'fonts.qurancomplex.gov.sa'], scripts: ['arabic'],
  first: (family) => (/^\s*kfgqpc\b/i.test(family) ? '/fonts' : null), steps: 1,
  step: (a, family) => {
    if (a.status !== 200) return null; const s = a.body.replace(/\\"/g, '"'); const files: string[] = [];
    for (const m of s.matchAll(/"postscript":"([^"]+)"(?:(?!"postscript")[\s\S]){0,20000}?"downloadHref":"(\/files\/fonts\/[\w.-]+\.(?:ttf|otf))"/g)) if (same(m[1], family)) files.push(m[2]);
    return files.length ? { files, licence: 'unknown' } : null;
  },
};

/* ---------- page sources: authors' fonts, each with its licence label ---------- */
/** A label word → licence. */
const byLabel = (label: string | undefined): Licence => {
  const s = (label ?? '').trim(); if (!s) return 'unknown';
  if (/100\s*%\s*free|public\s+domain|\bGPL\b|\bOFL\b/i.test(s)) return 'free';
  if (/donationware|personal/i.test(s)) return 'personal';
  if (/shareware|demo|trial/i.test(s)) return 'trial';
  return licenceFromName(s);
};
/** Search `/search.php?q=<name>`, a result's page `/<slug>.font` (its licence label beside the help link), the archive
 *  on its download host (`/dl/?f=<slug>`). */
export const PAGE_DF: PageSourceDef = {
  id: 'df', label: 'dafont.com', origin: 'https://www.dafont.com', hosts: ['www.dafont.com', 'dafont.com', 'dl.dafont.com'], scripts: ['latin'],
  search: (name) => `/search.php?q=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => resultBySlug(html, family, base, /^\/([\w-]+)\.font$/),
  pickFile: (html, base) => linkOn(html, base, ['dl.dafont.com', new URL(base).host], /^\/dl\/\?f=[\w-]+$/),
  licence: (html) => byLabel(/faq\.php#copyright"[^>]*>([^<]+)</i.exec(html)?.[1]),
};
/** Search `/search.html?search=<name>`, a result's page `/<slug>-font.html` (its licence in its own data), the archive
 *  `/download/<slug>.zip`. */
export const PAGE_OF: PageSourceDef = {
  id: 'of', label: '1001fonts.com', origin: 'https://www.1001fonts.com', hosts: ['www.1001fonts.com', 'st.1001fonts.net'], scripts: ['latin'],
  search: (name) => `/search.html?search=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => resultBySlug(html, family, base, /^\/([\w-]+)-font\.html$/),
  pickFile: (html, base) => linkOn(html, base, [new URL(base).host], /^\/download\/[\w-]+\.zip$/),
  licence: (html) => { const v = /"name":"License","value":"([^"]+)"/.exec(html)?.[1]; return v ? byLabel(v) : licenceFromText(html); },
};
/** Search `/?s=<name>`, a result's page `/<slug>-font/` (its licence tag), the archive `/download/<n>/` named in the
 *  page's download button (read as text, never run). */
export const PAGE_FE: PageSourceDef = {
  id: 'fe', label: 'fontesk.com', origin: 'https://fontesk.com', hosts: ['fontesk.com', 'www.fontesk.com'], scripts: ['latin'],
  search: (name) => `/?s=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => resultBySlug(html, family, base, /^\/([\w-]+)-font\/?$/),
  pickFile: (html, base) => linkOn(html, base, [new URL(base).host], /^\/download\/\d+\/?(\?[\w=&]*)?$/),
  licence: (html) => { const v = /\/license\/[\w-]+\/"[^>]*rel="tag"[^>]*>([^<]+)</i.exec(html)?.[1] ?? /\/license\/[\w-]+\/"[^>]*>([^<]+)</i.exec(html)?.[1]; return v ? byLabel(v) : licenceFromText(words(html)); },
};

/** A web-font catalogue: search `/search?q=<name>`, a result's page `/download/<id>` (the link whose text is the name
 *  asked, as written first, else of the weight asked, else the family), its TrueType file `/t/<id>.ttf` on the file
 *  host. Licence from the page's own «License:» field (empty on most: unknown). */
const OW_PAGE = /^\/download\/[0-9a-f]{32}$/;
export const PAGE_OW: PageSourceDef = {
  id: 'ow', label: 'onlinewebfonts.com', origin: 'https://www.onlinewebfonts.com', hosts: ['www.onlinewebfonts.com', 'onlinewebfonts.com', 'db.onlinewebfonts.com'], scripts: ['arabic', 'latin'],
  search: (name) => `/search?q=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => {
    const hits: { href: string; text: string }[] = [];
    for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([^<]*)<\/a>/gi)) { try { const u = new URL(m[1], base); if (u.origin === new URL(base).origin && OW_PAGE.test(u.pathname)) hits.push({ href: u.href, text: m[2].replace(/&amp;/g, '&').trim() }); } catch { /* not an address */ } }
    const want = family.trim().toLowerCase(); const w = weightOf(family); const fam = hits.filter((x) => same(x.text, family));
    return (hits.find((x) => x.text.toLowerCase() === want) ?? (w ? fam.find((x) => weightOf(x.text) === w) : undefined) ?? fam[0])?.href ?? null;
  },
  pickFile: (html, base) => linkOn(html, base, ['db.onlinewebfonts.com'], /^\/t\/[0-9a-f]{32}\.ttf$/),
  licence: (html) => licenceFromName(/License:([\s\S]{0,400}?)Copyright:/i.exec(words(html))?.[1].trim()),
};

/** The default order (the user may reorder them; a catalogue of split files is still asked last). */
export const SOURCES: SourceDef[] = [INDEX_GF, INDEX_FQ, INDEX_FS, INDEX_KF, INDEX_FL, SOURCE_1, PAGE_DF, PAGE_OF, PAGE_FE, PAGE_OW, CATALOGUE_1];
