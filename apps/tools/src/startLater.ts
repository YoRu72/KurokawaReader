// What the app starts for itself once its first screen is drawn, and nobody waits for: checks, watches, the phone's bars and
// gestures. Fetched by main.ts then, with the few things of its own these need.
import { getSettings } from './settings';
import { nativePlatform } from './native';

export interface Page {
  /** The page in front. */
  view: () => (HTMLElement & { dispose?: () => void }) | null;
  /** A tab was tapped: where the page in front was read to is kept. */
  leaving: () => void;
  /** The place beside this one in the bar's order; false when there is none. */
  step: (dir: 1 | -1) => boolean;
  warmAnime: () => void;
  /** The computer's frame (main.ts isPc). */
  pc: boolean;
}

export function startLater(p: Page): void {
  // (The phone remote, when it was left on: started again a moment after the first screen — src/remote/host.ts.)
  if (getSettings().remote?.on && (window.kurokawaTools as unknown as { remote?: unknown } | undefined)?.remote) setTimeout(() => void import('./remote/host').then((m) => m.startRemote()).catch(() => {}), 2500);
  // (Extractions a crash or a stop left half done: the computer tidies finished ones whose Undo offer ended, once, when idle; Files shows the rest.)
  if ((window.kurokawaTools as unknown as { archiveShelf?: unknown } | undefined)?.archiveShelf) { const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback; const run = () => void import('./views/extractShelf').then((m) => m.shelfAtStart()).catch(() => {}); if (idle) idle(run, { timeout: 5000 }); else setTimeout(run, 2000); }
  void import('./downloads/relink').then((m) => m.startAutoRelink());
  // (The offer to undo a restore, and the update check's code — it waits 3 s before it asks anyway —: nobody waits for them.)
  void import('./backup').then((m) => m.offerRestoreUndo());
  void import('./updates').then((m) => m.scheduleAutoCheck());
  // (Caches grown too large, or the site's storage near its quota: trimmed once, well after start — storage/recovery.ts.)
  window.setTimeout(() => void import('./storage/recovery').then((m) => m.proactiveStorageCleanup()).catch(() => undefined), 20000);
  void import('./ui/phoneNav').then((m) => m.startPhoneNav({ view: p.view, leaving: p.leaving, step: p.step }));
  // (The Player add-on comes with ffmpeg — for the sound a web view cannot play, clips and chapters —: one installed
  // before it came with it gets it now, offered once, a while after the app opens.)
  if (getSettings().addons.includes('player')) window.setTimeout(() => void (async () => { const pk = await import('./packs'); if (!pk.packsHere()) return; const want = pk.packNames().filter((n) => n === 'ffmpeg' || n === 'mpv'); const need = await pk.packsToFetch(want).catch(() => []); if (!need.length) return; try { if (localStorage.getItem('kt.playerPacksAsked') === need.map((x) => x.n).join()) return; localStorage.setItem('kt.playerPacksAsked', need.map((x) => x.n).join()); } catch { /* none */ } const { t } = await import('./i18n'); await pk.ensurePacks(need.map((x) => x.n), t('packWhyPlayer'), { start: true }); })().catch(() => undefined), 8000);
  if (getSettings().addons.includes('debrid')) void import('./debrid/transfers');
  // (Everything the app looks for by itself — new chapters and episodes, add-ons, its own version, lists still to be sent —: one clock, check/all.ts.)
  void import('./check/all').then((m) => m.start()).catch(() => undefined);
  void import('./liveUpdates').then((m) => m.startLiveChecks()).catch(() => undefined);
  void import('./ui/imgRetry').then((m) => m.startImgRetry());
  // (A card growing into its title's page and back: the phone's.)
  if (!p.pc) void import('./ui/cardGrow').then((m) => m.wireCardGrow());
  void import('./desktopStarter').then((m) => m.startDesktopStarter());
  void import('./downloads/background').then((m) => { m.startScheduler(); m.startClipboardWatch((text) => void import('./views/add').then((a) => a.addSheet(text))); });
  void import('./home/push').then((m) => m.startTile()).catch(() => undefined);
  if (nativePlatform() === 'android') void import('./ui/pasteBar').then((m) => m.startPasteBar((text) => void import('./views/add').then((a) => a.addSheet(text))));
  // (Anime opens at once the first time too: its code and Discover's rows fetched a few seconds after the start, when idle.)
  if (getSettings().addons.includes('anime')) window.setTimeout(() => { const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback; if (idle) idle(p.warmAnime, { timeout: 2500 }); else p.warmAnime(); }, 3000);
  void import('./downloads/trash').then((m) => m.startTrash());
  void import('./ui/crash').then((m) => m.showLastCrash());
  // (Public trackers for torrents, refreshed daily, handed to the phone's engine.)
  void import('./downloads/trackers').then((m) => m.startTrackers());
  // (Watched episodes let go after the days chosen.)
  if (getSettings().addons.includes('anime') || getSettings().addons.includes('tv')) void import('./downloads/episodeCache').then((m) => m.startEpisodeCache());
  // (AN3) The folder layout kept by itself: finished downloads tidied into it, its root watched.
  void import('./downloads/tidy').then((m) => m.startTidy());
  if (getSettings().addons.includes('video')) void import('./video/ytdlp').then((m) => m.autoUpdateVideo());
}
