// When the downloads may run: on Wi-Fi only (Android: held on mobile data, resumed on Wi-Fi), not on a low battery
// (Android: held at 15 % or less, resumed when charging or past 20 %); on a computer, the computer kept awake while
// they run, and what it does when they are all done (nothing, quit the app, sleep, shut down).
import { getSettings, updateSettings } from '../settings';
import { ktPlugin, nativePlatform } from '../native';
import { t, localDigits, loadRest, onLangChange } from '../i18n';
import { keepRunningOf } from './keepRunning';

/** The interface's words for the shell's tray menu and a Mac's menu bar (the Tauri shell's desktop.rs). */
function deskLabels(): Record<string, string | boolean> {
  return { app: t('appName'), quit: t('trayQuit'), about: t('menuAbout'), hide: t('menuHide'), hideOthers: t('menuHideOthers'), showAll: t('menuShowAll'), quitApp: t('menuQuit'),
    file: t('menuFile'), closeWindow: t('menuCloseWindow'), edit: t('menuEdit'), undo: t('menuUndo'), redo: t('menuRedo'), cut: t('menuCut'), copy: t('menuCopy'), paste: t('menuPaste'), selectAll: t('menuSelectAll'),
    view: t('menuView'), fullscreen: t('menuFullscreen'), window: t('menuWindow'), minimize: t('menuMinimize'), zoom: t('menuZoom'),
    // (Stage P7: the in-app browser's bar.)
    browserBack: t('browserBarBack'), browserForward: t('browserBarForward'), browserReload: t('browserBarReload'), browserAddress: t('browserBarAddress'),
    browserGrab: t('browserBarGrab'), browserCopy: t('browserBarCopy'), browserExternal: t('browserBarExternal'), rtl: document.documentElement.dir === 'rtl',
    // (The hybrid: a Linux notice's action that opens the finished download.)
    noticeOpen: t('noticeOpen'),
    // (DL1-C: the tray icon follows «Keep running in the background» — one setting; the old «tray» choice only carried over by keepRunningOf.)
    // (DL1-C) The tray's menu (Open, Pause all, Resume all) and the note the first time the window is closed.
    trayOpen: t('trayOpen'), pauseAll: t('pauseAll'), resumeAll: t('resumeAll'), closeNote: t('closeNoteTray'),
    // (The tray's window switches — the shell's winextras.rs.)
    winOnTop: t('winOnTop'), winPauseMin: t('winPauseMin'), winPauseUnfocus: t('winPauseUnfocus'),
    // (0.21, device battery in the background — battery.rs: its tray lines, tooltip and notices, said in these words.)
    ...batteryLabels() };
}
const BAT_WORDS = ['batPct', 'batSteps', 'batCoarse_empty', 'batCoarse_low', 'batCoarse_medium', 'batCoarse_high', 'batCoarse_full', 'batLevelUnknown', 'batCharging', 'batSt_waiting', 'batSt_asleep', 'batSt_notConnected', 'batSt_noAnswer', 'batUnnamed', 'batXboxPad', 'batXboxHeadset',
  'batTrayLowest', 'batTrayNone', 'batTrayCheck', 'batTrayOpen', 'batNoticeLow', 'batNoticeLowBody', 'batNoticeFull', 'batNoticeFullBody', 'batAutostartComment',
  // (Piece 3: the tray's Bluetooth lines and why one did not work.)
  'btcTrayConnect', 'btcTrayDisconnect', 'btcTrayFailed', 'btcEnd_refused', 'btcEnd_timedOut', 'btcEnd_unreachable', 'btcEnd_settings', 'btcEnd_noRadio', 'btcEnd_busy', 'btcEnd_failed'] as const;
function batteryLabels(): Record<string, string> {
  // (The placeholders left in: the shell fills {n}, {name} and {level}; the digits as the interface writes them.)
  const out: Record<string, string> = { batDigits: localDigits('0123456789') };
  for (const k of BAT_WORDS) out[k] = t(k);
  // (Piece S1: a system value's hover text — its name, «{value}» left for the shell.)
  for (const k of ['cpu', 'cpuTemp', 'ram', 'gpu', 'gpuTemp', 'vram', 'drive'] as const) out[`sysTip_${k}`] = t('sysTip', { name: t(`sys_${k}`), value: '{value}' });
  return out;
}
/** The words alone sent again (after the rest of the strings came, and when the language changes): the shell's tray and
 *  notices then speak the interface's language. Once per run. */
let relabelWired = false;
function wireRelabel(d: { desktopPrefs?(o: Record<string, unknown>): Promise<unknown> }): void {
  if (relabelWired) return; relabelWired = true;
  const send = () => { void d.desktopPrefs?.({ labels: deskLabels() })?.catch?.(() => undefined); };
  void loadRest().then(send, () => undefined);
  onLangChange(() => send());
}

/** (DL1-C) The shell's words to the page: the tray's Pause all / Resume all, the note shown once, the question asked
 *  when the window is closed with downloads under way and the app not kept in the background. */
let shellWired = false;
function wireShell(): void {
  const d = window.kurokawaTools as unknown as { onShell?(cb: (m: { what?: string; files?: boolean }) => void): unknown; desktopPrefs?(o: Record<string, unknown>): Promise<unknown> } | undefined;
  if (shellWired || !d?.onShell) return; shellWired = true;
  d.onShell((m) => {
    const what = m?.what;
    if (what === 'pauseAll' || what === 'resumeAll') void import('../engine').then(async ({ getEngine }) => { const e = getEngine(); const ts = await e.list(); for (const x of ts) { try { if (what === 'pauseAll' && ['downloading', 'metadata', 'queued', 'checking', 'seeding'].includes(x.state)) await e.pause(x.id); else if (what === 'resumeAll' && x.state === 'paused') await e.resume(x.id); } catch { /* one at a time */ } } });
    // (The window closed to the tray: the player hears it as the app left — it pauses unless playing on in the background was chosen.)
    else if (what === 'left') window.dispatchEvent(new Event('ktleft'));
    else if (what === 'closeNoted') updateSettings({ power: { ...powerOf(), closeNoted: true } });
    else if (what === 'closeAsk') void import('../ui/dom').then(({ openSheet, h, icon }) => {
      const sh = openSheet(t(m.files ? 'closeAskFilesTitle' : 'closeAskTitle'), t('close')); sh.body.append(h('p', null, t(m.files ? 'closeAskFilesBody' : 'closeAskBody')));
      sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')),
        h('button', { type: 'button', class: 'btn primary danger', 'data-act': 'quit-now', onclick: () => { sh.close(); void d.desktopPrefs?.({ quitNow: true }); } }, icon('close'), t('trayQuit')));
    });
  });
}
export interface Power { wifiOnly?: boolean; batteryGuard?: boolean; keepAwake?: boolean; whenDone?: 'nothing' | 'quit' | 'sleep' | 'shutdown';
  /** A computer: a notice when a download finishes, the tray icon with the speed, and the clipboard hotkeys by mode (Electron accelerators). */
  /** (Until 0.28: now the switch of finished downloads under Notifications.) */ notifyDone?: boolean; tray?: boolean;
  /** (DL1-C) A computer: closing the window hides it to the tray and the downloads go on (on for Windows unless set);
   *  the one-time note about it already shown. */ keepRunning?: boolean; closeNoted?: boolean; hotkeys?: { video?: string; audio?: string; clip?: string; file?: string } }
export const powerOf = (): Power => getSettings().power ?? {};
/** (DL1-B) The seeding settings as the engine takes them. A phone is told only «off» at start: its engine, told «on»,
 *  resumes every finished torrent — one the user paused too —, which only a change in Settings should do. */
export function seedAtStart(plat: 'android' | 'desktop'): Record<string, unknown> {
  const s = getSettings(); const seed = !!s.seedAfterDone;
  if (plat === 'android' && seed) return {};
  return { seed, seedRatio: Math.max(0, Number(s.torrent?.seedRatio) || 0), seedMinutes: Math.max(0, Number(s.torrent?.seedMinutes) || 0) };
}
/** The choices handed to the engine (at start and when they change). */
export async function applyPower(): Promise<void> {
  const p = powerOf();
  try {
    if (nativePlatform() === 'android') await (ktPlugin() as unknown as { configure(o: Record<string, unknown>): Promise<void> } | null)?.configure({ wifiOnly: !!p.wifiOnly, batteryGuard: !!p.batteryGuard, dedupe: !!getSettings().dedupe, continueAfterKill: getSettings().continueAfterKill !== false, ...seedAtStart('android') });
    else {
      // (DL1-B) The seeding choice told to the engine at start too, not only when it is changed in Settings: the engine
      // keeps its own copy (aria2-config.json, the phone's config.json), which a restored backup, another profile or a
      // reset left disagreeing with what Settings shows.
      void (window.kurokawaTools as unknown as { configure?(o: Record<string, unknown>): Promise<void> } | undefined)?.configure?.(seedAtStart('desktop'))?.catch?.(() => undefined);
      const d = window.kurokawaTools as unknown as { desktopPrefs?(o: Record<string, unknown>): Promise<unknown> } | undefined;
      // (The Tauri shell also takes the interface's words for its tray menu and a Mac's menu bar, and says which hotkeys
      // the system refused — Electron ignores the one and never answers the other.)
      const r = await d?.desktopPrefs?.({ keepAwake: p.keepAwake !== false, whenDone: p.whenDone ?? 'nothing', notifyDone: getSettings().notifyDone !== false, ...((): { tray: boolean; keepRunning: boolean } => { const k = keepRunningOf(p, String((window.kurokawaTools as unknown as { os?: string } | undefined)?.os ?? '')); return { tray: k, keepRunning: k }; })(), closeNoted: !!p.closeNoted, hotkeys: p.hotkeys ?? {}, labels: deskLabels() }) as { hotkeyErrors?: Record<string, string> } | undefined;
      wireShell();
      if (d?.desktopPrefs && (window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ === 'tauri') wireRelabel(d);
      const bad = r && r.hotkeyErrors && typeof r.hotkeyErrors === 'object' ? Object.entries(r.hotkeyErrors) : [];
      // (One toast for them all: a later toast takes an earlier one's place.)
      if (bad.length) { const { toast } = await import('../ui/dom'); toast(bad.map(([mode, why]) => t('hotkeyRefused', { keys: String((p.hotkeys as Record<string, string> | undefined)?.[mode] ?? mode), why: t(why === 'key' ? 'hotkeyWhyKey' : why === 'taken' ? 'hotkeyWhyTaken' : 'hotkeyWhyNone') })).join(' · '), 'error', 6000 + 2000 * (bad.length - 1)); }
    }
  } catch { /* an older native side */ }
}
export function setPower(o: Partial<Power>): void { updateSettings({ power: { ...powerOf(), ...o } }); void applyPower(); }
