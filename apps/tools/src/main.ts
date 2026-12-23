import './styles/fonts.css';
import './styles/base.css';
import './styles/tools.css';
import './styles/anime.css';
import './styles/cards.css';
import './styles/home.css';
import './styles/tap.css';
import './styles/capture.css';
import './theme/glass.css';
import './theme/gallery.css';
import './theme/editor.css';
import './styles/glass-tools.css';
import './styles/pclayout.css';
import './styles/settingspc.css';
import './styles/desk.css';
import './styles/pcwide.css';
import './styles/playerstreams.css';
import './styles/extras.css';
import './styles/tvmode.css';
import { applyDocumentLang, onLangChange, loadLang, loadRest, getLang, t, localDigits } from './i18n';
import { isRepoLink } from './manga/repoLink';
import { onRoute, parseRoute, navigate, openTab, dropPlace, leftPath, sectionOfRoute, lastMove, type Route } from './router';
import { h, icon, closeSheets } from './ui/dom';
import { wireScrollEdges } from './ui/scrollEdge';
import { wireRowLabels } from './ui/rowLabels';
const backNav = () => import('./ui/backnav');
import { applyChrome, onSettingsChange, getSettings, MAIN_NOTE_KEY, setUiFontModule } from './settings';
import { migrate as migrateProfiles, askAtStart, activeProfile, profiles, PROFILE_COLORS, PROFILE_GLYPHS } from './library/profiles';
import { lockedPlaces } from './library/parentalGate';
import './styles/library.css';
import './styles/tmdb.css';
import './styles/sync.css';
import { navPlacesAll, phoneSplit, SHORT } from './ui/navPlaces';
import { registerNativePlugins, isNative, nativePlatform, ktPlugin } from './native';
import { downloadsView } from './views/downloads';
import { getEngine, onEngineChange } from './engine';
import type { Task } from './engine/types';
// (undo-redo) The snackbar's Undo / Redo, a computer's Ctrl+Z, and a settings restore that can still be taken back.
import './styles/undo.css';
import './styles/phonesheets.css';
import './styles/phonelook.css';
import './styles/nav.css';
import { wireUndoKeys } from './ui/undo';
import { streamHooks } from './streams/hooks';
import { brandIcon, applyBrandIcon } from './ui/brandIcon';
import { putEngine } from './manga/engineHere';
// (The icon of the user's choosing on the page's own little icon too, from the start.)
// (0.26.7: the sliders' fill wired from its own small chunk — no slider is on the first screen; it scans the page when it
// comes and every slider added after.)
applyBrandIcon(); void import('./ui/slider').then((m) => m.wireSliderFill()); wireScrollEdges(); wireRowLabels();
void import('./ui/fitTopbar').then((m) => setTimeout(m.startFitTopbar, 0));

const app = document.getElementById('app')!;
// (A resize observer that had more to tell in one frame is the browser's own notice, not a fault: never shown.)
window.addEventListener('error', (e) => { if (/^ResizeObserver loop/.test(String(e.message))) return; console.error(e.error ?? e.message); void import('./ui/dom').then((m) => m.toast(String(e.error?.message ?? e.message), 'error', 6000)); });
window.addEventListener('unhandledrejection', (e) => { const r = (e as PromiseRejectionEvent).reason; console.error(r); void import('./ui/dom').then((m) => m.toast(String(r?.message ?? r), 'error', 6000)); });
let current: (HTMLElement & { dispose?: () => void }) | null = null; let currentKey = ''; let shownPath = ''; const scrolls = new Map<string, [number, number]>(); let noted = '';

/** A failed page's «Report this»: the bug report filled with the failure (views/bugReport.ts, loaded then). */
const reportBtn = (e: unknown): HTMLElement => h('button', { type: 'button', class: 'btn text kt-report-this', onclick: () => void import('./views/bugReport').then((m) => m.reportError(e)) }, t('bugRepThis'));
/** What a page shows while its code comes: on a phone its own frame — its name in the bar, the line its tabs stand on, its
 *  way back —, so a tap is answered at once and nothing jumps when the page is there. */
function frame(): HTMLElement[] {
  const spin = h('div', { class: 'center' }, h('div', { class: 'spinner' })); const r = parseRoute(); const d = ALL_DESTS().find((x) => x[0] === destOf(r));
  if (isPc() || !d || r.name === 'pick' || r.name === 'openWith') return [spin];
  const top = r.name === d[0]; const tabs = top && /^(anime|tv|videos|capture)$/.test(d[0]);
  return [h('div', { class: 'view frame' }, h('header', { class: 'topbar' }, top ? null : h('button', { type: 'button', class: 'icon-btn', 'data-icon': 'back', 'aria-label': t('back'), onclick: () => void backNav().then((m) => m.leavePlace()) }, icon('back')), h('div', { class: 'title' }, h('span', null, top ? t(d[2] as 'navDownloads') : ''))),
    tabs ? h('div', { class: 'frame-tabs', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')) : null, h('div', { class: 'body' }, spin))];
}
function lazyView(make: () => Promise<HTMLElement & { dispose?: () => void }>): HTMLElement & { dispose?: () => void } {
  const shell = h('div', { class: 'view' }, ...frame()) as HTMLElement & { dispose?: () => void };
  let inner: (HTMLElement & { dispose?: () => void }) | null = null; let gone = false;
  shell.dispose = () => { gone = true; inner?.dispose?.(); };
  void make().then((el) => { if (gone) { el.dispose?.(); return; } inner = el; shell.replaceChildren(el); }).catch((e) => { console.error(e); shell.replaceChildren(h('div', { class: 'center' }, h('p', null, String((e as Error)?.message ?? e)), reportBtn(e))); });
  return shell;
}

/* The navigation: a bar at the bottom on phones, a rail at the side on a PC (the reader's look). */
const ALL_DESTS = (): [string, string, string, () => void][] => navPlacesAll(getSettings()).map(([id, ic, key, path]) => [id, ic, key, () => goTab(id, path)]);
/** The places in the reader's order, those hidden left out (Settings always there, always last). */
const DESTS = (): [string, string, string, () => void][] => {
  // (A profile's places locked by parental controls hidden as well, until the parent PIN — library/parentalGate.ts.)
  const s = getSettings(); const all = ALL_DESTS(); const order = s.navOrder ?? []; const hidden = new Set([...(s.navHidden ?? []), ...lockedPlaces(activeProfile().id)]);
  const rank = (n: string) => { const i = order.indexOf(n); return i < 0 ? 100 + all.findIndex((d) => d[0] === n) : i; };
  // (A phone's bar too full for them all keeps its main places and puts the rest in its «≡» menu — buildNav.)
  const shown = all.filter((d) => d[0] !== 'settings' && !hidden.has(d[0]));
  return [...shown.sort((a, b) => rank(a[0]) - rank(b[0])), all[all.length - 1]];
};
const navKey = (s: ReturnType<typeof getSettings>) => s.addons.filter((a) => a === 'anime' || a === 'manga' || a === 'subtitles' || a === 'tv' || a === 'player' || a === 'files').sort().join() + (s.videosTab === false ? '-' : '') + JSON.stringify([s.navOrder ?? [], s.navHidden ?? [], s.navMain ?? null, lockedPlaces(activeProfile().id)]);
const wide = matchMedia('(min-width: 1024px) and (pointer: fine)');
// (TV mode — Settings → Controllers & TV, ui/padMap.ts: «auto» is on for Android with no touch screen and no mouse.
// Read here, without that module, so the big layout is there at the first paint; a TV takes the computer's rail.)
const tvOn = (): boolean => { try { const v = localStorage.getItem('kt.tvmode'); return v === 'on' || (v !== 'off' && window.Capacitor?.getPlatform?.() === 'android' && matchMedia('(any-pointer: none)').matches); } catch { return false; } };
document.documentElement.classList.toggle('tv-mode', tvOn());
const isPc = () => (document.documentElement.classList.contains('tv-mode') && matchMedia('(min-width: 720px)').matches) || (!!window.kurokawaTools && matchMedia('(min-width: 720px)').matches) || wide.matches;
let nav: HTMLElement | null = null;
function buildNav(): HTMLElement {
  const pc = isPc(); const dests = DESTS();
  // (Each place named for the screen reader and the tooltip too: the floating rail shows no names — styles/pclayout.css.)
  const items = dests.map(([name, ic, key, go]) => h('button', { type: 'button', class: pc ? 'rail-item' : 'nav-item', 'data-dest': name, onclick: go, ...(name === 'anime' ? { onpointerenter: warmAnime, onfocus: warmAnime } : {}), title: pc ? null : t(key as 'navDownloads'), 'aria-label': pc ? t(key as 'navDownloads') : null, 'data-tip': pc ? t(key as 'navDownloads') : null },
    h('span', { class: pc ? 'rail-pill' : 'nav-pill' }, icon(ic)), h('span', { class: pc ? 'rail-label' : 'nav-label' }, t((!pc && key === 'navSearch' ? 'navSearchShort' : key) as 'navDownloads')))); // (a phone's slot is a word wide)
  // (A computer: a sidebar — the app's name, «New download», each place by its icon and its name —, folded down to
  // the icons by its button or when the window is narrow.)
  if (pc) return railKeys(h('nav', { class: 'nav-rail', 'aria-label': t('appName') },
    h('div', { class: 'rail-brand' }, h('img', { src: brandIcon() || 'icons/icon.svg', alt: '', 'data-brand': '' }), h('b', { class: 'rail-name' }, t('appName')),
      h('button', { type: 'button', class: 'icon-btn rail-fold', title: t('railFold'), 'aria-label': t('railFold'), onclick: () => { const mini = !document.documentElement.classList.contains('rail-mini'); try { localStorage.setItem(RAIL_KEY, mini ? '1' : '0'); } catch { /* private */ } fitRail(); } }, icon('sidebar'))),
    h('button', { type: 'button', class: 'rail-fab', 'aria-label': t('addDownload'), 'data-tip': t('addDownload'), 'aria-haspopup': 'menu', onclick: (e: Event) => { const b = e.currentTarget as HTMLElement; void import('./views/fabMenu').then((m) => m.fabMenu(b)); } }, icon('plus'), h('span', { class: 'rail-fab-label' }, t('addDownload'))),
    h('div', { class: 'rail-items' }, ...items.slice(0, -1)), h('div', { class: 'rail-end' }, profileButton(), items[items.length - 1])));
  // (A phone with more places than fit: the reader's main ones, then «≡» at the end — the rest, Settings among them.)
  const split = phoneSplit(getSettings(), dests);
  if (!split) return h('nav', { class: 'bottom-nav', 'aria-label': t('appName') }, ...items);
  const more = h('button', { type: 'button', class: 'nav-item nav-more', 'data-menu': split.menu.map((d) => d[0]).join(), 'aria-haspopup': 'dialog', title: t('navMore'),
    onclick: () => void import('./views/navMenu').then((m) => m.navMenuSheet(dests, destOf(parseRoute()), { downloads: dlN })) },
  h('span', { class: 'nav-pill' }, icon('menu')), h('span', { class: 'nav-label' }, t('navMore')));
  return h('nav', { class: 'bottom-nav has-more', 'aria-label': t('appName') }, ...split.main.map((d) => items[dests.indexOf(d)]), more);
}
/** The computer's menu: the profile in use (its colour and glyph); a click opens «Who is watching?» to switch. */
function profileButton(): HTMLElement {
  const p = activeProfile(); const name = p.name || t('profileN', { n: localDigits(profiles().indexOf(p) + 1 || 1) }); const label = t('profileSwitchNamed', { name: `\u2068${name}\u2069` });
  const b = h('button', { type: 'button', class: 'rail-item rail-profile', 'aria-label': label, 'data-tip': label, onclick: () => void import('./views/profilesUi').then((m) => m.chooser()) },
    h('span', { class: 'rail-pill' }, h('span', { class: 'prof-av small', style: { '--prof-c': PROFILE_COLORS[p.color] ?? PROFILE_COLORS[0] }, 'aria-hidden': 'true' }, icon(PROFILE_GLYPHS[p.glyph] ?? 'user'))), h('span', { class: 'rail-label', dir: 'auto' }, name));
  // (The AniList picture over it while signed in: ui/railAvatar.ts, fetched only then.)
  const al = () => { if (b.isConnected || localStorage.getItem('kt.anilist.user')) void import('./ui/railAvatar').then((m) => m.railAvatar(b)); };
  if (localStorage.getItem('kt.anilist.user')) al(); window.addEventListener('kt-al-account', al);
  return b;
}
const RAIL_KEY = 'kt.rail.mini';
/** The phone's bar: a place's name too wide for its slot made smaller, down to 12 px (UIHUNT2: the least readable size),
 *  then its short name (ui/navPlaces.ts SHORT); only one still too wide takes two lines — never cut by an ellipsis.
 *  Measured after the bar is laid out, and again when the width changes or the interface's font has come in (the first
 *  start draws with the system's, wider or narrower). */
function fitNavLabels(): void {
  requestAnimationFrame(() => {
    if (!nav || isPc()) return;
    const all = [...nav.querySelectorAll<HTMLElement>('.nav-label')]; const wide = (l: HTMLElement) => l.scrollWidth > l.clientWidth + 0.5;
    for (const l of all) { l.classList.remove('fit2'); l.style.fontSize = ''; l.dataset.name ??= l.textContent ?? ''; l.textContent = l.dataset.name; l.closest('button')?.removeAttribute('aria-label'); }
    const seen = all.filter((l) => getComputedStyle(l).display !== 'none');
    // (Six share the width by their names: one wider than an even share takes its short name all the same — two long ones would touch.)
    const share = nav.clientWidth > innerWidth / 2 ? nav.clientWidth / all.length : Infinity; const text = document.createRange();
    const long = (l: HTMLElement) => { if (wide(l)) return true; text.selectNodeContents(l); return text.getBoundingClientRect().width > share; };
    for (const l of seen) {
      const short = SHORT[l.closest<HTMLElement>('[data-dest]')?.dataset.dest ?? ''];
      const px0 = parseFloat(getComputedStyle(l).fontSize) || 12; let px = px0; const shrink = () => { while (wide(l) && px > 12) { px -= 0.5; l.style.fontSize = `${px}px`; } };
      shrink(); if (!short || !long(l)) continue;
      l.closest('button')!.setAttribute('aria-label', l.closest('button')!.title); l.textContent = t(short as 'navSearchShort'); px = px0; l.style.fontSize = ''; shrink();
    }
    // (One made shorter leaves the others room, so all are measured again.)
    for (const l of seen) if (wide(l)) l.classList.add('fit2');
  });
}
try { document.fonts?.addEventListener('loadingdone', () => { if (!isPc()) fitNavLabels(); }); } catch { /* no font events */ }
window.addEventListener('resize', () => { if (!isPc()) fitNavLabels(); }, { passive: true });
/** (UIHUNT2) The phone's bar as tall as it really is — a name on two lines makes it taller —, the safe area below it left
 *  out: --nav-h, which the button over it (+) and the bars above it keep their distance from (0 with the bar at the
 *  screen's edge, a phone on its side). */
let navRo: ResizeObserver | null = null;
function watchNavHeight(n: HTMLElement): void {
  const put = () => { if (!n.isConnected || isPc()) return; const cs = getComputedStyle(n); const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 0; const r = n.getBoundingClientRect(); const hgt = r.width < innerWidth / 2 && r.height ? 0 : Math.round(r.height - safe); if (hgt > 0 || r.height) document.documentElement.style.setProperty('--nav-real', `${hgt}px`); void cs; };
  navRo?.disconnect(); if (typeof ResizeObserver !== 'undefined') { navRo = new ResizeObserver(put); navRo.observe(n); } put();
}
/** The menu's buttons in a row for the keys: Tab reaches each as before; the arrow keys (up and down, and the reading
 *  direction's two) move between them, Home and End go to the first and the last. */
function railKeys(nav: HTMLElement): HTMLElement {
  nav.addEventListener('keydown', (e: KeyboardEvent) => {
    const keys = ['ArrowUp', 'ArrowDown', 'Home', 'End']; if (!keys.includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = [...nav.querySelectorAll<HTMLElement>('button')].filter((b) => b.offsetParent !== null); const i = all.indexOf(document.activeElement as HTMLElement); if (i < 0) return;
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
    e.preventDefault(); all[j].focus();
  });
  return nav;
}
/** The animated background (a computer, when chosen) or a wallpaper of the reader's own (a phone too): its module
 *  fetched only then, after the first screen. */
let abg = false;
function animBg(): void { const b = getSettings().animBg; if (!abg && !(b && b !== 'off' && (isPc() || b.startsWith('scene:user:')))) return; abg = true; void import('./theme/animbg').then((m) => m.syncAnimBg()); }
/** The sidebar folded: as chosen (not chosen yet: unfolded only on a wide window), or by itself in a window too narrow for it. */
function fitRail(): void {
  let chosen: string | null = null; try { chosen = localStorage.getItem(RAIL_KEY); } catch { /* private */ }
  document.documentElement.classList.toggle('rail-mini', (chosen ? chosen !== '0' : innerWidth < 1440) || innerWidth < 1000);
}
window.addEventListener('resize', () => { if (isPc()) fitRail(); }, { passive: true });
window.addEventListener('kt-rail', fitRail);
function placeNav(): void {
  nav?.remove(); nav = buildNav(); nav.dataset.addons = navKey(getSettings()); nav.dataset.count = String(nav.querySelectorAll('[data-dest]').length);
  document.documentElement.classList.toggle('pc', isPc()); if (isPc()) { fitRail(); void import('./ui/pcShell').then((m) => m.startPcShell(nav!)); }
  if (isPc()) document.body.prepend(nav); else { document.body.append(nav); fitNavLabels(); watchNavHeight(nav); } void import('./ui/keyboard').then((m) => m.watchKeyboard());
  markNav(parseRoute()); if (abg) animBg(); markDl();
}
// (D12, Harbor's nav count: the downloads not over yet — under way, waiting, paused — counted on the Downloads place; on a
// computer its quick list, ui/dlPopover.ts, on hover or a right-click.)
let dlN = '';
function markDl(): void {
  const el = nav?.querySelector<HTMLElement>('[data-dest="downloads"]'); const pill = el?.firstElementChild; if (!el || !pill) return;
  let b = pill.querySelector('.dl-n'); if (!dlN) b?.remove(); else { if (!b) pill.append(b = h('span', { class: 'dl-n', 'aria-hidden': 'true' })); b.textContent = dlN; }
  if (isPc() && !el.dataset.pop) { el.dataset.pop = '1'; const pop = (e: Event) => void import('./ui/dlPopover').then((m) => m.dlPopover(el, e)); el.addEventListener('pointerenter', pop); el.addEventListener('contextmenu', (e) => { e.preventDefault(); pop(e); }); }
}
function countDownloads(): void {
  const got = (ts: Task[]) => { const n = ts.filter((x) => /^(downloading|metadata|checking|queued|paused)$/.test(x.state)).length; dlN = n ? (n > 99 ? `${localDigits(99)}+` : localDigits(n)) : ''; markDl(); };
  let off = getEngine().onChange(got); onEngineChange((e) => { off(); off = e.onChange(got); });
}
const destOf = sectionOfRoute;
/* Each tab remembers where it was (a show's page in Anime, a section of Settings…): going back to the tab
   brings that screen back as it was, scrolled where it was; tapping the tab that is open goes to its start. */
interface Kept { path: string; el: HTMLElement & { dispose?: () => void }; scroll: number; spots: [Element, number, number][] }
const kept = new Map<string, Kept>();
/** The page a link was tapped on in the same tab (a list, under the show or the download opened from it), kept the same
 *  way — one for each tab —, so Back is instant, in place, its rows as far along as they were. */
const under = new Map<string, Kept>();
const UNDER: Route['name'][] = ['anime', 'tv', 'downloads', 'manga', 'mangaPage'];
const drop = (m: Map<string, Kept>, k: string, but?: HTMLElement): void => { const x = m.get(k); if (!x) return; m.delete(k); if (x.el !== but) { x.el.dispose?.(); x.el.remove(); } };
/** The page in front put away as it is, for `m` to give back. */
function keep(m: Map<string, Kept>, k: string, path: string, el: Kept['el']): void {
  const spots: Kept['spots'] = []; for (const x of el.querySelectorAll('*')) { const y = x.scrollTop, z = x.scrollLeft; if (y || z) spots.push([x, y, z]); }
  drop(m, k, el); m.set(k, { path, el, scroll: window.scrollY, spots }); el.remove();
}
/** Anime's screen code and Discover's rows fetched ahead (views/animeDiscover prefetchDiscover): once a start-up, and
 *  not while Anime is open (its screens ask for what they show themselves). */
let animeWarm = false;
const warmAnime = (): void => { if (animeWarm || destOf(parseRoute()) === 'anime' || !getSettings().addons.includes('anime') || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return; animeWarm = true; void import('./views/anime').then(() => import('./views/animeDiscover')).then((m) => m.prefetchDiscover()).catch(() => { animeWarm = false; }); };
function goTab(dest: string, root: string): void {
  // (The open place tapped again on a phone: to its top, its tab, its start — ui/placeAgain.ts.)
  if (!isPc() && current && destOf(parseRoute()) === dest) void import('./ui/placeAgain').then((m) => m.again(dest, root, current)); else openTab(dest, root);
}
function markNav(r: Route): void {
  const dest = destOf(r);
  nav?.querySelectorAll<HTMLElement>('[data-dest], [data-menu]').forEach((b) => { const on = b.dataset.dest ? b.dataset.dest === dest : b.dataset.menu!.split(',').includes(dest); b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
}
wide.addEventListener('change', placeNav);
window.addEventListener('kt:tvmode', () => { document.documentElement.classList.toggle('tv-mode', tvOn()); placeNav(); });
// (A game controller: its module only once one is used — ui/gamepad.ts —, at once in TV mode for the remote's arrows.)
const padGo = (e?: Event): void => void import('./ui/gamepad').then((m) => m.startGamepad(e as GamepadEvent | undefined));
window.addEventListener('gamepadconnected', padGo, { once: true }); if (document.documentElement.classList.contains('tv-mode')) padGo();

function mount(route: Route): void {
  try { mountInner(route); } catch (e) { console.error(e); currentKey = ''; current?.remove(); current = h('div', { class: 'view' }, h('div', { class: 'body' }, h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('alert')), h('h2', null, t('crashTitle')), h('p', null, t('crashBody')), h('pre', { class: 'crash-detail', dir: 'ltr' }, `${String((e as Error)?.message ?? e)}\n${String((e as Error)?.stack ?? '').slice(0, 1200)}`), h('button', { type: 'button', class: 'btn tonal', onclick: () => { currentKey = ''; mount(parseRoute()); } }, t('retry')), reportBtn(e)))) as HTMLElement & { dispose?: () => void }; app.appendChild(current); }
}
/** What is asked for over the page rather than a page: a link, a .torrent or a shared title to add, an app to install —
 *  from another app, a notification, a search field. The page under it stays as it is, and is what Back leaves. */
function ask(route: Route): boolean {
  if ((route.name !== 'add' && route.name !== 'install' && route.name !== 'continue') || (route.name !== 'continue' && lockedPlaces(activeProfile().id).includes('downloads'))) return false;
  dropPlace(); if (!current) mountInner(parseRoute()); closeSheets();
  if (route.name === 'continue') { void import('./library/continueLast').then((m) => m.continueLast()); return true; }
  if (route.name === 'install') { const pth = route.p; setTimeout(() => void import('./views/apk').then((m) => m.installSheet(pth)), 80); return true; }
  // An AniList or MyAnimeList page opened with the app goes to the show's page (Open in another app's idea);
  // anything else into the Add sheet.
  const u = route.u ?? '';
  // (A shared title link, kurokawatools://title/<kind>/<id>: the title's page — library/titleLink.ts.)
  if (/^kurokawatools:\/\/title\//i.test(u)) { void import('./library/titleLink').then((m) => m.openTitleLink(u)); return true; }
  // (A link that adds a manifest add-on: a sheet that shows its host and asks first — never installed by itself.)
  if (/^(kurokawatools:\/\/addon\b|stremio:\/\/)/i.test(u)) { void import('./views/addonLink').then((m) => m.addonLinkSheet(u)); return true; }
  // (A repository of manga extensions — its own link or its list —: «Add a repository», which looks first and asks.)
  if (isRepoLink(u)) { void import('./views/manga/addRepo').then((m) => m.addRepoSheet(u)); return true; }
  const al = /anilist\.co\/anime\/(\d+)/i.exec(u); const mal = /myanimelist\.net\/anime\/(\d+)/i.exec(u);
  if (al || mal) {
    // (An AniList / MyAnimeList show: its page in the Anime tab — the add-on offered first when it is missing.)
    void (async () => { if (!getSettings().addons.includes('anime')) { const { needAddon } = await import('./addons/need'); const { t } = await import('./i18n'); if (!(await needAddon('anime', t('addonWhyAnime')))) return; } let id = al ? Number(al[1]) : 0; if (!id && mal) { const { gql } = await import('./anilist'); const d = await gql<{ Media: { id: number } | null }>('query ($mal: Int) { Media(idMal: $mal, type: ANIME) { id } }', { mal: Number(mal[1]) }, false).catch(() => null); id = d?.Media?.id ?? 0; } if (id) navigate(`/anime/${id}`); else void import('./views/add').then((m) => m.addSheet(u)); })();
    return true;
  }
  if (/anilist\.co\/manga\/\d|myanimelist\.net\/manga\/\d|mangadex\.org\/title\/[0-9a-f]{8}-|mangabaka\.(?:org|dev)\/\d/i.test(u)) { void import('./manga/openLink').then((m) => m.openMangaLink(u)); return true; }
  // (A .torrent handed over as data: shown as the file it is — its name, its files — not as its bytes; and a file
  // that is not a torrent at all said so.)
  if (/^data:application\/x-bittorrent;base64,/i.test(u)) {
    void (async () => { const { torrentB64Ok } = await import('./engine'); const { t } = await import('./i18n'); const { toast } = await import('./ui/dom'); const b64 = u.split(',')[1] ?? '';
      if (!torrentB64Ok(b64)) { toast(t('notATorrent'), 'error', 6000); return; }
      const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      (await import('./views/add')).addSheet('', { torrent: new File([bytes], 'download.torrent', { type: 'application/x-bittorrent' }) }); })();
    return true;
  }
  setTimeout(() => void import('./views/add').then((m) => m.addSheet(u)), 50); return true;
}
/** A page of tabs, with nothing searched in it. */
const tabbed = (r: Route): boolean => (r.name === 'anime' || r.name === 'tv' || r.name === 'videos') && !!r.tab && r.tab !== 'search' && Object.keys(r).filter((k) => r[k as keyof Route] !== undefined).length === 2;
function mountInner(route: Route): void {
  if (ask(route)) return;
  const key = JSON.stringify(route);
  if (key === currentKey && current) return;
  const prevRoute = currentKey ? (JSON.parse(currentKey) as Route) : null;
  currentKey = key;
  // (Where each place was scrolled to, for coming back to it with Back.)
  const was = prevRoute ? leftPath() : shownPath; if (current && noted !== was) scrolls.set(was, [window.scrollY, current.querySelector<HTMLElement>('.body')?.scrollTop ?? 0]); noted = '';
  const path = (shownPath = location.hash.replace(/^#/, '') || '/'); const dest = destOf(route); const how = lastMove();
  if (current && prevRoute && path !== was) {
    const pd = destOf(prevRoute); const asked = prevRoute.name === 'pick' || prevRoute.name === 'openWith';
    // Leaving a tab: its screen kept (not torn down) to come back to; a list under what was opened from it kept as well;
    // otherwise replaced.
    if (pd !== dest && !asked) keep(kept, pd, was, current);
    else if (pd === dest && how === 'push' && UNDER.includes(prevRoute.name)) keep(under, pd, was, current);
    else { current.dispose?.(); current.remove(); }
  } else { current?.dispose?.(); current?.remove(); }
  closeSheets();
  // (Files kept while it was choosing: the bottom bar it hides belongs to the place in front now, and hides again with it.)
  document.documentElement.classList.remove('files-selecting');
  // (A tab chosen in the page itself — a chip, a row's «See all» — is drawn as it was just asked for, never the page put
  // away under a link, which shows what was chosen then.)
  const back = how === 'replace' && prevRoute?.name === route.name ? undefined : [kept, under].find((m) => m.get(dest)?.path === path)?.get(dest);
  if (back) {
    for (const m of [kept, under]) if (m.get(dest) === back) m.delete(dest);
    drop(kept, dest); current = back.el; app.appendChild(current); window.dispatchEvent(new Event('kt:back'));
    if (current.querySelector('.files-selbar.phone-sel:not([hidden])')) document.documentElement.classList.add('files-selecting');
    requestAnimationFrame(() => { window.scrollTo(0, back.scroll); for (const [x, y, z] of back.spots) { x.scrollTop = y; x.scrollLeft = z; } });
    markNav(route); return;
  }
  drop(kept, dest);
  // (A place parental controls locked for this profile: the parent PIN asked first — views/parental.ts.)
  if (lockedPlaces(activeProfile().id).includes(dest)) current = lazyView(() => import('./views/parental').then((m) => m.lockedView(dest)));
  else switch (route.name) {
    case 'task': current = lazyView(() => import('./views/task').then((m) => m.taskView(route.id))); break;
    case 'settings': current = lazyView(() => import('./views/settings').then((m) => m.settingsView(route.section))); break;
    case 'addons': current = lazyView(() => import('./views/settings').then((m) => m.settingsView('addons'))); break;
    case 'subs': current = lazyView(() => import('./views/subs').then((m) => m.subsView(route.q))); break;
    case 'anime': current = lazyView(() => import('./views/anime').then((m) => m.animeView(route.tab as 'search' | undefined, route.q, route.genre || route.tag ? { q: '', genres: route.genre ? [route.genre] : [], tags: route.tag ? [route.tag] : [], notTags: [], formats: [], status: undefined, season: undefined, year: undefined, minScore: undefined, ...(route.tag ? { minTagRank: 0 } : {}) } : undefined))); break;
    case 'animeEntry': current = lazyView(() => import('./views/animeEntry').then((m) => m.animeEntryView(route.id))); break;
    case 'animeStudio': current = lazyView(() => import('./views/animeStudio').then((m) => m.animeStudioView(route.id, route.studio))); break;
    case 'screen': current = lazyView(() => import('./views/screen').then((m) => m.screenView())); break;
    case 'capture': current = lazyView(() => import('./capture/section').then((m) => m.captureView(route.tab))); break;
    // (0.21 P2: Android has its own, smaller page — the paired Bluetooth devices — views/batphone.ts.)
    case 'battery': current = lazyView(() => (nativePlatform() === 'android' ? import('./views/batphone').then((m) => m.batPhoneView()) : import('./views/battery').then((m) => m.batteryView()))); break;
    case 'files': current = lazyView(() => import('./views/files').then((m) => m.filesView(route))); break;
    case 'pick': current = lazyView(() => import('./views/pick').then((m) => m.pickView())); break;
    case 'openWith': current = lazyView(() => import('./views/openWith').then((m) => m.openWithView(route))); break;
    case 'videos': current = lazyView(() => import('./views/videos').then((m) => m.videosView(route))); break;
    case 'courses': current = lazyView(() => import('./views/courses').then((m) => m.coursesView(route))); break;
    case 'tv': current = lazyView(() => import('./views/tv').then((m) => m.tvView(route.tab as 'discover' | undefined, route.q))); break;
    case 'tvTitle': current = lazyView(() => import('./views/tvTitle').then((m) => m.tvTitleView(route.type, route.id, route.season, { addon: route.addon, addonType: route.addonType }))); break;
    case 'find': current = lazyView(() => import('./views/findAll').then((m) => m.findView(route.q))); break;
    case 'search': current = lazyView(() => import('./views/search').then((m) => m.searchView(route.q))); break;
    case 'manga': current = lazyView(() => import('./views/manga').then((m) => m.mangaView(route.tab))); break;
    case 'mangaPage': current = lazyView(() => import('./views/manga').then((m) => m.mangaView(route.page, route.at))); break;
    case 'mangaWork': case 'mangaRead': current = lazyView(() => import('./views/manga').then((m) => m.mangaFull(route.name === 'mangaWork' ? 'work' : 'read', route.at))); break;
    default: current = downloadsView(route.name === 'downloads' ? route.filter : undefined);
  }
  app.appendChild(current);
  window.scrollTo(0, 0);
  markNav(route);
  // (Back to a place, or its tab taken up again: scrolled as it was, again while what it shows comes in — until the reader takes it from there.)
  const again = how === 'pop' || (how === 'tab' && !!prevRoute && destOf(prevRoute) !== dest) || (how === 'replace' && tabbed(route) && prevRoute?.name === route.name && !isPc()); // (a tab of the page left and come back to: where it was)
  const sc = again && route.name !== 'files' ? scrolls.get(path) : undefined; // (Files keeps each folder's own.)
  if (sc && (sc[0] || sc[1])) {
    let held = false; const el = current; const hold = () => { held = true; }; const evs = ['touchstart', 'wheel', 'pointerdown', 'keydown']; for (const ev of evs) window.addEventListener(ev, hold, { capture: true, passive: true });
    for (const ms of [0, 200, 500, 1000, 2000, 3500]) setTimeout(() => { if (!held && current === el) { if (sc[0]) window.scrollTo(0, sc[0]); const b = el.querySelector<HTMLElement>('.body'); if (b && b.scrollTop < sc[1]) b.scrollTop = sc[1]; } if (ms === 3500) for (const ev of evs) window.removeEventListener(ev, hold, { capture: true }); }, ms);
  }
}

// (The language and the shell's state asked together: neither waits for the other before the first screen.)
// (A video another app handed over — native KtHanded, player/handedIn.ts —: asked for with them, so the player's
// opening screen, not another page, is the first thing drawn; then taken again whenever the phone says so.)
const handedIn = () => import('./player/handedIn'); const ktp = nativePlatform() === 'android' ? (ktPlugin() as unknown as { takePlay?(): Promise<import('./player/handedIn').Taken>; revived?(): Promise<{ revived?: boolean; go?: string | null } | null> } | null) : null;
if (ktp) addEventListener('kt:handed', () => void handedIn().then((m) => m.handed()));
// (Opened again after Android had ended it in the background: where it was, before anything is drawn — ui/placeKeep.ts —; a
// place asked for from the app's held icon: opened over the first screen, so Back has somewhere to go.)
const [, , handedFirst, revived] = await Promise.all([loadLang(getLang()), window.kurokawaTools?.ready?.(), ktp?.takePlay?.().catch(() => null), ktp?.revived?.().catch(() => null)]);
// (The Manga section's engine, where this shell can run one: put in its place, loaded with the first question.)
putEngine();
/** `fn` once, after the next frame is drawn (or 120 ms, when no frame comes — a hidden window). */
function afterFirstPaint(fn: () => void): void { let done = false; const go = () => { if (done) return; done = true; fn(); }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 120); }
// (Profiles: the registry made once — the data already here is the first profile —, deleted ones emptied.)
try { migrateProfiles({ hideUnreleased: getSettings().hideUnreleased }); } catch { /* storage closed: the first profile as ever */ }
registerNativePlugins();
applyDocumentLang();
setUiFontModule(() => import('./theme/uiFont'));
applyChrome();
// Prism's mini window (the computer): only the speed and what is downloading, nothing else started.
const MINI = location.hash.startsWith('#/mini');
// (The computer's screen translator over the screen: only its own view.)
const OVERLAY = location.hash.startsWith('#/overlay');
// (The player's subtitles window — the shell's kt-subpop.)
const SUBPOP = location.hash.startsWith('#/subpop');
// (PC mpv's floating player — the shell's kt-mpvpip.)
const MPVPIP = location.hash.startsWith('#/mpvpip');
if (MINI) { document.documentElement.classList.add('mini'); const { miniView } = await import('./views/mini'); app.replaceChildren(miniView()); }
else if (OVERLAY) { const { overlayView } = await import('./views/overlay'); app.replaceChildren(overlayView()); }
else if (SUBPOP) { const { subpopView } = await import('./views/subpop'); app.replaceChildren(subpopView()); }
else if (MPVPIP) { const { mpvPipView } = await import('./views/mpvpip'); app.replaceChildren(mpvPipView()); }
else {
  placeNav();
  // (The window's own bar: the Tauri shell has the page draw all of it, its buttons too — ui/winbar.ts, the Reader's —;
  // Electron's draws the system's buttons over the page's strip — ui/titlebar.ts.)
  if ((window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ === 'tauri') void import('./ui/winbar').then((m) => m.startWinBar(window.kurokawaTools as never));
  // (Only where the shell draws a title bar at all — a phone or the web never fetches it.)
  else if ((window.kurokawaTools as unknown as { titleBar?: unknown } | undefined)?.titleBar) void import('./ui/titlebar').then((m) => m.startTitleBar(window.kurokawaTools as never, t('appName')));
  // (At the start, before the first screen — each a listener or a setting another flow reads at once: a key, a
  // download's «done» or a shell's event in the first moments must find someone listening; the network and power
  // choices are in force before any download moves; the hand-over's hooks are there for the shell and the tests.)
  void backNav().then((m) => { m.wireBack(); m.wirePcBack(); });
  wireUndoKeys();
  streamHooks.recordWhere = (id, names) => { void import('./tv/alerts').then((m) => m.recordWhere(id, names)); };
  onSettingsChange((s) => { applyChrome(s); const want = navKey(s); if ((nav?.dataset.addons ?? '') !== want) placeNav(); animBg(); });
  // (The screensaver, when chosen: its idle watch fetched only then — ui/screensaver.ts.)
  const saver = (s = getSettings()) => { if (s.screensaver) void import('./ui/screensaver').then((m) => m.watchIdle()); }; saver(); onSettingsChange(saver);
  void import('./downloads/power').then((m) => m.applyPower());
  // (Once after 0.21 moved an install back to «Expressive 3»: the snackbar that says so and can undo it.)
  try { if (localStorage.getItem(MAIN_NOTE_KEY)) afterFirstPaint(() => window.setTimeout(() => void import('./theme/mainNote').then((m) => m.showMainNote()), 700)); } catch { /* private mode */ }
  // The privacy choices made once are applied at every start (DoH, screenshots blocked).
  { const s0 = getSettings(); const d = window.kurokawaTools as unknown as { setDoh?(o: { provider: string }): Promise<unknown> } | undefined; if (s0.doh !== 'off' && d?.setDoh) void d.setDoh({ provider: s0.doh, allowSystem: !!s0.dohSystem } as { provider: string }).catch(() => undefined);
    // (The phone: the app's Settings alone decide the app's DNS over HTTPS — «off» sent as much as a resolver, so the old
    // browser switch, which wrote the app's choice, cannot keep it on unseen. The browser has its own switch now.)
    void import('./native').then((n) => { const kp = n.ktPlugin() as unknown as { setDoh?(o: { provider: string }): Promise<unknown> } | null; if (kp?.setDoh) void kp.setDoh({ provider: s0.doh || 'off', allowSystem: !!s0.dohSystem } as { provider: string }).catch(() => undefined); }); if (s0.secureScreen) void import('./native').then((n) => (n.ktPlugin() as unknown as { secureScreen?(o: { on: boolean }): Promise<void> } | null)?.secureScreen?.({ on: true })); }
  // (Stage P9: the computer's two builds. The Tauri build: its first-run screen once — carrying the offer of the data the
  // previous (Electron) version handed over —, else that offer alone when there is one (ui/firstrun.ts startScreens).
  // The Electron build: the hand-over's maker reachable by the shell without an import (tests/support/bridge-handover.cjs (frozen) prepare
  // runs window.__KT_HANDOVER__.beforeInstall() and installs the Tauri build only on true), and a while after the start
  // the move offered when a release carries it — never while main.cjs's RUST_SWITCH is off (switchInfo answers null).)
  // (Both shells that give window.kurokawaHandover: the tests' and CI's way in too — make, snapshot, the offer.)
  if ((window as unknown as { kurokawaHandover?: unknown }).kurokawaHandover) {
    const ho = () => import('./handover'); const hs = () => import('./ui/handoversheet');
    try { Object.defineProperty(window, '__KT_HANDOVER__', { configurable: true, value: Object.freeze({ make: () => ho().then((m) => m.makeHandover()), beforeInstall: () => hs().then((m) => m.handoverBeforeInstall()), snapshot: () => ho().then((m) => m.profileSnapshot()), atStart: () => hs().then((m) => m.handoverAtStart()), restore: (dir?: string, mode?: 'auto' | 'copy' | 'merge') => ho().then(async (m) => { const f = await m.handoverApi()!.find!(dir); return m.restoreHandover(f, undefined, { mode }); }) }) }); } catch { /* defined already */ }
  }
  if ((window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ === 'tauri') void import('./ui/firstrun').then((m) => m.startScreens()).catch(() => undefined)
  // (Phone and web: the first start's setup in steps, ui/onboard.ts — loaded only while it is not done.)
  else try { if (localStorage.getItem('kt.onboard') !== 'done' && !navigator.webdriver) { const fresh = !localStorage.getItem('kt.settings'); void import('./ui/onboard').then((m) => m.startOnboarding(fresh)).catch(() => undefined); } } catch { /* private mode */ }
  // (After the hand-over: the downloads both versions share run in one of them — told when the other holds them.)
  if ((window as unknown as { kurokawaHandover?: { owner?: unknown } }).kurokawaHandover?.owner) void import('./ui/ownersheet').then((m) => m.startOwnerWatch()).catch(() => undefined);
  else if ((window as unknown as { kurokawaHandover?: { shell?: string } }).kurokawaHandover?.shell === 'electron') window.setTimeout(() => void import('./rustswitch').then((m) => m.offerRustSwitch()).catch(() => undefined), 20000);
  void import('./downloads/recorder').then((m) => m.startRecorder());
  void import('./downloads/sidecars').then((m) => m.startSidecars());
  void import('./downloads/hotkeys').then((m) => m.startHotkeys());
  void import('./downloads/done').then((m) => m.startDoneWatch());
  void import('./downloads/browserEvents').then((m) => m.startBrowserEvents());
  void import('./downloads/net').then((m) => m.applyNet());
  void import('./ui/dropzone').then((m) => m.startDropAndKeys());
  // (A download finishing in the first moments still unpacked, an episode still marked watched; the video limit in force before a job can start.)
  if (getSettings().addons.includes('anime')) void import('./anime/progress').then((m) => m.watchProgress());
  if (getSettings().addons.includes('manga')) void import('./manga/start').then((m) => m.startManga());
  if (Object.keys(localStorage).some((k) => /^kt\.sync\.(trakt|simkl)\..+\.token$/.test(k))) void import('./sync/auto').then((m) => m.startAutoSync());
  if (getSettings().addons.includes('archives')) void import('./archives/auto').then((m) => m.watchArchives());
  if (getSettings().addons.includes('video')) void import('./video/queue').then((m) => m.applyVideoQueue());
  onLangChange(() => { window.dispatchEvent(new Event('kt:forget')); currentKey = ''; placeNav(); mount(parseRoute()); });
  // (F5 on a computer — ui/pcKeys.ts —: the page in front made anew, its data asked for again.)
  window.addEventListener('kt:remount', () => { currentKey = ''; mount(parseRoute()); });
  // (The same page made anew — another language, F5 —: scrolled where it was, not at its top.)
  const stay = () => { const path = shownPath; const [y, b] = scrolls.get(path) ?? [0, 0]; let there = !y && !b;
    for (const ms of [0, 150, 500]) setTimeout(() => { if (there || shownPath !== path) return; const el = current?.querySelector<HTMLElement>('.body'); if (y) window.scrollTo(0, y); if (el && b) el.scrollTop = b; there = window.scrollY >= y - 1 && (el?.scrollTop ?? b) >= b - 1; }, ms); };
  onLangChange(stay); window.addEventListener('kt:remount', stay);
  // (A setting that changes what kept screens show — the TV keys, views/tvKeys.ts —: they are made anew when next opened.)
  window.addEventListener('kt:forget', () => { for (const m of [kept, under]) for (const k of [...m.keys()]) drop(m, k); });
  // (The phone: where the page is, kept as it moves — read once, before this start could write over it, for the page that
  // comes back after Android ended its renderer; ui/restore.ts decides whether this start is such a return.)
  const ROUTE_KEY = 'kt.resume.route'; let routeWas: string | null = null;
  if (nativePlatform() === 'android') { try { routeWas = localStorage.getItem(ROUTE_KEY); } catch { /* none */ } addEventListener('hashchange', () => { try { localStorage.setItem(ROUTE_KEY, location.hash.slice(0, 2000)); } catch { /* none */ } }); }
  onRoute(mount);
  if (revived?.revived) { const left = !!localStorage.getItem('kt.tmp.playerFrom'); const at = await import('./ui/placeKeep').then((m) => m.takePlace()).catch(() => null); if (at) scrolls.set(at.path, at.scroll); if (left) window.setTimeout(() => void import('./library/continueLast').then((m) => m.offerLeft()), 900); }
  if (handedFirst?.play || handedFirst?.waiting) await handedIn().then((m) => { void m.handed(handedFirst); });
  mount(parseRoute());
  if (ktp) { const go = (p: string) => { if (!/^\/(add|continue|find|files)$/.test(p)) return false; navigate(p); return true; }; (window as unknown as { __KT_GO__?: (p: string) => boolean }).__KT_GO__ = go; if (revived?.go) go(revived.go); }
  // («Who is watching?» at the start: several profiles and «Ask at start», or a PIN on the one in use.)
  if (askAtStart()) void import('./views/profilesUi').then((m) => m.chooser({ start: true }));
  if (nativePlatform() === 'android') void import('./ui/restore').then((m) => m.afterRendererLoss(routeWas)).catch(() => undefined);
  // (Another app's «pick a file» waiting when the page starts — the app opened cold by the request, the hand-over's own
  // address lost —: the picker, once the hand-over has had its moment.)
  if (nativePlatform() === 'android') window.setTimeout(() => void import('./native').then(async ({ ktPlugin }) => { const p = ktPlugin() as unknown as { pickRequest?(): Promise<{ request: string | null }> } | null; const r = p?.pickRequest ? await p.pickRequest().catch(() => null) : null; if (r?.request && parseRoute().name !== 'pick') navigate(`/pick?t=${Date.now()}`); }), 1200);
  // (The rest — heavy or periodic work nobody waits for — once the first screen is drawn.)
  afterFirstPaint(() => {
  animBg(); countDownloads(); if (!navigator.onLine) void import('./ui/offline').then((m) => m.offlineStart());
  // (The rest of the strings — every screen but this one waits for them — fetched once the list is up and the page idle,
  // so the first other screen opened does not wait for them.)
  { const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback; if (idle) idle(() => void loadRest(), { timeout: 1500 }); else setTimeout(() => void loadRest(), 300); }
  // (Extractions a crash or a stop left half done: the computer tidies finished ones whose Undo offer ended, once, when idle; Files shows the rest.)
  // (The phone remote, when it was left on: started again a moment after the first screen — src/remote/host.ts.)
  if (getSettings().remote?.on && (window.kurokawaTools as unknown as { remote?: unknown } | undefined)?.remote) setTimeout(() => void import('./remote/host').then((m) => m.startRemote()).catch(() => {}), 2500);
  if ((window.kurokawaTools as unknown as { archiveShelf?: unknown } | undefined)?.archiveShelf) { const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback; const run = () => void import('./views/extractShelf').then((m) => m.shelfAtStart()).catch(() => {}); if (idle) idle(run, { timeout: 5000 }); else setTimeout(run, 2000); }
  void import('./downloads/relink').then((m) => m.startAutoRelink());
  // (The offer to undo a restore, and the update check's code — it waits 3 s before it asks anyway —: nobody waits for them.)
  void import('./backup').then((m) => m.offerRestoreUndo());
  void import('./updates').then((m) => m.scheduleAutoCheck());
  // (Caches grown too large, or the site's storage near its quota: trimmed once, well after start — storage/recovery.ts.)
  window.setTimeout(() => void import('./storage/recovery').then((m) => m.proactiveStorageCleanup()).catch(() => undefined), 20000);
  void import('./ui/phoneNav').then((m) => m.startPhoneNav({
    view: () => current,
    // (A tab tapped: where the one left was read to, before its page empties itself.)
    leaving: () => { if (current) { noted = location.hash.replace(/^#/, '') || '/'; scrolls.set(noted, [window.scrollY, current.querySelector<HTMLElement>('.body')?.scrollTop ?? 0]); } },
    // (The bar's places in the bar's order: with the «≡» menu, only the main ones — a menu-only page does not swipe.)
    step: (dir) => { const all = DESTS(); const ds = isPc() ? all : phoneSplit(getSettings(), all)?.main ?? all; const i = ds.findIndex((d) => d[0] === destOf(parseRoute())); const nx = ds[i + dir]; if (i < 0 || !nx) return false; nx[3](); return true; },
  }));
  // (The Player add-on comes with ffmpeg — for the sound a web view cannot play, clips and chapters —: one installed
  // before it came with it gets it now, offered once, a while after the app opens.)
  if (getSettings().addons.includes('player')) window.setTimeout(() => void (async () => { const pk = await import('./packs'); if (!pk.packsHere()) return; const want = pk.packNames().filter((n) => n === 'ffmpeg' || n === 'mpv'); const need = await pk.packsToFetch(want).catch(() => []); if (!need.length) return; try { if (localStorage.getItem('kt.playerPacksAsked') === need.map((x) => x.n).join()) return; localStorage.setItem('kt.playerPacksAsked', need.map((x) => x.n).join()); } catch { /* none */ } const { t } = await import('./i18n'); await pk.ensurePacks(need.map((x) => x.n), t('packWhyPlayer'), { start: true }); })().catch(() => undefined), 8000);
  if (getSettings().addons.includes('debrid')) void import('./debrid/transfers');
  // (Add-ons, themes and wallpapers from the repository: at idle, back in the foreground, every 6 hours — liveUpdates.ts.)
  void import('./liveUpdates').then((m) => m.startLiveChecks()).catch(() => undefined);
  void import('./ui/imgRetry').then((m) => m.startImgRetry());
  void import('./desktopStarter').then((m) => m.startDesktopStarter());
  void import('./downloads/background').then((m) => { m.startScheduler(); m.startClipboardWatch((text) => void import('./views/add').then((a) => a.addSheet(text))); });
  if (getSettings().addons.includes('anime')) void import('./anime/auto').then((m) => m.startAuto());
  // (Anime opens at once the first time too: its code and Discover's rows fetched a few seconds after the start, when idle.)
  if (getSettings().addons.includes('anime')) window.setTimeout(() => { const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback; if (idle) idle(warmAnime, { timeout: 2500 }); else warmAnime(); }, 3000);
  if (getSettings().addons.includes('tv')) void import('./tv/auto').then((m) => m.startTvAuto());
  void import('./tv/alerts').then((m) => m.startAlerts());
  void import('./downloads/trash').then((m) => m.startTrash());
  void import('./ui/crash').then((m) => m.showLastCrash());
  // (Public trackers for torrents, refreshed daily, handed to the phone's engine.)
  void import('./downloads/trackers').then((m) => m.startTrackers());
  // (Watched episodes let go after the days chosen.)
  if (getSettings().addons.includes('anime') || getSettings().addons.includes('tv')) void import('./downloads/episodeCache').then((m) => m.startEpisodeCache());
  // (AN3) The folder layout kept by itself: finished downloads tidied into it, its root watched.
  void import('./downloads/tidy').then((m) => m.startTidy());
  if (getSettings().addons.includes('video')) void import('./video/ytdlp').then((m) => m.autoUpdateVideo());
  });
  // (Everything that works in the background starts once the first screen is drawn — not before it: the list is
  // usable sooner. A window that opens hidden — no frames — starts it all the same, a moment later.)
  document.documentElement.dataset.platform = nativePlatform();

  // (Back — Android's key, the page's kt:back, the browser's own history —: ui/backnav.ts wireBack, with the computer's ways.)
  // Links handed to the app (a magnet opened with it, a .torrent shared): straight into the add sheet.
  // (A video or a sound opened with «Kurokawa Player» from another app: straight into the player, where it asked.)
  // (A phone app's answer that came after Android let this app go: Capacitor hands it back on the next start.)
  try { (window.Capacitor as unknown as { Plugins?: { App?: { addListener?(ev: string, fn: (r: { pluginId?: string; methodName?: string; data?: unknown }) => void): unknown } } } | undefined)?.Plugins?.App?.addListener?.('appRestoredResult', (r) => { if (r?.pluginId === 'KurokawaTools' && r.methodName === 'openPlayerApp') void import('./player/external/run').then((m) => m.restoredResult(r.data as never)); }); } catch { /* no App plugin */ }
  window.addEventListener('kt:play', (e) => void handedIn().then((m) => m.play((e as CustomEvent).detail)));
  window.addEventListener('kt:open', (e) => { const u = (e as CustomEvent<string>).detail; if (u) navigate(`/add?u=${encodeURIComponent(u)}`); });
  // (The app started again while a video was open in its player: back to that page, its history — player/returnTo.ts.)
  try { if (localStorage.getItem('kt.tmp.playerFrom')) void import('./player/returnTo').then((m) => m.restoreAtStart()); } catch { /* none */ }
  // (The page loaded again while a television plays: its bar is back — src/cast/run.ts.)
  try { if (sessionStorage.getItem('kt.tmp.cast')) void import('./cast/run').then((m) => m.resume()); } catch { /* none */ }
  if (location.hash.startsWith('#/open?')) { const u = new URLSearchParams(location.hash.split('?')[1]).get('u'); if (u) navigate(`/add?u=${encodeURIComponent(u)}`, true); }

  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !isNative()) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => undefined); });
  } else if (isNative()) {
    void navigator.serviceWorker?.getRegistrations?.().then((regs) => regs.forEach((r) => void r.unregister())).catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__ktInstallPrompt = e as unknown as { prompt(): Promise<void> }; });
}
