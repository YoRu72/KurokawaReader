// Hash router: #/ (downloads), #/task/<id>, #/add[?u=<link>], #/search[?q=], #/settings[/<section>], #/addons.
export type Route =
  | { name: 'downloads'; filter?: string }
  | { name: 'task'; id: string }
  | { name: 'add'; u?: string }
  | { name: 'search'; q?: string; addon?: string }
  | { name: 'settings'; section?: string }
  | { name: 'addons' }
  | { name: 'anime'; tab?: string; q?: string; genre?: string; tag?: string }
  | { name: 'animeEntry'; id: number }
  | { name: 'animeStudio'; id: number; studio?: string }
  /** Manga: its tabs (Discover, Library, Updates, Downloads, Extensions); the pages opened from them, `at`: the rest of the address
   *  as it stands (search, a person, the history…); a work; its chapters being read. */
  | { name: 'manga'; tab?: string }
  | { name: 'mangaPage'; page: string; at?: string }
  | { name: 'mangaWork'; at: string }
  | { name: 'mangaRead'; at: string }
  | { name: 'subs'; q?: string }
  | { name: 'tv'; tab?: string; q?: string }
  | { name: 'tvTitle'; type: 'movie' | 'series'; id: string; season?: number; addon?: string; addonType?: string }
  | { name: 'videos'; tab?: string; folder?: string; srv?: string; p?: string }
  | { name: 'courses'; url?: string }
  | { name: 'screen' }
  /** Capture: the section of stills, grids and GIFs taken from episodes (its Library: the episodes, the gallery). */
  | { name: 'capture' }
  /** Device battery (a computer's: the batteries of mice, keyboards, headsets, controllers). */
  | { name: 'battery' }
  | { name: 'files'; p?: string; save?: string; c?: string; /** A stamp that only forces the page to be built anew (panes toggled). */ t?: string }
  | { name: 'install'; p: string }
  /** Another app's «pick a file»; `t` marks each request, so a second one rebuilds the picker. */
  | { name: 'pick'; t?: string }
  /** Files, a file or a folder handed in by another app through one of Kurokawa's «Open with» entries (Android). */
  | { name: 'openWith'; kind: string; id: string; t?: string };

const MANGA_TABS = ['discover', 'library', 'updates', 'downloads', 'extensions'];
const listeners = new Set<(r: Route) => void>();
export function parseRoute(hash = location.hash): Route {
  const path = hash.replace(/^#/, '') || '/';
  const [p, qs] = path.split('?'); const sp = new URLSearchParams(qs ?? '');
  const task = /^\/task\/([^/]+)/.exec(p); if (task) return { name: 'task', id: decodeURIComponent(task[1]) };
  // (#/open?u= is how Android hands over a magnet, a .torrent or a shared link — also while the app is open.)
  // (#/open?kind=…: another app's «Open with» / «Share» — KtOpenActivity —, views/openWith.ts.)
  if (p === '/open' && sp.get('kind')) return { name: 'openWith', kind: sp.get('kind')!, id: sp.get('id') ?? '', t: sp.get('t') ?? undefined };
  // (The add-ons' page before «/add»: «/addons» starts with it too and opened the Add sheet.)
  if (p.startsWith('/addons')) return { name: 'addons' };
  if (p.startsWith('/add') || p === '/open') return { name: 'add', u: sp.get('u') ?? undefined };
  if (p.startsWith('/search')) return { name: 'search', q: sp.get('q') ?? undefined, addon: sp.get('addon') ?? undefined };
  const sto = /^\/anime\/studio\/(\d+)/.exec(p); if (sto) return { name: 'animeStudio', id: Number(sto[1]), studio: sp.get('name') ?? undefined };
  const an = /^\/anime\/(\d+)/.exec(p); if (an) return { name: 'animeEntry', id: Number(an[1]) };
  const mg = /^\/manga(?:\/([a-z]+))?(?:\/(.*))?$/.exec(p); if (mg) {
    const page = mg[1] ?? '', at = (mg[2] ?? '') + (qs ? `?${qs}` : ''); if (page === 'work') return { name: 'mangaWork', at }; if (page === 'read') return { name: 'mangaRead', at };
    return !at && (!page || MANGA_TABS.includes(page)) ? { name: 'manga', tab: page || undefined } : { name: 'mangaPage', page: page || 'discover', at: at || undefined };
  }
  if (p.startsWith('/subs')) return { name: 'subs', q: sp.get('q') ?? undefined };
  // (An add-on's title: any id, with the add-on and its own type name.)
  const tvt = /^\/tv\/(movie|series)\/([^/?#]+)/.exec(p); if (tvt) { let id = tvt[2]; try { id = decodeURIComponent(id); } catch { /* as it is */ } return { name: 'tvTitle', type: tvt[1] as 'movie', id, season: sp.get('s') ? Number(sp.get('s')) : undefined, addon: sp.get('a') ?? undefined, addonType: sp.get('t') ?? undefined }; }
  if (p.startsWith('/screen')) return { name: 'screen' };
  if (p.startsWith('/capture')) return { name: 'capture' };
  if (p.startsWith('/battery')) return { name: 'battery' };
  if (p.startsWith('/pick')) return { name: 'pick', t: sp.get('t') ?? undefined };
  if (p.startsWith('/files')) return { name: 'files', p: sp.get('p') ?? undefined, save: sp.get('save') ?? undefined, c: sp.get('c') ?? undefined, t: sp.get('t') ?? undefined };
  // (An app opened with «Kurokawa Installer»: the app's installer for it.)
  if (p.startsWith('/install') && sp.get('p')) return { name: 'install', p: sp.get('p')! };
  if (p.startsWith('/courses')) return { name: 'courses', url: sp.get('url') ?? undefined };
  if (p.startsWith('/videos')) return { name: 'videos', tab: sp.get('tab') ?? undefined, folder: sp.get('folder') ?? undefined, srv: sp.get('srv') ?? undefined, p: sp.get('p') ?? undefined };
  if (p.startsWith('/tv')) return { name: 'tv', tab: sp.get('tab') ?? undefined, q: sp.get('q') ?? undefined };
  if (p.startsWith('/anime')) return { name: 'anime', tab: sp.get('tab') ?? undefined, q: sp.get('q') ?? undefined, genre: sp.get('genre') ?? undefined, tag: sp.get('tag') ?? undefined };
  const st = /^\/settings(?:\/([^/]+))?/.exec(p); if (st) return { name: 'settings', section: st[1] };
  return { name: 'downloads', filter: sp.get('f') ?? undefined };
}
const current = () => location.hash.replace(/^#/, '') || '/';
// (The app keeps its own history — `stack` — and never steps through the browser's: a place is shown by changing the
// address in place, so Android's WebView, the browser's Back or a mouse's back button cannot replay every screen ever
// seen; ui/backnav.ts turns such a step back into the app's own Back.)
const stack: string[] = [current()];
/** Where Back came from, for forward (the mouse's forward button, Alt+→); a new place clears it. */
const ahead: string[] = [];
let move: 'push' | 'pop' | 'replace' | 'start' = 'start';
export const lastMove = () => move;
/** The place before this one in the app's own history, if any. */
export const previousPath = (): string | undefined => stack[stack.length - 2];
function show(path: string, how: 'push' | 'pop' | 'replace'): void {
  if (how === 'push') stack.push(path); else if (how === 'pop') stack.pop(); else stack[stack.length - 1] = path;
  move = how; const oldURL = location.href;
  if (path === current()) return;
  history.replaceState(history.state, '', `#${path}`);
  // (Told a moment later, as the browser tells a new address.)
  const ev = new HashChangeEvent('hashchange', { oldURL, newURL: location.href }); (ev as HashChangeEvent & { kt?: 1 }).kt = 1;
  setTimeout(() => window.dispatchEvent(ev), 0);
}
export function navigate(path: string, replace = false): void {
  if (!replace) ahead.length = 0;
  show(path, replace || path === current() ? 'replace' : 'push');
}
/** The address changed in place (a sub-page of a view), nothing shown anew. */
export function replaceAddress(path: string): void { stack[stack.length - 1] = path; try { history.replaceState(history.state, '', `#${path}`); } catch { /* not ours */ } }
/** Back to the place before this one in the app's history; false when there is none. */
export function goPrev(): boolean {
  if (stack.length < 2) return false;
  ahead.push(current()); show(stack[stack.length - 2], 'pop'); return true;
}
/** Forward again to where Back came from; false when there is nothing. */
export function goAhead(): boolean { const p = ahead.pop(); if (p === undefined) return false; show(p, 'push'); return true; }
/** The tab a place lives under — every place named here, so a new one cannot be left to fall under another tab. */
export function sectionOfRoute(r: Route): string {
  switch (r.name) {
    case 'downloads': case 'task': case 'add': case 'install': return 'downloads';
    case 'settings': case 'addons': case 'screen': case 'battery': return 'settings';
    case 'anime': case 'animeEntry': case 'animeStudio': return 'anime';
    case 'manga': case 'mangaPage': case 'mangaWork': case 'mangaRead': return 'manga';
    case 'tv': case 'tvTitle': return 'tv';
    case 'videos': case 'courses': return 'videos';
    case 'files': case 'pick': case 'openWith': return 'files';
    case 'subs': return 'subs';
    case 'capture': return 'capture';
    case 'search': return 'search';
    default: { const never: never = r; return never; }
  }
}
/** The tab a path lives under. */
export const sectionOf = (path: string): string => sectionOfRoute(parseRoute(`#${path}`));
/** Up from this view: to the one it was opened from when that is in the same part of the app (a show opened from
 *  its list), else to `fallback`, its part's own top — never into another tab's past, which made Back go round
 *  between two tabs. */
export function back(fallback = '/'): void {
  const prev = stack[stack.length - 2];
  if (prev !== undefined && sectionOf(prev) === sectionOf(current()) && prev !== current()) { goPrev(); return; }
  navigate(fallback, true);
}
/** Up one level of a drill-down to `parent`: back when that is where it came from, else the parent in place of this one. */
export function up(parent: string): void {
  if (stack[stack.length - 2] === parent) { goPrev(); return; }
  navigate(parent, true);
}
// (An address set from outside — a link, the phone's hand-over, a test —: a new place, the app's history grows by it.)
window.addEventListener('hashchange', (e) => {
  const now = current();
  if ((e as HashChangeEvent & { kt?: 1 }).kt) { /* the app's own */ }
  else if (now === stack[stack.length - 1]) return;
  else if (stack[stack.length - 2] === now) { stack.pop(); move = 'pop'; }
  else { stack.push(now); move = 'push'; ahead.length = 0; }
  listeners.forEach((fn) => fn(parseRoute()));
});
export function onRoute(fn: (r: Route) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
/** The router's own history and listeners (player/returnTo.ts puts them back after the app started again). */
export const routerInternals = { stack, listeners, setMove: (m: typeof move) => { move = m; } };
