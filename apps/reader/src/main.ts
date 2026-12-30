// (First: the recorder's clock and observers start before anything else is run — src/diag.ts.)
import { diagScreen, diagMark, diagReaderLeft, diagBookClosed, diagEvent } from './diag';
import { normalizeForSearch } from './formats/types';
import { cmapsUrl, loadSlim } from './slim';
import './styles/fonts.css';
import { applyBrandIcon } from './ui/brandIcon';
// (The icon of the user's choosing on the page's own little icon too, from the start.)
applyBrandIcon();
import './styles/base.css';
import './styles/pins.css';
import { applyDocumentLang, onLangChange, loadLang, loadFallback, getLang, t } from './i18n';
import { onRoute, parseRoute, navigate, lastMove, type Route } from './router';
import { h, closeSheets } from './ui/dom';
import { libraryView } from './views/library';
import { applyChrome, onSettingsChange, getSettings, warmFonts } from './settings';
import { loadFonts } from './fonts';
import { loadExtras } from './fontextras';
import { initNativeBridges, isNative, setVolumeKeys, launchUrl, openLaunchUrl, isHandedFile } from './native';
import { registerNativePlugins } from './capacitor';
import { initPcShell } from './ui/pcshell';
import { startRangeFill } from './ui/rangefill';
import { takeResume } from './resume';
// (Undo / redo — src/ui/undo.ts, loaded with the first thing that can be undone; its look here, with the rest.)
import './styles/undo.css';
import './styles/readingdict.css';

const app = document.getElementById('app')!;
let current: (HTMLElement & { dispose?: () => void }) | null = null;
let currentKey = '';

/** A view whose code is fetched when first wanted: a shell now, the view inside it when it arrives. */
function lazyView(make: () => Promise<HTMLElement & { dispose?: () => void }>): HTMLElement & { dispose?: () => void } {
  const shell = h('div', { class: 'view' }, h('div', { class: 'center' }, h('div', { class: 'spinner' }))) as HTMLElement & { dispose?: () => void };
  let inner: (HTMLElement & { dispose?: () => void }) | null = null; let gone = false;
  shell.dispose = () => { gone = true; inner?.dispose?.(); };
  // (`ready`: the view inside it has come — what is restored of it on the way back waits for that.)
  (shell as HTMLElement & { ready?: Promise<void> }).ready = make().then((el) => { if (gone) { el.dispose?.(); return; } inner = el; shell.replaceChildren(el); }).catch((e) => { console.error(e); shell.replaceChildren(h('div', { class: 'center' }, String(e))); });
  return shell;
}

/* The way back: a view left is remembered as it was — how far each of its scrolling parts was scrolled, which
 * of its sections were open — and shown so again when the reader comes back to it (the views are built
 * anew each time). Kept per address, for the session. */
interface ViewState { scrolls: { path: number[]; top: number; left: number }[]; open: string[] }
const states = new Map<string, ViewState>();
let currentPath = '';
const pathOf = (root: Element, el: Element): number[] => { const p: number[] = []; for (let e: Element = el; e !== root && e.parentElement; e = e.parentElement) p.unshift(Array.prototype.indexOf.call(e.parentElement.children, e)); return p; };
const at = (root: Element, path: number[]): HTMLElement | null => { let e: Element | null = root; for (const i of path) { e = e?.children[i] ?? null; if (!e) return null; } return e as HTMLElement; };
function snapshot(view: HTMLElement): ViewState {
  const scrolls: ViewState['scrolls'] = [];
  for (const el of Array.from(view.querySelectorAll<HTMLElement>('*'))) if (el.scrollTop > 0 || el.scrollLeft !== 0) scrolls.push({ path: pathOf(view, el), top: el.scrollTop, left: el.scrollLeft });
  const open = Array.from(view.querySelectorAll('section.card[id]')).filter((c) => !c.classList.contains('collapsed')).map((c) => c.id);
  return { scrolls, open };
}
function restore(view: HTMLElement, s: ViewState): void {
  for (const c of Array.from(view.querySelectorAll('section.card[id]'))) c.classList.toggle('collapsed', !s.open.includes(c.id));
  if (!s.scrolls.length) return;
  // (A view still arriving — a list drawn in batches, a page fetched — is scrolled as far as it reaches, again
  // and again for a while, until every part is where it was; a touch of the reader's ends it.)
  let tries = 0; let stop = false;
  const halt = () => { stop = true; };
  view.addEventListener('touchstart', halt, { once: true, passive: true }); view.addEventListener('wheel', halt, { once: true, passive: true }); view.addEventListener('keydown', halt, { once: true });
  const step = () => {
    if (stop || !view.isConnected) return;
    let pending = false;
    for (const sc of s.scrolls) {
      const el = at(view, sc.path);
      if (!el) { pending = true; continue; }
      if (Math.abs(el.scrollTop - sc.top) > 1) { el.scrollTop = sc.top; if (Math.abs(el.scrollTop - sc.top) > 1) pending = true; }
      if (sc.left !== 0 && Math.abs(el.scrollLeft - sc.left) > 1) el.scrollLeft = sc.left;
    }
    if (pending && ++tries < 40) setTimeout(step, 100);
  };
  requestAnimationFrame(step);
}

function mount(route: Route, keepSheets = false, inPlace = false): void {
  const key = JSON.stringify(route);
  if (key === currentKey && current) return;
  // (The reader left — for another screen, or another book: why, for the Performance page.)
  if (currentKey.startsWith('{"name":"read"')) { diagReaderLeft(route.name, lastMove()); diagBookClosed(); }
  currentKey = key;
  diagScreen(route.name);
  if (current && currentPath && !currentPath.startsWith('/read/')) { try { states.set(currentPath, snapshot(current)); } catch { /* not kept */ } }
  current?.dispose?.();
  current?.remove();
  if (!keepSheets) closeSheets();
  document.querySelectorAll('.sel-toolbar, .lightbox').forEach((e) => e.remove());
  switch (route.name) {
    // (Each view's code fetched when first wanted: the library alone at start.)
    case 'read': current = lazyView(() => import('./views/reader').then((m) => m.readerView(route.ids))); break;
    case 'book': current = lazyView(() => import('./views/book').then((m) => m.bookView(route.id))); break;
    case 'settings': current = lazyView(() => import('./views/settings').then((m) => m.settingsView())); break;
    case 'notes': current = lazyView(() => import('./views/notes').then((m) => m.notesView())); break;
    case 'catalog': current = lazyView(() => import('./views/catalog').then((m) => m.catalogView(route.url, route.q))); break;
    case 'sources': current = lazyView(() => import('./views/sources').then((m) => m.sourcesView(route.src, route.book, route.q, route.shelf, route.tags))); break;
    default: current = libraryView();
  }
  app.appendChild(current);
  window.scrollTo(0, 0);
  currentPath = location.hash.replace(/^#/, '') || '/';
  const kept = (inPlace || lastMove() === 'pop') && route.name !== 'read' ? states.get(currentPath) : undefined;
  if (kept) { const view = current; const ready = (view as HTMLElement & { ready?: Promise<void> }).ready; if (ready) void ready.then(() => { if (view.isConnected) restore(view, kept); }); else restore(view, kept); }
}

// (The interface's language fetched before anything is drawn in it — and, beside it, what another app handed over at
// this start: a file opened with the app is opened straight away, no other view drawn before its book.)
registerNativePlugins();
const [, launch] = await Promise.all([loadLang(getLang()), launchUrl()]);
applyDocumentLang();
applyChrome();
initPcShell();
startRangeFill();
// (The window's own title bar on a computer: drawn whole by the page in the Tauri shell, which marks itself —
// ui/winbar.ts —; Electron's draws the system's buttons over the page's strip — ui/titlebar.ts.)
if ((window as unknown as { __KR_SHELL__?: string }).__KR_SHELL__ === 'tauri') void import('./ui/winbar').then((m) => m.startWinBar((window as unknown as { kurokawaDesktop?: never }).kurokawaDesktop));
else void import('./ui/titlebar').then((m) => m.startTitleBar((window as unknown as { kurokawaDesktop?: never }).kurokawaDesktop, t('appName')));
setTimeout(() => void import('./ui/share').then((m) => m.clearShareCache()), 8000);
void loadFonts();
void loadExtras();   // (the optional reading fonts kept on the device: src/fontextras.ts)
// (A slim package: what it left out, and the chosen font fetched before the first book opens.)
void loadSlim().then((sl) => { if (sl.fonts) warmFonts(); });
window.addEventListener('kr:font-missing', () => void import('./ui/dom').then((m) => m.toast(t('fontFetchFailed'), 'info', 5000)));
initNativeBridges();
// (Chromium, from 152 on, hangs for good where a menu is asked for over selected words — a long press asks for one —: for its
// «copy link» it looks for the words before them, and never gets past a longer word that holds the same letters, a hamza letter
// with a vowel sign first: «إِنَّ», then «فَإِنَّ». No system menu there; the reader's own stands over the words already.)
document.addEventListener('contextmenu', (e) => {
  if (document.getSelection()?.isCollapsed === false && !(e.target as Element).closest?.('input, textarea, [contenteditable]') && /[آ-ئۀۂۓ]\p{M}/u.test(document.body.textContent ?? '')) e.preventDefault();
}, true);
// (The volume keys are taken only while a book is open — src/readkeys.ts —: let go at the start, whatever an
// older version left asked for.)
void setVolumeKeys(false);
// (What the first screen does not need waits for the browser to be idle — a phone draws the library first.)
const idle = (fn: () => void, after = 2500, timeout = 3000): void => {
  // (After a pause, so the first taps have the connection to themselves, then when the browser has nothing to do.)
  setTimeout(() => { const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o: { timeout: number }) => number }).requestIdleCallback; if (ric) ric(fn, { timeout }); else fn(); }, after);
};
// (English, the fallback for a string a table lacks, fetched after an Arabic start: Arabic's table is whole.)
idle(() => void loadFallback());
// (The update checks loaded once the first screen is up: nothing on it needs them.)
idle(() => void import('./updates').then((m) => m.scheduleAutoCheck()).catch(() => undefined));
// (Stage R6b + R6a: the Tauri build's first start — ONE screen: the first-run page over the library (language, look,
// the library from the previous version, opening books with the app), which carries the hand-over's offer when the
// previous (Electron) version left one; when the first run was done before, that offer alone. ui/firstrun.ts
// startScreens; the offer itself ui/handoversheet.ts.)
if ((window as unknown as { __KR_SHELL__?: string }).__KR_SHELL__ === 'tauri') void import('./ui/firstrun').then((m) => m.startScreens()).catch(() => undefined);
setTimeout(() => void import('./sources/updates').then((m) => m.scheduleUpdateChecks()).catch(() => undefined), 4000);
// (Downloads the app was closed in the middle of: taken up again.)
setTimeout(() => void import('./downloads').then((m) => m.resumeDownloads()).catch(() => undefined), 2500);
// (The app lock, Android: asked for at once when on.)
void import('./applock').then((m) => m.initAppLock()).catch(() => undefined);
// (The automatic backup, when due — well after the start, out of its way.)
// (Once after the update: the keys earlier versions put into the automatic backups taken out of them, and the data
// deleted books left behind let go.)
setTimeout(() => void import('./backup').then(async (m) => { await m.scrubAutoBackups().catch(() => undefined); await m.autoBackupIfDue(); }).catch(() => undefined), 30000);
setTimeout(() => void import('./library').then((m) => m.cleanOrphansOnce()).catch(() => undefined), 35000);
// AniList changes made while it could not be reached, sent now (and when the network comes back).
setTimeout(() => { try { if (localStorage.getItem('kr.al.pending')) void import('./ui/track').then((m) => { m.watchPending(); void m.flushTracking(); }).catch(() => undefined); } catch { /* private mode */ } }, 5000);
// (An OAuth return is taken up at once; the rest of the sync's start waits for idle.)
(location.search.includes('code=') ? (fn: () => void) => fn() : idle)(() => void import('./sync').then((m) => m.initSync(() => void import('./ui/syncsheet').then((u) => u.askSyncSheet()))).catch(() => undefined));
idle(() => void import('./samples').then((m) => m.renewSamples()).catch(() => undefined), 5000);
// (Stage R6a, the computer's apps only — the shells that give window.kurokawaHandover: both give the tests and the
// update their way in — src/handover.ts; the Electron bridge build's switch (tests/support/bridge-handover.cjs (frozen) prepare) runs
// beforeInstall() and installs the Rust build only on true. The Rust build's offer at the start: above, startScreens.)
if ((window as unknown as { kurokawaHandover?: { find?: unknown } }).kurokawaHandover) {
  const ho = () => import('./handover'); const hs = () => import('./ui/handoversheet');
  Object.defineProperty(window, '__KR_HANDOVER__', { configurable: true, value: Object.freeze({
    make: () => ho().then((m) => m.makeHandover()), beforeInstall: () => hs().then((m) => m.handoverBeforeInstall()),
    snapshot: () => ho().then((m) => m.profileSnapshot()), atStart: () => hs().then((m) => m.handoverAtStart()) }) });
}
onSettingsChange((s) => applyChrome(s));
// (The same view in the new language, digits or direction: where it was scrolled, its open sections still open.)
onLangChange(() => { currentKey = ''; mount(parseRoute(), false, true); });
onRoute(mount);
const route0 = parseRoute();
const handed = isHandedFile(launch);
// (A file handed over: «Opening <name>…» — src/native.ts — until its book shows; nothing is drawn beneath it until
// then, and the book's view goes on top of this start's view (the library: Back leads there). Not a book after all —
// fonts, a backup, a question, a failure —: the view of the address it left, its question kept open.)
// (A file slow to read and import: once «Opening…» gives way — after 20 s, src/native.ts showOpening —, the start's view
// is drawn under it, not an empty screen; the book still opens over it when it is ready.)
if (handed) { const slow = window.setTimeout(() => { if (!current) mount(parseRoute(), true); }, 20000); void openLaunchUrl(launch).then(() => { window.clearTimeout(slow); if (!current) mount(parseRoute(), true); }); }
else mount(route0);
if (launch && !handed) void openLaunchUrl(launch);
// A book the app was ended under (by the system, for its memory) opened again where it was — not the library.
const startsOnLibrary = location.hash === '' || location.hash === '#/' || location.hash === '#';
// (Loaded again by the Android shell because the page did not answer Back — MainActivity checkBack —: on the library,
// the book not opened again, and the rescue kept for the Performance page.)
const rescued = /[?&]kr-rescued=1/.test(location.search);
if (rescued) { diagEvent('rescued'); try { localStorage.removeItem('kr.reading'); } catch { /* none */ } try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* kept */ } }
const resumed = startsOnLibrary && !rescued && !handed ? takeResume() : null;
if (resumed) { diagEvent('resume'); navigate(`/read/${resumed.join(',')}`); }
else if (current && route0.name === 'library') diagMark('shown');
// Optionally resume the last book on a cold start.
else if (getSettings().openLastOnLaunch && startsOnLibrary && !handed) {
  void import('./db').then(({ db }) => db.allBooks()).then((books) => {
    const last = books.filter((b) => b.lastOpenedAt).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0];
    if (last) navigate(`/read/${last.id}`);
  });
}

// Offline support.
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !isNative()) {
  // (The page's load may have come already: the module waits for the language's table before it runs.)
  const reg = (): void => { navigator.serviceWorker.register('sw.js').catch(() => undefined); };
  if (document.readyState === 'complete') reg(); else window.addEventListener('load', reg);
} else if (isNative()) {
  // The installed app ships its files; an offline cache left by an older version would only duplicate them (and books).
  void navigator.serviceWorker?.getRegistrations?.().then((regs) => regs.forEach((r) => void r.unregister())).catch(() => {});
  void caches?.keys?.().then((keys) => keys.forEach((k) => void caches.delete(k))).catch(() => {});
}

// Keep the install prompt for the Settings page.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__krInstallPrompt = e as unknown as { prompt(): Promise<void> };
});

// For tests: one PDF page's text items (as the patched pdf.js gives them) and its reading text.
(window as unknown as { krNorm?: unknown }).krNorm = (s: string) => normalizeForSearch(s);
(window as unknown as { krPdfDebug?: unknown }).krPdfDebug = async (bytes: Uint8Array, n: number) => {
  const { loadPdfjs } = await import('./formats/pdf');
  const { pageReadingText } = await import('./pdflayer');
  const pdfjs = await loadPdfjs();
  const RES = new URL('./pdfjs/', import.meta.url).href;
  const { openPdfjs } = await import('./pdfkeys');
  const o = await openPdfjs(pdfjs, bytes, { cMapUrl: cmapsUrl(RES), cMapPacked: true, standardFontDataUrl: `${RES}standard_fonts/`, wasmUrl: `${RES}wasm/`, isEvalSupported: false });
  if (!n) {
    // All pages' reading text (up to 40), for comparing extraction before and after a change.
    const all: string[] = [];
    for (let k = 1; k <= Math.min(40, o.doc.numPages); k++) all.push(`=== ${k}\n${await pageReadingText(await o.doc.getPage(k))}`);
    o.destroy();
    return { items: [], text: all.join('\n') };
  }
  const page = await o.doc.getPage(n);
  const tc = await page.getTextContent();
  const items = (tc.items as { str?: string; transform: number[]; width: number; dir?: string; fontName?: string }[]).filter((i) => typeof i.str === 'string').map((i) => [i.str, +i.transform[4].toFixed(1), +i.transform[5].toFixed(1), +i.width.toFixed(1), i.dir, i.fontName]);
  const text = await pageReadingText(page);
  o.destroy();
  return { items, text };
};
