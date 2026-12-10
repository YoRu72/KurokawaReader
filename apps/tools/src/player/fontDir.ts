// The reader's font folder, end to end (PL1). A computer: a folder path, read through the shell. A phone: a folder
// chosen with the system's picker — its read grant kept by Android across restarts and updates —, its fonts copied
// (only the new or changed ones, at most 500 MB) into the app's own folder (files/subfonts), which is then read like
// any folder by path: the page's renderer reads the files, mpv's libass takes the folder as its fonts folder. The names
// are indexed in fonts.ts (chunked, cancellable, kept by path, size and time).
import { getSettings, updateSettings } from '../settings';
import { ktPlugin } from '../native';
import { nativePlatformIs } from './engine';

export type FolderState = 'none' | 'ok' | 'noAccess' | 'missing';
type Picked = { dir: string; uri?: string; name?: string; grantWhy?: string };
type SyncR = { dir: string; /** (A1) The tree's listing as the phone saw it; `unchanged`: the same as the `sig` sent, nothing copied. */ sig?: string; unchanged?: boolean; files: { path: string; size: number; mtime: number; /** Read on the phone (name ID 1 first). */ families?: string[] }[]; dropped: number; droppedBytes: number; archives: number; name?: string;
  /** (PLY2) Files left out by kind (extension → count), every file seen, the provider, the phone's API level. */ skipped?: Record<string, number>; seen?: number; unreadable?: number; lastError?: string; authority?: string; sdk?: number };
type Plug = {
  pickDir(o?: { start?: string }): Promise<Picked>;
  fontsSync?(o: { uri: string; id: string; capMb: number; sig?: string }): Promise<SyncR>; fontsSyncCancel?(o: { id: string }): Promise<void>; fontsForget?(o: { uri: string }): Promise<void>;
  addListener?(ev: string, cb: (e: { id: string; done: number; total: number }) => void): Promise<{ remove(): void }>;
};
const plug = (): Plug | null => ktPlugin() as unknown as Plug | null;
export const isPhone = (): boolean => nativePlatformIs('android');
const authorityOf = (uri: string): string | undefined => /^content:\/\/([^/]+)/.exec(uri)?.[1];
/** The copy's cap (MB): 500 unless set. */
export const capMb = (): number => Math.max(16, Math.min(4096, getSettings().playerFontsCapMb ?? 500));

export interface ScanInfo { found: number; dropped?: number; droppedBytes?: number; archives?: number; state: FolderState;
  /** (PLY2) Never silent: files left out by kind, files seen, folders that could not be listed, the last error (its
   *  class and words), the grant's failure when the folder was chosen, the provider and the API level. */
  skipped?: Record<string, number>; seen?: number; unreadable?: number; error?: string; errorClass?: string; grantWhy?: string; authority?: string; sdk?: number; byExt?: Record<string, number> }
const INFO = 'kt.fonts.lastScan'; const SIG = 'kt.fonts.treeSig';
let lastState: FolderState = 'none'; let lastInfo: ScanInfo | null = (() => { try { return JSON.parse(localStorage.getItem(INFO) ?? 'null') as ScanInfo | null; } catch { return null; } })();
if (lastInfo?.state === 'noAccess') lastState = 'noAccess';
const keepInfo = (x: ScanInfo | null): ScanInfo | null => { lastInfo = x; try { if (x) localStorage.setItem(INFO, JSON.stringify(x)); else localStorage.removeItem(INFO); } catch { /* full */ } return x; };
/** An error's class as Java or JS names it («SecurityException: …» → SecurityException). */
export const errorClassOf = (m: string): string => /\b([A-Z]\w*(?:Exception|Error))\b/.exec(m)?.[1] ?? (/^noAccess/.test(m) ? 'noAccess' : m.split(/[:\s]/)[0] || 'Error');
/** (PLY2) «Copy details»: a short diagnostic the owner can paste — counts per extension, what was left out, the
 *  provider, the API level, the last error's class; the folder by its display name only, no paths. */
export function fontDiag(x: ScanInfo | null, label: string): string {
  const kv = (o?: Record<string, number>) => Object.entries(o ?? {}).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ') || '0';
  const name = /^(content|file):|[\\/]/.test(label) ? (() => { try { return decodeURIComponent(label); } catch { return label; } })().split(/[\\/:]/).filter(Boolean).pop() ?? '' : label;
  return [`Fonts folder: ${name || '-'}`, `State: ${x?.state ?? 'unknown'}`, `Found: ${x?.found ?? 0} (${kv(x?.byExt)})`, `Seen: ${x?.seen ?? '-'}`, `Skipped: ${kv(x?.skipped)}`, `Unreadable folders: ${x?.unreadable ?? 0}`, `Archives: ${x?.archives ?? 0}`,
    `Provider: ${x?.authority ?? '-'}`, `Android API ${x?.sdk ?? '-'}`, `Last error: ${x?.errorClass ?? 'none'}`, ...(x?.grantWhy ? [`Grant: ${errorClassOf(x.grantWhy)}`] : [])].join('\n');
}
/** The details as copied: the API level asked of the phone when the scan did not say it (a failed one). */
export async function fontDetails(label: string): Promise<string> {
  let x = lastInfo; if (x && x.sdk === undefined && isPhone()) { try { const d = await (ktPlugin() as unknown as { deviceInfo?(): Promise<{ sdk?: number }> } | null)?.deviceInfo?.(); if (d?.sdk) x = { ...x, sdk: d.sdk }; } catch { /* unknown */ } }
  // (A1: libass's own lines — which font it chose for each name — as mpv last told them.)
  const ass = isPhone() ? (await import('./mpv')).mpvLogLines().filter((l) => /ass/i.test(l.split(':')[0] ?? '')).slice(-40) : [];
  return ass.length ? `${fontDiag(x, label)}\nlibass:\n${ass.join('\n')}` : fontDiag(x, label);
}
const extCount = (paths: string[]): Record<string, number> => { const o: Record<string, number> = {}; for (const p of paths) { const e = (/\.([^.\\/]+)$/.exec(p)?.[1] ?? '?').toLowerCase(); o[e] = (o[e] ?? 0) + 1; } return o; };
export const folderState = (): FolderState => (getSettings().playerFontsDir || getSettings().playerFontsTree ? lastState === 'none' ? 'ok' : lastState : 'none');
export const lastScan = (): ScanInfo | null => lastInfo;
/** The folder as the reader knows it: its name (a phone's tree) or its path. */
export const folderLabel = (): string => getSettings().playerFontsName || getSettings().playerFontsDir || '';

let running: { ctl: AbortController; id: string } | null = null;
/** Stops a scan under way. */
export function cancelScan(): void { if (!running) return; running.ctl.abort(); void plug()?.fontsSyncCancel?.({ id: running.id }).catch(() => undefined); }

/** The folder read again: on a phone its fonts copied first; then the names indexed. `onEach(done, total, phase)`. */
export async function scanFolder(onEach?: (done: number, total: number, phase: 'copy' | 'names') => void, quick = false): Promise<ScanInfo> {
  cancelScan(); const ctl = new AbortController(); const id = `fonts-${Date.now()}`; running = { ctl, id };
  try {
    const st = getSettings(); let extra: Partial<ScanInfo> = { grantWhy: lastInfo?.grantWhy }; let known: Map<string, string[]> | undefined;
    if (isPhone() && st.playerFontsTree) {
      const p = plug();
      const fail = (m: string) => { lastState = 'noAccess'; keepInfo({ found: 0, state: 'noAccess', error: m.slice(0, 300), errorClass: errorClassOf(m), grantWhy: extra.grantWhy, authority: authorityOf(st.playerFontsTree ?? '') }); };
      if (!p?.fontsSync) { fail('noBridge: fontsSync missing'); throw new Error('noAccess'); }
      const off = await Promise.resolve(p.addListener?.('fontSync', (e) => { if (e.id === id) onEach?.(e.done, e.total, 'copy'); })).catch(() => null);
      let r: SyncR;
      // (A1: the listing last seen sent — the same tree is not copied or indexed again; a scan the user asks copies anyway.)
      const sig = quick ? localStorage.getItem(SIG) ?? '' : '';
      try { r = await p.fontsSync({ uri: st.playerFontsTree, id, capMb: capMb(), sig }); }
      catch (e) { const m = String((e as Error)?.message ?? e); if (!/cancel/.test(m)) fail(m); throw e; }
      finally { off?.remove(); }
      if (r.dir !== st.playerFontsDir) updateSettings({ playerFontsDir: r.dir });
      try { if (r.sig) localStorage.setItem(SIG, r.sig); } catch { /* full */ }
      if (r.unchanged && lastInfo?.state === 'ok') { lastState = 'ok'; return lastInfo; }
      // (The family names the phone read from each copy: the files are not pulled over the bridge to read them again.)
      known = new Map((r.files ?? []).filter((f) => Array.isArray(f.families)).map((f) => [f.path, f.families!]));
      extra = { ...extra, dropped: r.dropped, droppedBytes: r.droppedBytes, archives: r.archives, skipped: r.skipped, seen: r.seen, unreadable: r.unreadable, error: r.lastError, errorClass: r.lastError ? errorClassOf(r.lastError) : undefined, authority: r.authority ?? authorityOf(st.playerFontsTree), sdk: r.sdk };
    }
    const F = await import('./fonts'); const dir = getSettings().playerFontsDir ?? '';
    if (!dir) { lastState = 'none'; return keepInfo({ found: 0, state: 'none' })!; }
    const files = await F.folderFonts(dir, (d, t) => onEach?.(d, t, 'names'), undefined, ctl.signal, known);
    const w = F.lastWalk();
    if (w.rootFailed) { lastState = 'noAccess'; keepInfo({ found: 0, state: 'noAccess', error: w.error, errorClass: errorClassOf(w.error), ...extra }); throw new Error(w.error || 'noAccess'); }
    const skipped = { ...(extra.skipped ?? {}) }; for (const [k, n] of Object.entries(w.skipped)) skipped[k] = (skipped[k] ?? 0) + n;
    lastState = 'ok'; void import('./subFont').then((m) => m.refreshPlaceholder()).catch(() => undefined);
    // (0.26.7) The copy is finished: an open player rebuilds its subtitle renderer once, so libass reads the new files.
    window.dispatchEvent(new CustomEvent('kt-fonts-ready'));
    return keepInfo({ ...extra, found: files.length, state: 'ok', skipped, unreadable: (extra.unreadable ?? 0) + w.unreadable, byExt: extCount(files.map((x) => x.path)), error: w.error || extra.error, errorClass: w.error ? errorClassOf(w.error) : extra.errorClass })!;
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
  if (r.uri) { const old = getSettings().playerFontsTree; if (old && old !== r.uri) void p.fontsForget?.({ uri: old }).catch(() => undefined); updateSettings({ playerFontsTree: r.uri, playerFontsName: r.name || r.dir, playerFontsDir: undefined }); lastState = 'ok'; keepInfo({ found: 0, state: 'ok', grantWhy: r.grantWhy, authority: authorityOf(r.uri) }); }
  else updateSettings({ playerFontsDir: r.dir, playerFontsTree: undefined, playerFontsName: undefined });
  return scanFolder(onEach);
}

/** The folder let go: the grant given back, the phone's copy and the index deleted. */
export async function forgetFolder(): Promise<void> {
  cancelScan(); const st = getSettings();
  if (isPhone()) await plug()?.fontsForget?.({ uri: st.playerFontsTree ?? '' }).catch(() => undefined);
  updateSettings({ playerFontsDir: undefined, playerFontsTree: undefined, playerFontsName: undefined });
  await (await import('./fonts')).forgetFolderIndex(); lastState = 'none'; keepInfo(null); try { localStorage.removeItem(SIG); } catch { /* none */ }
}

/** At most once per app start, when the player opens: the folder read again in the background when its listing
 *  changed since the last time (a phone: the tree listed natively, and copied only when that listing changed — never
 *  in the first 10 s, while the file opens). */
let checked = false; const RESCAN_AFTER_MS = 10000;
export function autoRescan(): void {
  if (checked) return; checked = true; const st = getSettings(); if (!st.playerFontsDir && !st.playerFontsTree) return;
  void (async () => {
    try {
      if (isPhone() && st.playerFontsTree) { await new Promise((r) => window.setTimeout(r, RESCAN_AFTER_MS)); await scanFolder(undefined, true); return; }
      const F = await import('./fonts'); if (await F.folderChanged()) await scanFolder(); else lastState = 'ok';
    } catch { /* the state says it */ }
  })();
}
/** (Tests) the once-per-start check made possible again. */
export function resetAutoRescan(): void { checked = false; }
