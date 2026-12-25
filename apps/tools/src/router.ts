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
  | { name: 'animeStaff'; id: number; person?: string; voice?: boolean }
  | { name: 'subs'; q?: string }
  | { name: 'tv'; tab?: string; q?: string }
  | { name: 'tvTitle'; type: 'movie' | 'series'; id: string; season?: number; addon?: string; addonType?: string }
  | { name: 'videos'; tab?: string; folder?: string; srv?: string; p?: string }
  | { name: 'courses'; url?: string }
  | { name: 'screen' }
  /** Capture: the section of stills, grids and GIFs taken from episodes (its Library: the episodes, the gallery). */
  | { name: 'capture'; tab?: string }
  /** The search of the whole app: places, settings, downloads, files, the library, what was watched (views/findAll.ts). */
  | { name: 'find'; q?: string }
  /** What was being watched, taken up again (the app's icon held): asked over the page, no place of its own. */
  | { name: 'continue' }
  /** The fonts on the device, more of them, and those subtitles ask for (views/fonts.ts). */
  | { name: 'fonts'; tab?: string; q?: string; asked?: string; font?: string }
  /** The GIF section (the GIF add-on's). */
  | { name: 'gif' }
  /** The small pages that live beside a section: a scene found by its words (Videos), the space the shows take (Downloads). */
  | { name: 'extra'; page: 'scenes' | 'space'; q?: string }
  /** Device battery (a computer's: the batteries of mice, keyboards, headsets, controllers). */
  | { name: 'battery' }
  | { name: 'files'; p?: string; save?: string; c?: string; /** A stamp that only forces the page to be built anew (panes toggled). */ t?: string; /** The item in that folder to bring into view («Show in folder»). */ f?: string }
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
  const stf = /^\/anime\/staff\/(\d+)/.exec(p); if (stf) return { name: 'animeStaff', id: Number(stf[1]), person: sp.get('name') ?? undefined, voice: sp.get('v') === '1' || undefined };
  const an = /^\/anime\/(\d+)/.exec(p); if (an) return { name: 'animeEntry', id: Number(an[1]) };
  const mg = /^\/manga(?:\/([a-z]+))?(?:\/(.*))?$/.exec(p); if (mg) {
    const page = mg[1] ?? '', at = (mg[2] ?? '') + (qs ? `?${qs}` : ''); if (page === 'work') return { name: 'mangaWork', at }; if (page === 'read') return { name: 'mangaRead', at };
    return !at && (!page || MANGA_TABS.includes(page)) ? { name: 'manga', tab: page || undefined } : { name: 'mangaPage', page: page || 'discover', at: at || undefined };
  }
  if (p.startsWith('/subs')) return { name: 'subs', q: sp.get('q') ?? undefined };
  // (An add-on's title: any id, with the add-on and its own type name.)
  const tvt = /^\/tv\/(movie|series)\/([^/?#]+)/.exec(p); if (tvt) { let id = tvt[2]; try { id = decodeURIComponent(id); } catch { /* as it is */ } return { name: 'tvTitle', type: tvt[1] as 'movie', id, season: sp.get('s') ? Number(sp.get('s')) : undefined, addon: sp.get('a') ?? undefined, addonType: sp.get('t') ?? undefined }; }
  if (p.startsWith('/scenes')) return { name: 'extra', page: 'scenes', q: sp.get('q') ?? undefined };
  if (p.startsWith('/space')) return { name: 'extra', page: 'space' };
  if (p.startsWith('/screen')) return { name: 'screen' };
  if (p.startsWith('/capture')) return { name: 'capture', tab: sp.get('tab') ?? undefined };
  if (p.startsWith('/find')) return { name: 'find', q: sp.get('q') ?? undefined };
  if (p === '/continue') return { name: 'continue' };
  if (p.startsWith('/fonts')) return { name: 'fonts', tab: sp.get('tab') ?? undefined, q: sp.get('q') ?? undefined, asked: sp.get('asked') ?? undefined, font: sp.get('font') ?? undefined };
  if (p.startsWith('/gif')) return { name: 'gif' };
  if (p.startsWith('/battery')) return { name: 'battery' };
  if (p.startsWith('/pick')) return { name: 'pick', t: sp.get('t') ?? undefined };
  if (p.startsWith('/files')) return { name: 'files', p: sp.get('p') ?? undefined, save: sp.get('save') ?? undefined, c: sp.get('c') ?? undefined, t: sp.get('t') ?? undefined, f: sp.get('f') ?? undefined };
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
// THE HISTORY (what Back walks; ui/backnav.ts has the whole order of Back). It is the app's own — `stack` —, never the
// browser's: a place is shown by changing the address in place, so Android's WebView, a browser's Back or a mouse's back
// button cannot replay every screen ever seen.
//   · A link — anything tapped that opens another place, in this tab or in another one («Browse» on an app, «Show in
//     folder», a show's page from a download, a notification, another app) — is a step: Back returns to exactly where it was
//     tapped, scrolled as it was.
//   · A tab tapped in the bar is not a step: each tab has a history of its own (`runs`), taken up where it was left, so
//     Back never goes round between tabs. A place visited in another tab's section belongs to where the link was tapped:
//     come back from, it is gone, and the tab it lives under keeps the place it had.
//   · What only asks something over the page (a link to add, an app to install) is no place at all: main.ts shows it
//     over whatever is open and `dropPlace` takes it off again. Another app's request (its picker, its files) is a place
//     only while it is open: it is never come back to.
const stack: string[] = [current()];
const runs = new Map<string, string[]>();
/** Where Back came from, for forward (the mouse's forward button, Alt+→); a new place clears it. */
const ahead: string[] = [];
export type Move = 'push' | 'pop' | 'replace' | 'tab' | 'start';
let move: Move = 'start';
export const lastMove = () => move;
/** The place on the screen, as its address stands (a page may change it in place), and the one shown before it. */
let shown = stack[0]; let left = shown;
export const leftPath = () => left;
/** The place before this one in the app's own history, if any. */
export const previousPath = (): string | undefined => stack[stack.length - 2];
/** The newest place under this address in the app's own history: the search a page was opened from, as it stands now. */
export const lastPlace = (start: string): string | undefined => [...stack].reverse().find((p) => p === start || p.startsWith(`${start}?`));
/** This place was reached by a link from another tab's section: it is looked at, not where its own tab was left. */
export const isVisit = (): boolean => { const sec = sectionOf(current()); return stack.some((p) => sectionOf(p) !== sec); };
const once = (path: string): boolean => /^\/(pick|open)(\?|$)/.test(path);
/** Shows the top of `stack`. */
function show(how: Move): void {
  const path = stack[stack.length - 1]; move = how; const oldURL = location.href;
  if (path === current()) return;
  history.replaceState(history.state, '', `#${path}`);
  // (Told a moment later, as the browser tells a new address.)
  const ev = new HashChangeEvent('hashchange', { oldURL, newURL: location.href }); (ev as HashChangeEvent & { kt?: 1 }).kt = 1;
  first(() => window.dispatchEvent(ev));
}
/** In the next turn, before everything that already waits for one: the place asked for never stands in line behind what the
 *  page that is left still has to do. */
function first(f: () => void): void { const s = (globalThis as { scheduler?: { postTask?(f: () => void, o: { priority: string }): Promise<void> } }).scheduler; if (s?.postTask) void s.postTask(f, { priority: 'user-blocking' }); else setTimeout(f, 0); }
export function navigate(path: string, replace = false): void {
  const here = stack[stack.length - 1];
  if (replace || path === here || once(here)) stack[stack.length - 1] = path;
  // (A link back to the place just before — a show and its download, back and forth —: that place again, not a third one.)
  else if (path === stack[stack.length - 2]) { ahead.length = 0; stack.pop(); show('pop'); return; }
  else { ahead.length = 0; stack.push(path); show('push'); return; }
  show('replace');
}
/** Each tab's own part of the history kept for when its tab is tapped again. */
function keepRuns(): void {
  const done = new Set<string>();
  for (let i = stack.length - 1; i >= 0;) {
    const sec = sectionOf(stack[i]); let j = i; while (j > 0 && sectionOf(stack[j - 1]) === sec) j--;
    if (!done.has(sec) && !once(stack[i])) runs.set(sec, stack.slice(j, i + 1));
    done.add(sec); i = j - 1;
  }
}
/** A tab tapped: taken up where it was left; the tab already open goes to its top (`root`). */
export function openTab(dest: string, root: string): void {
  const again = sectionOf(current()) === dest; keepRuns(); ahead.length = 0;
  const run = again ? [root] : runs.get(dest) ?? [root]; stack.splice(0, stack.length, ...run); show('tab');
}
/** A place inside a tab chosen from the bar or its menu (ui/placeTabs.ts): as a tab tapped, taken up at that place, not
 *  where it was left; `path` in the history with nothing before it. */
export function openAt(dest: string, path: string): void { keepRuns(); runs.delete(dest); ahead.length = 0; stack.splice(0, stack.length, path); show('tab'); }
/** Nothing before this place: the downloads' top, the start of everything; false there. */
export function toStart(): boolean {
  if (current() === '/') return false;
  keepRuns(); ahead.length = 0; stack.splice(0, stack.length, '/'); show('tab'); return true;
}
/** The address changed in place (a sub-page of a view), nothing shown anew. */
export function replaceAddress(path: string): void { if (shown === stack[stack.length - 1]) shown = path; stack[stack.length - 1] = path; try { history.replaceState(history.state, '', `#${path}`); } catch { /* not ours */ } }
/** The place just asked for is none (a question shown over the page): off the history, the address of the page under it. */
export function dropPlace(): void { if (stack.length > 1) stack.pop(); else stack[0] = '/'; const p = stack[stack.length - 1]; replaceAddress(p); shown = left = p; }
/** Back to the place before this one in the app's history; false when there is none. */
export function goPrev(): boolean {
  if (stack.length < 2) return false;
  if (!once(current())) ahead.push(current()); stack.pop(); show('pop'); return true;
}
/** Forward again to where Back came from; false when there is nothing. */
export function goAhead(): boolean { const p = ahead.pop(); if (p === undefined) return false; stack.push(p); show('push'); return true; }
export const canGoAhead = (): boolean => ahead.length > 0;
/** The tab a place lives under — every place named here, so a new one cannot be left to fall under another tab. */
export function sectionOfRoute(r: Route): string {
  switch (r.name) {
    case 'downloads': case 'task': case 'add': case 'install': case 'continue': return 'downloads';
    case 'settings': case 'addons': case 'screen': case 'battery': return 'settings';
    case 'anime': case 'animeEntry': case 'animeStudio': case 'animeStaff': return 'anime';
    case 'manga': case 'mangaPage': case 'mangaWork': case 'mangaRead': return 'manga';
    case 'tv': case 'tvTitle': return 'tv';
    case 'videos': case 'courses': return 'videos';
    case 'files': case 'pick': case 'openWith': return 'files';
    case 'subs': return 'subs';
    case 'capture': return 'capture';
    case 'fonts': return 'fonts';
    case 'gif': return 'gif';
    case 'extra': return r.page === 'scenes' ? 'videos' : 'downloads';
    case 'search': return 'search';
    case 'find': return 'find';
    default: { const never: never = r; return never; }
  }
}
/** The tab a path lives under. */
export const sectionOf = (path: string): string => sectionOfRoute(parseRoute(`#${path}`));
/** Back from a page (its arrow, and Back when nothing is open over it): to where it was opened from, as it was; opened
 *  from nowhere (its tab taken up again, the app started on it), up to `top`, what it is a page of. */
export function back(top = '/'): void { if (!goPrev()) navigate(top, true); }
// (An address set from outside — a link, the phone's hand-over, a test —: a step like any other link.)
window.addEventListener('hashchange', (e) => {
  const now = current();
  if ((e as HashChangeEvent & { kt?: 1 }).kt) { /* the app's own */ }
  else if (now === stack[stack.length - 1]) return;
  else if (stack[stack.length - 2] === now) { stack.pop(); move = 'pop'; }
  else { if (once(stack[stack.length - 1])) stack.pop(); stack.push(now); move = 'push'; ahead.length = 0; }
  if (now !== shown) { left = shown; shown = now; }
  listeners.forEach((fn) => fn(parseRoute()));
});
export function onRoute(fn: (r: Route) => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
/** The router's own history and listeners (player/returnTo.ts puts them back after the app started again). */
export const routerInternals = { stack, runs, keepRuns, listeners, setMove: (m: Move) => { move = m; },
  /** The place put on the screen by them: without it the page put back is taken, when left, for the start it replaced,
   *  and shown in its stead (the Downloads tapped, «Free up space» there). */
  settle: () => { const p = current(); if (p !== shown) { left = shown; shown = p; } } };
