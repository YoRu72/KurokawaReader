// The online font sources, in their default order. Each is one definition (source.ts); its hosts appear here only.
// Sources that hand whole files from an index come first; the page sources after them; the catalogue with files split
// per script last (index.ts asks it after every other whatever the order).
import { chainSource, fileByPath, linkOn, linksOn, listSource, namedAs, pageSite, resultByName, resultBySlug, stemOf, wpJson, type Base, type CatalogueSourceDef, type Group, type IndexSourceDef, type PageSourceDef, type Script, type SourceDef } from './source';
import { normFamily, weightOf } from './normalise';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const json = (body: string): unknown => { try { return JSON.parse(body); } catch { return undefined; } };
const same = (a: unknown, family: string): boolean => typeof a === 'string' && !!normFamily(family) && normFamily(a) === normFamily(family);

const PAGE_1 = /-font-download\.html$/i;
const FILE_1 = /\/wp-content\/fonts\/.+\.(ttf|otf|ttc|zip)$/i;
/** A page source: search `/search/<name>`, a result's page `/<slug>-font-download.html`, its direct file link under
 *  `/wp-content/fonts/`. (The Arabic placeholder's source, placeholderFont.ts.) */
export const SOURCE_1: PageSourceDef = {
  id: 's1', label: 'arbfonts.com', origin: 'https://arbfonts.com', hosts: ['arbfonts.com', 'www.arbfonts.com'], scripts: ['arabic'], sample: 'Cairo',
  search: (name, page) => `/search/${encodeURIComponent(name)}${page > 1 ? `/page/${page}` : ''}`, pages: 1,
  pickResult: (html, family, base) => resultByName(html, family, base, PAGE_1),
  pickFile: (html, base) => fileByPath(html, base, FILE_1),
};
/** (The placeholder's own shapes, as placeholderFont.ts has always exported them.) */
export const SOURCE_1_SHAPES = { page: PAGE_1, file: /\/wp-content\/fonts\/.+\.(ttf|otf)$/i };

/** An open catalogue (JSON): the list `/v1/fonts?family=<Family>`, one entry `/v1/fonts/<id>` with its files by weight →
 *  style → subset → format; the files on its second host. Its files are split per script (an Arabic file and a Latin file under one name): asked last. */
export const CATALOGUE_1: CatalogueSourceDef = {
  kind: 'catalogue', id: 'c1', label: 'fontsource.org', origin: 'https://api.fontsource.org', hosts: ['api.fontsource.org', 'cdn.jsdelivr.net'], scripts: ['all'], group: 'open', sample: 'Cairo', split: true,
  list: (family) => `/v1/fonts?family=${encodeURIComponent(family)}`,
  one: (id) => `/v1/fonts/${encodeURIComponent(id)}`,
};

/* ---------- the Google Fonts repository: whole files of every open family (Arabic ones too) ---------- */
const GF_DIRS = ['ofl', 'apache', 'ufl'];
const gfSlug = (family: string): string => family.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The files of a family's METADATA.pb (protobuf text): 400 and 700 when there (else the weight nearest 400), normal
 *  and italic, each file once (a variable file holds every weight). */
export function gfFiles(body: string, family: string, asked?: string): { files: string[] } | null {
  const name = /^name:\s*"([^"]*)"/m.exec(body)?.[1]; if (!same(name, family)) return null;
  const faces = [...body.matchAll(/^fonts\s*\{([\s\S]*?)^\}/gm)].map((m) => ({ style: /style:\s*"([^"]*)"/.exec(m[1])?.[1] ?? 'normal', weight: Number(/weight:\s*(\d+)/.exec(m[1])?.[1] ?? 400), file: /filename:\s*"([^"]+)"/.exec(m[1])?.[1] ?? '' })).filter((f) => /\.(ttf|otf)$/i.test(f.file) && !/[\\/]/.test(f.file));
  if (!faces.length) return null;
  const ws = [...new Set(faces.map((f) => f.weight))]; const want = asked ? weightOf(asked) : null;
  let pick = want ? [[...ws].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0]] : [400, 700].filter((w) => ws.includes(w));
  if (!pick.length) pick = [[...ws].sort((a, b) => Math.abs(a - 400) - Math.abs(b - 400) || a - b)[0]];
  const files = [...new Set(faces.filter((f) => pick.includes(f.weight) && (f.style === 'normal' || f.style === 'italic')).map((f) => encodeURIComponent(f.file)))];
  return files.length ? { files } : null;
}
/** The Google Fonts repository's raw files: a family's `METADATA.pb` under `ofl/`, else `apache/`, else `ufl/` (its
 *  folder is the family's name in lower case, letters and digits only); the files beside it. */
export const INDEX_GF: IndexSourceDef = {
  kind: 'index', id: 'g1', label: 'github.com/google/fonts', origin: 'https://raw.githubusercontent.com', hosts: ['raw.githubusercontent.com'], scripts: ['all'], group: 'open', sample: 'Cairo',
  // (The CJK Noto families are one variable file there whose default face is Thin: their static Regular and Bold are
  // taken from the Noto CJK repository on the same host instead, region subsets.)
  direct: (family) => {
    const m = /^\s*noto\s+(sans|serif)\s+(jp|kr|sc|tc|hk)\s*$/i.exec(family); if (!m) return null;
    const k = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(); const r = m[2].toUpperCase();
    return { files: ['Regular', 'Bold'].map((w) => `/notofonts/noto-cjk/main/${k}/SubsetOTF/${r}/Noto${k}${r}-${w}.otf`) };
  },
  first: (family) => (gfSlug(family) ? `/google/fonts/main/${GF_DIRS[0]}/${gfSlug(family)}/METADATA.pb` : null),
  step: (a, family, n, _url, asked) => (a.status === 404 ? (n + 1 < GF_DIRS.length ? { next: `/google/fonts/main/${GF_DIRS[n + 1]}/${gfSlug(family)}/METADATA.pb` } : null) : gfFiles(a.body, family, asked)),
};

/* ---------- Font Squirrel: a JSON index ---------- */
const fqSlug = (family: string): string => family.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** `/api/familyinfo/<name>` (the family's own address name: lower case, words joined by «-»): its faces; the family's
 *  whole archive `/fonts/download/<name>`. */
export const INDEX_FQ: IndexSourceDef = {
  kind: 'index', id: 'fq', label: 'fontsquirrel.com', origin: 'https://www.fontsquirrel.com', hosts: ['www.fontsquirrel.com', 'fontsquirrel.com'], scripts: ['latin'], sample: 'Lato',
  first: (family) => (fqSlug(family) ? `/api/familyinfo/${fqSlug(family)}` : null), steps: 1,
  step: (a, family) => {
    const j = json(a.body); if (!Array.isArray(j)) return null;
    const hit = j.find((x): x is Obj => isObj(x) && same(x.family_name, family) && typeof x.family_urlname === 'string' && /^[\w-]+$/.test(x.family_urlname));
    return hit ? { files: [`/fonts/download/${hit.family_urlname as string}`] } : null;
  },
};

/* ---------- Fontshare: a type foundry's free fonts, a JSON index ---------- */
/** `/v2/fonts?q=<name>`: the families matching; the exact one's whole archive `/v2/fonts/download/<slug>`. */
export const INDEX_FS: IndexSourceDef = {
  kind: 'index', id: 'fs', label: 'fontshare.com', origin: 'https://api.fontshare.com', hosts: ['api.fontshare.com'], scripts: ['latin'], sample: 'Satoshi',
  first: (family) => `/v2/fonts?q=${encodeURIComponent(family)}`, steps: 1,
  step: (a, family) => {
    const j = json(a.body); const list = isObj(j) && Array.isArray(j.fonts) ? j.fonts : [];
    const hit = list.find((x): x is Obj => isObj(x) && same(x.name, family) && typeof x.slug === 'string' && /^[\w-]+$/.test(x.slug));
    return hit ? { files: [`/v2/fonts/download/${hit.slug as string}`] } : null;
  },
};

/* ---------- Open Font Library: Arabic and Latin fonts, a JSON index ---------- */
/** `/api/catalogue?q=<name>`: the families matching; the exact one's entry `/api/catalogue/<project>` and its
 *  whole archive (`download_url`). */
export const INDEX_FL: IndexSourceDef = {
  kind: 'index', id: 'fl', label: 'fontlibrary.org', origin: 'https://fontlibrary.org', hosts: ['fontlibrary.org'], scripts: ['arabic', 'latin'], group: 'latin', sample: 'Open Baskerville',
  first: (family) => `/api/catalogue?q=${encodeURIComponent(family)}`, steps: 2,
  step: (a, family, n) => {
    const j = json(a.body); if (!isObj(j)) return null;
    if (n === 0) {
      const hit = (Array.isArray(j.families) ? j.families : []).find((x): x is Obj => isObj(x) && same(x.family_name, family) && typeof x.project_name === 'string' && /^[\w-]+$/.test(x.project_name));
      return hit ? { next: `/api/catalogue/${hit.project_name as string}` } : null;
    }
    const fam = isObj(j.family) ? j.family : {}; const dl = j.download_url;
    return same(fam.family_name, family) && typeof dl === 'string' && dl.startsWith('/') ? { files: [dl] } : null;
  },
};

/* ---------- King Fahd Glorious Qur'an Printing Complex: its own Arabic fonts ---------- */
/** One page (`/fonts`) lists every font with its family name and its file; asked only for a family of its own (its
 *  names start with «KFGQPC»). */
export const INDEX_KF: IndexSourceDef = {
  kind: 'index', id: 'kf', label: 'qurancomplex.gov.sa', origin: 'https://qurancomplex.gov.sa', hosts: ['qurancomplex.gov.sa', 'fonts.qurancomplex.gov.sa'], scripts: ['arabic'], sample: 'KFGQPC KSA Regular',
  first: (family) => (/^\s*kfgqpc\b/i.test(family) ? '/fonts' : null), steps: 1,
  step: (a, family) => {
    if (a.status !== 200) return null; const s = a.body.replace(/\\"/g, '"'); const files: string[] = [];
    for (const m of s.matchAll(/"postscript":"([^"]+)"(?:(?!"postscript")[\s\S]){0,20000}?"downloadHref":"(\/files\/fonts\/[\w.-]+\.(?:ttf|otf))"/g)) if (same(m[1], family)) files.push(m[2]);
    return files.length ? { files } : null;
  },
};

/* ---------- page sources: authors' fonts ---------- */
/** Search `/search.php?q=<name>`, a result's page `/<slug>.font`, the archive
 *  on its download host (`/dl/?f=<slug>`). */
export const PAGE_DF: PageSourceDef = {
  id: 'df', label: 'dafont.com', origin: 'https://www.dafont.com', hosts: ['www.dafont.com', 'dafont.com', 'dl.dafont.com'], scripts: ['latin'], sample: 'Lobster',
  search: (name) => `/search.php?q=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => resultBySlug(html, family, base, /^\/([\w-]+)\.font$/),
  pickFile: (html, base) => linkOn(html, base, ['dl.dafont.com', new URL(base).host], /^\/dl\/\?f=[\w-]+$/),
};
/** Search `/search.html?search=<name>`, a result's page `/<slug>-font.html`, the archive
 *  `/download/<slug>.zip`. */
export const PAGE_OF: PageSourceDef = {
  id: 'of', label: '1001fonts.com', origin: 'https://www.1001fonts.com', hosts: ['www.1001fonts.com', 'st.1001fonts.net'], scripts: ['latin'], sample: 'Lobster',
  search: (name) => `/search.html?search=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => resultBySlug(html, family, base, /^\/([\w-]+)-font\.html$/),
  pickFile: (html, base) => linkOn(html, base, [new URL(base).host], /^\/download\/[\w-]+\.zip$/),
};
/** Search `/?s=<name>`, a result's page `/<slug>-font/`, the archive `/download/<n>/` named in the
 *  page's download button (read as text, never run). */
export const PAGE_FE: PageSourceDef = {
  id: 'fe', label: 'fontesk.com', origin: 'https://fontesk.com', hosts: ['fontesk.com', 'www.fontesk.com'], scripts: ['latin'], sample: 'Bebas Note',
  search: (name) => `/?s=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => resultBySlug(html, family, base, /^\/([\w-]+)-font\/?$/),
  pickFile: (html, base) => linkOn(html, base, [new URL(base).host], /^\/download\/\d+\/?(\?[\w=&]*)?$/),
};

/** A web-font catalogue: search `/search?q=<name>`, a result's page `/download/<id>` (the link whose text is the name
 *  asked, as written first, else of the weight asked, else the family), its TrueType file `/t/<id>.ttf` on the file
 *  host. */
const OW_PAGE = /^\/download\/[0-9a-f]{32}$/;
export const PAGE_OW: PageSourceDef = {
  id: 'ow', label: 'onlinewebfonts.com', origin: 'https://www.onlinewebfonts.com', hosts: ['www.onlinewebfonts.com', 'onlinewebfonts.com', 'db.onlinewebfonts.com'], scripts: ['arabic', 'latin'], group: 'latin', sample: 'Lobster',
  search: (name) => `/search?q=${encodeURIComponent(name)}`,
  pickResult: (html, family, base) => {
    const hits: { href: string; text: string }[] = [];
    for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([^<]*)<\/a>/gi)) { try { const u = new URL(m[1], base); if (u.origin === new URL(base).origin && OW_PAGE.test(u.pathname)) hits.push({ href: u.href, text: m[2].replace(/&amp;/g, '&').trim() }); } catch { /* not an address */ } }
    const want = family.trim().toLowerCase(); const w = weightOf(family); const fam = hits.filter((x) => same(x.text, family));
    return (hits.find((x) => x.text.toLowerCase() === want) ?? (w ? fam.find((x) => weightOf(x.text) === w) : undefined) ?? fam[0])?.href ?? null;
  },
  pickFile: (html, base) => linkOn(html, base, ['db.onlinewebfonts.com'], /^\/t\/[0-9a-f]{32}\.ttf$/),
};

/* ======================================================================================================================
 * More sources (FONTNET-100). Each was asked once by hand (plain curl, no check page) before it was added. Ids are
 * opaque (m…): the settings keep the order and the on/off by them.
 * ==================================================================================================================== */
const enc = encodeURIComponent;
const kebab = (f: string): string => f.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const alnum = (f: string): string => f.toLowerCase().replace(/[^a-z0-9]/g, '');
const glued = (f: string): string => f.replace(/[^A-Za-z0-9]/g, '');
const plus = (f: string): string => enc(f.trim()).replace(/%20/g, '+');
const latinName = (f: string): boolean => /^[\x20-\x7e]+$/.test(f.trim()) && /[a-z]/i.test(f);
const strsOf = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : typeof x === 'string' ? [x] : []);
const objs = (x: unknown): Obj[] => (Array.isArray(x) ? x.filter(isObj) : []);
const hostIn = (u: string, hosts: string[]): boolean => { try { return hosts.includes(new URL(u).host.toLowerCase()); } catch { return false; } };
const OTHER_WEIGHT = /(thin|hairline|light|medium|semi|demi|extra|ultra|black|heavy|condensed|expanded|narrow|wide|retina|mono|display|text)/i;
/** A file name as a family: a variable file's axes, a «VF», an «_400Regular» mark taken off. */
const cleanStem = (s: string): string => s.replace(/\[[^\]]*\]/g, '').replace(/[-_ ]?(VF|Variable)$/i, '').replace(/_\d00[A-Za-z]+(_Italic)?$/, '');
/** Of a list of font addresses, the family's faces: those whose file name (cleaned) is the family; the plain ones
 *  (Regular, Bold, Italic, Bold Italic) when there, else the first two; at most six. Web-only and digit variants left out. */
export function facesOf(paths: string[], family: string, clean: (s: string) => string = cleanStem): string[] {
  const mine = [...new Set(paths)].filter((p) => /\.(ttf|otf|ttc)$/i.test(p.split(/[?#]/)[0]) && !/(^|\/)(farsi-digits|without-latin|non-latin|webfonts?|woff2?|eot|svg|sources?)(\/)|[-_](FD|WOL)(\.|[-_])/i.test(p) && same(clean(stemOf(p)), family));
  const rest = (p: string): string => cleanStem(stemOf(p)).replace(new RegExp(`^${glued(family).split('').join('[-_ ]?')}`, 'i'), '');
  const plain = mine.filter((p) => !OTHER_WEIGHT.test(rest(p)));
  return (plain.length ? plain : mine.slice(0, 2)).slice(0, 6);
}

/* ---------- the CSS web-font API and its mirrors: the stylesheet's TrueType addresses ---------- */
/** `/css2?family=<Name>:ital,wght@…` (a family without italics: asked again by its name alone); the stylesheet names
 *  the family, then its TrueType files on `fileHost` (this API sends TrueType to an app's own client). */
function cssApi(o: { id: string; label: string; origin: string; fileHost: string; sample?: string }): IndexSourceDef {
  const host = new URL(o.origin).host; const file = new RegExp(`url\\((https://${o.fileHost.replace(/\./g, '\\.')}/s/[a-z0-9]+/v\\d+/[\\w-]+\\.ttf)\\)`, 'g');
  return {
    kind: 'index', id: o.id, label: o.label, origin: o.origin, hosts: [...new Set([host, o.fileHost])], scripts: ['all'], group: 'open', sample: o.sample ?? 'Cairo', steps: 2,
    first: (f) => (latinName(f) ? `/css2?family=${plus(f)}:ital,wght@0,400;0,700;1,400;1,700` : null),
    step: (a, family, n) => {
      if (a.status !== 200) return n === 0 && a.status === 400 ? { next: `/css2?family=${plus(family)}` } : null;
      if (![...a.body.matchAll(/font-family:\s*'([^']+)'/g)].some((m) => same(m[1], family))) return null;
      const files = [...new Set([...a.body.matchAll(file)].map((m) => m[1]))]; return files.length ? { files: files.slice(0, 6) } : null;
    },
  };
}
export const CSS_GF = cssApi({ id: 'm01', label: 'fonts.googleapis.com', origin: 'https://fonts.googleapis.com', fileHost: 'fonts.gstatic.com' });
export const CSS_LOLI = cssApi({ id: 'm02', label: 'fonts.loli.net', origin: 'https://fonts.loli.net', fileHost: 'gstatic.loli.net' });
export const CSS_FONTIM = cssApi({ id: 'm03', label: 'fonts.font.im', origin: 'https://fonts.font.im', fileHost: 'fonts.gstatic.font.im' });
export const CSS_GCN = cssApi({ id: 'm04', label: 'fonts.googleapis.cn', origin: 'https://fonts.googleapis.cn', fileHost: 'fonts.gstatic.cn' });
export const CSS_ABY = cssApi({ id: 'm05', label: 'gfonts.aby.pub', origin: 'https://gfonts.aby.pub', fileHost: 'gfonts.aby.pub' });

/** The download manifest behind the catalogue's own download button (`/download/list?family=<Name>`, its answer after a
 *  5-character guard): the static TrueType files of the family, Regular and Bold (else its variable file). */
export const INDEX_GFDL: IndexSourceDef = {
  kind: 'index', id: 'm06', label: 'fonts.google.com', origin: 'https://fonts.google.com', hosts: ['fonts.google.com', 'fonts.gstatic.com'], scripts: ['all'], group: 'open', sample: 'Cairo', steps: 1,
  first: (f) => (latinName(f) ? `/download/list?family=${enc(f.trim())}` : null),
  step: (a, family) => {
    if (a.status !== 200) return null; const j = json(a.body.replace(/^\)\]\}'\s*/, '')); const m = isObj(j) && isObj(j.manifest) ? j.manifest : null;
    const refs = objs(m?.fileRefs).filter((x) => typeof x.filename === 'string' && typeof x.url === 'string' && hostIn(x.url as string, ['fonts.gstatic.com']));
    const picked = facesOf(refs.map((x) => x.filename as string), family); const st = picked.filter((p) => /^static\//.test(p));
    const files = (st.length ? st : picked).map((fn) => refs.find((x) => x.filename === fn)!.url as string);
    return files.length ? { files } : null;
  },
};
/** An open-source helper's index of the same catalogue (`/api/fonts/<name>`): the family's variants, their TrueType
 *  files (regular, 700, italic, 700italic). */
export const INDEX_GWFH: IndexSourceDef = {
  kind: 'index', id: 'm07', label: 'gwfh.mranftl.com', origin: 'https://gwfh.mranftl.com', hosts: ['gwfh.mranftl.com', 'fonts.gstatic.com'], scripts: ['all'], group: 'open', sample: 'Cairo', steps: 1,
  first: (f) => (kebab(f) ? `/api/fonts/${kebab(f)}` : null),
  step: (a, family) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j) || !same(j.family, family)) return null;
    const files = objs(j.variants).filter((v) => ['regular', '700', 'italic', '700italic'].includes(String(v.id)) && typeof v.ttf === 'string' && hostIn(v.ttf as string, ['fonts.gstatic.com'])).map((v) => v.ttf as string);
    return files.length ? { files } : null;
  },
};

/* ---------- the open-font repository through a code CDN's mirrors (for networks where the raw host is blocked) ---------- */
function gfRepo(id: string, host: string): IndexSourceDef {
  const at = (dir: string, f: string) => `/gh/google/fonts@main/${dir}/${gfSlug(f)}/METADATA.pb`;
  return {
    kind: 'index', id, label: `${host}/gh/google/fonts`, origin: `https://${host}`, hosts: [host], scripts: ['all'], group: 'open', sample: 'Cairo',
    first: (f) => (gfSlug(f) ? at(GF_DIRS[0], f) : null),
    step: (a, family, n, _u, asked) => (a.status === 404 ? (n + 1 < GF_DIRS.length ? { next: at(GF_DIRS[n + 1], family) } : null) : a.status === 200 ? gfFiles(a.body, family, asked) : null),
  };
}
export const GF_MIRRORS = ['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net', 'testingcf.jsdelivr.net', 'quantil.jsdelivr.net', 'originfastly.jsdelivr.net'].map((h, i) => gfRepo(`m${String(8 + i).padStart(2, '0')}`, h));

/* ---------- Noto: the project's own index, and its tree by name ---------- */
const isNoto = (f: string): boolean => /^\s*noto\s+/i.test(f) && !/\b(cjk|jp|kr|sc|tc|hk)\s*$/i.test(f.trim());
/** `noto.json` (every Noto family by script): the family's static TrueType Regular and Bold (hinted, else full,
 *  else unhinted), under its script's folder. Asked only for names starting «Noto». */
export const INDEX_NOTO: IndexSourceDef = {
  kind: 'index', id: 'm14', label: 'notofonts.github.io', origin: 'https://notofonts.github.io', hosts: ['notofonts.github.io'], scripts: ['all'], group: 'open', sample: 'Noto Sans Adlam', steps: 1,
  first: (f) => (isNoto(f) ? '/noto.json' : null),
  step: (a, family) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null;
    for (const [key, v] of Object.entries(j)) {
      if (!/^[\w-]+$/.test(key) || !isObj(v) || !isObj(v.families)) continue;
      for (const [name, fam] of Object.entries(v.families)) {
        if (!same(name, family) || !isObj(fam) || !isObj(fam.files)) continue; const fl = fam.files;
        for (const kind of ['hinted', 'full', 'unhinted']) { const ps = strsOf(fl[kind]).filter((p) => /^[\w/.-]+\/ttf\/[\w-]+-(Regular|Bold)\.ttf$/.test(p)); if (ps.length) return { files: ps.slice(0, 2).map((p) => `/${key}/${p}`) }; }
      }
    }
    return null;
  },
};
/** The same project's tree by the family's name (no index): its unhinted Regular and Bold. */
export const INDEX_NOTO_RAW: IndexSourceDef = {
  kind: 'index', id: 'm15', label: 'github.com/notofonts', origin: 'https://raw.githubusercontent.com', hosts: ['raw.githubusercontent.com'], scripts: ['all'], group: 'open', sample: 'Noto Sans Thai',
  first: () => null,
  direct: (f) => (isNoto(f) ? { files: ['Regular', 'Bold'].map((w) => `/notofonts/notofonts.github.io/main/fonts/${glued(f)}/unhinted/ttf/${glued(f)}-${w}.ttf`) } : null),
  step: () => null,
};

/* ---------- a language-technology font finder: SIL and other open families for many scripts ---------- */
const ghRaw = (u: string): string => u.replace(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/raw\//, 'https://raw.githubusercontent.com/$1/$2/');
/** `/family/<name>` (letters and digits): when distributable, its TrueType/OpenType files of weight 400 and 700. */
export const INDEX_LFF: IndexSourceDef = {
  kind: 'index', id: 'm16', label: 'languagetechnology.org', origin: 'https://lff.api.languagetechnology.org', hosts: ['lff.api.languagetechnology.org', 'fonts.languagetechnology.org', 'raw.githubusercontent.com'], scripts: ['all'], group: 'open', sample: 'Scheherazade New', steps: 1,
  first: (f) => (alnum(f) ? `/family/${alnum(f)}` : null),
  step: (a, family) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j) || !same(j.family, family) || j.distributable !== true || !isObj(j.files)) return null;
    const files: string[] = [];
    for (const [name, v] of Object.entries(j.files)) {
      if (!/\.(ttf|otf)$/i.test(name) || !isObj(v)) continue; const ax = isObj(v.axes) ? v.axes : {}; const w = Number(ax.wght ?? 400);
      if (w !== 400 && w !== 700) continue; const u = typeof v.flourl === 'string' ? v.flourl : typeof v.url === 'string' ? ghRaw(v.url) : ''; if (u) files.push(u);
    }
    return files.length ? { files: files.slice(0, 4) } : null;
  },
};

/* ---------- npm packages of open fonts, by three file hosts ---------- */
const EXPO = /^\/(400Regular|700Bold|400Regular_Italic|700Bold_Italic)\/[A-Za-z0-9]+_\1\.ttf$/;
/** The open catalogue as npm packages of whole static files (`@expo-google-fonts/<name>`): its listing (`?meta`, on the
 *  version it leads to), the Regular and Bold files. */
export const INDEX_EXPO_UNPKG: IndexSourceDef = {
  kind: 'index', id: 'm17', label: 'unpkg.com/@expo-google-fonts', origin: 'https://unpkg.com', hosts: ['unpkg.com'], scripts: ['all'], group: 'open', sample: 'Cairo', steps: 1,
  first: (f) => (latinName(f) && kebab(f) ? `/@expo-google-fonts/${kebab(f)}/?meta` : null),
  step: (a, family) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j) || typeof j.version !== 'string' || !/^[\w.-]+$/.test(j.version)) return null;
    const files = objs(j.files).map((x) => String(x.path ?? '')).filter((p) => EXPO.test(p) && same(cleanStem(stemOf(p)), family)).map((p) => `/@expo-google-fonts/${kebab(family)}@${j.version as string}${p}`);
    return files.length ? { files } : null;
  },
};
/** The same packages through another code CDN: the version (`resolved`), the flat listing, the files. */
export const INDEX_EXPO_JSD: IndexSourceDef = {
  kind: 'index', id: 'm18', label: 'jsdelivr.net/@expo-google-fonts', origin: 'https://data.jsdelivr.com', hosts: ['data.jsdelivr.com', 'cdn.jsdelivr.net'], scripts: ['all'], group: 'open', sample: 'Cairo', steps: 2,
  first: (f) => (latinName(f) && kebab(f) ? `/v1/packages/npm/@expo-google-fonts/${kebab(f)}/resolved` : null),
  step: (a, family, n) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null;
    if (n === 0) return typeof j.version === 'string' && /^[\w.-]+$/.test(j.version) ? { next: `/v1/packages/npm/@expo-google-fonts/${kebab(family)}@${j.version}?structure=flat` } : null;
    const v = typeof j.version === 'string' ? j.version : 'latest';
    const files = objs(j.files).map((x) => String(x.name ?? '')).filter((p) => EXPO.test(p) && same(cleanStem(stemOf(p)), family)).map((p) => `https://cdn.jsdelivr.net/npm/@expo-google-fonts/${kebab(family)}@${v}${p}`);
    return files.length ? { files } : null;
  },
};
/** The same packages by their regular names on a third file host (no listing: a missing face is a plain 404). */
export const INDEX_EXPO_ESM: IndexSourceDef = {
  kind: 'index', id: 'm19', label: 'esm.sh/@expo-google-fonts', origin: 'https://esm.sh', hosts: ['esm.sh'], scripts: ['all'], group: 'open', sample: 'Cairo', first: () => null, step: () => null,
  direct: (f) => (latinName(f) && kebab(f) && glued(f) ? { files: ['400Regular', '700Bold'].map((w) => `/@expo-google-fonts/${kebab(f)}/${w}/${glued(f)}_${w}.ttf`) } : null),
};
/** npm's own search (`text=<name> keywords:font`): a package whose name is the family (or the family and «font»). */
function npmPick(body: string, family: string): string | null {
  const j = json(body); const want = alnum(family); if (!isObj(j) || !want) return null;
  for (const o of objs(j.objects)) {
    const name = isObj(o.package) && typeof o.package.name === 'string' ? o.package.name : '';
    if (!/^(@[\w.-]+\/)?[\w.-]+$/.test(name) || name.startsWith('@fontsource') || name.startsWith('@expo-google-fonts')) continue;
    const last = alnum(name.replace(/^@[\w.-]+\//, '')); const whole = alnum(name);
    if ([last, whole].some((n) => n === want || n === `${want}font` || n === `${want}fonts` || n === `font${want}`)) return name;
  }
  return null;
}
const npmSearch = (f: string): string | null => (latinName(f) && alnum(f).length >= 3 ? `https://registry.npmjs.org/-/v1/search?text=${enc(f.trim())}%20keywords:font&size=20` : null);
/** Any npm package of a family's files: the search, then its listing on a code CDN (`@latest/?meta`), its faces. */
export const INDEX_NPM_UNPKG: IndexSourceDef = {
  kind: 'index', id: 'm20', label: 'npmjs.org + unpkg.com', origin: 'https://unpkg.com', hosts: ['registry.npmjs.org', 'unpkg.com'], scripts: ['all'], group: 'open', sample: 'Vazirmatn', steps: 2,
  first: npmSearch,
  step: (a, family, n) => {
    if (a.status !== 200) return null;
    if (n === 0) { const p = npmPick(a.body, family); return p ? { next: `https://unpkg.com/${p}@latest/?meta` } : null; }
    const j = json(a.body); if (!isObj(j) || typeof j.package !== 'string' || typeof j.version !== 'string') return null;
    const files = facesOf(objs(j.files).map((x) => String(x.path ?? '')), family).map((p) => `https://unpkg.com/${j.package as string}@${j.version as string}${p}`);
    return files.length ? { files } : null;
  },
};
/** The same search, the files through another code CDN (version, flat listing, files). */
export const INDEX_NPM_JSD: IndexSourceDef = {
  kind: 'index', id: 'm21', label: 'npmjs.org + jsdelivr.net', origin: 'https://data.jsdelivr.com', hosts: ['registry.npmjs.org', 'data.jsdelivr.com', 'cdn.jsdelivr.net'], scripts: ['all'], group: 'open', sample: 'Vazirmatn', steps: 3,
  first: npmSearch,
  step: (a, family, n, url) => {
    if (a.status !== 200) return null;
    if (n === 0) { const p = npmPick(a.body, family); return p ? { next: `https://data.jsdelivr.com/v1/packages/npm/${p}/resolved` } : null; }
    const j = json(a.body); if (!isObj(j)) return null; const pkg = /\/v1\/packages\/npm\/((?:@[\w.-]+\/)?[\w.-]+?)(?:@[\w.-]+)?(?:\/resolved|\?|$)/.exec(new URL(url).pathname + new URL(url).search)?.[1]; if (!pkg) return null;
    if (n === 1) return typeof j.version === 'string' && /^[\w.-]+$/.test(j.version) ? { next: `https://data.jsdelivr.com/v1/packages/npm/${pkg}@${j.version}?structure=flat` } : null;
    const v = typeof j.version === 'string' ? j.version : 'latest';
    const files = facesOf(objs(j.files).map((x) => String(x.name ?? '')), family).map((p) => `https://cdn.jsdelivr.net/npm/${pkg}@${v}${p}`);
    return files.length ? { files } : null;
  },
};

/* ---------- package managers' font catalogues ---------- */
// (A repository's archive answers from github.com by a redirect to codeload.github.com.)
const GH_HOSTS = ['github.com', 'codeload.github.com', 'raw.githubusercontent.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'];
const fileUrl = (u: string): boolean => /\.(ttf|otf|zip)$/i.test(u.split(/[?#]/)[0]);
/** A desktop package manager's font casks (`/api/cask/font-<name>.json`): one whose name is the family, its download
 *  when it is a font or a zip on the project's own code host. */
export const INDEX_BREW: IndexSourceDef = {
  kind: 'index', id: 'm22', label: 'formulae.brew.sh', origin: 'https://formulae.brew.sh', hosts: ['formulae.brew.sh', ...GH_HOSTS], scripts: ['all'], group: 'open', sample: 'Vazirmatn', steps: 1,
  first: (f) => (latinName(f) && kebab(f) ? `/api/cask/font-${kebab(f)}.json` : null),
  step: (a, family) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j) || !strsOf(j.name).some((n) => same(n, family))) return null;
    const u = typeof j.url === 'string' ? ghRaw(j.url) : ''; return u && fileUrl(u) && hostIn(u, GH_HOSTS) ? { files: [u] } : null;
  },
};
/** A font installer's formula catalogue (YAML, read with patterns, never run): the formula named by the family
 *  (`Formulas/<name>.yml`, else `Formulas/google/<name>.yml`), its font and archive addresses on listed hosts. */
export const INDEX_FONTIST: IndexSourceDef = {
  kind: 'index', id: 'm23', label: 'github.com/fontist/formulas', origin: 'https://raw.githubusercontent.com', hosts: ['raw.githubusercontent.com', 'fonts.gstatic.com', ...GH_HOSTS], scripts: ['all'], group: 'open', sample: 'Lato', steps: 2,
  first: (f) => (latinName(f) ? `/fontist/formulas/v4/Formulas/${f.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}.yml` : null),
  step: (a, family, n) => {
    if (a.status === 404) return n === 0 ? { next: `/fontist/formulas/v4/Formulas/google/${family.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}.yml` } : null;
    if (a.status !== 200 || /requires_license_agreement/.test(a.body)) return null;
    if (!same(/^name:\s*["']?(.+?)["']?\s*$/m.exec(a.body)?.[1], family)) return null;
    const files = [...new Set([...a.body.matchAll(/^\s*-\s*(https:\/\/\S+?\.(?:ttf|otf|zip))\s*$/gm)].map((m) => ghRaw(m[1])).filter((u) => hostIn(u, ['fonts.gstatic.com', ...GH_HOSTS])))];
    return files.length ? { files: files.slice(0, 4) } : null;
  },
};
/** A Windows package manager's font bucket (`bucket/<Name-With-Dashes>.json`): its download(s) on the code host. */
export const INDEX_SCOOP: IndexSourceDef = {
  kind: 'index', id: 'm24', label: 'github.com/matthewjberger/scoop-nerd-fonts', origin: 'https://raw.githubusercontent.com', hosts: GH_HOSTS, scripts: ['latin'], group: 'latin', sample: 'Cascadia Code', steps: 1,
  first: (f) => (latinName(f) ? `/matthewjberger/scoop-nerd-fonts/master/bucket/${f.trim().replace(/[^A-Za-z0-9]+/g, '-')}.json` : null),
  step: (a) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null;
    const files = strsOf(j.url).map((u) => ghRaw(u.replace(/#.*$/, ''))).filter((u) => fileUrl(u) && hostIn(u, GH_HOSTS));
    return files.length ? { files: files.slice(0, 2) } : null;
  },
};

/* ---------- the TeX archive's font packages ---------- */
const CTAN_IDS = (f: string): string[] => [...new Set([kebab(f), `${kebab(f)}-fonts`, `${kebab(f)}-otf`, alnum(f)])].filter(Boolean);
/** `/json/2.0/pkg/<id>` (the name, «-fonts», «-otf», then without spaces): a package under /fonts/, its directory as
 *  one zip from a fixed mirror (the fetcher keeps the faces whose own name is the one asked). */
function ctan(id: string, mirror: string, prefix: string): IndexSourceDef {
  return {
    kind: 'index', id, label: `ctan.org (${mirror})`, origin: 'https://ctan.org', hosts: ['ctan.org', mirror], scripts: ['latin', 'greek', 'cyrillic'], group: 'latin', sample: 'Libertinus', steps: 4,
    first: (f) => (latinName(f) && CTAN_IDS(f).length ? `/json/2.0/pkg/${CTAN_IDS(f)[0]}` : null),
    step: (a, family, n) => {
      if (a.status === 404) { const ids = CTAN_IDS(family); return n + 1 < ids.length ? { next: `/json/2.0/pkg/${ids[n + 1]}` } : null; }
      const j = json(a.body); const p = isObj(j) && isObj(j.ctan) ? j.ctan.path : null;
      return a.status === 200 && typeof p === 'string' && /^\/fonts\/[\w/.-]+$/.test(p) ? { files: [`https://${mirror}${prefix}${p}.zip`] } : null;
    },
  };
}
export const CTAN_A = ctan('m25', 'ctan.math.illinois.edu', '');
export const CTAN_B = ctan('m26', 'ftp.fau.de', '/ctan');

/* ---------- a Linux distribution's font packages, unpacked ---------- */
const DEB_SKIP = /^(debian|\.|doc|docs|test|tests|specimens?|sources?|src|scripts|tools|webfonts?|woff2?)/i;
/** One listing of the source browser: the family's faces when there (by file name), else the next directory to look in
 *  (a fonts/ttf/otf one first; never debian/). */
function debWalk(a: { status: number; body: string }, family: string, url: string): ReturnType<IndexSourceDef['step']> {
  const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null;
  const m = /^\/api\/src\/([\w.+-]+)\/([^/]+)\/(.*)$/.exec(new URL(url).pathname); if (!m) return null;
  const [, pkg, ver, dir] = m; const items = objs(j.content);
  const files = facesOf(items.filter((x) => x.type === 'file').map((x) => `${dir}${String(x.name)}`), family);
  if (files.length) return { files: files.map((p) => `https://sources.debian.org/data/main/${pkg[0]}/${pkg}/${ver}/${p}`) };
  const dirs = items.filter((x) => x.type === 'directory' && typeof x.name === 'string' && !DEB_SKIP.test(x.name as string)).map((x) => x.name as string);
  // (Else the folder named as the family, or as the start of it — a package of several families: «kacst» for «KacstOffice».)
  const lead = (d: string): boolean => { const n = normFamily(d); return n.length >= 3 && normFamily(family).startsWith(n); };
  const next = dirs.find((d) => /^(ttf|otf|truetype|opentype|fonts?|build|output|dist|release)$/i.test(d)) ?? dirs.find((d) => same(d, family)) ?? dirs.find(lead) ?? (dirs.length === 1 ? dirs[0] : undefined);
  return next ? { next: `/api/src/${pkg}/${ver}/${dir}${enc(next)}/` } : null;
}
/** The package `fonts-<name>`: its newest version, then its directories walked down to the family's faces. */
export const INDEX_DEBSRC: IndexSourceDef = {
  kind: 'index', id: 'm27', label: 'sources.debian.org', origin: 'https://sources.debian.org', hosts: ['sources.debian.org'], scripts: ['all'], group: 'open', sample: 'Vazirmatn', steps: 6,
  first: (f) => (latinName(f) && kebab(f) ? `/api/src/fonts-${kebab(f)}/` : null),
  step: (a, family, n, url) => {
    if (n === 0) { const j = json(a.body); const v = isObj(j) ? objs(j.versions)[0]?.version : null; return a.status === 200 && typeof v === 'string' && /^[\w.+~:-]+$/.test(v) ? { next: `/api/src/fonts-${kebab(family)}/${enc(v)}/` } : null; }
    return debWalk(a, family, url);
  },
};
/** The distribution's contents search (a file named as the family, glued), its package, then the same walk. */
export const INDEX_DEBPKG: IndexSourceDef = {
  kind: 'index', id: 'm28', label: 'packages.debian.org', origin: 'https://packages.debian.org', hosts: ['packages.debian.org', 'sources.debian.org'], scripts: ['all'], group: 'open', sample: 'KacstOffice', steps: 7,
  first: (f) => (latinName(f) && glued(f).length >= 3 ? `/search?suite=sid&arch=any&mode=filename&searchon=contents&keywords=${enc(glued(f))}` : null),
  step: (a, family, n, url) => {
    if (a.status !== 200) return null;
    if (n === 0) {
      for (const m of a.body.matchAll(/<td class="file">([^<]*(?:<span class="keyword">[^<]*<\/span>[^<]*)*)<\/td>\s*<td>\s*<a href="\/sid\/([\w.+-]+)">/g)) {
        const path = m[1].replace(/<[^>]+>/g, ''); if (/^\/usr\/share\/fonts\/.+\.(ttf|otf)$/i.test(path) && same(cleanStem(stemOf(path)), family)) return { next: `https://sources.debian.org/api/src/${m[2]}/` };
      }
      return null;
    }
    if (n === 1) { const j = json(a.body); const v = isObj(j) ? objs(j.versions)[0]?.version : null; const pkg = /\/api\/src\/([\w.+-]+)\//.exec(url)?.[1]; return pkg && typeof v === 'string' && /^[\w.+~:-]+$/.test(v) ? { next: `https://sources.debian.org/api/src/${pkg}/${enc(v)}/` } : null; }
    return debWalk(a, family, url);
  },
};

/* ---------- a JavaScript CDN's libraries and three mirrors of its files ---------- */
/** `/libraries/<name>` (else «<name>-font»): its version, then its files; the faces from `fileBase`. */
function cdnjs(id: string, label: string, fileBase: string): IndexSourceDef {
  const fh = new URL(fileBase).host;
  return {
    kind: 'index', id, label, origin: 'https://api.cdnjs.com', hosts: ['api.cdnjs.com', fh], scripts: ['latin', 'arabic'], group: 'open', sample: 'Fira Code', steps: 3,
    first: (f) => (latinName(f) && alnum(f) ? `/libraries/${alnum(f)}?fields=version` : null),
    step: (a, family, n, url) => {
      if (a.status === 404 && n === 0) return { next: `/libraries/${kebab(family)}-font?fields=version` };
      const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null;
      const lib = /\/libraries\/([\w.-]+)/.exec(new URL(url).pathname)?.[1]; if (!lib) return null;
      if (typeof j.version === 'string' && !Array.isArray(j.files)) return /^[\w.-]+$/.test(j.version) ? { next: `/libraries/${lib}/${j.version}?fields=files` } : null;
      const ver = /\/libraries\/[\w.-]+\/([\w.-]+)/.exec(new URL(url).pathname)?.[1]; if (!ver) return null;
      const files = facesOf(strsOf(j.files).map((p) => `/${p}`), family).map((p) => `${fileBase}/${lib}/${ver}${p}`);
      return files.length ? { files } : null;
    },
  };
}
export const CDNJS = [cdnjs('m29', 'cdnjs.com', 'https://cdnjs.cloudflare.com/ajax/libs'), cdnjs('m30', 'cdnjs.com (bootcdn.net)', 'https://cdn.bootcdn.net/ajax/libs'), cdnjs('m31', 'cdnjs.com (staticfile.net)', 'https://cdn.staticfile.net'), cdnjs('m32', 'cdnjs.com (baomitu.com)', 'https://lib.baomitu.com')];

/* ---------- small fixed catalogues ---------- */
/** A font editor maker's open display families (one JSON for all, asked only for names starting «GG »). */
export const INDEX_GETGO: IndexSourceDef = {
  kind: 'index', id: 'm33', label: 'github.com/fontlabcom/getgo-fonts', origin: 'https://raw.githubusercontent.com', hosts: ['raw.githubusercontent.com'], scripts: ['latin'], group: 'latin', sample: 'GG Baar', steps: 1,
  first: (f) => (/^\s*gg\s+\S/i.test(f) ? '/fontlabcom/getgo-fonts/main/fonts.json' : null),
  step: (a, family) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null;
    for (const [k, v] of Object.entries(j)) { const u = isObj(v) && isObj(v.url) ? v.url.ttf : null; if (same(k, family) && typeof u === 'string' && hostIn(u, ['raw.githubusercontent.com'])) return { files: [u] }; }
    return null;
  },
};
/** Patched families with symbols (names ending «Nerd Font», «… Mono», «… Propo»): their list, then the release zip. */
export const INDEX_NERD: IndexSourceDef = {
  kind: 'index', id: 'm34', label: 'github.com/ryanoasis/nerd-fonts', origin: 'https://raw.githubusercontent.com', hosts: GH_HOSTS, scripts: ['latin'], group: 'latin', sample: 'Hack Nerd Font', steps: 1,
  first: (f) => (/\bnerd\s*font(\s+(mono|propo))?\s*$/i.test(f) ? '/ryanoasis/nerd-fonts/master/bin/scripts/lib/fonts.json' : null),
  step: (a, family) => {
    const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null; const want = family.replace(/\s+(mono|propo)\s*$/i, '');
    const hit = objs(j.fonts).find((x) => (same(x.imagePreviewFont, want) || same(`${String(x.patchedName ?? '')} Nerd Font`, want)) && typeof x.folderName === 'string' && /^[\w-]+$/.test(x.folderName as string));
    return hit ? { files: [`https://github.com/ryanoasis/nerd-fonts/releases/latest/download/${hit.folderName as string}.zip`] } : null;
  },
};
const RELEASES: Record<string, string[]> = {
  lxgwwenkai: ['/lxgw/LxgwWenKai/releases/latest/download/LXGWWenKai-Regular.ttf', '/lxgw/LxgwWenKai/releases/latest/download/LXGWWenKai-Medium.ttf'],
  lxgwwenkaitc: ['/lxgw/LxgwWenKaiTC/releases/latest/download/LXGWWenKaiTC-Regular.ttf'],
  lxgwneoxihei: ['/lxgw/LxgwNeoXiHei/releases/latest/download/LXGWNeoXiHei.ttf'],
  maplemono: ['/subframe7536/maple-font/releases/latest/download/MapleMono-TTF.zip'],
};
/** Open families published only as release files on their code host (a fixed table: Chinese kanji faces, a
 *  monospace). */
export const INDEX_RELEASES: IndexSourceDef = {
  kind: 'index', id: 'm35', label: 'github.com (releases)', origin: 'https://github.com', hosts: GH_HOSTS, scripts: ['cjk', 'latin'], group: 'cjk', sample: 'LXGW WenKai', first: () => null, step: () => null,
  direct: (f) => { const r = RELEASES[normFamily(f)]; return r ? { files: r } : null; },
};

/* ---------- foundries' code repositories through a code CDN's listings ---------- */
/** One repository's flat listing (`/v1/packages/gh/<owner>/<repo>@<ref>?structure=flat`): the family's faces. */
function ghListing(o: Omit<Base, 'origin' | 'hosts'> & { repo: (family: string) => { repo: string; ref: string } | null }): IndexSourceDef {
  return {
    kind: 'index', id: o.id, label: o.label, origin: 'https://data.jsdelivr.com', hosts: ['data.jsdelivr.com', 'cdn.jsdelivr.net'], scripts: o.scripts, group: o.group, sample: o.sample, steps: 1,
    first: (f) => { const r = o.repo(f); return r ? `/v1/packages/gh/${r.repo}@${r.ref}?structure=flat` : null; },
    step: (a, family, _n, url) => {
      const j = json(a.body); if (a.status !== 200 || !isObj(j)) return null;
      const at = /\/v1\/packages\/gh\/([\w.-]+\/[\w.-]+)@([\w.-]+)/.exec(new URL(url).pathname); if (!at) return null;
      const files = facesOf(objs(j.files).map((x) => String(x.name ?? '')), family).map((p) => `https://cdn.jsdelivr.net/gh/${at[1]}@${at[2]}${p.split('/').map(enc).join('/')}`);
      return files.length ? { files } : null;
    },
  };
}
/** An Arabic type designer's repositories (lower-case, dashed names). */
export const GH_ALIF = ghListing({ id: 'm36', label: 'github.com/aliftype', scripts: ['arabic'], group: 'arabic', sample: 'Aref Ruqaa', repo: (f) => (latinName(f) && kebab(f) ? { repo: `aliftype/${kebab(f)}`, ref: 'main' } : null) });
/** A Persian type designer's repositories («<name>-font», or the name for Vazirmatn). */
export const GH_RASTI = ghListing({ id: 'm37', label: 'github.com/rastikerdar', scripts: ['arabic'], group: 'arabic', sample: 'Sahel', repo: (f) => (latinName(f) && kebab(f) ? { repo: `rastikerdar/${normFamily(f) === 'vazirmatn' ? 'vazirmatn' : `${kebab(f)}-font`}`, ref: 'master' } : null) });
/** A collective of open display faces. */
export const GH_LEAGUE = ghListing({ id: 'm38', label: 'github.com/theleagueof', scripts: ['latin'], group: 'latin', sample: 'Ostrich Sans', repo: (f) => (latinName(f) && kebab(f) ? { repo: `theleagueof/${kebab(f).replace(/^the-league-of-|^league-of-/, '')}`, ref: 'master' } : null) });
/** A Persian designer's two families. */
export const GH_AMIN = ghListing({ id: 'm39', label: 'github.com/aminabedi68', scripts: ['arabic'], group: 'arabic', sample: 'Estedad', repo: (f) => (/^(estedad|mikhak)$/i.test(normFamily(f)) ? { repo: `aminabedi68/${normFamily(f)[0].toUpperCase()}${normFamily(f).slice(1)}`, ref: 'master' } : null) });
/** A Persian web-font collection (one listing for all its families). */
export const GH_FARSIWEB = ghListing({ id: 'm40', label: 'github.com/behnam/fonts-farsiweb', scripts: ['arabic'], group: 'arabic', sample: 'Homa', repo: (f) => (/^(elham|homa|koodak|nazli|titr|roya|zar|yekan|traffic|mitra|nazanin|lotus|davat|farnaz)$/i.test(normFamily(f)) ? { repo: 'behnam/fonts-farsiweb', ref: '0.5' } : null) });
const PROJECTS: Record<string, string> = {
  jetbrainsmono: 'JetBrains/JetBrainsMono@master', intelonemono: 'intel/intel-one-mono@main', monasans: 'github/mona-sans@main',
  cairoplay: 'Gue3bara/Cairo@master', lalezar: 'BornaIz/Lalezar@master', sourcesans3: 'adobe-fonts/source-sans@release', sourcecodepro: 'adobe-fonts/source-code-pro@release',
};
/** Single projects' own repositories (a fixed table: upstream versions, newer than the catalogues' copies). */
export const GH_PROJECTS = ghListing({ id: 'm41', label: 'github.com (font projects)', scripts: ['latin', 'arabic'], group: 'latin', sample: 'JetBrains Mono', repo: (f) => { const p = PROJECTS[normFamily(f)]; if (!p) return null; const [repo, ref] = p.split('@'); return { repo, ref }; } });
/** A type maker's large families by fixed paths on the raw host (too large for the CDN's listings). */
const ADOBE_RAW: Record<string, string[]> = {
  sourceserif4: ['/adobe-fonts/source-serif/release/OTF/SourceSerif4-Regular.otf', '/adobe-fonts/source-serif/release/OTF/SourceSerif4-Bold.otf'],
  ...Object.fromEntries(['JP', 'KR', 'SC', 'TC', 'HK'].map((r) => [`sourcehansans${r.toLowerCase()}`, ['Regular', 'Bold'].map((w) => `/adobe-fonts/source-han-sans/release/SubsetOTF/${r}/SourceHanSans${r}-${w}.otf`)])),
  ...Object.fromEntries(['JP', 'KR', 'SC', 'TC', 'HK'].map((r) => [`sourcehanserif${r.toLowerCase()}`, ['Regular', 'Bold'].map((w) => `/adobe-fonts/source-han-serif/release/SubsetOTF/${r}/SourceHanSerif${r}-${w}.otf`)])),
  firasans: ['/mozilla/Fira/master/ttf/FiraSans-Regular.ttf', '/mozilla/Fira/master/ttf/FiraSans-Bold.ttf'],
  firamono: ['/mozilla/Fira/master/ttf/FiraMono-Regular.ttf', '/mozilla/Fira/master/ttf/FiraMono-Bold.ttf'],
};
export const INDEX_ADOBE_RAW: IndexSourceDef = {
  kind: 'index', id: 'm42', label: 'github.com/adobe-fonts', origin: 'https://raw.githubusercontent.com', hosts: ['raw.githubusercontent.com'], scripts: ['latin', 'cjk'], group: 'open', sample: 'Source Serif 4', first: () => null, step: () => null,
  direct: (f) => { const r = ADOBE_RAW[normFamily(f)]; return r ? { files: r } : null; },
};

/* ---------- libre foundries on self-hosted code forges ---------- */
/** A forge group's projects (`/api/v4/groups/<group>/projects`): the one named as the family, its tree, the files by
 *  its own raw address on its default branch. */
/** (A forge's search wants three letters or more: the name's longest word — «Murmure» of «Le Murmure».) */
const longestWord = (f: string): string => f.trim().split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), '');
function forgeGroup(o: Omit<Base, 'hosts'> & { group0: string; project?: (family: string) => string | null }): IndexSourceDef {
  const host = new URL(o.origin).host;
  return {
    kind: 'index', id: o.id, label: o.label, origin: o.origin, hosts: [host], scripts: ['latin'], group: 'latin', sample: o.sample, steps: 2,
    first: (f) => (latinName(f) ? (o.project ? (o.project(f) ? `/api/v4/projects/${enc(o.project(f)!)}` : null) : `/api/v4/groups/${enc(o.group0)}/projects?per_page=100&simple=true&search=${enc(longestWord(f))}`) : null),
    step: (a, family, n, url) => {
      const j = json(a.body); if (a.status !== 200) return null;
      if (n === 0) {
        const p = Array.isArray(j) ? objs(j).find((x) => same(x.name, family) || same(String(x.name ?? '').replace(/^foundry\./i, ''), family)) : isObj(j) ? j : null;
        const br = p && typeof p.default_branch === 'string' && /^[\w.-]+$/.test(p.default_branch) ? p.default_branch : null;
        return p && typeof p.id === 'number' && br ? { next: `/api/v4/projects/${p.id}/repository/tree?recursive=true&per_page=100&ref=${br}` } : null;
      }
      const m = /\/api\/v4\/projects\/(\d+)\/repository\/tree\?.*ref=([\w.-]+)/.exec(new URL(url).pathname + new URL(url).search); if (!m || !Array.isArray(j)) return null;
      const files = facesOf(objs(j).filter((x) => x.type === 'blob').map((x) => String(x.path ?? '')), family).map((p) => `/api/v4/projects/${m[1]}/repository/files/${enc(p)}/raw?ref=${m[2]}`);
      return files.length ? { files: files.slice(0, 4) } : null;
    },
  };
}
export const FORGE_VELV = forgeGroup({ id: 'm43', label: 'gitlab.com/velvetyne', origin: 'https://gitlab.com', group0: 'velvetyne', sample: 'Le Murmure' });
export const FORGE_BBB = forgeGroup({ id: 'm44', label: 'gitlab.com/bye-bye-binary', origin: 'https://gitlab.com', group0: 'bye-bye-binary', sample: 'Armus' });
export const FORGE_OSP = forgeGroup({ id: 'm45', label: 'gitlab.constantvzw.org/osp', origin: 'https://gitlab.constantvzw.org', group0: 'osp', sample: 'NotCourierSans', project: (f) => (kebab(f) ? `osp/foundry.${kebab(f)}` : null) });

/* ---------- fixed archives and lists ---------- */
const TG = ['adventor', 'bonum', 'chorus', 'cursor', 'heros', 'pagella', 'schola', 'termes'];
/** A TeX users' group's e-foundry (the eight «TeX Gyre» families): the family's page, its OpenType zip. */
export const LIST_GUST = listSource({ id: 'm46', label: 'gust.org.pl', origin: 'https://www.gust.org.pl', hosts: ['www.gust.org.pl'], scripts: ['latin', 'greek', 'cyrillic'], group: 'latin', sample: 'TeX Gyre Heros',
  page: (f) => { const m = /^\s*tex\s*gyre\s+(\w+)/i.exec(f); return m && TG.includes(m[1].toLowerCase()) ? `/projects/e-foundry/tex-gyre/${m[1].toLowerCase()}` : null; },
  file: /\/tex-gyre\/\w+\/tg_\w+-otf-[\d_-]+\.zip$/, by: 'first' });
/** The free-software foundation's three wide-coverage families, one zip. */
export const DIRECT_GNU: IndexSourceDef = {
  kind: 'index', id: 'm47', label: 'ftp.gnu.org', origin: 'https://ftp.gnu.org', hosts: ['ftp.gnu.org'], scripts: ['latin', 'arabic', 'hebrew', 'cyrillic', 'greek', 'indic', 'thai'], group: 'other', sample: 'FreeSans', first: () => null, step: () => null,
  direct: (f) => (/^(freesans|freeserif|freemono)$/.test(normFamily(f)) ? { files: ['/gnu/freefont/freefont-ttf-20120503.zip'] } : null),
};

/* ---------- free-font sites (Latin), walked through their pages ---------- */
const WP = /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[^/]+\.(zip|ttf|otf)$/i;
const site = (id: string, label: string, hosts: string[], search: (n: string) => string, result: RegExp | PageSourceDef['pickResult'], file: RegExp | PageSourceDef['pickFile'], o: { fileHosts?: string[]; byText?: boolean; sample?: string; scripts?: Script[]; group?: Group } = {}): PageSourceDef =>
  pageSite({ id, label, origin: `https://${hosts[0]}`, hosts, scripts: o.scripts ?? ['latin'], group: o.group ?? 'latin', sample: o.sample ?? 'Lobster', search, result, file, fileHosts: o.fileHosts, byText: o.byText });
const qs = (path: string) => (n: string) => `${path}${enc(n.trim())}`;
export const PAGE_SITES: PageSourceDef[] = [
  site('m48', 'wfonts.com', ['www.wfonts.com', 'wfonts.com', 'static.wfonts.com'], qs('/search?q='), /^\/font\/([\w-]+)$/, /^\/download\/data\/.+\.(zip|ttf|otf)$/i, { fileHosts: ['static.wfonts.com'] }),
  site('m49', 'fontzillion.com', ['www.fontzillion.com', 'fontzillion.com'], qs('/search?q='), /^\/fonts\/[\w-]+\/([\w-]+)$/, /^\/fonts\/[\w-]+\/[\w-]+\/download$/, { sample: 'Pacifico' }),
  site('m50', 'abstractfonts.com', ['www.abstractfonts.com', 'abstractfonts.com', 'abstractfonts-downloads.s3.amazonaws.com'], qs('/search?q='), /^\/font\/\d+$/, /^\/zips\/[\d/]+\/contents\/files\/.+\.(ttf|otf)$/i, { byText: true, fileHosts: ['abstractfonts-downloads.s3.amazonaws.com'], sample: 'Pacifico' }),
  site('m51', 'fontsfree.net', ['fontsfree.net', 'www.fontsfree.net'], qs('/?s='), /^\/([\w-]+?)(?:-font)?-download(?:-\d+)?\.html$/,
    (html, base) => { for (const m of html.matchAll(/openUrl\(\s*'([^']+\.(?:ttf|otf|zip))'\s*\)/gi)) { try { const u = new URL(m[1], base); if (['fontsfree.net', 'www.fontsfree.net'].includes(u.host)) return u.href; } catch { /* not one */ } } return null; }),
  site('m52', 'befonts.com', ['befonts.com', 'www.befonts.com'], qs('/?s='), /^\/([\w-]+?)(?:-font(?:-family)?)?\.html$/, /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[\w.-]+\.(ttf|otf)$/i),
  site('m53', 'fontsarena.com', ['fontsarena.com', 'www.fontsarena.com'], qs('/?s='), /^\/([\w-]+?)(?:-regular|-by-[\w-]+)?\/$/, WP),
  site('m54', 'freefontsfamily.com', ['freefontsfamily.com', 'dn.freefontsfamily.com'], qs('/?s='), /^\/([\w-]+?)-font(?:-family)?(?:-free)?(?:-family)?(?:-download)?(?:-\d+)?\/$/, /^\/download\/[\w-]+\/?$/, { fileHosts: ['dn.freefontsfamily.com'] }),
  site('m55', 'fontswan.com', ['fontswan.com', 'www.fontswan.com'], qs('/?s='), /^\/([\w-]+?)-font\/$/, WP),
  site('m56', 'freefontsvault.com', ['freefontsvault.com', 'freefontsvault.s3.amazonaws.com'], qs('/?s='), /^\/([\w-]+?)-font\/$/,
    (html, base) => linkOn(html, base, ['freefontsvault.s3.amazonaws.com'], /^\/\d{4}\/\d{2}\/[\w.-]+\.zip$/) ?? linkOn(html, base, ['freefontsvault.com'], /^\/wp-content\/uploads\/fonts\/[\w.-]+-Regular\.(ttf|otf)(\?v=\d+)?$/)),
  site('m57', 'dafontfree.io', ['www.dafontfree.io', 'dafontfree.io'], qs('/?s='), /^\/([\w-]+?)-font(?:-family)?\/$/, WP),
  site('m58', 'dafontstyle.io', ['dafontstyle.io', 'www.dafontstyle.io', 'get.dafontstyle.io'], qs('/?s='), /^\/download\/([\w-]+?)(?:-font(?:-style)?|-family)?\.html$/, /^\/dl\/\d+-[0-9a-f]+\/?$/),
  site('m59', 'fontshmonts.com', ['www.fontshmonts.com', 'fontshmonts.com', 'fontshmontscom.s3.amazonaws.com'], qs('/?s='), /^\/[\w-]+\/([\w-]+)\/$/, /^\/download\/\d+\/?$/),
  site('m60', 'dfonts.org', ['www.dfonts.org', 'dfonts.org'], qs('/?s='), /^\/fonts\/([\w-]+?)(?:-font)?\/$/, /^\/wp-content\/uploads\/fonts\/[^/]+\.(zip|ttf|otf)$/i, { sample: 'Bebas Neue' }),
  site('m61', 'graphicburger.com', ['graphicburger.com', 'www.graphicburger.com'], qs('/?s='), /^\/([\w-]+?)-free(?:-[a-z]+)*-font\/$/, /^\/download\/[\w.-]+\.zip$/i, { sample: 'Brusher' }),
  site('m62', 'fontm.com', ['fontm.com', 'www.fontm.com'], qs('/?s='), /^\/([\w-]+)-font\/?$/, /^\/download\/\?file=\d+$/, { sample: 'Pacifico' }),
  site('m63', 'fonts101.com', ['fonts101.com'], qs('/search/'), /^\/fonts\/view\/[\w-]+\/\d+\/([\w-]+)$/, /^\/download\/\d+\/[\w-]+\/[0-9A-F]{32}$/i, { sample: 'Komika Krak' }),
  site('m64', 'f0nt.com', ['www.f0nt.com', 'f0nt.com'], qs('/?s='), /^\/release\/([\w-]+)\/?$/, /^\/\?dl_name=[\w/.-]+\.zip$/, { sample: 'TH Sarabun New', scripts: ['thai', 'latin'], group: 'other' }),
  site('m65', 'pixelsagas.com', ['www.pixelsagas.com', 'pixelsagas.com'], (n) => `/?s=${enc(n.trim())}&post_type=download`,
    (html, family, base) => { for (const l of linksOn(html, base, [new URL(base).host])) { const s = new URL(l.url).searchParams.get('download'); if (s && /^[\w-]+$/.test(s) && (namedAs(s, family) || namedAs(l.text, family))) return l.url; } return null; }, WP, { sample: 'Pixel Ninja' }),
  site('m66', 'fontsc.com', ['www.fontsc.com'], qs('/font/search?q='), /^\/font\/([\w-]+)$/, /^\/font\/download\/[\w-]+$/),
  site('m67', 'fontsvault.com', ['fontsvault.com'], qs('/?s='), /^\/fonts\/([\w-]+)-font\/?$/, /^\/download\/[\w-]+-\d+\/?$/, { sample: 'Maguire' }),
  site('m68', 'fontsbee.com', ['fontsbee.com'], qs('/?s='), /^\/([\w-]+)-font\/?$/, /^\/download\/[\w-]+-font\/?$/, { sample: 'Proza' }),
];
const wpSearch = (n: string): string => `/?s=${enc(n.trim())}`;
/** Sites whose file is two pages past the search (a post, its download page, the file named there — read, never
 *  computed). */
export const CHAIN_SITES: IndexSourceDef[] = [
  chainSource({ id: 'm69', label: 'freefonts.io', origin: 'https://www.freefonts.io', hosts: ['www.freefonts.io', 'freefonts.io'], scripts: ['latin'], group: 'latin', sample: 'Lobster', first: (f) => (latinName(f) ? wpSearch(f) : null),
    links: [{ re: /^\/(?:free-)?([\w-]+?)-font(?:-free-download)?\/$/, by: 'name' }, { re: /^\/download\/[\w-]+\/$/ }, { re: /^\/download\/[\w-]+\/\?wpdmdl=\d+&ind=\d+&refresh=\w+&filename=[^&]+$/ }] }),
  chainSource({ id: 'm70', label: 'allfreefonts.co', origin: 'https://www.allfreefonts.co', hosts: ['www.allfreefonts.co', 'allfreefonts.co'], scripts: ['latin'], group: 'latin', sample: 'Lobster', first: (f) => (latinName(f) ? wpSearch(f) : null),
    links: [{ re: /^\/([\w-]+?)-font\/$/, by: 'name' }, { re: /^\/download\/[\w-]+\/$/ }, { re: /^\/download\/[\w-]+\/\?wpdmdl=\d+/ }] }),
  chainSource({ id: 'm71', label: 'dafontfree.co', origin: 'https://www.dafontfree.co', hosts: ['www.dafontfree.co', 'dafontfree.co'], scripts: ['latin'], group: 'latin', sample: 'Pacifico', first: (f) => (latinName(f) ? wpSearch(f) : null),
    links: [{ re: /^\/([\w-]+?)-font\/$/, by: 'name' }, { re: /^\/download\/[\w-]+\/$/ }, { re: /^\/download\/[\w-]+\/\?wpdmdl=\d+/ }] }),
  chainSource({ id: 'm73', label: 'fontfreak.com', origin: 'https://www.fontfreak.com', hosts: ['www.fontfreak.com'], scripts: ['latin'], group: 'latin', sample: 'Yakuza Lobster', first: (f) => (latinName(f) ? `/index.php?p=search&searchtext=${enc(f.trim())}` : null),
    links: [{ re: /^\/font_([\w-]+)\.htm$/, by: 'name', to: (u) => u.replace(/\.htm$/, '.download') }, { re: /^\/fonts\/[a-z0-9]\/[^/]+\.zip$/i }] }),
];
/** A foundry of open display faces: the family's own page (`/<name>`), its release zip on the code host. */
export const LIST_LEAGUE = listSource({ id: 'm75', label: 'theleagueofmoveabletype.com', origin: 'https://www.theleagueofmoveabletype.com', hosts: ['www.theleagueofmoveabletype.com', ...GH_HOSTS], scripts: ['latin'], group: 'latin', sample: 'League Gothic',
  page: (f) => (latinName(f) && kebab(f) ? `/${kebab(f)}` : null), file: /^\/[\w-]+\/[\w-]+\/(?:releases\/download\/[\w.]+\/[\w.-]+\.zip|archive\/master\.zip)$/, fileHosts: ['github.com'], by: 'first' });
/** Old PC fonts (names starting Px437, PxPlus, Ac437…): the pack's newest zip. */
export const LIST_INT10H = listSource({ id: 'm76', label: 'int10h.org', origin: 'https://int10h.org', hosts: ['int10h.org'], scripts: ['latin'], group: 'latin', sample: 'Px437 IBM VGA 8x16',
  page: (f) => (/^\s*(px|ac|mx|bm|web)(437|plus)\b/i.test(f) ? '/oldschool-pc-fonts/download/' : null), file: /oldschool_pc_font_pack_v[\d.]+_linux\.zip$/, by: 'all', newest: true });

/* ---------- Arabic script ---------- */
export const PAGE_ALFONT = site('m77', 'alfont.com', ['alfont.com', 'www.alfont.com'], qs('/?s='), /^\/([\w-]+?)(?:-\d+)?-arabic-font-download\.html$/, /^\/wp-content\/fonts\/.+\.(ttf|otf|zip)$/i, { scripts: ['arabic'], group: 'arabic', sample: 'Janna LT Bold' });
const NAFEES = (f: string): string | null => { const w = f.trim().split(/\s+/); return /^nafees$/i.test(w[0] ?? '') && w.length > 1 ? `nafees${w.slice(1).map((x) => x[0].toUpperCase() + x.slice(1).toLowerCase()).join('')}` : null; };
/** A language-engineering centre's own Urdu families (names starting «Nafees»): the family's page, its zip. */
export const LIST_CLE = listSource({ id: 'm78', label: 'cle.org.pk', origin: 'https://www.cle.org.pk', hosts: ['www.cle.org.pk', 'cle.org.pk'], scripts: ['arabic'], group: 'arabic', sample: 'Nafees Nastaleeq',
  page: (f) => (NAFEES(f) ? `/software/localization/Fonts/${NAFEES(f)}.html` : null), file: /^(?!.*VOLT)[^?]*\.zip$/i, by: 'first' });
/** A project's release feed (names starting «PakType»): the newest release zip. */
export const INDEX_PAKTYPE: IndexSourceDef = {
  kind: 'index', id: 'm79', label: 'sourceforge.net/projects/paktype', origin: 'https://sourceforge.net', hosts: ['sourceforge.net', 'downloads.sourceforge.net', 'master.dl.sourceforge.net'], scripts: ['arabic'], group: 'arabic', sample: 'PakType Naskh Basic', steps: 1,
  first: (f) => (/^\s*paktype\b/i.test(f) ? '/projects/paktype/rss?path=/' : null),
  step: (a) => { const m = a.status === 200 ? /<link>(https:\/\/sourceforge\.net\/projects\/paktype\/files\/PakType-Release-[\d-]+\.zip\/download)<\/link>/.exec(a.body) : null; return m ? { files: [m[1]] } : null; },
};
const KURD: Record<string, string> = { rabar: 'rabar-kurdish-unicode-fonts', unikurd: 'unikurd-kurdish-fonts', uniqaidar: 'uniqaidar-kurdish-fonts', unisalar: 'unisalar-kurdish-fonts', unimahan: 'unimahan-kurdish-unicode-fonts', sirwan: 'sirwan-kurdish-unicode-fonts', nizar: 'nizar-kurdish-unicode-fonts', abd: 'abd-kurdish-unicode-fonts', sarchia: 'sarchia-fonts', shasenem: 'shasenem-fonts', speda: 'speda-tv-fonts', rudaw: 'rudaw-fonts', nrt: 'nrt-tv-fonts', kurdistan: 'kurdistan-24-fonts' };
/** Kurdish fonts by collection (the family's first word): the collection page (a panel per font, titled), the font's
 *  page, its download page, the file named in that page's refresh (read, never waited for). */
export const INDEX_KURD: IndexSourceDef = {
  kind: 'index', id: 'm80', label: 'kurdfonts.com', origin: 'https://www.kurdfonts.com', hosts: ['www.kurdfonts.com'], scripts: ['arabic'], group: 'arabic', sample: 'Shasenem Kurd', steps: 4,
  first: (f) => { const w = (f.trim().split(/[\s_-]+/)[0] ?? '').toLowerCase(); return KURD[w] ? `/browse/${KURD[w]}` : null; },
  step: (a, family, n, url) => {
    if (a.status !== 200) return null;
    if (n === 0) { for (const part of a.body.split(/class="panel-title"/).slice(1)) { const title = /^[^>]*>([^<]+)</.exec(part)?.[1]?.trim() ?? ''; const id = /\/font-info\/(\d+)/.exec(part)?.[1]; if (id && namedAs(title, family)) return { next: `/font-info/${id}` }; } return null; }
    const re = n === 1 ? /^\/download\/\d+\/[0-9a-f]{32}$/ : /^\/dl\/tmp\/\d+\/[\w.-]+\.(ttf|otf|zip)$/i;
    const l = linksOn(a.body, url, ['www.kurdfonts.com']).find((x) => re.test(new URL(x.url).pathname)); return l ? (n === 1 ? { next: l.url } : { files: [l.url] }) : null;
  },
};
/** A Kurdish IT group's own families: one archive for all (names starting «Unikurd», or K and a capital). */
export const DIRECT_KURDIT: IndexSourceDef = {
  kind: 'index', id: 'm81', label: 'kurditgroup.org', origin: 'https://www.kurditgroup.org', hosts: ['www.kurditgroup.org', 'kurditgroup.org'], scripts: ['arabic'], group: 'arabic', sample: 'Unikurd Web', first: () => null, step: () => null,
  direct: (f) => (normFamily(f) === 'unikurdweb' ? { files: ['/files/unikurdweb.zip'] } : /^\s*([Uu]nikurd|UNIKURD|K[A-Z][a-z]+)/.test(f) ? { files: ['/files/unikurd_fonts.zip'] } : null),
};
/** Uyghur families (names starting «UKIJ»): one page lists every file by its family's name. */
export const LIST_UKIJ = listSource({ id: 'm82', label: 'ukij.org', origin: 'https://ukij.org', hosts: ['ukij.org', 'www.ukij.org'], scripts: ['arabic'], group: 'arabic', sample: 'UKIJ Tuz',
  page: (f) => (/^\s*ukij\b/i.test(f) ? '/fonts/' : null), file: /\/fonts\/fonts\/[\w-]+\.ttf$/, by: 'text' });

/* ---------- Japanese, Korean, Chinese ---------- */
const cjk = { scripts: ['cjk'] as Script[], group: 'cjk' as Group };
const IPA_KIND: Record<string, string> = { g: 'Gothic', m: 'Mincho', gp: 'PGothic', mp: 'PMincho' };
const table = (t: Record<string, string>) => (f: string): string | null => t[normFamily(f)] ?? null;
export const CJK_SOURCES: SourceDef[] = [
  listSource({ id: 'm83', label: 'moji-waku.com', origin: 'https://moji-waku.com', hosts: ['moji-waku.com'], ...cjk, sample: 'Mamelon', page: (f) => (latinName(f) ? '/' : null), via: /^\/[a-z0-9]+\/$/, viaBy: 'prefix', file: /\/download\/(?![\w-]*_woff)[\w-]+\.zip$/, by: 'all', max: 3 }),
  listSource({ id: 'm84', label: 'modi.jpn.org', origin: 'https://modi.jpn.org', hosts: ['modi.jpn.org'], ...cjk, sample: 'Irohamaru', page: (f) => (latinName(f) ? '/freefonts.php' : null), via: /^\/font_[\w-]+\.php$/, viaBy: 'prefix', clean: (s) => s.replace(/^font_/, ''), file: /^\/download\/[\w.-]+\.zip$/, by: 'first' }),
  wpJson({ id: 'm86', label: 'logotype.jp', origin: 'https://logotype.jp', hosts: ['logotype.jp'], ...cjk, sample: 'Corporate Logo Rounded', api: (n) => `/wp-json/wp/v2/posts?search=${enc(n.trim())}&_fields=link,title,content&per_page=20`, file: /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[\w-]+\.zip$/, clean: (s) => s.replace(/-ver\d+$/i, '') }),
  wpJson({ id: 'm87', label: 'font.cutegirl.jp', origin: 'https://font.cutegirl.jp', hosts: ['font.cutegirl.jp'], ...cjk, sample: 'JK丸ゴシック', api: (n) => `/wp-json/wp/v2/posts?search=${enc(n.trim())}&_fields=link,title,content`, file: /^\/wp-content\/uploads\/\d{4}\/\d{2}\/[\w-]+\.zip$/ }),
  wpJson({ id: 'm88', label: 'fontopo.com', origin: 'https://fontopo.com', hosts: ['fontopo.com'], ...cjk, sample: 'Hannari', api: (n) => `/?rest_route=/wp/v2/posts&search=${enc(n.trim())}&_fields=id,title,link,content`, file: /^\/fontdata\/[\w.-]+\.zip$/ }),
  listSource({ id: 'm89', label: 'azukifont.com', origin: 'https://azukifont.com', hosts: ['azukifont.com'], ...cjk, sample: 'Azuki', page: (f) => (/^(azuki[pl]?|uzura)$/.test(normFamily(f)) ? `/font/${normFamily(f).startsWith('uzura') ? 'uzura' : 'azuki'}.html` : null), file: /\/font\/\w+\.zip$/, by: 'file', clean: (s) => s.replace(/font([A-Z]?)\d+$/, '$1') }),
  listSource({ id: 'm90', label: 'tanukifont.com', origin: 'https://tanukifont.com', hosts: ['tanukifont.com'], ...cjk, sample: 'TanukiMagic', page: table({ tanukimagic: '/tanuki-permanent-marker/', tanukipermanentmarker: '/tanuki-permanent-marker/', tanugo: '/tanugo/', sango: '/sango/', yojo: '/yojo-font/', tanueikakupop: '/tanuei-kaku-pop/', oshidashimgothic: '/oshidashi-m-gothic/', jiyunotsubasa: '/jiyu-no-tsubasa/' }), file: /^\/download\/[\w.-]+\.zip$/, by: 'first' }),
  listSource({ id: 'm91', label: 'font.sumomo.ne.jp', origin: 'https://font.sumomo.ne.jp', hosts: ['font.sumomo.ne.jp'], ...cjk, sample: 'Keifont', page: table({ keifont: '/font_1.html', kfont: '/font_1.html' }), file: /^\/fontdata-\w+\/[\w.-]+\.zip$/, by: 'first' }),
  listSource({ id: 'm92', label: 'font.gloomy.jp', origin: 'https://font.gloomy.jp', hosts: ['font.gloomy.jp'], ...cjk, sample: 'Honoka Mincho', page: (f) => (/^honoka/.test(normFamily(f)) ? '/' : null), via: /^\/honoka-[\w-]+-dl\.html$/, viaBy: 'file', clean: (s) => s.replace(/-dl$/, ''), file: /^\/dl-font-\w+\/[\w.-]+\.zip$/, by: 'first' }),
  listSource({ id: 'm93', label: 'freefonts.jp', origin: 'https://freefonts.jp', hosts: ['freefonts.jp', 'www.freefonts.jp'], ...cjk, sample: 'Koku Gothic', page: table({ kokugothic: '/font-koku-go.html', kokumincho: '/font-koku-min.html', kokumarumincho: '/font-koku-marumin.html', unei: '/un-ei.html' }), file: /^\/dl_\w+\/[\w.-]+\.zip$/, by: 'first' }),
  listSource({ id: 'm94', label: 'littlelimit.net', origin: 'https://littlelimit.net', hosts: ['littlelimit.net'], ...cjk, sample: 'Misaki Gothic', page: (f) => { const n = normFamily(f); return /^misaki/.test(n) ? '/misaki.htm' : /^(k8x12|k12x8|k6x8)/.test(n) ? `/${/^(k8x12|k12x8|k6x8)/.exec(n)![1]}.htm` : null; }, file: /^\/arc\/\w+\/\w+_ttf_[\d-]+[a-z]?\.zip$/, by: 'first' }),
  listSource({ id: 'm95', label: 'vlgothic.dicey.org', origin: 'https://vlgothic.dicey.org', hosts: ['vlgothic.dicey.org'], ...cjk, sample: 'VL Gothic', page: (f) => (/^vlp?gothic$/.test(normFamily(f)) ? '/' : null), file: /^\/releases\/VLGothic-\d+\.zip$/, by: 'all', newest: true }),
  listSource({ id: 'm96', label: 'hicchicc.github.io', origin: 'https://hicchicc.github.io', hosts: ['hicchicc.github.io'], ...cjk, sample: 'x12y16pxMaruMonica', page: (f) => (/^\s*x\d+y\d+px/i.test(f) ? '/00ff/' : null), file: /^\/00ff\/[\w.-]+\.ttf$/, by: 'file' }),
  listSource({ id: 'm97', label: 'hangeul.naver.com', origin: 'https://hangeul.naver.com', hosts: ['hangeul.naver.com', 'hangeul.pstatic.net'], ...cjk, sample: 'NanumGothic', page: (f) => (/^(nanum|maruburi)/.test(normFamily(f)) ? '/fonts/search?f=nanum' : null), file: /^\/(?:0\/hangeul\/\d+\/zip_v2|hangeul_static\/webfont\/(?:zips|clova))\/[\w-]+\.(zip|ttf)$/i, by: 'file' }),
  listSource({ id: 'm98', label: 'moji.or.jp (IPA)', origin: 'https://moji.or.jp', hosts: ['moji.or.jp'], ...cjk, sample: 'IPAexGothic', page: (f) => { const n = normFamily(f); return /^ipaex/.test(n) ? '/ipafont/ipaex00401/' : /^ipap?(gothic|mincho)/.test(n) ? '/ipafont/ipa00303/' : null; },
    file: /\/wp-content\/ipafont\/[\w/]+\.zip$/, by: 'file', clean: (s) => { const m = /^ipa(ex)?([gm]p?)\d+$/i.exec(s); const k = m ? IPA_KIND[m[2].toLowerCase()] : undefined; return m && k ? `IPA${m[1] ? 'ex' : ''}${k}` : s; } }),
  listSource({ id: 'm99', label: 'seoul.go.kr', origin: 'https://www.seoul.go.kr', hosts: ['www.seoul.go.kr'], ...cjk, sample: 'Seoul Hangang', page: (f) => (/^seoul(hangang|namsan|alrim)/.test(normFamily(f)) ? '/seoul/seoulFont/fontDwonSeoul.do' : null), file: /^\/upload\/seoul\/font\/\w+\.zip$/, by: 'first' }),
  listSource({ id: 'm100', label: 'kopus.org', origin: 'https://www.kopus.org', hosts: ['www.kopus.org'], ...cjk, sample: 'KoPubWorld Dotum', page: (f) => (/^kopub/.test(normFamily(f)) ? '/biz-electronic-font2/' : null), file: /\/wp-content\/uploads\/\d{4}\/\d{2}\/KOPUBWORLD_TTF_FONTS\d*\.zip$/, by: 'all', newest: true }),
  listSource({ id: 'm101', label: 'jeju.go.kr', origin: 'https://www.jeju.go.kr', hosts: ['www.jeju.go.kr'], ...cjk, sample: 'Jeju Gothic', page: (f) => (/^jeju/.test(normFamily(f)) ? '/jeju/symbol/font/infor.htm' : null), file: /^\/download\.htm\?act=download&seq=\d+&no=\d+$/, by: 'all', max: 3 }),
  listSource({ id: 'm102', label: 'maplestory.nexon.com', origin: 'https://maplestory.nexon.com', hosts: ['maplestory.nexon.com', 'ssl.nexon.com'], ...cjk, sample: 'Maplestory', page: (f) => (/^maplestory/.test(normFamily(f)) ? '/Media/Font' : null), file: /^\/s2\/Game\/Maplestory\/[\w/]+\/MaplestoryFont_TTF\.zip$/, fileHosts: ['ssl.nexon.com'], by: 'first' }),
  site('m104', 'font.zip', ['font.zip', 'fonts.zip', '75dfd7aa8068a55e2af69ac1a35b3a51.r2.cloudflarestorage.com'], qs('/?q='), /^\/([a-z0-9-]+)$/, /^\/rails\/active_storage\/blobs\/redirect\/[\w=-]+--[0-9a-f]+\/[\w.-]+\.zip$/, { sample: 'Bebas Neue', fileHosts: ['font.zip'] }),
];

/* ---------- other scripts ---------- */
const GFS_PAGES = ['16th_century', '18th_century', '19th_century', '20th_21st_century', 'majuscule', 'Math', 'TeX'];
const oth = (sc: Script[]) => ({ scripts: sc, group: 'other' as Group });
export const OTHER_SOURCES: SourceDef[] = [
  listSource({ id: 'm105', label: 'software.sil.org', origin: 'https://software.sil.org', hosts: ['software.sil.org'], ...oth(['latin', 'arabic', 'other']), sample: 'Charis SIL', page: (f) => { const w = (f.trim().split(/\s+/)[0] ?? '').toLowerCase(); return /^[a-z]{3,}$/.test(w) ? `/${w}/download/` : null; }, file: /^\/downloads\/r\/\w+\/[\w-]+-[\d.]+\.zip$/, by: 'file', clean: (s) => s.replace(/-[\d.]+$/, ''), name: (f) => f.replace(/\s+sil\s*$/i, '') }),
  { kind: 'index', id: 'm106', label: 'greekfontsociety-gfs.gr', origin: 'https://www.greekfontsociety-gfs.gr', hosts: ['www.greekfontsociety-gfs.gr'], ...oth(['greek', 'latin']), sample: 'GFS Didot', steps: 7,
    first: (f) => (/^\s*gfs\s+\S/i.test(f) ? `/typefaces/${GFS_PAGES[0]}` : null),
    step: (a, family, n) => { if (a.status !== 200) return null; for (const m of a.body.matchAll(/\bfor="(GFS_[\w]+\.zip)"/g)) if (same(stemOf(m[1]), family)) return { files: [`/_assets/fonts/${m[1]}`] }; return n + 1 < GFS_PAGES.length ? { next: `/typefaces/${GFS_PAGES[n + 1]}` } : null; } } satisfies IndexSourceDef,
  listSource({ id: 'm107', label: 'ffont.ru', origin: 'https://ffont.ru', hosts: ['ffont.ru'], ...oth(['cyrillic', 'latin']), sample: 'Ametist', page: (f) => (latinName(f) && kebab(f) ? `/font/${kebab(f)}` : null), file: /^\/upls\/fonts\/[\w.-]+\.(ttf|otf)$/, by: 'first' }),
  { kind: 'index', id: 'm108', label: 'shriftik.ru', origin: 'https://shriftik.ru', hosts: ['shriftik.ru', 'beflisarooroume.begetcdn.cloud'], ...oth(['cyrillic', 'latin']), sample: 'PT Sans', steps: 1,
    first: (f) => (normFamily(f) ? `/api/v3/fonts?q=${enc(f.trim())}` : null),
    step: (a, family) => { const j = json(a.body); const it = isObj(j) ? objs(j.items).find((x) => same(x.name, family) && typeof x.slug === 'string' && /^[\w-]+$/.test(x.slug as string) && isObj(x.availability) && x.availability.downloadable === true) : null; return a.status === 200 && it ? { files: [`/api/v3/fonts/${it.slug as string}/download`] } : null; } } satisfies IndexSourceDef,
  site('m109', 'fonts.ge', ['fonts.ge'], (n) => `/?q=${plus(n)}&lang=en`,
    (html, family, base) => { for (const m of html.matchAll(/<a\b[^>]*class="font-name"[^>]*href="(font\/\d+\/[\w-]+)"[^>]*>([^<]+)<\/a>/g)) if (namedAs(m[2].trim(), family)) return new URL(`/${m[1]}`, base).href; return null; },
    (html, base) => { const m = /href="\/?(download\/\d+)"/.exec(html); return m ? new URL(`/${m[1]}`, base).href : null; }, { scripts: ['other', 'latin'], group: 'other', sample: 'BPG Arial Web 2021' }),
  listSource({ id: 'm110', label: 'omicronlab.com', origin: 'https://www.omicronlab.com', hosts: ['www.omicronlab.com'], ...oth(['indic']), sample: 'Kalpurush', page: (f) => (latinName(f) ? '/bangla-fonts.html' : null), file: /^\/download\/fonts\/(?![\w.-]*ansi)[\w.-]+\.ttf$/i, by: 'file', clean: (s) => s.replace(/_[\d-]+$/, '') }),
  listSource({ id: 'm111', label: 'smc.org.in', origin: 'https://smc.org.in', hosts: ['smc.org.in'], ...oth(['indic']), sample: 'Gayathri', page: (f) => (latinName(f) ? '/fonts/' : null), file: /^\/downloads\/fonts\/[\w-]+\/[\w-]+\.(zip|ttf)$/, by: 'file' }),
  { kind: 'index', id: 'm112', label: 'hebrewfonts.org', origin: 'https://hebrewfonts.org', hosts: ['hebrewfonts.org'], ...oth(['hebrew', 'latin']), sample: 'Shofar', steps: 3,
    first: (f) => (latinName(f) && kebab(f) ? `/${kebab(f)}-regular.html` : null),
    step: (a, family, n, url) => {
      const onPage = /\/[\w-]+\.html$/.test(new URL(url).pathname); const h1 = /<h1[^>]*>([^<]+)</.exec(a.body)?.[1] ?? '';
      if (a.status === 200 && onPage && normFamily(h1).startsWith(normFamily(family))) { const m = /href="\/?(download\.php\?id=\d+)"/.exec(a.body); return m ? { files: [`/${m[1]}`] } : null; }
      return n === 0 ? { next: `/${kebab(family)}-medium.html` } : n === 1 ? { next: `/${kebab(family)}.html` } : null;
    } } satisfies IndexSourceDef,
  listSource({ id: 'm113', label: 'linux.thai.net', origin: 'https://linux.thai.net', hosts: ['linux.thai.net'], ...oth(['thai', 'latin']), sample: 'Garuda', page: (f) => (/^(garuda|kinnari|laksaman|loma|norasi|purisa|sawasdee|tlwg\w*|umpush|waree|kara)$/.test(normFamily(f)) ? '/pub/thailinux/software/fonts-tlwg/fonts/' : null), file: /\/ttf-tlwg-[\d.]+\.zip$/, by: 'all', newest: true }),
  { kind: 'index', id: 'm114', label: 'burmalibrary.org', origin: 'https://www.burmalibrary.org', hosts: ['www.burmalibrary.org'], ...oth(['other']), sample: 'Zawgyi-One', first: () => null, step: () => null,
    direct: (f) => (/^(zawgyione|myanmar3)$/.test(normFamily(f)) ? { files: ['/sites/burmalibrary.org/files/uploads/burmalibrary-fonts.zip'] } : null) } satisfies IndexSourceDef,
  site('m115', 'tamilfont.net', ['tamilfont.net', 'cdn-0.tamilfont.net'], qs('/?s='), /^\/([\w-]+)-font\/?$/, /^\/wp-content\/uploads\/[\w.-]+\.zip$/, { fileHosts: ['cdn-0.tamilfont.net'], scripts: ['indic'], group: 'other', sample: 'Baamini' }),
  { kind: 'index', id: 'm116', label: 'tunera.xyz', origin: 'https://www.tunera.xyz', hosts: ['www.tunera.xyz', 'codeberg.org'], ...oth(['latin']), group: 'latin', sample: 'Brassia', steps: 1,
    first: (f) => (latinName(f) ? '/' : null),
    step: (a, family, _n, url) => { const l = linksOn(a.body, url, ['codeberg.org']).find((x) => { const m = /^\/[\w-]+\/([\w-]+)\/archive\/(master|main)\.zip$/.exec(new URL(x.url).pathname); return !!m && same(m[1], family); }); return a.status === 200 && l ? { files: [l.url] } : null; } } satisfies IndexSourceDef,
  listSource({ id: 'm117', label: 'fonderie.download', origin: 'https://fonderie.download', hosts: ['fonderie.download'], ...oth(['latin']), group: 'latin', sample: 'Beast', page: (f) => { const n = alnum(f.replace(/^\s*fd\s+/i, '')); return latinName(f) && n ? `/${n}.html` : null; }, file: /^\/downloads\/FD_(?!allthefonts)[\w-]+\.zip$/i, by: 'first' }),
  { kind: 'index', id: 'm118', label: 'luciole-vision.com', origin: 'https://www.luciole-vision.com', hosts: ['www.luciole-vision.com'], ...oth(['latin', 'greek']), group: 'latin', sample: 'Luciole', first: () => null, step: () => null, direct: (f) => (normFamily(f) === 'luciole' ? { files: ['/fonts/Luciole.zip'] } : null) } satisfies IndexSourceDef,
  listSource({ id: 'm119', label: 'unifoundry.com', origin: 'https://unifoundry.com', hosts: ['unifoundry.com'], ...oth(['other', 'latin', 'cjk']), sample: 'Unifont', page: (f) => (/^unifont/.test(normFamily(f)) ? '/unifont/index.html' : null), file: /\/pub\/unifont\/unifont-[\d.]+\/font-builds\/unifont(?:_upper|_csur|_jp)?-[\d.]+\.otf$/, by: 'file', clean: (s) => s.replace(/-[\d.]+$/, '') }),
  { kind: 'index', id: 'm120', label: 'evertype.com', origin: 'https://www.evertype.com', hosts: ['www.evertype.com'], ...oth(['other', 'latin']), sample: 'Everson Mono', first: () => null, step: () => null, direct: (f) => (normFamily(f) === 'eversonmono' ? { files: ['/emono/evermono.zip'] } : null) } satisfies IndexSourceDef,
];

/** The default order (the user may reorder them; a catalogue of split files is still asked last). */
export const SOURCES: SourceDef[] = [
  // every script: the open catalogue and its routes, then the other open catalogues
  INDEX_GF, INDEX_GFDL, INDEX_GWFH, CSS_GF, INDEX_EXPO_UNPKG, INDEX_EXPO_JSD, INDEX_EXPO_ESM, ...GF_MIRRORS, CSS_LOLI, CSS_FONTIM, CSS_GCN, CSS_ABY,
  INDEX_LFF, INDEX_NOTO, INDEX_NOTO_RAW, INDEX_BREW, INDEX_NPM_JSD, INDEX_NPM_UNPKG, INDEX_DEBSRC, INDEX_DEBPKG, INDEX_ADOBE_RAW, ...CDNJS,
  // Arabic script
  INDEX_KF, SOURCE_1, GH_ALIF, GH_RASTI, GH_AMIN, GH_FARSIWEB, PAGE_ALFONT, LIST_CLE, INDEX_PAKTYPE, INDEX_KURD, DIRECT_KURDIT, LIST_UKIJ,
  // Latin: catalogues and foundries, then the sites
  INDEX_FQ, INDEX_FS, INDEX_FL, GH_LEAGUE, GH_PROJECTS, INDEX_NERD, INDEX_SCOOP, INDEX_FONTIST, INDEX_GETGO, CTAN_A, CTAN_B, FORGE_VELV, FORGE_BBB, FORGE_OSP, LIST_GUST, LIST_LEAGUE, LIST_INT10H,
  PAGE_DF, PAGE_OF, PAGE_FE, PAGE_OW, ...PAGE_SITES, ...CHAIN_SITES,
  // Chinese, Japanese, Korean; other scripts
  INDEX_RELEASES, ...CJK_SOURCES, DIRECT_GNU, ...OTHER_SOURCES,
  CATALOGUE_1,
];
