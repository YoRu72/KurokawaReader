// One online font source, as data: where it lives (its hosts — the only ones ever contacted for it), the shape of
// its search address, how a result and a file are picked from its pages, and how its licence label is read. No
// pipeline code here: the fetcher (fetcher.ts) walks every source the same way. Adding a source = one definition in
// sources.ts and one stub-server test.
import { normFamily } from './normalise';

/** A font's licence as its source labels it. 'trial' and 'commercial' are skipped unless the user allows them. */
export type Licence = 'free' | 'personal' | 'trial' | 'commercial' | 'unknown';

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
  /** The scripts its fonts are mostly for (shown beside its name in the settings). */
  scripts?: ('arabic' | 'latin')[];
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
  /** The licence label a font page shows. */
  licence?(html: string): Licence;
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
  /** The licence from an entry's `type`. */
  licenceOf(type: unknown): Licence;
  /** Its files are split per script (one file for Arabic letters, one for Latin…): asked only after every source with
   *  whole files has answered, whatever the order. */
  split?: boolean;
}
/** What a step of an index source makes of one answer: another address to ask (on its hosts), the files to take (fonts
 *  or archives, whole), or nothing for this family. */
export type IndexStep = { next: string } | { files: string[]; licence: Licence } | null;
/** A site's own index (JSON or a page with its list in it), read step by step: `first` is asked, each answer (its
 *  status too: a 404 may lead to another place) handed to `step`, which says what to do next. At most `steps` answers
 *  (3 when unset). No check page is opened for it: a refusing answer ends the attempt. */
export interface IndexSourceDef extends SourceBase {
  kind: 'index';
  /** The first address for a family (relative to `origin`, or absolute on an allowed host); null: a name this source
   *  cannot have (nothing is asked). */
  first(family: string): string | null;
  /** The files for a family known without asking anything (relative to `origin`), or null: the steps are walked. */
  direct?(family: string): { files: string[]; licence: Licence } | null;
  /** `family`: the name asked of the source (a weight word may be off); `asked`: the name the subtitle wrote; `n`: the
   *  answer's number (0 first); `url`: the address that answered. */
  step(answer: { status: number; body: string }, family: string, n: number, url: string, asked?: string): IndexStep;
  steps?: number;
}

const anchors = (html: string): { href: string; text: string }[] => [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], text: m[2].replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&') }));
const sameOrigin = (href: string, base: string): URL | null => { try { const u = new URL(href, base); return u.origin === new URL(base).origin ? u : null; } catch { return null; } };

/** Helper for definitions: the first link on the same site whose path matches `page` and whose link text, or the
 *  name in its address (`page` taken off), is the family once normalised. A similar but different name is not taken. */
export function resultByName(html: string, family: string, base: string, page: RegExp): string | null {
  const want = normFamily(family); if (!want) return null;
  for (const a of anchors(html)) {
    const u = sameOrigin(a.href, base); if (!u || !page.test(u.pathname)) continue;
    let slug = u.pathname.split('/').pop() ?? ''; try { slug = decodeURIComponent(slug); } catch { /* as it is */ }
    slug = slug.replace(page, '');
    if (normFamily(slug) === want || normFamily(a.text) === want || normFamily(a.text.replace(/\bfont\b/gi, '')) === want) return u.href;
  }
  return null;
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
/** Helper for definitions: a licence from a source's own licence name (an index's field): open licences and freeware
 *  'free', «personal use» / non-commercial ones 'personal', shareware / demo 'trial', anything else 'unknown'. */
export function licenceFromName(name: unknown): Licence {
  const s = typeof name === 'string' ? name : '';
  if (/non-?commercial|\bNC\b|personal/i.test(s)) return 'personal';
  if (/shareware|demo|trial/i.test(s)) return 'trial';
  if (/commercial\s+(licen[cs]e|only)|paid/i.test(s)) return 'commercial';
  if (/\bOFL\b|open\s+font|\bGPL\b|general\s+public\s+licen[cs]e|\bLGPL\b|apache|\bMIT\b|public\s+domain|\bCC0\b|\bCC[-\s]BY\b|creative\s+commons|freeware|\bUFL\b|ubuntu\s+font|bitstream\s+vera|free\s+for\s+commercial|100\s*%\s*free/i.test(s)) return 'free';
  return 'unknown';
}
/** Helper for definitions: the first link on the same site (quoted or not) whose path matches `page`, its first group
 *  (the name in the address) being the family once normalised. */
export function resultBySlug(html: string, family: string, base: string, page: RegExp): string | null {
  const want = normFamily(family); if (!want) return null;
  for (const m of html.matchAll(/href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)) {
    const u = sameOrigin((m[1] ?? m[2] ?? m[3] ?? '').replace(/&amp;/g, '&'), base); if (!u) continue; const g = page.exec(u.pathname); if (!g?.[1]) continue;
    let slug = g[1]; try { slug = decodeURIComponent(slug); } catch { /* as it is */ }
    if (normFamily(slug) === want) { u.hash = ''; return u.href; }
  }
  return null;
}
/** Helper for definitions: the first link on the same site whose path matches `file`. */
export function fileByPath(html: string, base: string, file: RegExp): string | null {
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) { const u = sameOrigin(m[1], base); if (u && file.test(u.pathname)) return u.href; }
  return null;
}
/** Helper for definitions: a licence label from a page's own words (the first that matches, strictest first). */
export function licenceFromText(html: string): Licence {
  const s = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  if (/\b(trial|demo)\s+(only|version)\b|\bfor\s+trial\s+use\b/i.test(s)) return 'trial';
  if (/\bcommercial\s+(licen[cs]e\s+required|use\s+only|font)\b|\bpaid\s+font\b|\bpurchase\s+(a\s+)?licen[cs]e\b/i.test(s)) return 'commercial';
  if (/\bfree\s+for\s+personal\s+use\b|\bpersonal\s+use\s+only\b|\bnon-?commercial\s+use\b/i.test(s)) return 'personal';
  if (/\b100\s*%\s*free\b|\bfree\s+for\s+commercial\s+use\b|\bpublic\s+domain\b|\bopen\s+font\s+licen[cs]e\b|\bSIL\s+OFL\b/i.test(s)) return 'free';
  return 'unknown';
}
