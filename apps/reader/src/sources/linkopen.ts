// A link shared to the app or pasted into its search: the page it names opened in the source that has it — a
// novel of an added extension (by the extension's site), a Shamela book (at its page), an Internet Archive item
// — a book's own file (offered for downloading), a catalogue's feed (opened in the catalogues) — or, for a link no
// source knows, the app's browser on it. As LNReader does: the link's address without its
// query, an extension chosen only when it alone has the site.
import { listRepos, installedItems, type Repo } from './repos';
import { sourceIdOf } from './ext/source';
import { detectFormat } from '../formats/detect';
/** (A link with a bare «%» in it is still a link.) */
const decoded = (s: string): string => { try { return decodeURIComponent(s); } catch { return s; } };

export type LinkTarget = { route: string } | { browser: string } | { file: string };
/** Whether an address is that of a book's file, by its last part (a page, a picture, a project's README aside; and the
 *  page about a file: a wiki's «File:Old_Map.pdf», a project's /blob/). */
const isBookFile = (path: string): boolean => !/\/(blob|wiki)\//i.test(path) && /[^/]\.[a-z0-9]{2,5}$/i.test(path) && !['unknown', 'html', 'image', 'md'].includes(detectFormat(path));

/** The first web address in a text ("Title — https://…" as browsers share it), or null. */
export function linkIn(text: string): string | null {
  const m = /https?:\/\/[^\s<>"'«»]+/i.exec(text);
  if (!m) return null;
  const u = m[0].replace(/[.,;:!?)\]}،؛]+$/, '');
  try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : null; } catch { return null; }
}

const bookRoute = (src: string, id: string) => `/sources/${src}/book/${encodeURIComponent(id)}`;
const trim = (s: string) => s.replace(/\/+$/, '');

/** Where a link leads in the app. `repos` for tests. */
export async function targetOf(link: string, repos?: Repo[]): Promise<LinkTarget> {
  let u: URL; try { u = new URL(link); } catch { return { browser: link }; }
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'shamela.ws') {
    const m = /\/book\/(\d+)(?:\/(\d+))?/.exec(u.pathname);
    if (m) return { route: bookRoute('shamela', m[2] ? `${m[1]}#${m[2]}` : m[1]) };
  }
  if (host === 'archive.org') {
    const m = /^\/(?:details|download|stream)\/([^/?#]+)/.exec(u.pathname);
    if (m) return { route: bookRoute('archive', decoded(m[1])) };
  }
  const bare = trim(u.origin + u.pathname);
  const all = repos ?? await listRepos().catch(() => [] as Repo[]);
  const hits: { id: string; site: string; kind: string }[] = [];
  for (const r of all) {
    if (r.kind === 'folder' || r.kind === 'site') continue;
    for (const i of (repos ? r.items : installedItems(r)).filter((x) => x.runnable && x.site)) {
      // (Its site as given, and with or without "www.": a link copied from a phone may have either.)
      const sites = new Set([trim(i.site), trim(i.site).replace('://www.', '://'), trim(i.site).replace(/:\/\/(?!www\.)/, '://www.')]);
      for (const s of sites) if (bare.startsWith(s) && (bare.length === s.length || bare[s.length] === '/')) { hits.push({ id: sourceIdOf(r, i), site: s, kind: i.kind }); break; }
    }
  }
  // (One extension alone: two for the same site — a copy in another repo — would be a guess.)
  const ids = new Set(hits.map((h) => h.id));
  if (ids.size === 1) {
    const h = hits[0];
    const rest = bare.slice(h.site.length);
    // (LNReader's plugins are given the path after their site, without slashes around it; Mangayomi's the
    // address's own path, with its query.)
    const p = h.kind === 'lnreader' ? rest.replace(/^\/+|\/+$/g, '') : u.pathname + u.search;
    if (p && p !== '/') return { route: bookRoute(h.id, p) };
    return { route: `/sources/${h.id}` };
  }
  if (/\.(opds|atom)$/i.test(u.pathname)) return { route: `/catalog?u=${encodeURIComponent(link)}` };
  return isBookFile(u.pathname) ? { file: link } : { browser: link };
}

/** Shared or pasted text opened: the page its link names (or the app's browser on it), a book's file offered for
 *  downloading, or — no link — its words, with what can be done with them (src/ui/sharedwords.ts). */
export async function openShared(text: string): Promise<void> {
  const { navigate } = await import('../router');
  const link = linkIn(text);
  if (!link) { (await import('../ui/sharedwords')).sharedWordsSheet(text); return; }
  const to = await targetOf(link);
  if ('route' in to) { navigate(to.route); return; }
  if ('file' in to) { await (await import('../ui/fromlink')).fromLinkSheet(to.file); return; }
  const { openBrowser } = await import('./http');
  await openBrowser(to.browser);
}
