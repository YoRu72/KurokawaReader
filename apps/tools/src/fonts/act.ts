// What can be done with a font on the device, from the Fonts page and wherever a font is offered: drawn for subtitles,
// for the app's own words, saved to the user's folder or installed in Windows, shared, removed with Undo; and where it
// is used now.
import { toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { getPrefs, updatePrefs } from '../player/prefs';
import type { ShelfFont } from '../player/fontNet/shelf';
import type { StoredFont } from '../player/fontNet/store';
import { listChoices } from '../player/fontNet/choices';
import { nameKey, type Family } from './families';
import { tempFile } from './add';

const same = (a: string | undefined, b: string): boolean => !!a && nameKey(a) === nameKey(b);
const named = (f: Family, name: string | undefined): boolean => !!name && f.names.some((n) => same(n, name));
export interface InUse { subs: boolean; app: boolean; /** The names a subtitle asks, drawn in it by his choice. */ asked: string[] }
export const usesOf = (f: Family): InUse => ({ subs: named(f, getPrefs().subFont), app: named(f, getSettings().uiFontOwn), asked: listChoices().filter((c) => c.use === 'font' && named(f, c.family)).map((c) => c.asked) });
/** Every font something is set to: never offered for removal as unused. */
export const chosenNow = (): string[] => [getPrefs().subFont, getSettings().uiFontOwn, ...listChoices().map((c) => c.family)].filter((x): x is string => !!x);

/** Drawn for subtitles from now on (`null`: the default again). False: it cannot be drawn there, and was not taken. */
export async function useForSubs(f: Family | null): Promise<boolean> {
  const fam = f?.files[0].families[0] ?? f?.name ?? ''; if (!f) { updatePrefs({ subFont: '' }); return true; }
  const SF = await import('../player/subFont'); const own = f.files.some((x) => x.place !== 'computer');
  if ((await import('../player/fontDir')).isPhone() && !(await SF.familyFile(fam).catch(() => null))) { toast(t('subFontCantLoad', { name: fam }), 'error', 5000); return false; }
  if (!(await SF.ensureFace(fam)) && own) { toast(t('subFontCantLoad', { name: fam }), 'error', 5000); return false; }
  updatePrefs({ subFont: fam }); return true;
}
export const bytesOf = async (ref: string): Promise<Uint8Array | null> => (await import('../player/fontSources')).fontBytes(ref).catch(() => null);
/** The app's own words drawn in it (`null`: the app's font again). One of a folder or of the computer is first added to
 *  the app: the interface is drawn before either can be read. */
export async function useForApp(f: Family | null, file?: ShelfFont): Promise<boolean> {
  if (!f) { updateSettings({ uiFontOwn: undefined }); return true; } let fam = f.files.find((x) => x.id)?.families[0];
  if (!fam && file) { const b = await bytesOf(file.ref); if (b) { const { addFontsReport } = await import('../player/fonts'); const r = await addFontsReport([new File([b as Uint8Array<ArrayBuffer>], file.file, { type: 'font/ttf' })]); fam = r.added[0]?.families[0] ?? (r.present.length ? file.families[0] : undefined); } }
  if (!fam || !(await (await import('../theme/uiFont')).loadOwn(fam))) { toast(t('fontBrokenHint'), 'error', 5000); return false; } updateSettings({ uiFontOwn: fam }); return true;
}

/** The app's own files among these, as the keeping code (keepNative.ts) takes them. */
export const asStored = (l: ShelfFont[]): StoredFont[] => l.filter((x) => x.id).map((x) => ({ id: x.id!, family: x.families[0] ?? x.file, file: x.file, size: x.size, sha256: x.sha256 ?? '', source: x.source ?? '', fetchedAt: x.fetchedAt ?? 0, lastUsed: x.lastUsed ?? 0 }));
export const keepMode = async (): Promise<'phone' | 'windows' | null> => (await import('../player/fontNet/keepNative')).keepMode();
/** Installed for this Windows account, or saved into the phone's fonts folder; the result said in a toast. */
export async function keepOut(l: ShelfFont[]): Promise<boolean> {
  const list = asStored(l); if (!list.length) return false; const [UI, mode] = [await import('../player/fontNet/ui'), await keepMode()]; const line = mode === 'windows' ? await UI.installAndSay(list) : await UI.saveFonts(list);
  if (line) toast(line, 'info', 5000); return !!line;
}
export async function installedOf(l: ShelfFont[]): Promise<string[]> { const m = await (await import('../player/fontNet/keepNative')).installedBySha().catch(() => new Map<string, string>()); return l.flatMap((x) => (x.sha256 && m.get(x.sha256) ? [m.get(x.sha256)!] : [])); }
export async function takeOut(paths: string[], name: string): Promise<void> { const [K, UI] = [await import('../player/fontNet/keepNative'), await import('../player/fontNet/ui')]; const r = await K.uninstallFonts(paths); toast(r.every((y) => y.result === 'removed') ? t('fnUninstalled', { name }) : UI.keepLine('windows', r), 'info', 5000); }

/** To another app on a phone; elsewhere a copy saved where downloads go. */
export async function share(l: ShelfFont[]): Promise<void> {
  const S = await import('../ui/shareMany');
  try {
    if (S.canShareFiles()) { const paths: string[] = []; for (const x of l) { const b = x.path ? null : await bytesOf(x.ref); const p = x.path ?? (b ? await tempFile(x.file, b, 'fontshare') : null); if (p) paths.push(p); } if (paths.length) await S.shareFiles(paths); return; }
    for (const x of l.slice(0, 20)) { const b = await bytesOf(x.ref); if (!b) continue; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'font/ttf' })); a.download = x.file; document.body.append(a); a.click(); a.remove(); const u = a.href; setTimeout(() => URL.revokeObjectURL(u), 4000); await new Promise((r) => { setTimeout(r, 150); }); }
  } catch (e) { if (!/abort|cancel/i.test(String((e as Error)?.message ?? e))) toast(String((e as Error)?.message ?? e), 'error', 5000); }
}
export const canShare = async (): Promise<boolean> => (await import('../ui/shareMany')).canShareFiles();
/** Shown in its folder on a computer; false where that cannot be. */
export async function reveal(path: string): Promise<boolean> { const d = (window as unknown as { kurokawaTools?: { revealPath?(p: string): Promise<unknown> } }).kurokawaTools; if (!d?.revealPath) return false; await d.revealPath(path).catch(() => undefined); return true; }
export const canReveal = (): boolean => !!(window as unknown as { kurokawaTools?: { revealPath?: unknown } }).kurokawaTools?.revealPath;

/** The app's own copies removed at once from every list, for good when the chance to undo is over. The user's folder and
 *  the computer's fonts are his: never touched. */
export async function removeFiles(l: ShelfFont[], name: string, redraw: () => void): Promise<number> {
  const F = await import('../player/fonts'); const ids = new Set(l.map((x) => x.id).filter(Boolean)); const list = (await F.library()).filter((x) => ids.has(x.id)); if (!list.length) return 0;
  // (The app's own words in one of them: its font back at once, and again with the Undo.)
  const ui = getSettings().uiFontOwn; const has = (x: { families: string[] }[]): boolean => !!ui && x.some((y) => y.families.some((n) => same(n, ui)));
  const again = !has(list) ? redraw : (): void => { void F.library().then((x) => updateSettings({ uiFontOwn: has(x) ? ui : undefined })); redraw(); };
  await F.removeFontsWithUndo(list, list.length === 1 || name ? t('fontRemoved', { name: name || list[0].families[0] || list[0].file }) : t('fpRemovedN', { n: localDigits(list.length) }), again); return list.length;
}
