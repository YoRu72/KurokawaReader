// Sharing and saving. Native share sheets (Capacitor Share plugin) on
// Android/iOS, the Web Share API where it exists, downloads otherwise; images
// go to the device gallery on Android (Pictures/<folder>).
import { toast, h, nameAsked } from './dom';
import { t } from '../i18n';
import { getSettings } from '../settings';

export interface FsPlugin { writeFile(o: { path: string; data: string; directory: string; recursive?: boolean }): Promise<{ uri: string }>; appendFile?(o: { path: string; data: string; directory: string }): Promise<void>; rmdir?(o: { path: string; directory: string; recursive?: boolean }): Promise<void> }
interface SharePlugin { share(o: { title?: string; text?: string; url?: string; files?: string[]; dialogTitle?: string }): Promise<unknown> }
interface KrPlugin { processText(o: { text: string; readonly?: boolean }): Promise<void>; openWith?(o: { uri: string; mime: string }): Promise<void>; saveToGallery?(o: { data: string; name: string; folder: string }): Promise<{ path: string }>; saveToDownloads?(o: { path: string; name: string; mime: string }): Promise<{ path: string }> }
interface Cap { getPlatform?(): string; isNativePlatform?(): boolean; Plugins?: { Filesystem?: FsPlugin; Share?: SharePlugin; Kurokawa?: KrPlugin } }
const cap = (): Cap | undefined => (window as unknown as { Capacitor?: Cap }).Capacitor;
const platform = (): string => cap()?.getPlatform?.() ?? 'web';

/**
 * Save a file to the device. The PC and the web: the browser's download (a save dialog on the PC). Android: the
 * Downloads folder (an app's web view does nothing with a download link, which is why "save" did nothing there).
 * iOS: the share sheet, whose "Save to Files" is the way to keep a file.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const c = cap();
  if (platform() === 'android' && c?.Plugins?.Kurokawa?.saveToDownloads) { void saveNative(blob, filename); return; }
  if (platform() === 'ios' && c?.Plugins?.Share) { void shareFile(blob, filename, filename); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

async function saveNative(blob: Blob, filename: string, shared = false): Promise<boolean> {
  try {
    const uri = await writeCache(blob, `save-${Date.now()}`, filename);
    const res = await cap()!.Plugins!.Kurokawa!.saveToDownloads!({ path: uri!, name: filename, mime: blob.type || 'application/octet-stream' });
    toast(t('savedTo', { f: res.path })); return true;
  } catch (e) {
    console.warn('[kurokawa] save to Downloads failed', e);
    // (Saving cannot be done here: the share sheet can still put it somewhere — unless that failed first: then it is
    // said, never tried round and round.)
    if (shared) { toast(t('fileNotSaved'), 'error'); return false; }
    return (await shareFile(blob, filename, filename, true)) !== 'failed';
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}

/**
 * Write a file into the app's cache, a few megabytes at a time: one call with a whole 50 MB PDF as text (what this
 * did before) can stall or crash the app on a phone — which is when sharing a big scan did nothing.
 */
async function writeCache(blob: Blob, dir: string, filename: string): Promise<string | null> {
  const fs = cap()?.Plugins?.Filesystem;
  return fs ? writeChunked(fs, `kr-share/${dir}/${filename}`, blob, 'CACHE') : null;
}

/** Write `blob` to `path` with the Filesystem plugin, a few megabytes per call. Returns the file's URI. */
export async function writeChunked(fs: FsPlugin, path: string, blob: Blob, directory: string): Promise<string> {
  const CHUNK = 3 * 1024 * 1024; // (a multiple of 3: each piece's base64 stands alone)
  const { uri } = await fs.writeFile({ path, data: await blobToBase64(blob.slice(0, CHUNK)), directory, recursive: true });
  for (let at = CHUNK; at < blob.size; at += CHUNK) {
    if (!fs.appendFile) throw new Error('appendFile unavailable');
    await fs.appendFile({ path, data: await blobToBase64(blob.slice(at, at + CHUNK)), directory });
  }
  return uri;
}

/** Share a file: native sheet on Android/iOS, Web Share where supported, else download (`unsaved`: that failed before). */
export async function shareFile(blob: Blob, filename: string, title?: string, unsaved = false): Promise<'shared' | 'saved' | 'failed'> {
  const c = cap();
  if (c?.isNativePlatform?.() && c.Plugins?.Share) {
    try {
      const dir = `share-${Date.now() % 100000}`;
      const uri = await writeCache(blob, dir, filename);
      if (uri) {
        // (The copy is removed once the other app has had its minute to read it; the rest go at the next launch.)
        const drop = () => window.setTimeout(() => void c.Plugins!.Filesystem?.rmdir?.({ path: `kr-share/${dir}`, directory: 'CACHE', recursive: true }).catch(() => undefined), 60_000);
        try { await c.Plugins.Share.share({ title, files: [uri], dialogTitle: title }); } finally { drop(); }
        return 'shared';
      }
    } catch (e) { if ((e as Error).message?.includes('cancel')) return 'shared'; console.warn('[kurokawa] native share failed', e); }
  }
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'shared'; }
  }
  if (unsaved || platform() === 'ios') { toast(t('fileNotSaved'), 'error'); return 'failed'; }
  if (platform() === 'android' && c?.Plugins?.Kurokawa?.saveToDownloads) return (await saveNative(blob, filename, true)) ? 'saved' : 'failed';
  downloadBlob(blob, filename);
  toast(t('shareUnavailable'));
  return 'saved';
}

/** Put text on the clipboard (the async API; a hidden field and the old command where a web view refuses it) and say "Copied". */
export async function copyText(text: string): Promise<boolean> {
  let done = false;
  try { await navigator.clipboard.writeText(text); done = true; } catch { /* a web view without the async API */ }
  if (!done) {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0', top: '0', insetInlineStart: '0' }, readonly: '' }) as HTMLTextAreaElement; ta.value = text; document.body.append(ta); ta.select();
    try { done = document.execCommand('copy'); } catch { /* none */ } ta.remove();
  }
  toast(done ? t('copied') : t('copyTextFailed'), done ? 'info' : 'error'); return done;
}

export async function shareText(text: string, title?: string): Promise<boolean> {
  const c = cap();
  if (c?.isNativePlatform?.() && c.Plugins?.Share) {
    try { await c.Plugins.Share.share({ title, text, dialogTitle: title }); return true; } catch { return false; }
  }
  if (navigator.share) {
    try { await navigator.share({ text, title }); return true; } catch (e) { return (e as Error).name === 'AbortError'; }
  }
  try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { /* ignore */ }
  return false;
}

/** Save an image to the device: Android gallery (Pictures/<folder>), iOS share sheet ("Save Image"), elsewhere a download. */
export async function saveImage(blob: Blob, filename: string): Promise<void> {
  const c = cap();
  const folder = getSettings().snapFolder.trim() || 'Screenshots';
  if ((platform() === 'android' || platform() === 'ios') && c?.Plugins?.Kurokawa?.saveToGallery) {
    try {
      const res = await c.Plugins.Kurokawa.saveToGallery({ data: await blobToBase64(blob), name: filename, folder });
      toast(t('savedTo', { f: res.path })); return;
    } catch (e) { console.warn('[kurokawa] gallery save failed', e); toast(t('saveFailed'), 'error'); }
  }
  if (platform() === 'ios') { await shareFile(blob, filename); return; }
  downloadBlob(blob, filename);
  toast(t('savedTo', { f: filename }));
}

function systemTextPlugin(): KrPlugin | undefined { return cap()?.Plugins?.Kurokawa; }

/** Hand the text to another app for translation: Android's PROCESS_TEXT chooser
 *  (Google Translate, dictionaries…) when running natively, else the share sheet. */
export async function translateWithSystem(text: string): Promise<void> {
  const plugin = systemTextPlugin();
  if (plugin?.processText) { try { await plugin.processText({ text, readonly: true }); return; } catch { /* fall through */ } }
  await shareText(text);
}

export function hasSystemText(): boolean { return !!systemTextPlugin() || !!cap()?.Plugins?.Share || !!navigator.share; }

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), type, quality));
}

export async function fetchAsBlob(url: string): Promise<Blob> {
  const r = await fetch(url);
  return r.blob();
}

/** Copy an image to the clipboard. Native routes first (they are the ones that
 *  actually reach the system clipboard on Android/iOS/Electron); the async
 *  clipboard API is the web fallback. */
export async function copyImage(blob: Blob): Promise<boolean> {
  const c = cap();
  const kr = c?.Plugins?.Kurokawa as (KrPlugin & { copyImage?(o: { data: string }): Promise<void> }) | undefined;
  if ((platform() === 'android' || platform() === 'ios') && kr) {
    try { await kr.copyImage!({ data: await blobToBase64(blob) }); return true; } catch (e) { console.warn('[kurokawa] native copy failed', e); }
  }
  const desk = (window as unknown as { kurokawaDesktop?: { copyImage?(data: string): Promise<boolean> } }).kurokawaDesktop;
  if (desk?.copyImage) {
    try { if (await desk.copyImage(await blobToBase64(blob))) return true; } catch (e) { console.warn('[kurokawa] desktop copy failed', e); }
  }
  try {
    const CI = (window as unknown as { ClipboardItem?: new (d: Record<string, Blob>) => ClipboardItem }).ClipboardItem;
    if (CI && navigator.clipboard?.write) { await navigator.clipboard.write([new CI({ 'image/png': blob })]); return true; }
  } catch (e) { console.warn('[kurokawa] clipboard image failed', e); }
  toast(t('copyFailed'), 'error');
  return false;
}

/** Files written to be shared or saved are let go of the next time the app starts (by then they have been read). */
export async function clearShareCache(): Promise<void> {
  const fs = cap()?.Plugins?.Filesystem as (FsPlugin & { rmdir?(o: { path: string; directory: string; recursive: boolean }): Promise<void> }) | undefined;
  try { await fs?.rmdir?.({ path: 'kr-share', directory: 'CACHE', recursive: true }); } catch { /* nothing there */ }
}

/** A field for the made file's name: empty, the name made for it is used (shown greyed); typed, the typed one with
 *  the made name's extension. */
export function fileNameField(): { el: HTMLElement; input: HTMLInputElement; name(auto: string): string; suggest(auto: string): void } {
  const input = h('input', { type: 'text', class: 'run-name-input', dir: 'auto', placeholder: t('fileNameAuto'), 'aria-label': t('fileNameLabel'), enterkeyhint: 'done' }) as HTMLInputElement;
  const el = h('label', { class: 'run-name' }, h('span', null, t('fileNameLabel')), input);
  return {
    el, input,
    name(auto: string) {
      const typed = input.value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
      if (!typed) return auto;
      const ext = auto.match(/\.[A-Za-z0-9]{1,5}$/)?.[0] ?? '';
      return typed.toLowerCase().endsWith(ext.toLowerCase()) ? typed : typed + ext;
    },
    suggest(auto: string) { nameAsked(input, auto.replace(/\.[A-Za-z0-9]{1,5}$/, '')); },
  };
}


/** Hand a file to another app on the device to open (Android's chooser); elsewhere the file is shared or saved. */
export async function openWith(blob: Blob, filename: string, mime: string): Promise<void> {
  const c = cap();
  if (platform() === 'android' && c?.Plugins?.Kurokawa?.openWith) {
    try {
      const dir = `open-${Date.now() % 100000}`;
      const uri = await writeCache(blob, dir, filename);
      if (uri) { await c.Plugins.Kurokawa.openWith({ uri, mime }); window.setTimeout(() => void c.Plugins!.Filesystem?.rmdir?.({ path: `kr-share/${dir}`, directory: 'CACHE', recursive: true }).catch(() => undefined), 120_000); return; }
    } catch (e) { console.warn('[kurokawa] open with failed', e); }
  }
  await shareFile(blob, filename);
}

/** Print a PDF: the system's print dialogue (desktop and browsers); on phones the file is handed to another app. */
export async function printPdf(blob: Blob, filename: string): Promise<void> {
  if (platform() === 'android' || platform() === 'ios') { await openWith(blob, filename, 'application/pdf'); return; }
  // (The Tauri shell on a Mac and Linux, whose web views print no PDF in a frame: the system's PDF program opens it,
  // to print from there — desktop-tauri/bridge.js printFile.)
  const pf = (window as unknown as { kurokawaDesktop?: { printFile?(b64: string, name: string): Promise<boolean> } }).kurokawaDesktop?.printFile;
  if (pf) { try { if (await pf(await blobToBase64(blob), filename)) return; } catch (e) { console.warn('[kurokawa] the PDF program could not be opened', e); } }
  const url = URL.createObjectURL(blob);
  const frame = h('iframe', { src: url, style: { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' } }) as HTMLIFrameElement;
  document.body.append(frame);
  const done = () => { window.setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60_000); };
  frame.addEventListener('load', () => { try { frame.contentWindow?.focus(); frame.contentWindow?.print(); } catch { window.open(url, '_blank'); } done(); });
}
