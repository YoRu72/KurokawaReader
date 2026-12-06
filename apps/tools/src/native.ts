// Which platform this is, and the native plugin on Android/iOS (Capacitor), registered by name.
export type Platform = 'android' | 'ios' | 'desktop' | 'web';

export function nativePlatform(): Platform {
  if (window.kurokawaTools) return 'desktop';
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.()) { const p = cap.getPlatform?.(); return p === 'ios' ? 'ios' : 'android'; }
  return 'web';
}
export const isNative = (): boolean => nativePlatform() !== 'web';

/** Every plugin the native side announces is registered up front (nothing here imports the plugins' JS). */
export function registerNativePlugins(): void {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform?.() || !cap.registerPlugin) return;
  cap.Plugins = cap.Plugins ?? {};
  for (const hd of cap.PluginHeaders ?? []) { if (!cap.Plugins[hd.name]) { try { cap.registerPlugin(hd.name); } catch (e) { console.warn('[tools] registerPlugin failed', hd.name, e); } } }
}

/** The app's own plugin (KtPlugin.java), when on a phone. */
export interface KtPlugin {
  add(o: Record<string, unknown>): Promise<{ task: unknown }>;
  list(): Promise<{ tasks: unknown[] }>;
  pause(o: { id: string }): Promise<void>;
  resume(o: { id: string; anyway?: boolean }): Promise<void>;
  remove(o: { id: string; deleteFiles: boolean }): Promise<void>;
  setFiles(o: { id: string; priorities: number[] }): Promise<void>;
  setSequential(o: { id: string; on: boolean }): Promise<void>;
  torrentDetail(o: { id: string }): Promise<Record<string, unknown>>; recheck(o: { id: string }): Promise<void>; reannounce(o: { id: string }): Promise<void>; addTrackers(o: { id: string; urls: string[] }): Promise<{ added: number }>; setTaskLimits(o: { id: string; down: number; up: number }): Promise<void>;
  setLimits(o: { down: number; up: number }): Promise<void>;
  setUrl(o: { id: string; url: string; headers?: Record<string, string> }): Promise<void>;
  move(o: { id: string; how: number }): Promise<void>;
  hosts(): Promise<{ hosts: Record<string, number> }>;
  torrentInfo(o: { source: unknown }): Promise<{ info: unknown }>;
  streamUrl(o: { id: string; fileIndex: number }): Promise<{ url: string }>;
  open(o: { id: string; fileIndex?: number }): Promise<void>;
  defaultDir(): Promise<{ dir: string }>;
  pickDir(): Promise<{ dir: string }>;
  configure(o: Record<string, unknown>): Promise<void>;
  installApk?(o: { path: string }): Promise<void>;
  openUrl?(o: { url: string }): Promise<void>;
  clipboardText?(): Promise<{ text: string }>;
  addListener(ev: string, fn: (p: never) => void): Promise<{ remove(): void }>;
}
export function ktPlugin(): KtPlugin | null {
  const p = window.Capacitor?.Plugins?.KurokawaTools as KtPlugin | undefined;
  return p ?? null;
}

/** A listener on a native plugin. Capacitor's bridge gives the handle back either as a promise or directly,
 *  depending on how the plugin was registered: both are taken. */
export async function listen<T>(p: { addListener(ev: string, fn: (d: T) => void): unknown; removeAllListeners?(): unknown }, ev: string, fn: (d: T) => void): Promise<{ remove(): void }> {
  const h = (await Promise.resolve(p.addListener(ev, fn))) as { remove?: () => unknown } | undefined;
  return { remove: () => { try { if (h && typeof h.remove === 'function') void Promise.resolve(h.remove()).catch(() => undefined); } catch { /* gone */ } } };
}

/** The same, never failing: a plugin without the event, an addListener that throws or rejects, gives a handle
 *  that does nothing — progress is then simply not heard, the work itself goes on. */
export async function hear<T>(p: { addListener?(ev: string, fn: (d: T) => void): unknown } | null | undefined, ev: string, fn: (d: T) => void): Promise<{ remove(): void }> {
  try { if (p && typeof p.addListener === 'function') return await listen(p as { addListener(ev: string, fn: (d: T) => void): unknown }, ev, fn); } catch { /* below */ }
  return { remove: () => undefined };
}

/** Opens a link outside the app (the browser, the system). */
export async function openExternal(url: string): Promise<void> {
  if (window.kurokawaTools?.openExternal) { await window.kurokawaTools.openExternal(url); return; }
  const p = ktPlugin(); if (p?.openUrl) { try { await p.openUrl({ url }); return; } catch { /* below */ } }
  window.open(url, '_blank', 'noopener');
}

/** A folder opened in the system's file manager (the desktop); false where that cannot be done. */
export async function openFolder(path: string): Promise<boolean> { const d = window.kurokawaTools as { openPath?(p: string): Promise<void> } | undefined; if (d?.openPath) { await d.openPath(path); return true; } return false; }
export const canOpenFolder = (): boolean => !!(window.kurokawaTools as { openPath?: unknown } | undefined)?.openPath;

/** A small text file the user keeps: Downloads/Kurokawa on a phone, a save dialog on a computer, the browser's download on the web. */
export async function saveText(name: string, text: string, mime = 'text/plain'): Promise<string | null> {
  const d = window.kurokawaTools as unknown as { saveText?(o: { name: string; text: string }): Promise<{ path: string | null }> } | undefined;
  if (d?.saveText) return (await d.saveText({ name, text })).path;
  const p = ktPlugin() as unknown as { saveText?(o: { name: string; text: string }): Promise<{ path: string }> } | null;
  if (p?.saveText) return (await p.saveText({ name, text })).path;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return name;
}

/** The clipboard's text: the computer's through the app, the phone's through the app (Android lets the app read it
 *  while it is in front; the web view's own clipboard is refused there), else the browser's — unless `quiet`, since a
 *  browser may ask the user first; '' when none is allowed. */
export async function clipboardText(quiet = false): Promise<string> {
  try {
    const d = window.kurokawaTools as unknown as { clipboardText?(): Promise<string> } | undefined; if (d?.clipboardText) return (await d.clipboardText()) ?? '';
    const p = ktPlugin(); if (p?.clipboardText) return (await p.clipboardText()).text ?? '';
    return quiet ? '' : (await navigator.clipboard?.readText()) ?? '';
  } catch { return ''; }
}
