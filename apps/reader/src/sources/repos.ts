// Repositories of extensions, as the novel apps keep them: the reader adds a repo (its page on GitHub or
// GitLab, its index file, or the install link an app's wiki offers), the index is fetched and read, and
// its format tells which app it was made for — LNReader's plugins and Mangayomi's JavaScript novel
// extensions run here; the others (Shosetsu's Lua, IReader's and Mihon's APKs, Sora's and Suwatte's iOS
// modules…) are recognised and listed so the reader knows what the repo is. A web folder — a page listing
// files, as servers make for a folder (see folder.ts) — is added the same way and browsed as a source of its
// own. Every repo is a section of its own in Sources; a repo already added — under any of its addresses —
// is refused.
import { addonUrl } from '../repo';
import { db } from '../db';
import { fetchText, request } from './http';
import { isListing, isH5ai, parseListing, folderName, forgetListings, forgetFolder } from './folder';
import { SourceError } from './types';
import { t } from '../i18n';
import { safeDecode } from '../formats/types';

export type RepoKind = 'lnreader' | 'mangayomi' | 'shosetsu' | 'ireader' | 'mihon' | 'sora' | 'suwatte' | 'aidoku' | 'paperback' | 'kotatsu' | 'folder' | 'site' | 'unknown';
export const KIND_APP: Record<RepoKind, string> = { lnreader: 'LNReader', mangayomi: 'Mangayomi', shosetsu: 'Shosetsu', ireader: 'IReader', mihon: 'Mihon / Tachiyomi', sora: 'Sora', suwatte: 'Suwatte', aidoku: 'Aidoku', paperback: 'Paperback', kotatsu: 'Kotatsu', folder: 'Web folder', site: 'Site', unknown: '?' };
/** The kinds whose extensions run in this reader. */
export const RUNNABLE: RepoKind[] = ['lnreader', 'mangayomi'];

export interface ExtItem {
  id: string;             // the plugin's own id (unique within its repo)
  name: string;
  lang: string;           // a language name or code
  site: string;
  version: string;
  icon?: string;
  url: string;            // the code
  kind: RepoKind;
  runnable: boolean;
  note?: string;          // why it does not run here (a Dart extension, a manga source…)
  itemType?: 'novel' | 'manga' | 'anime' | 'other';
  nsfw?: boolean;
  source?: Record<string, unknown>;   // Mangayomi: the source record the extension is given
}
export interface Repo {
  key: string;            // a short stable hash of the index URL
  url: string;            // the index as fetched
  given: string;          // what the reader typed
  name: string;
  kind: RepoKind;
  addedAt: number;
  fetchedAt?: number;
  items: ExtItem[];
  count?: { novel: number; other: number };
  /** Why its last fetch failed (a RepoFailure; see repoErrorText), cleared by the next that succeeds. */
  error?: string;
  /** A web folder's server, when known: h5ai lists its folders through its own API as well as its page. */
  flavor?: 'h5ai' | 'ranobe';
  /** A web folder added from an extension's manifest: the folder's address (the repo's `url` is the manifest). */
  folder?: string;
  /** The manifest's version. */
  version?: string;
  /** The manifest says the site answers only a browser (it sits behind Cloudflare): reached through the app's
   *  own browser from the start, without a refused request first. */
  browser?: boolean;
  /** The manifest asks for its series' genres and tags from AniList (a folder of novels with none of its own). */
  tags?: 'anilist';
  /** One extension added by its own link, not from an index: a repo of one, kept apart. */
  single?: boolean;
}

const META = 'sources:repos';
let cache: Repo[] | null = null;

export async function listRepos(): Promise<Repo[]> {
  if (cache) return cache;
  const stored = (await db.getMeta<Repo[]>(META)) ?? [];
  let moved = false;
  cache = stored.map((r) => { const to = rehomed(r); if (to !== r) moved = true; return to; });
  if (moved) await db.setMeta(META, cache);
  return cache;
}
/** The app's repository moved (and moved back): an extension added from either home's add-on folder (a word like «otl», or the file's
 *  address in the old repository) is fetched from where that folder is now. The key stays, so nothing
 *  installed or kept from it is lost. */
const OLD_ADDON = /^https?:\/\/raw\.githubusercontent\.com\/[^/]+\/(?:KurokawaReader|Kurokawapersonalstuff)\/(?:refs\/heads\/)?[^/]+\/repo\/(.+)$/i;
export function rehomed(r: Repo): Repo {
  const word = hiddenAddress(r.given);
  const old = OLD_ADDON.exec(r.url);
  const url = word ?? (old ? addonUrl(old[1]) : r.url);
  return url === r.url ? r : { ...r, url, error: undefined };
}
async function saveRepos(list: Repo[]): Promise<void> { cache = list; await db.setMeta(META, list); }

/* ---------- addresses ---------- */
/** Addresses known by a word typed in the + sheet. They are shown nowhere: whoever knows the word (or the
 *  address itself) adds the source; nobody else meets it. */
// (Each word stands for an extension kept in the app's repository — its manifest, listed nowhere — added
// like any other: fetched, installed, refreshed from there. Nothing of it is in the app itself.)
const HIDDEN: Record<string, string> = {
  otl: addonUrl('reader/otl.json'),
  ranobe: addonUrl('reader/ranobe.json'),
};
export const hiddenAddress = (given: string): string | undefined => HIDDEN[given.trim().toLowerCase()];

export function hashKey(s: string): string {
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
/** One canonical form of an address, so a repo given twice (with or without a scheme, a trailing slash,
 *  raw.githubusercontent for github.com/…/blob/…) is seen as the same. */
export function normalizeUrl(u: string): string {
  let s = u.trim();
  if (!/^[a-z]+:/i.test(s)) s = 'https://' + s;
  try {
    const url = new URL(s);
    url.hash = '';
    let host = url.host.toLowerCase(); let path = url.pathname.replace(/\/+$/, '').replace(/\/(tree|blob)\//, '/').replace(/\.git$/, '');
    if (host === 'www.github.com') host = 'github.com';
    if (host === 'raw.githubusercontent.com') { host = 'github.com'; path = path.replace(/^\/([^/]+)\/([^/]+)\/refs\/heads\//, '/$1/$2/'); }
    if (host === 'gitlab.com') path = path.replace(/\/-\/raw\//, '/');
    return `${url.protocol}//${host}${path}${url.search}`.toLowerCase();
  } catch { return s.toLowerCase(); }
}

/** Where the index might be, for what the reader gave: the address itself when it is a file, the install
 *  links the apps' wikis offer, and the usual places in a GitHub/GitLab repo. */
export function candidates(given: string): string[] {
  const s = given.trim();
  const out: string[] = [];
  const add = (u: string) => { if (u && !out.includes(u)) out.push(u); };
  // An app's install link (mangayomi://add-repo?novel_url=…, lnreader://repo/add?url=…, shosetsu://…, aidoku://…).
  const m = /^([a-z]+):\/\/(.*)$/i.exec(s);
  if (m && !/^https?$/i.test(m[1])) {
    try {
      const u = new URL('https://x/' + m[2].replace(/^\/+/, ''));
      for (const k of ['novel_url', 'url', 'repo_url', 'manga_url', 'anime_url', 'src', 'repo']) for (const v of u.searchParams.getAll(k)) add(v);
    } catch { /* not a link */ }
    // (The install links sometimes carry the index in the path itself.)
    const direct = /https?:\/\/\S+/.exec(safeDecode(m[2])); if (direct) add(direct[0]);
    return out;
  }
  let url = /^https?:\/\//i.test(s) ? s : 'https://' + s;
  const gh = /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/#?]+)(?:\/(?:tree|blob)\/([^/#?]+)(\/[^#?]*)?)?\/?$/i.exec(url);
  const raw = /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/(?:refs\/heads\/)?([^/]+)(\/.*)?$/i.exec(url);
  const gl = /^https?:\/\/gitlab\.com\/([^/]+)\/([^/#?]+)(?:\/-\/(?:tree|raw|blob)\/([^/#?]+)(\/[^#?]*)?)?\/?$/i.exec(url);
  if (/\.(json|pb|txt)(\?.*)?$/i.test(url) && !gh) { if (/^https?:\/\/(?:www\.)?github\.com\/[^/]+\/[^/]+\/blob\//i.test(url)) url = url.replace(/^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/blob\//i, 'https://raw.githubusercontent.com/$1/$2/'); add(url); return out; }
  if (gh && gh[4] && /\.(json|pb)$/i.test(gh[4])) { add(`https://raw.githubusercontent.com/${gh[1]}/${gh[2].replace(/\.git$/, '')}/${gh[3]}${gh[4]}`); return out; }
  if (gh || raw) {
    const owner = (gh ?? raw)![1], repo = (gh ?? raw)![2].replace(/\.git$/, ''); const branch = (gh ?? raw)![3];
    const base = (b: string) => `https://raw.githubusercontent.com/${owner}/${repo}/${b}`;
    const branches = branch ? [branch] : ['main', 'master'];
    if (!branch && /lnreader/i.test(repo)) branches.unshift('plugins/v3.0.0');
    for (const b of branches) {
      add(`${base(b)}/novel_index.json`); add(`${base(b)}/index.json`);
      add(`${base(b)}/.dist/plugins.min.json`); add(`${base(b)}/plugins.min.json`); add(`${base(b)}/plugins.json`);
      add(`${base(b)}/index.min.json`); add(`${base(b)}/runners.json`); add(`${base(b)}/sources.json`); add(`${base(b)}/modules.json`); add(`${base(b)}/repo.json`);
    }
    if (!branch) { add(`${base('plugins/v3.0.0')}/.dist/plugins.min.json`); add(`${base('plugins/v2.0.0')}/.dist/plugins.min.json`); }
    add(`https://${owner}.github.io/${repo}/index.json`); add(`https://${owner}.github.io/${repo}/novel_index.json`); add(`https://${owner}.github.io/${repo}/index.min.json`);
    return out;
  }
  if (gl) {
    const owner = gl[1], repo = gl[2].replace(/\.git$/, ''); const branches = gl[3] ? [gl[3]] : ['main', 'master', 'dev'];
    for (const b of branches) { add(`https://gitlab.com/${owner}/${repo}/-/raw/${b}/index.json`); add(`https://gitlab.com/${owner}/${repo}/-/raw/${b}/plugins.min.json`); add(`https://gitlab.com/${owner}/${repo}/-/raw/${b}/index.min.json`); }
    return out;
  }
  // A site of its own (repo.shosetsu.app/universe, a Pages site, a folder of books): the address as given — a
  // folder's with its slash, which a server answers without sending it elsewhere first — then the index at the usual names.
  const bare = url.replace(/\/+$/, '');
  if (url.endsWith('/')) add(url);
  add(bare); add(`${bare}/novel_index.json`); add(`${bare}/index.json`); add(`${bare}/plugins.min.json`); add(`${bare}/.dist/plugins.min.json`); add(`${bare}/index.min.json`); add(`${bare}/runners.json`);
  return out;
}

/* ---------- reading an index ---------- */
interface Parsed { kind: RepoKind; name?: string; items: ExtItem[]; count: { novel: number; other: number }; flavor?: 'h5ai' | 'ranobe'; folder?: string; version?: string; browser?: boolean; tags?: 'anilist' }
const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

export function parseIndex(url: string, text: string): Parsed | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  const base = url.replace(/[^/]*$/, '');
  const abs = (u: string) => { if (!u) return ''; try { return new URL(u, base).href; } catch { return u; } };
  // This reader's own: a web folder of books described by a manifest — {"kurokawa": "folder", name, url, server, version,
  // browser} (browser: the site answers only a browser).
  if (data && typeof data === 'object' && !Array.isArray(data) && (data as Record<string, unknown>).kurokawa === 'folder' && typeof (data as Record<string, unknown>).url === 'string') {
    const d = data as Record<string, unknown>;
    const folder = abs(str(d.url)); if (!/^https?:\/\//i.test(folder)) return null;
    return { kind: 'folder', name: str(d.name) || undefined, items: [], count: { novel: 0, other: 0 }, flavor: d.server === 'h5ai' ? 'h5ai' : undefined, folder: folder.endsWith('/') ? folder : `${folder}/`, version: str(d.version) || undefined, browser: d.browser === true || d.via === 'browser' || undefined, tags: d.tags === 'anilist' ? 'anilist' : undefined };
  }
  // A site this reader speaks itself (its API, its account), named by its manifest: {"kurokawa": "site", site, name, url}.
  if (data && typeof data === 'object' && !Array.isArray(data) && (data as Record<string, unknown>).kurokawa === 'site' && typeof (data as Record<string, unknown>).url === 'string') {
    const d = data as Record<string, unknown>; const site = abs(str(d.url)); if (!/^https?:\/\//i.test(site) || d.site !== 'ranobe') return null;
    return { kind: 'site', name: str(d.name) || undefined, items: [], count: { novel: 0, other: 0 }, flavor: 'ranobe', folder: site.replace(/\/+$/, '') + '/', version: str(d.version) || undefined };
  }
  // LNReader: [{id, name, site, lang, version, url, iconUrl}]
  if (Array.isArray(data) && data.length && data.every((e) => e && typeof e === 'object' && typeof (e as Record<string, unknown>).id === 'string' && 'site' in (e as object) && 'url' in (e as object))) {
    const items = (data as Record<string, unknown>[]).map((e): ExtItem => ({ id: str(e.id), name: str(e.name), lang: str(e.lang), site: str(e.site), version: str(e.version), icon: abs(str(e.iconUrl)), url: abs(str(e.url)), kind: 'lnreader', runnable: true, itemType: 'novel' }));
    return { kind: 'lnreader', items, count: { novel: items.length, other: 0 } };
  }
  // Mangayomi: [{name, lang, baseUrl, sourceCodeUrl, itemType (0 manga, 1 anime, 2 novel), sourceCodeLanguage (0 dart, 1 js), …}]
  if (Array.isArray(data) && data.length && data.every((e) => e && typeof e === 'object' && 'baseUrl' in (e as object) && ('sourceCodeUrl' in (e as object) || 'apiUrl' in (e as object)))) {
    const items = (data as Record<string, unknown>[]).map((e): ExtItem => {
      const itemType = Number(e.itemType ?? (e.isManga === false ? 1 : 0)); const js = Number(e.sourceCodeLanguage ?? 0) === 1 || /\.js(\?|$)/i.test(str(e.sourceCodeUrl));
      const type: ExtItem['itemType'] = itemType === 2 ? 'novel' : itemType === 1 ? 'anime' : 'manga';
      const runnable = type === 'novel' && js;
      return { id: str(e.id || `${e.name}-${e.lang}`), name: str(e.name), lang: str(e.lang), site: str(e.baseUrl), version: str(e.version), icon: abs(str(e.iconUrl)), url: abs(str(e.sourceCodeUrl)), kind: 'mangayomi', runnable, itemType: type, nsfw: !!e.isNsfw, note: runnable ? undefined : type !== 'novel' ? 'notNovel' : 'dartExtension', source: e };
    });
    return { kind: 'mangayomi', items, count: { novel: items.filter((i) => i.itemType === 'novel').length, other: items.filter((i) => i.itemType !== 'novel').length } };
  }
  if (data && typeof data === 'object') {
    const o = data as Record<string, unknown>;
    // Shosetsu: {libraries:[…], scripts:[{id, name, fileName, imageURL, lang, ver, libVer}]}
    const scripts = (o.scripts ?? o.extensions) as Record<string, unknown>[] | undefined;
    if (Array.isArray(scripts) && 'libraries' in o) {
      const items = scripts.map((e): ExtItem => ({ id: str(e.id), name: str(e.name), lang: str(e.lang), site: '', version: str(e.ver ?? e.version), icon: abs(str(e.imageURL)), url: abs(`src/${e.lang}/${e.fileName}.lua`), kind: 'shosetsu', runnable: false, note: 'luaExtension', itemType: 'novel' }));
      return { kind: 'shosetsu', name: str(o.name), items, count: { novel: items.length, other: 0 } };
    }
    // Suwatte: {runners:[{id, name, version, …}]}
    if (Array.isArray(o.runners)) {
      const items = (o.runners as Record<string, unknown>[]).map((e): ExtItem => ({ id: str(e.id), name: str(e.name), lang: str(e.lang ?? ''), site: str(e.website ?? ''), version: str(e.version), icon: abs(str(e.thumbnail)), url: abs(str(e.path ?? '')), kind: 'suwatte', runnable: false, note: 'iosModule', itemType: 'other' }));
      return { kind: 'suwatte', name: str(o.name), items, count: { novel: 0, other: items.length } };
    }
    // Aidoku: {sources:[{id, name, lang, version, file, icon, …}]} (or a Mihon-like list under "sources")
    if (Array.isArray(o.sources)) {
      const list = o.sources as Record<string, unknown>[];
      const sora = list.length && list.every((e) => 'scriptUrl' in e || 'sourceName' in e);
      const items = list.map((e): ExtItem => ({ id: str(e.id ?? e.sourceName ?? e.name), name: str(e.sourceName ?? e.name), lang: str(e.language ?? e.lang ?? ''), site: str(e.baseUrl ?? e.website ?? ''), version: str(e.version), icon: abs(str(e.iconUrl ?? e.icon ?? '')), url: abs(str(e.scriptUrl ?? e.file ?? '')), kind: sora ? 'sora' : 'aidoku', runnable: false, note: sora ? 'iosModule' : 'iosModule', itemType: sora ? (/novel|light/i.test(str(e.type)) ? 'novel' : 'other') : 'manga' }));
      return { kind: sora ? 'sora' : 'aidoku', name: str(o.name), items, count: { novel: items.filter((i) => i.itemType === 'novel').length, other: items.filter((i) => i.itemType !== 'novel').length } };
    }
  }
  // Sora's module lists: [{sourceName, iconUrl, scriptUrl, language, type, …}]
  if (Array.isArray(data) && data.length && data.every((e) => e && typeof e === 'object' && ('scriptUrl' in (e as object) || 'sourceName' in (e as object)))) {
    const items = (data as Record<string, unknown>[]).map((e): ExtItem => ({ id: str(e.sourceName ?? e.name), name: str(e.sourceName ?? e.name), lang: str(e.language ?? ''), site: str(e.baseUrl ?? ''), version: str(e.version), icon: abs(str(e.iconUrl)), url: abs(str(e.scriptUrl)), kind: 'sora', runnable: false, note: 'iosModule', itemType: /novel/i.test(str(e.type)) ? 'novel' : 'other' }));
    return { kind: 'sora', items, count: { novel: items.filter((i) => i.itemType === 'novel').length, other: items.filter((i) => i.itemType !== 'novel').length } };
  }
  // Mihon / Tachiyomi / IReader / Kotatsu-like: [{name, pkg, apk, lang, code, version, nsfw, sources:[…]}]
  if (Array.isArray(data) && data.length && data.every((e) => e && typeof e === 'object' && ('apk' in (e as object) || 'pkg' in (e as object)))) {
    const ireader = (data as Record<string, unknown>[]).some((e) => /ireader/i.test(str(e.pkg)) || /ireader/i.test(url));
    const items = (data as Record<string, unknown>[]).map((e): ExtItem => ({ id: str(e.pkg ?? e.name), name: str(e.name).replace(/^(Tachiyomi|Mihon|IReader):\s*/i, ''), lang: str(e.lang), site: str(((e.sources as Record<string, unknown>[] | undefined)?.[0])?.baseUrl ?? ''), version: str(e.version), icon: abs(`icon/${str(e.pkg)}.png`), url: abs(str(e.apk)), kind: ireader ? 'ireader' : 'mihon', runnable: false, note: 'apkExtension', itemType: ireader ? 'novel' : 'manga', nsfw: Number(e.nsfw) === 1 }));
    return { kind: ireader ? 'ireader' : 'mihon', items, count: { novel: items.filter((i) => i.itemType === 'novel').length, other: items.filter((i) => i.itemType !== 'novel').length } };
  }
  // Mangayomi's repo.json (a name only; the indexes sit beside it).
  if (data && typeof data === 'object' && 'website' in (data as object) && !('items' in (data as object))) return { kind: 'unknown', name: str((data as Record<string, unknown>).name), items: [], count: { novel: 0, other: 0 } };
  return null;
}

/** Fetch the index behind what the reader gave: the first candidate that reads as a repo — or, when the
 *  address itself answers with a folder's listing and no index is found, that folder. */
export async function resolveRepo(given: string): Promise<{ url: string; parsed: Parsed }> {
  const list = candidates(hiddenAddress(given) ?? given);
  if (!list.length) throw new SourceError('badRepoUrl', 'parse');
  let lastError: unknown = null; let sawSomething = false; let folder: string | null = null; let flavor: 'h5ai' | undefined;
  // (What the address itself answered, for the message when nothing is found there.)
  let first: { status: number; title: string; url: string } | null = null;
  const pageUrls = list.filter((u) => !/\.(json|pb|txt)(\?.*)?$/i.test(u)).slice(0, 2);
  for (const url of list) {
    let text: string;
    try {
      const r = await request(url, { retries: 0, headers: { accept: 'text/html,application/json;q=0.9,*/*;q=0.8' } });
      if (pageUrls.includes(url) && !first) first = { status: r.status, title: /<title[^>]*>([^<]{0,80})/i.exec(r.body)?.[1]?.trim() ?? '', url: r.url ?? url };
      if (r.status === 429) throw new SourceError('rate', 'rate', 429);
      if (r.status === 401) throw new SourceError('auth', 'auth', 401);
      if (r.status >= 400) throw new SourceError(`HTTP ${r.status}`, 'http', r.status);
      text = r.body;
      const type = r.headers['content-type'] ?? '';
      if (!folder && pageUrls.includes(url) && !/json/i.test(type) && isListing(r.url && /^https?:/.test(r.url) ? r.url : url, text, type)) {
        folder = (r.url && /^https?:/.test(r.url) ? r.url : url).replace(/[?#].*$/, '').replace(/\/?$/, '/');
        if (isH5ai(text)) flavor = 'h5ai';
        // (A folder that does not hold an extension index is a folder of books: no need to ask for the index files.)
        if (!parseListing(folder, text, type).some((e) => /^((novel_)?index(\.min)?|plugins(\.min)?|runners|sources|modules|repo)\.json$/i.test(e.name))) return { url: folder, parsed: { kind: 'folder', name: folderName(folder), items: [], count: { novel: 0, other: 0 }, flavor } };
      }
    }
    catch (e) { lastError = e; if ((e as SourceError).kind === 'offline' || (e as SourceError).kind === 'cors') throw e; continue; }
    sawSomething = true;
    const parsed = parseIndex(url, text);
    if (parsed?.kind === 'folder') return { url, parsed };
    if (parsed && (parsed.items.length || parsed.kind !== 'unknown')) {
      // (Mangayomi keeps the novels apart in novel_index.json: when the index found has none, the one beside
      // it is looked for; a repo.json names the repo and nothing more.)
      if ((parsed.kind === 'unknown' || (parsed.kind === 'mangayomi' && !parsed.count.novel)) && !/novel_index\.json$/.test(url)) {
        const sib = url.replace(/[^/]*$/, 'novel_index.json');
        try { const t2 = await fetchText(sib, { retries: 0 }); const p2 = parseIndex(sib, t2); if (p2 && p2.items.length) return { url: sib, parsed: { ...p2, name: parsed.name ?? p2.name } }; } catch { /* no novels index beside it */ }
        if (parsed.kind === 'unknown') continue;
      }
      return { url, parsed };
    }
  }
  if (folder) return { url: folder, parsed: { kind: 'folder', name: folderName(folder), items: [], count: { novel: 0, other: 0 }, flavor } };
  // An h5ai server drawing its folders by script, asked through its API: the folder is one if it answers so.
  const page = pageUrls[0];
  if (page && /^https?:/.test(page)) {
    try {
      const u = new URL(page.endsWith('/') ? page : `${page}/`);
      const r = await request(`${u.origin}/?`, { method: 'POST', retries: 0, headers: { 'content-type': 'application/json;charset=utf-8', accept: 'application/json, text/javascript, */*; q=0.01', 'x-requested-with': 'XMLHttpRequest' }, body: JSON.stringify({ action: 'get', items: { href: u.pathname, what: 1 } }) });
      if (r.status < 400 && /"items"\s*:/.test(r.body) && parseListing(u.href, r.body, 'application/json').length) return { url: u.href, parsed: { kind: 'folder', name: folderName(u.href), items: [], count: { novel: 0, other: 0 }, flavor: 'h5ai' } };
    } catch { /* not h5ai */ }
  }
  if (lastError && !sawSomething) throw lastError;
  // (Said plainly: what the address answered — a status, a page's title — so the reader knows what is there.)
  if (first) throw new SourceError(`noIndexAt:${first.status}:${first.title}:${first.url}`, 'parse', first.status);
  throw new SourceError('noIndex', 'parse');
}

/** Add a repo; refuses one already added (the same index under any address, or the very same list). */
export async function addRepo(given: string): Promise<{ repo: Repo; added: boolean }> {
  const repos = await listRepos();
  // (Already here under the word or the address typed: refused before anything is fetched.)
  const asked = normalizeUrl(hiddenAddress(given) ?? given);
  const known = repos.find((r) => normalizeUrl(r.url) === asked || (r.folder && normalizeUrl(r.folder) === asked) || normalizeUrl(hiddenAddress(r.given) ?? r.given) === asked);
  if (known) return { repo: known, added: false };
  const { url, parsed } = await resolveRepo(given);
  const norm = normalizeUrl(url);
  const folderNorm = parsed.folder ? normalizeUrl(parsed.folder) : null;
  const dup = repos.find((r) => normalizeUrl(r.url) === norm || (folderNorm && (normalizeUrl(r.url) === folderNorm || (r.folder && normalizeUrl(r.folder) === folderNorm))) || normalizeUrl(r.given) === normalizeUrl(given) || (r.items.length && r.items.length === parsed.items.length && r.kind === parsed.kind && r.items.every((it, i) => it.id === parsed.items[i]?.id && it.url === parsed.items[i]?.url)));
  if (dup) return { repo: dup, added: false };
  const name = parsed.name || nameOf(url, parsed.kind);
  const repo: Repo = { key: hashKey(norm), url, given, name, kind: parsed.kind, addedAt: Date.now(), fetchedAt: Date.now(), items: parsed.items, count: parsed.count, flavor: parsed.flavor, folder: parsed.folder, version: parsed.version, browser: parsed.browser, tags: parsed.tags };
  await saveRepos([...repos, repo]);
  return { repo, added: true };
}
function nameOf(url: string, kind: RepoKind): string {
  if (kind === 'folder') return folderName(url);
  const m = /^https?:\/\/(?:raw\.githubusercontent\.com|github\.com|gitlab\.com)\/([^/]+)\/([^/]+)/i.exec(url);
  if (m) return `${m[1]}/${m[2]}`;
  try { return new URL(url).host; } catch { return KIND_APP[kind]; }
}
export async function removeRepo(key: string): Promise<void> {
  const repos = await listRepos();
  const repo = repos.find((r) => r.key === key);
  await saveRepos(repos.filter((r) => r.key !== key));
  if (repo?.kind === 'folder') await forgetFolder(key);
  if (repo) for (const it of repo.items) { await db.deleteMeta(codeKey(key, it.id)); setInstalled(pluginKey(key, it.id), null); try { localStorage.removeItem(`kr.ext.store.${pluginKey(key, it.id)}`); localStorage.removeItem(`kr.src.ext:${key}:${encodeURIComponent(it.id)}.filters`); } catch { /* ignore */ } }
}
export async function renameRepo(key: string, name: string): Promise<void> {
  const repos = await listRepos(); const r = repos.find((x) => x.key === key); if (!r) return; r.name = name; await saveRepos([...repos]);
}
/** Why a repository's list could not be fetched, in a word: gone from its address, no longer a list, no
 *  connection, no answer in time, refused, or something else. */
export type RepoFailure = 'notFound' | 'notManifest' | 'offline' | 'timeout' | 'blocked' | 'failed';
export function repoFailure(e: unknown): RepoFailure {
  const err = e as SourceError; const msg = String(err?.message ?? e);
  if (/time ?out|timed out/i.test(msg)) return 'timeout';
  if (err instanceof SourceError) {
    if (err.kind === 'offline' || err.kind === 'cors') return 'offline';
    if (err.kind === 'cloudflare' || err.kind === 'blocked' || err.kind === 'auth' || err.status === 401 || err.status === 403) return 'blocked';
    if (err.status === 404 || err.status === 410) return 'notFound';
    if (err.kind === 'parse') return 'notManifest';
  }
  return 'failed';
}
const FAILURE_TEXT: Record<RepoFailure, 'repoErrNotFound' | 'repoErrNotManifest' | 'repoErrOffline' | 'repoErrTimeout' | 'repoErrBlocked' | 'repoErrFailed'> = { notFound: 'repoErrNotFound', notManifest: 'repoErrNotManifest', offline: 'repoErrOffline', timeout: 'repoErrTimeout', blocked: 'repoErrBlocked', failed: 'repoErrFailed' };
/** A repository's `error` as the reader reads it (a text kept from before is shown as it is). */
export function repoErrorText(error: string): string {
  return error in FAILURE_TEXT ? t(FAILURE_TEXT[error as RepoFailure]) : error;
}
/** Fetch the index again; the items change, the key stays. Returns the items whose version moved. A fetch that
 *  fails is kept on the repository (its `error`, shown where it is listed) and thrown in a sentence. */
export async function refreshRepo(key: string): Promise<{ repo: Repo; updated: ExtItem[] }> {
  const repos = await listRepos(); const r = repos.find((x) => x.key === key); if (!r) throw new SourceError('noRepo', 'parse');
  try { return await refreshOne(r, repos); }
  catch (e) {
    const why = repoFailure(e);
    r.error = why; await saveRepos([...repos]).catch(() => undefined);
    throw new SourceError(repoErrorText(why), e instanceof SourceError && (e.kind === 'offline' || e.kind === 'cloudflare') ? e.kind : 'http', (e as SourceError)?.status);
  }
}
async function refreshOne(r: Repo, repos: Repo[]): Promise<{ repo: Repo; updated: ExtItem[] }> {
  const key = r.key;
  // (A folder has no index of extensions: its manifest, if it came from one, is read again; its listings are
  // fetched again as they are opened.)
  if (r.kind === 'folder' || r.kind === 'site') {
    if (r.folder && r.kind === 'folder') { const p = parseIndex(r.url, await fetchText(r.url)); if (p?.kind === 'folder' && p.folder) { r.folder = p.folder; r.flavor = p.flavor; r.version = p.version; r.browser = p.browser; r.tags = p.tags; if (p.name) r.name = p.name; } }
    forgetListings(r.folder ?? r.url); r.fetchedAt = Date.now(); r.error = undefined; await saveRepos([...repos]); return { repo: r, updated: [] };
  }
  const text = await fetchText(r.url);
  const parsed = parseIndex(r.url, text); if (!parsed) throw new SourceError('noIndex', 'parse');
  const updated: ExtItem[] = [];
  for (const it of parsed.items) { const code = await db.getMeta<CodeCache>(codeKey(key, it.id)); if (code && code.version !== it.version) updated.push(it); }
  r.items = parsed.items; r.count = parsed.count; r.fetchedAt = Date.now(); r.error = undefined; if (parsed.name) r.name = parsed.name;
  await saveRepos([...repos]);
  return { repo: r, updated };
}

/* ---------- the plugins' code ---------- */
export interface CodeCache { version: string; code: string; at: number; url: string }
export const pluginKey = (repoKey: string, pluginId: string) => `${repoKey}:${pluginId}`;
const codeKey = (repoKey: string, pluginId: string) => `ext:code:${repoKey}:${pluginId}`;
// The versions on the device, in one small map (so the hub and the bell need not open every code entry).
const INSTALLED = 'kr.ext.installed';
/** The versions of the extensions on the device, by repository and extension. */
export const installedVersions = (): Record<string, string> => installed();
function installed(): Record<string, string> { try { return JSON.parse(localStorage.getItem(INSTALLED) ?? '{}') as Record<string, string>; } catch { return {}; } }
function setInstalled(key: string, version: string | null): void { const m = installed(); if (version === null) delete m[key]; else m[key] = version; try { localStorage.setItem(INSTALLED, JSON.stringify(m)); } catch { /* full */ } }

/** The plugin's code, from the device when it was fetched before (an update is fetched when `fresh`). */
export async function pluginCode(repo: Repo, item: ExtItem, fresh = false): Promise<CodeCache> {
  const key = codeKey(repo.key, item.id);
  const had = await db.getMeta<CodeCache>(key);
  if (had && !fresh && had.version === item.version) return had;
  if (had && !fresh) return had;   // (an older version runs until the reader updates it)
  const r = await request(item.url, { headers: { accept: 'text/javascript, application/javascript, */*' }, retries: 1 });
  if (r.status >= 400) throw new SourceError(`HTTP ${r.status}`, 'http', r.status);
  const code = r.body;
  if (!code || code.length < 20) throw new SourceError('parse', 'parse');
  const entry: CodeCache = { version: item.version, code, at: Date.now(), url: item.url };
  await db.setMeta(key, entry);
  setInstalled(pluginKey(repo.key, item.id), item.version);
  return entry;
}
export async function cachedVersion(repo: Repo, item: ExtItem): Promise<string | null> { return installed()[pluginKey(repo.key, item.id)] ?? null; }
export async function hasCode(repo: Repo, item: ExtItem): Promise<boolean> { return pluginKey(repo.key, item.id) in installed(); }

/** The extensions whose repo lists a newer version than the one on the device. */
export async function extensionUpdates(): Promise<{ repo: Repo; item: ExtItem; from: string }[]> {
  const out: { repo: Repo; item: ExtItem; from: string }[] = [];
  for (const repo of await listRepos()) for (const item of repo.items) {
    if (!item.runnable) continue;
    const v = await cachedVersion(repo, item);
    if (v && v !== item.version && newer(item.version, v)) out.push({ repo, item, from: v });
  }
  return out;
}
export function newer(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0), pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const x = pa[i] ?? 0, y = pb[i] ?? 0; if (x !== y) return x > y; }
  return false;
}
/** Short language label for a badge. */
export function langLabel(lang: string): string {
  const s = lang.replace(/[‎‏]/g, '').trim();
  const known: Record<string, string> = { english: 'EN', 'العربية': 'AR', 'русский': 'RU', 'español': 'ES', 'français': 'FR', 'türkçe': 'TR', 'português': 'PT', 'bahasa indonesia': 'ID', 'tiếng việt': 'VI', '日本語': 'JA', 'ไทย': 'TH', 'українська': 'UK', 'বাংলা': 'BN', 'polski': 'PL', multi: 'ALL', all: 'ALL' };
  if (/^[a-z]{2,3}([-_][a-z]{2,4})?$/i.test(s)) return s.slice(0, 2).toUpperCase();
  const k = s.toLowerCase(); if (known[k]) return known[k];
  if (/中文|汉语|漢語/.test(s)) return 'ZH'; if (/한국어|조선말/.test(s)) return 'KO';
  return s.slice(0, 3).toUpperCase();
}

/* ---------- extensions added, one by one ---------- */
/** The extensions of a repo on the device (their code fetched): the repo's children on the hub. */
export function installedItems(repo: Repo): ExtItem[] { const m = installed(); return repo.items.filter((i) => pluginKey(repo.key, i.id) in m); }
/** An extension added from its repo: its code fetched and kept. */
export async function installExtension(repo: Repo, item: ExtItem): Promise<void> { await pluginCode(repo, item); }
/** An extension removed: its code and what it kept let go (a repo of one goes with it). */
export async function uninstallExtension(repo: Repo, item: ExtItem): Promise<void> {
  await db.deleteMeta(codeKey(repo.key, item.id)); setInstalled(pluginKey(repo.key, item.id), null);
  try { localStorage.removeItem(`kr.ext.store.${pluginKey(repo.key, item.id)}`); } catch { /* none */ }
  if (repo.single) await removeRepo(repo.key);
}

/** What a plugin's own code says of itself (an LNReader plugin: `id = "…"`, `name = "…"`, `site = "…"`,
 *  `version = "…"`, `lang`; a Mangayomi JS extension: a class extending MProvider), for one added by its link. */
export function parsePluginCode(url: string, code: string): ExtItem | null {
  const field = (k: string) => { const m = new RegExp(`(?:^|[\\s;{,])(?:this\\.)?${k}\\s*[=:]\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`).exec(code); return m ? m[2] : ''; };
  const file = safeDecode(url.replace(/[?#].*$/, '').split('/').pop() ?? '').replace(/\.(m?js)$/i, '');
  if (/MProvider|mangayomi/i.test(code) && !/exports\.default|module\.exports/.test(code.slice(0, 2000))) {
    return { id: file || hashKey(url), name: field('name') || file || 'Extension', lang: field('lang') || 'all', site: field('baseUrl') || field('site'), version: field('version') || '1', url, kind: 'mangayomi', runnable: true, itemType: 'novel', source: { name: field('name') || file, baseUrl: field('baseUrl'), lang: field('lang') || 'all', apiUrl: '' } };
  }
  const id = field('id'); const name = field('name');
  if (!id && !name && !/exports\.default|module\.exports|new\s+\w+Plugin/.test(code)) return null;
  return { id: id || file || hashKey(url), name: name || file || 'Extension', lang: field('lang') || 'all', site: field('site'), version: field('version') || '1', icon: field('icon') ? (() => { try { return new URL(field('icon'), url).href; } catch { return undefined; } })() : undefined, url, kind: 'lnreader', runnable: true, itemType: 'novel' };
}
/** An extension added by the link to its code (no repository): read, kept, and listed as a repo of its own. */
export async function addExtensionByLink(given: string): Promise<{ repo: Repo; item: ExtItem; added: boolean }> {
  const url = given.trim().replace(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//i, 'https://raw.githubusercontent.com/$1/$2/');
  if (!/^https?:\/\//i.test(url)) throw new SourceError('badRepoUrl', 'parse');
  const repos = await listRepos();
  const had = repos.find((r) => r.single && normalizeUrl(r.url) === normalizeUrl(url));
  if (had) return { repo: had, item: had.items[0], added: false };
  const r = await request(url, { headers: { accept: 'text/javascript, application/javascript, */*' }, retries: 1 });
  if (r.status >= 400) throw new SourceError(`HTTP ${r.status}`, 'http', r.status);
  const item = parsePluginCode(url, r.body);
  if (!item) throw new SourceError('notExtension', 'parse');
  const repo: Repo = { key: hashKey(normalizeUrl(url)), url, given, name: item.name, kind: item.kind, addedAt: Date.now(), fetchedAt: Date.now(), items: [item], count: { novel: 1, other: 0 }, single: true };
  await saveRepos([...repos, repo]);
  const entry: CodeCache = { version: item.version, code: r.body, at: Date.now(), url };
  await db.setMeta(codeKey(repo.key, item.id), entry);
  setInstalled(pluginKey(repo.key, item.id), item.version);
  return { repo, item, added: true };
}
/** Extensions on the device updated by themselves (the repo lists a newer version): fetched now; the ones
 *  that moved are returned. Off when the reader said so (kr.ext.autoUpdate = off). */
export async function autoUpdateExtensions(): Promise<{ repo: Repo; item: ExtItem; from: string }[]> {
  if (localStorage.getItem('kr.ext.autoUpdate') === 'off') return [];
  const done: { repo: Repo; item: ExtItem; from: string }[] = [];
  for (const u of await extensionUpdates()) {
    try { await pluginCode(u.repo, u.item, true); done.push(u); const { forgetHandle } = await import('./ext/source'); forgetHandle(`${'ext:'}${u.repo.key}:${encodeURIComponent(u.item.id)}`); } catch { /* next time */ }
  }
  return done;
}
