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
const stack: string[] = [current()];
let pushing: string | null = null; let move: 'push' | 'pop' | 'replace' | 'start' = 'start';
export const lastMove = () => move;
/** The place before this one in the app's own history (what the browser's Back would show), if any. */
export const previousPath = (): string | undefined => stack[stack.length - 2];
export function navigate(path: string, replace = false): void {
  const target = `#${path}`;
  if (replace) { move = 'replace'; stack[stack.length - 1] = path; location.replace(target); return; }
  pushing = path; location.hash = target;
}
/** The tab a place lives under — every place named here, so a new one cannot be left to fall under another tab. */
export function sectionOfRoute(r: Route): string {
  switch (r.name) {
    case 'downloads': case 'task': case 'add': case 'install': return 'downloads';
    case 'settings': case 'addons': case 'screen': case 'battery': return 'settings';
    case 'anime': case 'animeEntry': case 'animeStudio': return 'anime';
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
  if (stack.length > 1 && prev !== undefined && sectionOf(prev) === sectionOf(current()) && prev !== current()) { history.back(); return; }
  navigate(fallback, true);
}
/** Up one level of a drill-down to `parent`: back through the history when that is where it came from, else
 *  the parent put in place of this one — so a folder left does not stay behind in the history. */
export function up(parent: string): void {
  if (stack.length > 1 && stack[stack.length - 2] === parent) { history.back(); return; }
  navigate(parent, true);
}
window.addEventListener('hashchange', () => {
  const now = current();
  if (pushing === now) { stack.push(now); move = 'push'; pushing = null; }
  else if (stack.length > 1 && stack[stack.length - 2] === now) { stack.pop(); move = 'pop'; }
  else if (move !== 'replace') { stack.push(now); move = 'push'; }
  listeners.forEach((fn) => fn(parseRoute()));
  move = move === 'replace' ? 'push' : move;
});
export function onRoute(fn: (r: Route) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
/** The router's own history and listeners (player/returnTo.ts puts them back after the app started again). */
export const routerInternals = { stack, listeners, setMove: (m: typeof move) => { move = m; } };
