// Native bridges: files handed to the app by the OS (Android "Open with",
// iOS share sheet, Electron file associations) are imported into the library
// and opened straight away. Everything here is optional at runtime — the plain
// web build simply has none of these globals.
import { goBack, wirePcBack, backSteps } from './ui/backstack';
import { importFiles } from './library';
import { navigate, leaveView, onRoute } from './router';
import { toast, closeSheets, h } from './ui/dom';
import { t, onLangChange, localDigits, openFailed } from './i18n';
import { brandIcon, setBrandIcon } from './ui/brandIcon';
import { getSettings, onSettingsChange } from './settings';
import { ReadBars, type BarsPlug } from '../../../shared/comic-ts/readBars';
import { actionFor } from './shortcuts';
import { diagBack, diagBackHeld, diagEvent, diagLeaveIntent, diagAppState } from './diag';

interface CapApp { addListener(ev: 'appUrlOpen' | 'backButton' | 'appStateChange', fn: (d: { url: string; canGoBack?: boolean; isActive?: boolean }) => void): Promise<unknown>; getLaunchUrl(): Promise<{ url?: string } | null>; minimizeApp?(): Promise<void> }
interface CapFs { readFile(o: { path: string }): Promise<{ data: string | Blob }> }
interface CapGlobal { isNativePlatform?(): boolean; getPlatform?(): string; Plugins?: { App?: CapApp; Filesystem?: CapFs } }
interface DesktopBridge { onOpenFile(cb: (p: { name: string; data: ArrayBuffer }) => void): void; platform: string }

declare global { interface Window { Capacitor?: CapGlobal; kurokawaDesktop?: DesktopBridge } }

export function isNative(): boolean { return !!window.Capacitor?.isNativePlatform?.() || !!window.kurokawaDesktop; }
/** A content:// or file:// document as a File: streamed by the WebView when possible, else through the plugin. */
export async function readContentUri(uri: string, name: string, mime = '', tree?: string): Promise<File> {
  const cap = window.Capacitor as (CapGlobal & { convertFileSrc?(u: string): string; Plugins?: { Kurokawa?: { readDocument?(o: { uri: string; tree?: string }): Promise<{ data: string }> } } }) | undefined;
  if (cap?.convertFileSrc) { try { const r = await fetch(cap.convertFileSrc(uri)); if (r.ok) return new File([await r.blob()], name, { type: mime }); } catch { /* fall back */ } }
  const res = await cap?.Plugins?.Kurokawa?.readDocument?.({ uri, tree });
  if (!res) throw new Error('read');
  return new File([base64ToBlob(res.data)], name, { type: mime });
}
export function nativePlatform(): string { return window.kurokawaDesktop ? 'desktop' : window.Capacitor?.getPlatform?.() ?? 'web'; }

function base64ToBlob(b64: string): Blob {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr]);
}

const FONT_EXT = /\.(ttf|otf|woff2?)$/i;

async function addFonts(files: File[]): Promise<void> {
  const { addFontFromFile } = await import('./fonts');
  let n = 0;
  for (const f of files) { try { await addFontFromFile(f); n++; } catch (err) { toast(t('importFailed', { name: f.name, error: String((err as Error)?.message ?? err) }), 'error', 4000); } }
  if (n) { toast(t('fontsAdded', { n })); navigate('/settings'); }
}

async function fontsInZip(file: File): Promise<File[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(file);
  const out: File[] = [];
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !FONT_EXT.test(entry.name) || /__MACOSX/.test(entry.name)) continue;
    out.push(new File([await entry.async('blob')], entry.name.split('/').pop()!));
  }
  return out;
}

// A book opened from another app (a file shared from WhatsApp, say): leaving it should land back in that app,
// the way a viewer does, not in the library. The reader asks on its way out whether it was opened this way.
let externalBook: string | null = null;
let fromOutside = false;
/** True — once — when the book being left was opened from another app; the app then steps aside. */
export function leaveToCaller(bookId: string): boolean {
  if (externalBook !== bookId) return false;
  externalBook = null;
  const app = window.Capacitor?.Plugins?.App as { minimizeApp?(): Promise<void> } | undefined;
  if (!app?.minimizeApp) return false;
  diagLeaveIntent('to-caller');
  navigate('/', true);
  void app.minimizeApp();
  return true;
}
function openFromOutside(ids: string[]): void {
  booksOpened++;
  externalBook = fromOutside && ids.length === 1 ? ids[0] : null;
  // (The book already on screen — the same file handed over again —: no view is made, so nothing says it is shown.)
  if (location.hash === `#/read/${ids.join(',')}`) hideOpening();
  navigate(`/read/${ids.join(',')}`);
}

async function importBooks(files: File[]): Promise<void> {
  const added = await importFiles(files, (book, f, err) => { if (!book) toast(t('importFailed', { name: f.name, error: String((err as Error)?.message ?? err) }), 'error', 5000); });
  if (added.length) openFromOutside(added.map((b) => b.id));
}

/** A file handed to the app by the OS. Fonts are added as fonts; a ZIP asks whether it is fonts or a comic. */
export async function openIncoming(file: File): Promise<void> {
  if (FONT_EXT.test(file.name)) { await addFonts([file]); return; }
  // A KurokawaReader backup (JSON, or a ZIP carrying kurokawa-backup.json) restores wherever it was made.
  if (/\.json$/i.test(file.name)) {
    const head = await file.slice(0, 200).text();
    if (head.includes('KurokawaReader')) { await restoreFromFile(file); return; }
  }
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip') {
    try { const JSZip = (await import('jszip')).default; const z = await JSZip.loadAsync(file); if (z.file('kurokawa-backup.json')) { await restoreFromFile(file); return; } } catch { /* not a backup */ }
  }
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip') {
    const fonts = await fontsInZip(file).catch(() => [] as File[]);
    if (!fonts.length) { await importBooks([new File([file], file.name.replace(/\.zip$/i, '.cbz'))]); return; }
    const { openSheet, h: hh, icon } = await import('./ui/dom');
    const sh = openSheet(t('openAs'), t('close'));
    sh.body.style.fontFamily = 'var(--font-ui)';
    sh.body.append(hh('ul', { class: 'plain-list' },
      hh('li', null, hh('button', { type: 'button', onclick: () => { sh.close(); void addFonts(fonts); } }, icon('type'), `${t('openAsFontsZip')} (${localDigits(fonts.length)})`)),
      hh('li', null, hh('button', { type: 'button', onclick: () => { sh.close(); void importBooks([new File([file], file.name.replace(/\.zip$/i, '.cbz'))]); } }, icon('books'), t('openAsBook')))));
    return;
  }
  await importBooks([file]);
}

type KrDoc = {
  readDocument?(o: { uri: string }): Promise<{ data: string; name?: string }>;
  docInfo?(o: { uri: string }): Promise<{ name: string; size: number; persistable: boolean }>;
  repaint?(): Promise<void>;
};
/** After the app is brought up by another app, make sure the new view actually paints. */
function repaint(): void {
  const k = (window.Capacitor?.Plugins as { Kurokawa?: KrDoc } | undefined)?.Kurokawa;
  void k?.repaint?.().catch(() => undefined);
  requestAnimationFrame(() => requestAnimationFrame(() => void k?.repaint?.().catch(() => undefined)));
}

/* A file handed over by another app (Android «Open with» / share): «Opening <name>…» over the whole screen from the
 * moment it is known — at a start, before any view is drawn (main.ts) — until the book is on screen (the reader's
 * `kr:book-shown`), so neither the library nor a half-laid-out reader shows on the way. */
let openingEl: HTMLElement | null = null;
let openingTimer = 0;
let openingRouted = false;
function showOpening(name: string): void {
  if (!openingEl) {
    openingEl = h('div', { class: 'opening-file', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'spinner' }), h('p'));
    document.body.append(openingEl);
    document.addEventListener('kr:book-shown', hideOpeningSoon);
  }
  if (!openingRouted) { openingRouted = true; onRoute((r) => { if (r.name !== 'read') hideOpening(); }); }
  openingEl.querySelector('p')!.textContent = name ? t('openingFile', { name }) : t('loading');
  // (A book that takes very long: its own loading screen shows after a while, not this one for ever.)
  window.clearTimeout(openingTimer); openingTimer = window.setTimeout(hideOpening, 20000);
}
function hideOpening(): void {
  window.clearTimeout(openingTimer);
  document.removeEventListener('kr:book-shown', hideOpeningSoon);
  openingEl?.remove(); openingEl = null;
}
// (A frame later: the reader's first layout — its bars, the system bars hidden — settled under it.)
function hideOpeningSoon(): void { requestAnimationFrame(() => window.setTimeout(hideOpening, 120)); }
/** Whether an address is a document handed over (not one of the app's own links). */
export const isHandedFile = (url: string | null | undefined): url is string => !!url && /^(content|file):/i.test(url);

type KrOpened = { takeOpened?(): Promise<{ url?: string }> };
/** The file the Android shell keeps for the page (MainActivity keepOpened), taken — so it is opened once. undefined:
 *  a shell that does not keep it (older). */
async function takeOpened(): Promise<string | null | undefined> {
  const k = (window.Capacitor?.Plugins as { Kurokawa?: KrOpened } | undefined)?.Kurokawa;
  if (!k?.takeOpened) return undefined;
  try { return (await k.takeOpened())?.url ?? null; } catch { return undefined; }
}
/** At the start: what the app was opened with (a file handed over, a link of its own), asked before the first view is
 *  drawn — waited for `wait` ms at most; an answer later than that is opened when it comes, as a hand-over to a
 *  running app is. */
export function launchUrl(wait = 800): Promise<string | null> {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform?.() || !cap.Plugins?.App) return Promise.resolve(null);
  const app = cap.Plugins.App;
  let late = false;
  const ask = (async () => {
    const kept = await takeOpened();
    if (kept) return kept;
    // (The shell keeps only files: the app's own links it was started with — words or a link shared, kurokawareader://open,
    // a sign-in's return — are asked for as before. A file it reports again is not taken: one kept was taken already.)
    const u = (await app.getLaunchUrl().catch(() => null))?.url ?? null;
    return kept === null && isHandedFile(u) ? null : u;
  })();
  void ask.then((u) => { if (late && u) void handleUrl(u); });
  return Promise.race([ask, new Promise<null>((res) => window.setTimeout(() => { late = true; res(null); }, wait))]);
}
/** What the app was started with, opened (main.ts, before it draws any view when it is a file). Resolves when that is
 *  done: true when a book of it is being opened (its route already set). */
export const openLaunchUrl = (url: string): Promise<boolean> => handleUrl(url);

let booksOpened = 0;
let opening: string | null = null;
async function handleUrl(url: string): Promise<boolean> {
  if (/^kurokawareader:\/\/open\b/i.test(url)) {
    const sp = new URL(url).searchParams; const to = sp.get('to');
    if (to && to.startsWith('/')) { navigate(to); return false; }
    // (A link or words shared from another app: see sources/linkopen.)
    const shared = sp.get('shared');
    if (shared) { if (opening === url) return false; opening = url; setTimeout(() => { if (opening === url) opening = null; }, 4000); repaint(); void import('./sources/linkopen').then((m) => m.openShared(shared)).catch(() => undefined); }
    return false;
  }
  if (/^kurokawareader:/i.test(url)) { void import('./sync').then((m) => m.handleOAuthRedirect(url)).catch((e) => toast(String((e as Error).message ?? e), 'error')); return false; }
  if (!isHandedFile(url)) return false;
  if (opening === url) return false; // getLaunchUrl and appUrlOpen can both report the same file
  opening = url; setTimeout(() => { if (opening === url) opening = null; }, 4000);
  fromOutside = true; setTimeout(() => { fromOutside = false; }, 60000);
  const plugins = window.Capacitor?.Plugins as { Filesystem?: { readFile(o: { path: string }): Promise<{ data: string | Blob }> }; Kurokawa?: KrDoc } | undefined;
  const kr = plugins?.Kurokawa;
  const fs = plugins?.Filesystem;
  const before = booksOpened;
  const guess = (() => { try { return decodeURIComponent(url.split('?')[0].split('/').pop() ?? ''); } catch { return ''; } })();
  // (A content:// address rarely ends in the file's name: its name comes from the shell a moment later.)
  showOpening(/\.[a-z0-9]{2,5}$/i.test(guess) ? guess : '');
  repaint();
  try {
    let name = '';
    let file: File | null = null;
    // Already in the library (same name and size)? Open it straight away instead of importing it again.
    const info = kr?.docInfo ? await kr.docInfo({ uri: url }).catch(() => null) : null;
    if (info?.name) { name = info.name; showOpening(name); }
    if (info && info.size > 0 && name) {
      const { db } = await import('./db');
      const same = (await db.allBooks()).find((b) => b.fileName === name && b.size === info.size);
      if (same) { openFromOutside([same.id]); repaint(); return true; }
    }
    if (!name) name = guess;
    if (!name || !/\.[a-z0-9]{2,5}$/i.test(name)) name = (name || 'document') + '.bin';
    if (kr?.docInfo || kr?.readDocument) {
      file = await readContentUri(url, name);
      // When the app may keep reading the file, link it like the importer does instead of copying it in.
      if (info?.persistable && !FONT_EXT.test(name) && !/\.(json|zip)$/i.test(name)) (file as File & { krSource?: { uri: string } }).krSource = { uri: url };
    } else if (fs) {
      const res = await fs.readFile({ path: url });
      file = new File([typeof res.data === 'string' ? base64ToBlob(res.data) : res.data], name);
    }
    if (!file) return false;
    await openIncoming(file);
    repaint();
  } catch (err) {
    toast(openFailed(err), 'error', 5000);
  } finally {
    // (Not a book after all — fonts, a backup, a question asked —, or it failed: nothing waits for a book.)
    if (booksOpened === before) hideOpening();
  }
  return booksOpened !== before;
}

export function initNativeBridges(): void {
  // Keyboard shortcuts (rebindable in Settings); the desktop menu sends the same commands.
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).matches?.('input, textarea, select, [contenteditable]')) return;
    const cmd = actionFor(e);
    if (!cmd) return;
    e.preventDefault();
    if (cmd === 'library' || cmd === 'settings' || cmd === 'notes') diagLeaveIntent('key');
    if (cmd === 'library') navigate('/'); else if (cmd === 'settings') navigate('/settings'); else if (cmd === 'notes') navigate('/notes');
    else document.dispatchEvent(new CustomEvent('kr:command', { detail: cmd }));
  });
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.() && cap.Plugins?.App) {
    // (A file handed to the running app: the shell's own copy of it let go too — taken here, it is not opened again at
    // the next start. What the app was started with is asked by main.ts, before the first view: launchUrl.)
    void cap.Plugins.App.addListener('appUrlOpen', (d) => { if (isHandedFile(d.url)) void takeOpened(); void handleUrl(d.url); });
    // Android back: what is open on top first, then a place inside the view, then the view (see backstack);
    // at the library's top the app is put away.
    // (ReadEra's «exit only by double-clicking Back», when it is on: the first press at the library's top warns.)
    let backAt = 0;
    // (The app sent to the background and back: the Performance page's record of how a session ended.)
    // (Also told to the reader's keys — src/readkeys.ts —, which let the volume keys and the screen's edges go meanwhile.)
    void cap.Plugins.App.addListener('appStateChange', (d) => { diagAppState(!!d.isActive); document.dispatchEvent(new CustomEvent('kr:appstate', { detail: !!d.isActive })); });
    // (Each press kept for the Performance page, with where the last touch began: src/diag.ts.)
    // (A Back that comes in the middle of a page-turn swipe is first offered to the open reader — src/readkeys.ts —,
    // which may take it as part of the swipe, or let it go on a moment later: `backGate`.)
    const atTop = (): void => { if (getSettings().doubleBackExit && Date.now() - backAt > 2000) { backAt = Date.now(); toast(t('pressAgainToExit')); return; } void cap.Plugins?.App?.minimizeApp?.(); };
    const press = (): void => { const before = backSignature(); if (goBack()) { if (backSignature() === before) watchBack(before); return; } atTop(); };
    void cap.Plugins.App.addListener('backButton', () => {
      // (Heard: the shell's watchdog — MainActivity — is told the page answers its Back.)
      void (cap.Plugins as { Kurokawa?: { backAck?(): Promise<void> } } | undefined)?.Kurokawa?.backAck?.().catch(() => undefined);
      diagBack('back-button');
      // The safety net: a Back right after one that was held, or that changed nothing, is never held again — it closes
      // what is truly open over the screen and leaves the view, in the one press.
      // ("Back twice to leave a book" on, after a Back a swipe took: that setting's own pair — the reminder, then out —
      // is kept; it leaves on the second press by itself.)
      if (strike?.why === 'gate' && getSettings().backTwiceLeave) strike = null;
      if (strike && Date.now() - strike.at <= STRIKE_MS && !document.querySelector('.app-lock')) { const why = strike.why; strike = null; diagBackHeld('forced', { after: why }); if (!forceBack()) atTop(); return; }
      strike = null;
      if (backGate?.(press)) { strike = { at: Date.now(), why: 'gate' }; return; }
      press();
    });
    // (The shell's watchdog is armed only for a page that answers Back: this one does, from now on.)
    void (cap.Plugins as { Kurokawa?: { backAck?(): Promise<void> } } | undefined)?.Kurokawa?.backAck?.().catch(() => undefined);
  }
  wirePcBack();
  // (A Back that seemed to change nothing, followed by a change of screen after all: not held.)
  onRoute(() => { strike = null; screens++; });
  // (A step back the browser did not take, taken by the app itself — src/router.ts —: for the Performance page.)
  window.addEventListener('kr:backfix', (e) => diagEvent('backfix', { why: String((e as CustomEvent<string>).detail) }));
  if (window.kurokawaDesktop) {
    window.kurokawaDesktop.onOpenFile((p) => void openIncoming(new File([p.data], p.name)).catch((err) => toast(openFailed(err), 'error', 5000)));
    (window.kurokawaDesktop as DesktopBridge & { onOpenUrl?(cb: (u: string) => void): void }).onOpenUrl?.((u) => void handleUrl(u));
    // Menu / keyboard commands from the shell: views listen for `kr:command`; a few are global.
    (window.kurokawaDesktop as DesktopBridge & { onCommand?(cb: (c: string | { open: string }) => void): void }).onCommand?.((c) => {
      if (typeof c === 'object') { if (c?.open) navigate(c.open); return; }
      if (c === 'library') navigate('/');
      else if (c === 'back') { diagBack('back-pc'); goBack('pc'); }
      else if (c === 'settings') navigate('/settings');
      else if (c === 'update') void import('./updates').then((u) => u.checkForUpdate().then((rel) => { if (rel) u.showUpdateSheet(rel); else toast(t('upToDate')); }).catch(() => toast(t('updateFailed'), 'error')));
      // (Stage R6b: Electron's shell found the Tauri build — desktop/main.cjs RUST_SWITCH — and offers the switch.)
      else if (c === 'rust-switch') void import('./updates').then((u) => u.showRustSwitch()).catch(() => undefined);
      else document.dispatchEvent(new CustomEvent('kr:command', { detail: c }));
    });
    if ((window as unknown as { __KR_SHELL__?: string }).__KR_SHELL__ === 'tauri') initTauriShell();
  }
}

/** The Tauri shell (desktop-tauri/bridge.js): the icon it keeps is the one in force — the page's logos (title bar,
 *  sidebar) follow it from the start, whatever this profile's storage holds —, and a Mac's menu bar speaks the
 *  interface's language (bridge menuText → src-tauri/src/menu.rs; English until told). */
function initTauriShell(): void {
  void appIconNow().then((u) => { if (u !== brandIcon()) setBrandIcon(u); });
  const kd = window.kurokawaDesktop as (DesktopBridge & { platform?: string; menuText?(l: Record<string, string>): Promise<boolean> }) | undefined;
  if (kd?.menuText && kd.platform === 'darwin') {
    const send = () => { void kd.menuText!(menuWords()).catch(() => undefined); };
    send(); onLangChange(send);
  }
}
/** The words of a Mac's menu bar (menu.rs's keys). */
export const menuWords = (): Record<string, string> => ({
  about: t('menuAbout'), settings: t('menuSettings'), hide: t('menuHide'), hideOthers: t('menuHideOthers'), showAll: t('menuShowAll'), quit: t('menuQuit'),
  file: t('menuFile'), addBooks: t('menuAddBooks'), scan: t('menuScan'), library: t('library'), closeWindow: t('menuCloseWindow'),
  edit: t('menuEdit'), undo: t('menuUndo'), redo: t('menuRedo'), cut: t('menuCut'), copy: t('menuCopy'), paste: t('menuPaste'), selectAll: t('menuSelectAll'),
  view: t('menuView'), options: t('visualOptions'), search: t('searchInBook'), fullscreen: t('menuFullscreen'),
  window: t('menuWindow'), minimize: t('menuMinimize'), zoom: t('menuZoom'), help: t('menuHelp'), update: t('checkUpdates'), releases: t('menuReleases'),
});

interface StatusBarPlugin { hide(): Promise<void>; show(): Promise<void> }
interface BrightnessPlugin { setBrightness(o: { value: number }): Promise<void>; getBrightness(): Promise<{ value: number }> }
function brightnessPlugin(): BrightnessPlugin | null {
  const k = (window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: Partial<BrightnessPlugin> } }) | undefined)?.Plugins?.Kurokawa;
  return k?.setBrightness && k.getBrightness ? (k as BrightnessPlugin) : null;
}
export function canDeviceBrightness(): boolean { return !!brightnessPlugin(); }
/** Android: the launcher shows the app under the chosen language's name. */
export function canSetAppName(): boolean { return nativePlatform() === 'android' && !!(window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: { setAppName?: unknown } } }) | undefined)?.Plugins?.Kurokawa?.setAppName; }
export async function setAppName(lang: string): Promise<void> {
  const k = (window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: { setAppName?(o: { lang: string }): Promise<void> } } }) | undefined)?.Plugins?.Kurokawa;
  try { await k?.setAppName?.({ lang }); } catch { /* ignore */ }
}
/** The app's icon of the user's choosing: on a computer the window, taskbar and shortcuts (null brings the original
 *  back; nothing asked gives the one in use); on Android a home-screen shortcut pinned with it. */
type IconDesk = { appIcon?(o?: { set: string | null }): Promise<string | boolean | null> };
type IconPlug = { pinIcon?(o: { png: string; label: string }): Promise<{ ok: boolean }> };
const iconPlug = (): IconPlug | undefined => (window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: IconPlug } }) | undefined)?.Plugins?.Kurokawa;
export const appIconWay = (): 'desktop' | 'android' | null => ((window.kurokawaDesktop as unknown as IconDesk | undefined)?.appIcon ? 'desktop' : nativePlatform() === 'android' && iconPlug()?.pinIcon ? 'android' : null);
/** Which hint the app-icon row shows: what this computer lets the app change. The Tauri shell on a Mac changes only
 *  the app's own title bar and sidebar (no Dock), on Linux the window and the .deb's menu entry; Windows, and the
 *  Electron shell everywhere, the window, the taskbar and the shortcuts. */
export const appIconHint = (): 'myIconHintPc' | 'myIconHintMac' | 'myIconHintLinux' => {
  const w = window as unknown as { __KR_SHELL__?: string; kurokawaDesktop?: { platform?: string } };
  if (w.__KR_SHELL__ !== 'tauri') return 'myIconHintPc';
  return w.kurokawaDesktop?.platform === 'darwin' ? 'myIconHintMac' : w.kurokawaDesktop?.platform === 'linux' ? 'myIconHintLinux' : 'myIconHintPc';
};
export async function appIconNow(): Promise<string | null> { const u = await Promise.resolve((window.kurokawaDesktop as unknown as IconDesk | undefined)?.appIcon?.()).catch(() => null); return typeof u === 'string' && u ? u : null; }
export async function setAppIcon(png: string | null, label: string): Promise<boolean> {
  if (appIconWay() === 'desktop') { await (window.kurokawaDesktop as unknown as IconDesk).appIcon!({ set: png }); return true; }
  if (png && appIconWay() === 'android') return !!(await iconPlug()!.pinIcon!({ png, label }))?.ok;
  return false;
}
/** Screen brightness 0–1 (phones and tablets); -1 hands control back to the system. */
export async function setDeviceBrightness(value: number): Promise<void> { try { await brightnessPlugin()?.setBrightness({ value }); } catch { /* ignore */ } }
export async function getDeviceBrightness(): Promise<number> { try { return (await brightnessPlugin()?.getBrightness())?.value ?? 0.5; } catch { return 0.5; } }

/** Hide / show the system bars while reading (Android as the reader stands — readingBars below —, iOS via StatusBar). */
export async function setImmersive(on: boolean): Promise<void> {
  const desk = window.kurokawaDesktop as (DesktopBridge & { setImmersive?(on: boolean): Promise<boolean> }) | undefined;
  if (desk?.setImmersive) { try { await desk.setImmersive(on); } catch { /* ignore */ } return; }
  if (nativePlatform() === 'android') { syncBars(); return; }
  const bar = (window.Capacitor as (CapGlobal & { Plugins?: { StatusBar?: StatusBarPlugin } }) | undefined)?.Plugins?.StatusBar;
  try { if (bar) { if (on) await bar.hide(); else await bar.show(); } } catch { /* ignore */ }
}

/** Android: from a reader's opening to its closing the window lies under the system's bars, so that they come and go
 *  without the page moving (shared/comic-ts/readBars.ts: how high they are, as --sys-* on the root). */
const sysBars = new ReadBars(() => (window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: BarsPlug } }) | undefined)?.Plugins?.Kurokawa);
let readIn: HTMLElement | null = null;
function syncBars(): void {
  if (!readIn) return; const never = getSettings().hideSystemBars, show = !never && !readIn.classList.contains('immersive');
  // (The clock stands on the reader's top bar, which has the page's colours: dark where that bar's words are. Said when it hides too, or it would turn white as it leaves.)
  const c = never ? '' : getComputedStyle(readIn.querySelector('.topbar') ?? readIn).color, [r = 1, g = 1, b = 1] = (c.match(/[\d.]+/g) ?? []).map((x) => Number(x) / (c.startsWith('rgb') ? 255 : 1));
  sysBars.hold(show, { never, ink: 0.3 * r + 0.59 * g + 0.11 * b < 0.5 });
}
/** A reader opened in `view`; `away`: without the system's bars from the start. What it gives closes it. */
export function readingBars(view: HTMLElement, away: boolean): () => void {
  if (nativePlatform() !== 'android') { if (away) void setImmersive(true); return () => { void setImmersive(false); }; }
  // (Again once the page has its colours, and when the settings change: the theme, «hide status and navigation bars».)
  const again = (): void => { requestAnimationFrame(() => requestAnimationFrame(syncBars)); };
  readIn = view; syncBars(); again(); const off = onSettingsChange(again);
  return () => { off(); if (readIn === view) { readIn = null; sysBars.end(); } };
}

// Screen wake lock while reading (Web API; works in Android WebView, desktop Chromium, Safari 16.4+).
let wakeLock: { release(): Promise<void>; addEventListener?: (t: string, f: () => void) => void } | null = null;
let wakeWanted = false;
async function acquireWake(): Promise<void> {
  if (!wakeWanted || wakeLock || document.visibilityState !== 'visible') return;
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void>; addEventListener?: (t: string, f: () => void) => void }> } };
    wakeLock = (await nav.wakeLock?.request('screen')) ?? null;
    wakeLock?.addEventListener?.('release', () => { wakeLock = null; });
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void acquireWake(); });
export function keepAwake(on: boolean): void {
  wakeWanted = on;
  if (on) void acquireWake();
  else if (wakeLock) { void wakeLock.release().catch(() => undefined); wakeLock = null; }
}

/** Tell the Android shell whether volume keys should turn pages (they then stop changing the volume). Asked for by
 *  src/readkeys.ts only while a book is open and the setting is on. */
export async function setVolumeKeys(on: boolean): Promise<void> {
  const kr = (window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: { setVolumeKeys?(o: { on: boolean }): Promise<void> } } }) | undefined)?.Plugins?.Kurokawa;
  try { await kr?.setVolumeKeys?.({ on }); } catch { /* ignore */ }
}
/* ---------- Back's safety net (the phone's Back) ----------
 * One rule, for every screen: Back goes up one level of where the reader is — what is open over the screen first (a
 * sheet, a menu, a panel, a full-screen view, the books selected, a search), then a place inside the view (a folder,
 * a series, a tag or shelf entered as a place: src/views/library.ts), then the view itself (to the one it was opened
 * from: src/router.ts) — and only on the library's main page, nothing open, does it offer to leave the app
 * (src/ui/backstack.ts goBack, in that order). Whatever a gate or a step does, a reader is never kept: a Back that was
 * held (by a gate: src/readkeys.ts, "Back twice to leave a book") or that changed nothing on the screen is followed —
 * within STRIKE_MS — by one that closes what is truly open and leaves the view in the same press (forceBack), each
 * kept in the Performance record (backheld why=gate|noeffect|forced). */
const STRIKE_MS = 4000;
/** How long a Back has to change something on the screen (ms). */
const BACK_EFFECT_MS = 700;
let strike: { at: number; why: string } | null = null;
/** Screens shown since the start: a screen left and the same one opened again is still a change. */
let screens = 0;
/** What a Back can change, in a few characters: the address, what is open over the screen, the view's own level. */
function backSignature(): string {
  const open = document.querySelectorAll('.sheet, .panel.open, .cam-view, [role="dialog"]:not(.panel), .selection-bar:not([hidden])').length;
  const lvl = document.querySelector<HTMLElement>('[data-level]')?.dataset.level ?? '';
  return `${location.hash}|${open}|${lvl}|${backSteps()}|${screens}`;
}
/** A press whose step showed nothing at once (a way back the browser takes later, or nothing at all): looked at again a
 *  moment later. (What a press closes at once is seen at once: src/native.ts press.) */
function watchBack(before: string): void {
  const at = Date.now();
  window.setTimeout(() => {
    if (backSignature() !== before || document.visibilityState === 'hidden') return;
    // (The app's lock: Back is not to get past it.)
    if (document.querySelector('.app-lock')) return;
    strike = { at, why: 'noeffect' };
    diagBackHeld('noeffect');
  }, BACK_EFFECT_MS);
}
/** Out, in one press: every sheet and full-screen view closed, the selection let go, and the view left for the one
 *  beneath (the library when none). False on the library's main page with nothing open: the caller then does what Back
 *  does there (leave the app, or warn first). */
function forceBack(): boolean {
  const before = backSignature();
  closeSheets();
  // (The close button only: the reading options' Undo / Redo sit in the same head — src/ui/optionsundo.ts.)
  document.querySelectorAll<HTMLButtonElement>('.panel.open .panel-head > button[data-icon="close"]').forEach((b) => b.click());
  document.querySelectorAll('.sel-toolbar, .lightbox, .pdf-cutter').forEach((e) => e.remove());
  const route = location.hash.replace(/^#/, '') || '/';
  if (route !== '/' && route !== '') { leaveView('/'); return true; }
  // (The library: back to its main page — out of a folder, a series, a search — when it is not there.)
  if (goBack()) return true;
  return backSignature() !== before;
}

/** The open reader's say over a Back press (src/readkeys.ts): returns true when it takes the press — held as part of
 *  a page-turn swipe, or kept until the touch under way ends, `go` then called if it is to go on after all. */
let backGate: ((go: () => void) => boolean) | null = null;
export function setBackGate(fn: ((go: () => void) => boolean) | null): void { backGate = fn; }
/** Tell the Android shell whether to keep a band of each side edge from the system's back gesture (Android 10+;
 *  older versions answer without doing anything). See src/readkeys.ts. */
export async function setEdgeGuard(on: boolean): Promise<void> {
  const kr = (window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: { setEdgeGuard?(o: { on: boolean }): Promise<unknown> } } }) | undefined)?.Plugins?.Kurokawa;
  try { await kr?.setEdgeGuard?.({ on }); } catch { /* ignore */ }
}

/** The system's own Back zone at the side edges (Android 10+ with gesture navigation; its width follows "Back
 *  sensitivity"), in CSS px, and the navigation: 'gesture', 'buttons' (two or three buttons: no side zone) or 'old'
 *  (before Android 10). Null where there is no Android shell, or it does not tell. */
export interface GestureInsets { left: number; right: number; nav: string }
type InsetsPlug = { gestureInsets?(): Promise<Partial<GestureInsets>>; addListener?(ev: 'gestureInsets', fn: (d: Partial<GestureInsets>) => void): Promise<unknown> };
const insetsPlug = (): InsetsPlug | undefined => (window.Capacitor as (CapGlobal & { Plugins?: { Kurokawa?: InsetsPlug } }) | undefined)?.Plugins?.Kurokawa;
const asInsets = (d: Partial<GestureInsets> | null | undefined): GestureInsets | null => (d && typeof d === 'object' ? { left: Math.max(0, Number(d.left) || 0), right: Math.max(0, Number(d.right) || 0), nav: String(d.nav ?? 'unknown') } : null);
export async function getGestureInsets(): Promise<GestureInsets | null> {
  if (nativePlatform() !== 'android') return null;
  try { return asInsets(await insetsPlug()?.gestureInsets?.()); } catch { return null; }
}
/** Told again whenever the system's zone changes (the sensitivity moved, the phone turned, the navigation changed). */
export function onGestureInsets(fn: (g: GestureInsets) => void): void {
  if (nativePlatform() !== 'android') return;
  try { void insetsPlug()?.addListener?.('gestureInsets', (d) => { const g = asInsets(d); if (g) fn(g); })?.catch?.(() => undefined); } catch { /* none */ }
}

/** Full screen: the window itself on the desktop app (so it also leaves the immersive fullscreen), the document elsewhere. */
export async function toggleFullscreen(view?: HTMLElement): Promise<void> {
  const desk = window.kurokawaDesktop as (DesktopBridge & { setFullscreen?(v: 'toggle' | boolean): Promise<boolean> }) | undefined;
  if (desk?.setFullscreen) { try { deskFull = !!(await desk.setFullscreen('toggle')); } catch { /* ignore */ } return; }
  // Phones and tablets (and browsers without the Fullscreen API): full screen means the
  // reader's immersive mode — chrome and system bars hidden — toggled from the view.
  const native = nativePlatform() === 'android' || nativePlatform() === 'ios';
  if (view && (native || !document.documentElement.requestFullscreen)) {
    const on = view.classList.toggle('immersive');
    await setImmersive(on || getSettings().hideSystemBars);
    return;
  }
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen?.(); }
  catch { if (view) view.classList.toggle('immersive'); }
}

/** The desktop window made full screen by the app (its shell's answer), for Back: a full screen is left first. */
let deskFull = false;
/** Whether a full screen is on: the desktop window, the document, or the reader's immersive mode (`view`). */
export function isFullscreen(view?: HTMLElement): boolean { return deskFull || !!document.fullscreenElement || !!view?.classList.contains('immersive'); }
/** Escape: leave window/HTML fullscreen or the reader's immersive mode, whichever is on. */
export async function leaveFullscreen(view?: HTMLElement): Promise<void> {
  const desk = window.kurokawaDesktop as (DesktopBridge & { setFullscreen?(v: 'toggle' | boolean): Promise<boolean> }) | undefined;
  if (desk?.setFullscreen) { deskFull = false; try { await desk.setFullscreen(false); } catch { /* ignore */ } }
  else if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* ignore */ } }
  if (view?.classList.contains('immersive')) { view.classList.remove('immersive'); if (!getSettings().hideSystemBars) void setImmersive(false); }
}

async function restoreFromFile(file: File): Promise<void> {
  const { openSheet, h: hh, icon } = await import('./ui/dom');
  const sh = openSheet(t('restore'), t('close'));
  sh.body.style.fontFamily = 'var(--font-ui)';
  const status = hh('p', { class: 'src' }, file.name);
  sh.body.append(hh('p', null, t('restoreConfirm')), status);
  sh.actions.append(hh('button', { class: 'btn small primary', type: 'button', onclick: async (e: Event) => {
    const go = e.currentTarget as HTMLButtonElement; go.disabled = true;
    try { const { restoreBackup } = await import('./backup'); const n = await restoreBackup(file, (m) => { status.textContent = m; }); sh.close(); toast(t('restored', { n })); navigate('/'); }
    catch (err) { status.textContent = `${t('restoreFailed')} — ${String((err as Error).message ?? err)}`; go.disabled = false; }
  } }, icon('import'), t('restore')));
}
