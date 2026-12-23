// One online font source, as data: where it lives (its hosts — the only ones ever contacted for it), the shape of
// its search address, how a result and a file are picked from its pages. No
// pipeline code here: the fetcher (fetcher.ts) walks every source the same way. Adding a source = one definition in
// sources.ts and one stub-server test.
import { normFamily } from './normalise';
import { bestMatch, isMatch } from './match';

/** A source of one of three kinds: a site's pages (search page → font page → file), an open catalogue's JSON index
 *  (split files per script), or a site's own index read step by step (whole files or archives). */
export type SourceDef = PageSourceDef | CatalogueSourceDef | IndexSourceDef;

/** What every source has: its id, its name in lists, where it lives. */
interface SourceBase {
  /** Stable id (settings keep the order and the on/off by it). */
  id: string;
  /** The name in lists: the source's own host name (written here only, never in the strings files). */
  label: string;
  /** Scheme and host the relative addresses are read against. */
  origin: string;
  /** Every host this source may be reached on (the allow-list; a redirect anywhere else is refused). */
  hosts: string[];
  /** The scripts its fonts are mostly for (shown beside its name in the settings; a family whose lines are in one of
   *  them asks it early — index.ts plan()). */
  scripts?: Script[];
  /** Its section in the settings (unset: by its scripts — groupOf()). */
  group?: Group;
  /** A fixed table of the families it holds: asked only for those, and then first. */
  table?: boolean;
  /** The catalogue it is one way into (several sources may be): once two of them have said it lacks a font, the others
   *  are not asked for it. */
  copyOf?: string;
  /** The address of the list of everything it has (JSON entries with the families' names), small enough to keep on the
   *  device (lists.ts): a name not on it is not asked of it, a search reads it without asking. `allOf`: that list also
   *  holds the whole catalogue of this name (copyOf). */
  all?: string; allOf?: string;
  /** A family it has, asked by the settings' «Test» (only that name is sent). */
  sample?: string;
}
/** The scripts a source is for: 'all' for a catalogue of every script. */
export type Script = 'all' | 'arabic' | 'latin' | 'cjk' | 'cyrillic' | 'greek' | 'hebrew' | 'thai' | 'indic' | 'other';
/** The settings' sections: catalogues of every script; Arabic script; Latin; Chinese, Japanese and Korean; the rest. */
export type Group = 'open' | 'arabic' | 'latin' | 'cjk' | 'other';
export const GROUPS: Group[] = ['open', 'arabic', 'latin', 'cjk', 'other'];
/** A source's section. */
export function groupOf(d: { group?: Group; scripts?: Script[]; kind?: string }): Group {
  if (d.group) return d.group; const sc = d.scripts ?? [];
  if (sc.includes('all') || d.kind === 'catalogue') return 'open';
  if (sc.includes('arabic')) return 'arabic'; if (sc.includes('cjk')) return 'cjk';
  return sc.length && !sc.includes('latin') ? 'other' : 'latin';
}
/** A site walked through its pages. */
export interface PageSourceDef extends SourceBase {
  kind?: 'page';
  /** The search address for a family (relative to `origin`, or absolute on an allowed host); `page` from 1. */
  search(name: string, page: number): string;
  /** Search pages walked at most (1 when unset). */
  pages?: number;
  /** The font page of the result whose name is the family, or null. */
  pickResult(html: string, family: string, base: string): string | null;
  /** The file (font or archive) linked on a font page, or null. */
  pickFile(html: string, base: string): string | null;
}
/** An open catalogue with a JSON index: the families matching a name (a list of entries with `id`, `family`,
 *  `subsets`, `weights`, `styles`, `defSubset`, `type`…), then one entry with its files by weight → style → subset →
 *  format. Only TrueType files are taken. Tried after the page sources unless the user moves it. */
export interface CatalogueSourceDef extends SourceBase {
  kind: 'catalogue';
  /** The list address for a family (relative to `origin`). */
  list(family: string): string;
  /** One entry's address by its id (relative to `origin`). */
  one(id: string): string;
  /** Its files are split per script (one file for Arabic letters, one for Latin…): asked only after every source with
   *  whole files has answered, whatever the order. */
  split?: boolean;
}
/** What a step of an index source makes of one answer: another address to ask (on its hosts), the files to take (fonts
 *  or archives, whole), or nothing for this family. */
export type IndexStep = { next: string } | { files: string[] } | null;
/** A site's own index (JSON or a page with its list in it), read step by step: `first` is asked, each answer (its
 *  status too: a 404 may lead to another place) handed to `step`, which says what to do next. At most `steps` answers
 *  (3 when unset). No check page is opened for it: a refusing answer ends the attempt. */
export interface IndexSourceDef extends SourceBase {
  kind: 'index';
  /** The first address for a family (relative to `origin`, or absolute on an allowed host); null: a name this source
   *  cannot have (nothing is asked). */
  first(family: string): string | null;
  /** The files for a family known without asking anything (relative to `origin`), or null: the steps are walked. */
  direct?(family: string): { files: string[] } | null;
  /** `family`: the name asked of the source (a weight word may be off); `asked`: the name the subtitle wrote; `n`: the
   *  answer's number (0 first); `url`: the address that answered. */
  step(answer: { status: number; body: string }, family: string, n: number, url: string, asked?: string): IndexStep;
  steps?: number;
}

const anchors = (html: string): { href: string; text: string }[] => [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], text: m[2].replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&') }));
const sameOrigin = (href: string, base: string): URL | null => { try { const u = new URL(href, base); return u.origin === new URL(base).origin ? u : null; } catch { return null; } };

/** Helper for definitions: the first link on the same site whose path matches `page` and whose link text, or the
 *  name in its address (`page` taken off), is the family (match.ts: the nearest of them; the file must prove it). */
export function resultByName(html: string, family: string, base: string, page: RegExp): string | null {
  if (!normFamily(family)) return null; const list: { url: string; names: string[] }[] = [];
  for (const a of anchors(html)) {
    const u = sameOrigin(a.href, base); if (!u || !page.test(u.pathname)) continue;
    let slug = u.pathname.split('/').pop() ?? ''; try { slug = decodeURIComponent(slug); } catch { /* as it is */ }
    list.push({ url: u.href, names: [a.text.replace(/\bfont\b/gi, ''), a.text, slug.replace(page, '')] });
  }
  return bestMatch(family, list, (x) => x.names)?.url ?? null;
}
/** Helper for definitions: the first link (quoted or not, or an address in a page's own script text — read, never
 *  run) whose address, read against `base`, is on one of `hosts` and matches `file` (its path and query). */
export function linkOn(html: string, base: string, hosts: string[], file: RegExp): string | null {
  const ok = new Set(hosts.map((x) => x.toLowerCase()));
  for (const m of html.matchAll(/(?:href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+)))|(?:["'](https?:\/\/[^"'\s<>]+)["'])/gi)) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').replace(/&amp;/g, '&'); if (!raw) continue;
    let u: URL; try { u = new URL(raw, base); } catch { continue; }
    if (/^https?:$/.test(u.protocol) && ok.has(u.host.toLowerCase()) && file.test(u.pathname + u.search)) return u.href;
  }
  return null;
}
/** Helper for definitions: the first link on the same site (quoted or not) whose path matches `page`, its first group
 *  (the name in the address) being the family once normalised. */
export function resultBySlug(html: string, family: string, base: string, page: RegExp): string | null {
  if (!normFamily(family)) return null; const list: { url: string; name: string }[] = [];
  for (const m of html.matchAll(/href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)) {
    const u = sameOrigin((m[1] ?? m[2] ?? m[3] ?? '').replace(/&amp;/g, '&'), base); if (!u) continue; const g = page.exec(u.pathname); if (!g?.[1]) continue;
    let slug = g[1]; try { slug = decodeURIComponent(slug); } catch { /* as it is */ }
    u.hash = ''; list.push({ url: u.href, name: slug });
  }
  return bestMatch(family, list, (x) => x.name)?.url ?? null;
}
/** Helper for definitions: the first link on the same site whose path matches `file`. */
export function fileByPath(html: string, base: string, file: RegExp): string | null {
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) { const u = sameOrigin(m[1], base); if (u && file.test(u.pathname)) return u.href; }
  return null;
}

/* ---------- generic shapes: many sources of one shape are one call each (sources.ts) ---------- */
export type Base = Pick<SourceBase, 'id' | 'label' | 'origin' | 'hosts' | 'scripts' | 'group' | 'sample'>;
/** Every address in a page, with its link text when it is a link: hrefs, quoted absolute addresses, data-…-url
 *  attributes, a meta refresh's address and CSS url(…) — read as text, never run. On `hosts` only. */
export function linksOn(html: string, base: string, hosts: string[]): { url: string; text: string }[] {
  const ok = new Set(hosts.map((x) => x.toLowerCase())); const out: { url: string; text: string }[] = []; const seen = new Set<string>();
  const add = (raw: string, text: string) => {
    let u: URL; try { u = new URL(raw.replace(/&amp;/g, '&').replace(/\\\//g, '/'), base); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || !ok.has(u.host.toLowerCase())) return; u.hash = '';
    if (seen.has(u.href)) { if (text) { const x = out.find((y) => y.url === u.href); if (x && !x.text) x.text = text; } return; }
    seen.add(u.href); out.push({ url: u.href, text });
  };
  for (const a of anchors(html)) add(a.href, a.text.replace(/\s+/g, ' ').trim());
  for (const m of html.matchAll(/(?:href|data-[\w-]*url)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))|["'](https?:(?:\\?\/){2}[^"'\s<>]+)["']|url\(\s*["']?([^"')\s]+)["']?\s*\)|content\s*=\s*["']\d+\s*;\s*url=([^"']+)["']/gi)) add(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6] ?? '', '');
  return out;
}
/** A file's name in an address, without its folder, query or extension. */
export const stemOf = (url: string): string => { let b = url.split(/[?#]/)[0].replace(/\/+$/, '').split('/').pop() ?? ''; try { b = decodeURIComponent(b); } catch { /* as it is */ } return b.replace(/\.(ttf|otf|ttc|zip|html?|php)$/i, ''); };

/** A site walked through its pages, by the usual helpers: its search address, the font page's address shape (its first
 *  group the name; or `byText`: the link's text is the name), the file's address shape on `fileHosts` (its own hosts
 *  when unset). */
export function pageSite(o: Base & { search: (name: string) => string; result: RegExp | PageSourceDef['pickResult']; byText?: boolean; file: RegExp | PageSourceDef['pickFile']; fileHosts?: string[] }): PageSourceDef {
  const res = o.result; const file = o.file;
  return {
    id: o.id, label: o.label, origin: o.origin, hosts: o.hosts, scripts: o.scripts, group: o.group, sample: o.sample,
    search: (name) => o.search(name),
    pickResult: typeof res === 'function' ? res : (html, family, base) => (o.byText ? resultByName(html, family, base, res) : resultBySlug(html, family, base, res) ?? resultByName(html, family, base, res)),
    pickFile: typeof file === 'function' ? file : (html, base) => linkOn(html, base, o.fileHosts ?? [new URL(base).host, ...o.hosts], file),
  };
}
/** A link's name in its address (its first group) or its text, compared with the family: generic words (font, free,
 *  download, family — and «font», «download» in Chinese, Japanese and Korean) set aside too. */
export function namedAs(name: string, family: string): boolean {
  if (!normFamily(family)) return false; let n = name; try { n = decodeURIComponent(n); } catch { /* as it is */ }
  return isMatch(family, n) || isMatch(family, n.replace(/\b(fonts?|free|download|family|style|regular)\b|字体|字體|下载|下載|フォント|폰트/gi, ' '));
}
/** A walk of links: `first` asked, then at each answer the link matching `links[n]` (on its hosts; named as the family
 *  by its first group — 'slug' —, its text — 'text' —, either — 'name' — or any — 'any'), `to` turning it into the
 *  next address; the last step's links are the files. */
export function chainSource(o: Base & { first: (family: string) => string | null; links: { re: RegExp; by?: 'slug' | 'text' | 'name' | 'any'; hosts?: string[]; to?: (url: string, m: RegExpExecArray) => string }[]; files?: number }): IndexSourceDef {
  return {
    kind: 'index', id: o.id, label: o.label, origin: o.origin, hosts: o.hosts, scripts: o.scripts, group: o.group, sample: o.sample, steps: o.links.length,
    first: (f) => o.first(f),
    step: (a, family, n, url) => {
      const L = o.links[n]; if (!L || a.status !== 200) return null;
      const hits: string[] = [];
      for (const l of linksOn(a.body, url, L.hosts ?? [new URL(url).host, ...o.hosts])) {
        let u: URL; try { u = new URL(l.url); } catch { continue; } const m = L.re.exec(u.pathname + u.search); if (!m) continue;
        const by = L.by ?? 'any'; const slug = m[1] ?? '';
        if (by !== 'any' && !((by === 'slug' || by === 'name') && slug && namedAs(slug, family)) && !((by === 'text' || by === 'name') && l.text && namedAs(l.text, family))) continue;
        hits.push(L.to ? L.to(u.href, m) : u.href);
      }
      if (!hits.length) return null;
      return n === o.links.length - 1 ? { files: [...new Set(hits)].slice(0, o.files ?? 1) } : { next: hits[0] };
    },
  };
}
/** A blog's own JSON search (`api(name)`: its posts with their rendered content): the archives linked in a post whose
 *  title (or the name in 「…」 in it) or the file's own name is the family. */
export function wpJson(o: Base & { api: (name: string) => string; file: RegExp; clean?: (stem: string) => string }): IndexSourceDef {
  const clean = o.clean ?? ((x: string) => x);
  return {
    kind: 'index', id: o.id, label: o.label, origin: o.origin, hosts: o.hosts, scripts: o.scripts, group: o.group, sample: o.sample, steps: 1,
    first: (f) => (normFamily(f) ? o.api(f) : null),
    step: (a, family, _n, url) => {
      let j: unknown; try { j = JSON.parse(a.body); } catch { return null; } if (a.status !== 200 || !Array.isArray(j)) return null;
      const out: string[] = [];
      for (const p of j) {
        if (!p || typeof p !== 'object') continue; const post = p as { link?: unknown; title?: { rendered?: unknown }; content?: { rendered?: unknown } };
        const html = typeof post.content?.rendered === 'string' ? post.content.rendered : ''; const title = typeof post.title?.rendered === 'string' ? post.title.rendered.replace(/<[^>]+>/g, '') : '';
        const base = typeof post.link === 'string' && /^https?:/.test(post.link) ? post.link : url;
        const byTitle = !!title && (namedAs(title, family) || [...title.matchAll(/「([^」]+)」/g)].some((m) => namedAs(m[1], family)));
        for (const l of linksOn(html, base, [new URL(url).host, ...o.hosts])) { const u = new URL(l.url); if (o.file.test(u.pathname) && (byTitle || namedAs(clean(stemOf(l.url)), family))) out.push(l.url); }
      }
      const ver = (u: string) => Number(/ver(\d+)/i.exec(u)?.[1] ?? 0); const top = Math.max(0, ...out.map(ver));
      const files = [...new Set(out.filter((u) => ver(u) === top))]; return files.length ? { files: files.slice(0, 4) } : null;
    },
  };
}
/** Which links of a list page are the family's: 'file' — the file's name is the family (once `clean`ed);
 *  'text' — the link's text is; 'name' — either; 'prefix' — the file's (or folder's) name starts the family; 'first' — the first file (a page of one family); 'all' — every file
 *  (an archive of several families: the fetcher keeps only the faces whose own name is the one asked). */
export type ListMatch = 'file' | 'text' | 'name' | 'prefix' | 'first' | 'all';
/** A site's own list page (or a page per family reached from it), read for the files: `page` — the first address for a
 *  family, or null when it cannot be one of this site's (nothing asked); `via` — on the first page, the link to the
 *  family's own page (matched by its name, as `viaBy`); then the files matching `file` on `fileHosts`, chosen by `by`.
 *  `newest`: of several matching, the one with the highest version in its name. */
export function listSource(o: Base & { page: (family: string) => string | null; via?: RegExp; viaBy?: ListMatch; file: RegExp; fileHosts?: string[]; by: ListMatch; clean?: (stem: string) => string; name?: (family: string) => string; newest?: boolean; max?: number }): IndexSourceDef {
  const clean = o.clean ?? ((s: string) => s);
  const fits = (l: { url: string; text: string }, family: string, by: ListMatch): boolean => {
    const q = o.name ? o.name(family) : family; const f = normFamily(q); if (!f) return false; if (by === 'first' || by === 'all') return true;
    const byFile = isMatch(q, clean(stemOf(l.url))); const byText = !!l.text && (isMatch(q, l.text) || isMatch(q, l.text.replace(/\b(font|fonts|download)\b/gi, '')));
    const st = normFamily(clean(stemOf(l.url)));
    return by === 'file' ? byFile : by === 'text' ? byText : by === 'name' ? byFile || byText : by === 'prefix' ? st.length >= 3 && f.startsWith(st) : true;
  };
  const ver = (u: string): number[] => (stemOf(u).match(/\d+/g) ?? []).map(Number);
  const cmp = (a: number[], b: number[]): number => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; } return 0; };
  return {
    kind: 'index', id: o.id, label: o.label, origin: o.origin, hosts: o.hosts, scripts: o.scripts, group: o.group, sample: o.sample,
    first: (family) => o.page(family), steps: o.via ? 2 : 1,
    step: (a, family, n, url) => {
      if (a.status !== 200) return null;
      if (o.via && n === 0) {
        const own = new URL(url).host; const hit = linksOn(a.body, url, [own, ...o.hosts]).find((l) => { try { return o.via!.test(new URL(l.url).pathname + new URL(l.url).search) && fits(l, family, o.viaBy ?? 'name'); } catch { return false; } });
        return hit ? { next: hit.url } : null;
      }
      const own = new URL(url).host;
      let files = linksOn(a.body, url, o.fileHosts ?? [own, ...o.hosts]).filter((l) => { try { const u = new URL(l.url); return o.file.test(u.pathname + u.search); } catch { return false; } }).filter((l) => fits(l, family, o.by));
      if (o.newest && files.length > 1) files = [[...files].sort((x, y) => cmp(ver(y.url), ver(x.url)))[0]];
      if (o.by === 'first') files = files.slice(0, 1);
      return files.length ? { files: files.slice(0, o.max ?? 6).map((l) => l.url.replace(/^http:/, 'https:')) } : null;
    },
  };
}
