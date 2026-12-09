// One online font source, as data: where it lives (its hosts — the only ones ever contacted for it), the shape of
// its search address, how a result and a file are picked from its pages, and how its licence label is read. No
// pipeline code here: the fetcher (fetcher.ts) walks every source the same way. Adding a source = one definition in
// sources.ts and one stub-server test.
import { normFamily } from './normalise';

/** A font's licence as its source labels it. 'trial' and 'commercial' are skipped unless the user allows them. */
export type Licence = 'free' | 'personal' | 'trial' | 'commercial' | 'unknown';

/** A source of either kind: a site's pages (search page → font page → file), or an open catalogue's JSON index. */
export type SourceDef = PageSourceDef | CatalogueSourceDef;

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
