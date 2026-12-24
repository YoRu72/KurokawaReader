// Fonts added on the Fonts page: files, archives of them (ZIP here in the page, 7z and RAR by the phone's or the
// computer's own reader), a folder dropped on the page, a file another app opened. Everything goes through the app's
// one door for fonts (player/fonts.ts addFontsReport), which refuses what is not a font and what is here already.
import { addFontsReport, familyNames, toastAddReport, type FontEntry } from '../player/fonts';
import { FONT_BATCH_MAX, FONT_FILE_MAX, type AddReport } from '../player/fontAdd';
import { toast } from '../ui/dom';
import { t } from '../i18n';
import { ktPlugin } from '../native';

export const FONT_FILE = /\.(ttf|otf|ttc|otc|woff2?)$/i; const PACKED = /\.(zip|7z|rar|cbz|cb7|cbr|tar|t?gz|t?xz|tar\.\w+)$/i;
/** What the file chooser shows; a phone's chooser hides fonts it does not know the kind of, so it is given none. */
export const ACCEPT = (): Record<string, string> => (ktPlugin() ? {} : { accept: '.ttf,.otf,.ttc,.otc,.woff,.woff2,.zip,.7z,.rar' });
const MAX_IN = 2000; const base = (p: string): string => p.split(/[\\/]/).pop() ?? p; const file = (name: string, b: Uint8Array): File => new File([b as Uint8Array<ArrayBuffer>], name, { type: 'font/ttf' });
const b64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
/** Written to the app's own cache, for what only takes a path (the share sheet, the archive reader); null where there is none. */
export async function tempFile(name: string, b: Uint8Array, sub: string): Promise<string | null> {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_'); const p = ktPlugin() as unknown as { writeTempBytes?(o: { name: string; sub: string; b64: string }): Promise<{ path: string }> } | null;
  if (p?.writeTempBytes) return (await p.writeTempBytes({ name: safe, sub, b64: b64(b) })).path;
  const d = (window as unknown as { kurokawaTools?: { writeTempBytes?(o: { name: string; sub: string; b64: string }): Promise<string> } }).kurokawaTools; return d?.writeTempBytes ? String(await d.writeTempBytes({ name: safe, sub, b64: b64(b) })) : null;
}
const pathOf = (f: File): string | undefined => { const own = (f as File & { path?: string }).path; if (own) return own; try { return (window as unknown as { kurokawaTools?: { pathForFile?(f: File): string } }).kurokawaTools?.pathForFile?.(f) || undefined; } catch { return undefined; } };
const safeIn = (n: string): boolean => { const x = n.replace(/\\/g, '/'); return !!x && !x.startsWith('/') && !/^[a-z]:/i.test(x) && !x.split('/').includes('..') && !x.includes('\0') && !/(^|\/)(__MACOSX|\._)/.test(x); };

async function fromZip(f: Blob): Promise<File[]> {
  const Z = await import('../ipa/zip'); const all = (await Z.zipEntries(f)).slice(0, MAX_IN).filter((e) => safeIn(e.name) && FONT_FILE.test(e.name)); const out: File[] = []; let sum = 0;
  // (Web copies are left out where the archive has the plain files too: they are the same fonts.)
  const plain = all.filter((e) => !/\.woff2?$/i.test(e.name)); for (const e of plain.length ? plain : all) { if (e.usize > FONT_FILE_MAX || sum + e.usize > FONT_BATCH_MAX) continue; const b = await Z.zipRead(f, e, FONT_FILE_MAX).catch(() => null); if (b) { sum += b.length; out.push(file(base(e.name.replace(/\\/g, '/')), b)); } }
  return out;
}
async function fromPacked(path: string): Promise<File[]> {
  const A = await import('../archives'); const { readLocal } = await import('../player/files'); const { info, password } = await A.listArchiveAuto(path);
  const all = info.entries.filter((e) => !e.dir && safeIn(e.path) && FONT_FILE.test(e.path) && e.size <= FONT_FILE_MAX).slice(0, MAX_IN); const plain = all.filter((e) => !/\.woff2?$/i.test(e.path)); const want = plain.length ? plain : all; if (!want.length) return [];
  let sum = 0; const only = want.filter((e) => (sum += Math.max(0, e.size)) <= FONT_BATCH_MAX).map((e) => e.path); const r = await A.extractArchiveJob({ path, dest: 'cache:', only, replace: 'replace', password }).done; const out: File[] = [];
  for (const p of only) { const b = await readLocal(`${r.dest.replace(/[\\/]$/, '')}/${p}`).catch(() => null); if (b) out.push(file(base(p), b)); } return out;
}
/** The fonts of an archive. `path`: where it is on the device, when that is known. */
async function unpack(f: File): Promise<File[]> {
  const head = new Uint8Array(await f.slice(0, 4).arrayBuffer()); if (head[0] === 0x50 && head[1] === 0x4b) return fromZip(f);
  const path = pathOf(f) ?? (f.size <= FONT_BATCH_MAX / 4 ? await tempFile(f.name, new Uint8Array(await f.arrayBuffer()), 'fontpack') : null); return path ? fromPacked(path) : [];
}
export interface Added { report: AddReport; fonts: FontEntry[]; /** The first one's family, one that was here already too. */ first?: string }
/** The files added, archives opened first; what was refused, and why, said in toasts. */
export async function addFiles(list: File[]): Promise<Added | null> {
  const fonts: File[] = []; const empty: string[] = []; let failed = 0; const other: File[] = [];
  for (const f of list) {
    if (!PACKED.test(f.name) || FONT_FILE.test(f.name)) { (FONT_FILE.test(f.name) || list.length === 1 ? fonts : other).push(f); continue; }
    try { const l = await unpack(f); if (l.length) fonts.push(...l); else empty.push(f.name); } catch { failed++; empty.push(f.name); }
  }
  if (empty.length) toast(t(failed ? 'fpPackBad' : 'fpPackEmpty', { name: empty[0] }), 'error', 5000);
  // (A phone's chooser may hand files whose names say nothing: their bytes decide, not here but at the one door.)
  if (other.length) fonts.push(...other); if (!fonts.length) return null;
  const report = await addFontsReport(fonts); await toastAddReport(report); if (report.added.length) window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); 
  const had = report.added.length ? null : fonts.find((f) => report.present.includes(f.name)); const first = report.added[0]?.families[0] ?? (had ? familyNames(new Uint8Array(await had.arrayBuffer()))[0] : undefined);
  return { report, fonts: report.added, ...(first ? { first } : {}) };
}
/** What a drop carries, folders walked (their own folders too). */
export async function dropped(dt: DataTransfer): Promise<File[]> {
  type Entry = { isFile: boolean; isDirectory: boolean; name: string; file?(ok: (f: File) => void, no: () => void): void; createReader?(): { readEntries(ok: (l: Entry[]) => void, no: () => void): void } };
  const tops = Array.from(dt.items ?? []).filter((i) => i.kind === 'file').map((i) => (i as unknown as { webkitGetAsEntry?(): Entry | null }).webkitGetAsEntry?.() ?? null); const plain = Array.from(dt.files ?? []);
  if (!tops.some((e) => e?.isDirectory)) return plain; const out: File[] = [];
  const walk = async (e: Entry, deep: number): Promise<void> => {
    if (out.length >= MAX_IN) return; if (e.isFile) { if (FONT_FILE.test(e.name) || deep === 0) { const f = await new Promise<File | null>((r) => e.file ? e.file(r, () => r(null)) : r(null)); if (f) out.push(f); } return; }
    if (!e.isDirectory || deep > 6 || !e.createReader) return; const rd = e.createReader(); for (;;) { const l = await new Promise<Entry[]>((r) => rd.readEntries(r, () => r([]))); if (!l.length) break; for (const x of l) await walk(x, deep + 1); }
  };
  for (const e of tops) if (e) await walk(e, 0); return out;
}
/** A file at a path on the device (another app opened it with this one). */
export async function addPath(path: string, name = base(path)): Promise<Added | null> {
  const { readLocal } = await import('../player/files');
  if (PACKED.test(name) && !FONT_FILE.test(name)) { const l = await fromPacked(path).catch(() => [] as File[]); if (!l.length) { toast(t('fpPackEmpty', { name }), 'error', 5000); return null; } return addFiles(l); }
  const b = await readLocal(path).catch(() => null); if (!b) { toast(t('fpCantRead', { name }), 'error', 5000); return null; } return addFiles([file(name, b)]);
}
