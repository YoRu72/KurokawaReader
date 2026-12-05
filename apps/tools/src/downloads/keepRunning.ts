// (DL1-C) A computer: «Keep running in the background» — closing the window hides it to the tray, downloads go on;
// off, closing quits (asked first while downloads are under way). One setting for what used to take two (the
// downloads' tray icon and Device battery's background, both needed before). Pure rules: tests/dl1logic.cjs; the
// shell's own decision is desktop-tauri desklogic.rs close_act (#[test] dl1_close_to_tray).
export interface BgPower { keepRunning?: boolean; tray?: boolean }

/** The setting in force: chosen, else — an older install — on when its tray icon was on, else on for Windows. */
export function keepRunningOf(p: BgPower | undefined, os: string): boolean {
  if (typeof p?.keepRunning === 'boolean') return p.keepRunning;
  if (p?.tray === true) return true;
  return os === 'windows' || os === 'win32';
}

/** What closing the window does, as the shell decides it (desklogic.rs close_act): the page's mirror, for its own use. */
export type CloseAct = 'hide' | 'quit' | 'ask';
export function closeAct(keep: boolean, trayOk: boolean, moving: number): CloseAct {
  if (keep && trayOk) return 'hide';
  return moving > 0 ? 'ask' : 'quit';
}
