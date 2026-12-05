// The reader's font folder, end to end (PL1). A computer: a folder path, read through the shell. A phone: a folder
// chosen with the system's picker — its read grant kept by Android across restarts and updates —, its fonts copied
// (only the new or changed ones, at most 500 MB) into the app's own folder (files/subfonts), which is then read like
// any folder by path: the page's renderer reads the files, mpv's libass takes the folder as its fonts folder. The names
// are indexed in fonts.ts (chunked, cancellable, kept by path, size and time).
import { getSettings, updateSettings } from '../settings';
import { ktPlugin } from '../native';
import { nativePlatformIs } from './engine';

export type FolderState = 'none' | 'ok' | 'noAccess' | 'missing';
type Picked = { dir: string; uri?: string; name?: string };
type SyncR = { dir: string; files: { path: string; size: number; mtime: number }[]; dropped: number; droppedBytes: number; archives: number; name?: string };
type Plug = {
  pickDir(o?: { start?: string }): Promise<Picked>;
  fontsSync?(o: { uri: string; id: string; capMb: number }): Promise<SyncR>; fontsSyncCancel?(o: { id: string }): Promise<void>; fontsForget?(o: { uri: string }): Promise<void>;
  addListener?(ev: string, cb: (e: { id: string; done: number; total: number }) => void): Promise<{ remove(): void }>;
};
const plug = (): Plug | null => ktPlugin() as unknown as Plug | null;
export const isPhone = (): boolean => nativePlatformIs('android');
/** The copy's cap (MB): 500 unless set. */
export const capMb = (): number => Math.max(16, Math.min(4096, getSettings().playerFontsCapMb ?? 500));

export interface ScanInfo { found: number; dropped?: number; droppedBytes?: number; archives?: number; state: FolderState }
let lastState: FolderState = 'none'; let lastInfo: ScanInfo | null = null;
export const folderState = (): FolderState => (getSettings().playerFontsDir || getSettings().playerFontsTree ? lastState === 'none' ? 'ok' : lastState : 'none');
export const lastScan = (): ScanInfo | null => lastInfo;
/** The folder as the reader knows it: its name (a phone's tree) or its path. */
export const folderLabel = (): string => getSettings().playerFontsName || getSettings().playerFontsDir || '';

let running: { ctl: AbortController; id: string } | null = null;
/** Stops a scan under way. */
export function cancelScan(): void { if (!running) return; running.ctl.abort(); void plug()?.fontsSyncCancel?.({ id: running.id }).catch(() => undefined); }

/** The folder read again: on a phone its fonts copied first; then the names indexed. `onEach(done, total, phase)`. */
export async function scanFolder(onEach?: (done: number, total: number, phase: 'copy' | 'names') => void): Promise<ScanInfo> {
  cancelScan(); const ctl = new AbortController(); const id = `fonts-${Date.now()}`; running = { ctl, id };
  try {
    const st = getSettings(); let extra: Partial<ScanInfo> = {};
    if (isPhone() && st.playerFontsTree) {
      const p = plug(); if (!p?.fontsSync) throw new Error('noAccess');
      const off = await p.addListener?.('fontSync', (e) => { if (e.id === id) onEach?.(e.done, e.total, 'copy'); }).catch(() => null);
      let r: SyncR;
      try { r = await p.fontsSync({ uri: st.playerFontsTree, id, capMb: capMb() }); }
      catch (e) { const m = String((e as Error)?.message ?? e); lastState = /cancel/.test(m) ? lastState : 'noAccess'; throw e; }
      finally { off?.remove(); }
      if (r.dir !== st.playerFontsDir) updateSettings({ playerFontsDir: r.dir });
      extra = { dropped: r.dropped, droppedBytes: r.droppedBytes, archives: r.archives };
    }
    const F = await import('./fonts'); const dir = getSettings().playerFontsDir ?? '';
    if (!dir) { lastState = 'none'; return (lastInfo = { found: 0, state: 'none' }); }
    const files = await F.folderFonts(dir, (d, t) => onEach?.(d, t, 'names'), undefined, ctl.signal);
    lastState = 'ok'; return (lastInfo = { found: files.length, state: 'ok', ...extra });
  } finally { if (running?.id === id) running = null; }
}

/** A folder chosen (the system's picker on a phone, the shell's on a computer) and scanned. null: none chosen. */
export async function chooseFolder(onEach?: (done: number, total: number, phase: 'copy' | 'names') => void): Promise<ScanInfo | null> {
  const d = window.kurokawaTools as unknown as { pickDir?(): Promise<string | null> } | undefined;
  if (d?.pickDir) { const p0 = await d.pickDir().catch(() => null); if (!p0) return null; updateSettings({ playerFontsDir: p0, playerFontsTree: undefined, playerFontsName: undefined }); return scanFolder(onEach); }
  const p = plug(); if (!p) return null;
  let r: Picked | null = null; try { r = await p.pickDir(getSettings().playerFontsTree ? { start: getSettings().playerFontsTree } : undefined); } catch { return null; }
  if (!r) return null;
  // (A phone: the tree's address kept — the grant is Android's —; the path a picker may give is not readable here.)
  if (r.uri) { const old = getSettings().playerFontsTree; if (old && old !== r.uri) void p.fontsForget?.({ uri: old }).catch(() => undefined); updateSettings({ playerFontsTree: r.uri, playerFontsName: r.name || r.dir, playerFontsDir: undefined }); lastState = 'ok'; }
  else updateSettings({ playerFontsDir: r.dir, playerFontsTree: undefined, playerFontsName: undefined });
  return scanFolder(onEach);
}

/** The folder let go: the grant given back, the phone's copy and the index deleted. */
export async function forgetFolder(): Promise<void> {
  cancelScan(); const st = getSettings();
  if (isPhone()) await plug()?.fontsForget?.({ uri: st.playerFontsTree ?? '' }).catch(() => undefined);
  updateSettings({ playerFontsDir: undefined, playerFontsTree: undefined, playerFontsName: undefined });
  await (await import('./fonts')).forgetFolderIndex(); lastState = 'none'; lastInfo = null;
}

/** At most once per app start, when the player opens: the folder read again in the background when its listing
 *  changed since the last time (a phone: the copy brought up to date, which copies only what changed). */
let checked = false;
export function autoRescan(): void {
  if (checked) return; checked = true; const st = getSettings(); if (!st.playerFontsDir && !st.playerFontsTree) return;
  void (async () => {
    try {
      if (isPhone() && st.playerFontsTree) { await scanFolder(); return; }
      const F = await import('./fonts'); if (await F.folderChanged()) await scanFolder(); else lastState = 'ok';
    } catch { /* the state says it */ }
  })();
}
/** (Tests) the once-per-start check made possible again. */
export function resetAutoRescan(): void { checked = false; }
