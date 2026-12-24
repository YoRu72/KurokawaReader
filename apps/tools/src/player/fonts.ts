// The player's own fonts for styled (ASS) subtitles: a folder of the user's (a computer's folder, or one on the
// phone the app can read) and fonts added to the app itself (kept in its storage — on a phone, where other apps'
// folders are closed to it, this is the way). Each font's family names are read from the file once (its «name»
// table) and kept; when a subtitle asks for a font by name, libass (JASSUB) is handed that file.
import { db, uid } from '../db';
import { getSettings } from '../settings';
import { readLocal } from './files';
import { getPrefs, updatePrefs } from './prefs';
import { PLACEHOLDER_AR } from './fontResolve';
import { addFontFiles, mpvName, FONT_FILE_MAX, FONT_BATCH_MAX, type AddReport } from './fontAdd';

export interface FontEntry { id: string; file: string; families: string[]; size: number }
// (v2: the PostScript name (6) read too, and the whole folder walked — the older indexes are read again once.)
const LIB = 'fonts:library'; const DIRIX = 'fonts:dir2'; const SYSIX = 'fonts:system2';
type DirIndex = { dir: string; files: { path: string; size: number; mtime: number; families: string[] }[] };
const FONT_RE = /\.(ttf|otf|ttc|otc|woff2?)$/i;
/** (PLY2) Font kinds read nowhere here (Type 1, bitmap): counted as skipped, with the reason «unsupported type». */
const SKIP_RE = /\.(pfb|pfa|pfm|fon|fnt|afm|bdf|pcf)$/i;
type Walk = { unreadable: number; error: string; rootFailed: boolean; skipped: Record<string, number> };
let walked: Walk = { unreadable: 0, error: '', rootFailed: false, skipped: {} };
/** The last walk of the reader's folder: folders that could not be listed, its error, kinds skipped. */
export const lastWalk = (): Walk => walked;

/* ---------- a font file's family names (sfnt «name» table: TrueType, OpenType, collections) ---------- */
export function familyNames(b: Uint8Array): string[] {
  // (A1: the family (name ID 1) first — the name libass matches —, then the typographic family, the full and the
  // PostScript names.)
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); const got: [number, string][] = [];
  const one = (off: number) => {
    if (off + 12 > b.length) return; const n = dv.getUint16(off + 4);
    for (let i = 0; i < n; i++) {
      const rec = off + 12 + i * 16; if (rec + 16 > b.length) return;
      if (String.fromCharCode(b[rec], b[rec + 1], b[rec + 2], b[rec + 3]) !== 'name') continue;
      const t = dv.getUint32(rec + 8); if (t + 6 > b.length) return;
      const count = dv.getUint16(t + 2), strs = t + dv.getUint16(t + 4);
      for (let j = 0; j < count; j++) {
        const r = t + 6 + j * 12; if (r + 12 > b.length) break;
        const pid = dv.getUint16(r), eid = dv.getUint16(r + 2), nid = dv.getUint16(r + 6), len = dv.getUint16(r + 8), so = strs + dv.getUint16(r + 10);
        if (![1, 4, 6, 16].includes(nid) || so + len > b.length) continue;
        let s = '';
        if (pid === 3 || pid === 0) { for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(dv.getUint16(so + k)); }
        else if (pid === 1 && eid === 0) { for (let k = 0; k < len; k++) s += String.fromCharCode(b[so + k]); }
        s = s.replace(/\0/g, '').trim(); if (s) got.push([nid, s]);
      }
    }
  };
  if (b.length < 12) return [];
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  if (tag === 'ttcf') { const n = dv.getUint32(8); for (let i = 0; i < Math.min(n, 64); i++) one(dv.getUint32(12 + i * 4)); }
  else one(0);
  const rank = (n: number) => [1, 16, 4, 6].indexOf(n);
  return [...new Set(got.map((x, i) => [rank(x[0]), i, x[1]] as const).sort((a, z) => a[0] - z[0] || a[1] - z[1]).map((x) => x[2]))];
}
const byFileName = (file: string) => [file.replace(/\.[^.]+$/, '').replace(/[-_](regular|bold|italic|medium|light|semibold|black|thin)$/i, '').replace(/[-_]+/g, ' ')];

/* ---------- the app's own fonts ---------- */
// (undo-redo) A font removed with an Undo is only held out of the library (lists, the player) until it is over; then deleted.
const heldFonts = new Set<string>();
const stored = async (): Promise<FontEntry[]> => (await db.getMeta<FontEntry[]>(LIB)) ?? [];
export async function library(): Promise<FontEntry[]> { return (await stored()).filter((x) => !heldFonts.has(x.id)); }
export async function removeFontWithUndo(x: FontEntry, redraw: () => void): Promise<void> {
  const [{ offerUndo }, { t }] = await Promise.all([import('../ui/undo'), import('../i18n')]);
  const hide = () => { heldFonts.add(x.id); redraw(); }; hide();
  offerUndo(t('fontRemoved', { name: x.families[0] ?? x.file }), () => { heldFonts.delete(x.id); redraw(); }, hide, { commit: async () => { await removeFont(x.id); heldFonts.delete(x.id); await afterRemoval(x); } });
}
/** Several at once (the Fonts page), one Undo for all of them. */
export async function removeFontsWithUndo(l: FontEntry[], said: string, redraw: () => void): Promise<void> {
  const { offerUndo } = await import('../ui/undo'); const show = () => { for (const x of l) heldFonts.delete(x.id); }; const hide = () => { for (const x of l) heldFonts.add(x.id); redraw(); }; hide();
  offerUndo(said, () => { show(); redraw(); }, hide, { commit: async () => { for (const x of l) { await removeFont(x.id); await afterRemoval(x); } show(); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); } });
}
/** The subtitle font chosen was this one, and no other file has its family now: the choice goes back to the default
 *  (the picker is never left on a font that is gone). */
export async function afterRemoval(x: FontEntry): Promise<boolean> {
  // (The main Arabic font removed by hand: kept so — not fetched again by itself —, the player back on Uthman at once.)
  if (x.families.some((n) => PLACEHOLDER_AR.some((w) => w.toLowerCase() === n.trim().toLowerCase()))) void (async () => { const [P, SF] = await Promise.all([import('./placeholderFont'), import('./subFont')]); P.markRemoved(); await SF.refreshPlaceholder(); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { placeholder: true } })); })().catch(() => undefined);
  const fam = getPrefs().subFont; if (!fam || !x.families.some((n) => n.toLowerCase() === fam.toLowerCase())) return false;
  const has = (l: { families: string[] }[]) => l.some((y) => y.families.some((n) => n.toLowerCase() === fam.toLowerCase()));
  if (has(await library()) || has((await folderIndex().catch(() => null)) ?? [])) return false;
  updatePrefs({ subFont: '' }); return true;
}
/** Font files added to the app (fontAdd.ts: a file that is not a font, too big, or past the batch's room refused; one
 *  already here reported as there; a name taken given a free one); how many were added. */
export async function addFonts(files: File[]): Promise<number> { return (await addFontsReport(files)).added.length; }
/** A web font (WOFF, WOFF2) kept as the plain file it was made from, with its own names and drawn by every player
 *  (fontNet/webfont.ts); an Arabic font of the nineties with a map of its letters (fontNet/oldArabic.ts); any other
 *  file, or one that cannot be opened, as it is. */
async function plainFile(f: File): Promise<File> {
  const web = /\.woff2?$/i.test(f.name); if (f.size > (web ? FONT_FILE_MAX : 4 << 20)) return f; const b = new Uint8Array(await f.arrayBuffer());
  const p = web ? await (await import('../../../../shared/font-ts/webfont')).toSfnt(b, FONT_FILE_MAX).catch(() => null) : b; if (!p) return f;
  const o = (await import('../../../../shared/font-ts/oldArabic')).withArabicMap(p) ?? p; if (o === b) return f;
  return new File([o as Uint8Array<ArrayBuffer>], f.name.replace(/\.woff2?$/i, o[0] === 0x4f ? '.otf' : '.ttf'), { type: 'font/ttf' });
}
export async function addFontsReport(files: File[]): Promise<AddReport> {
  const lib = await stored(); files = await Promise.all(files.map(plainFile));
  const r = await addFontFiles(files, lib, {
    bytesOf: async (id) => { const b = await db.getFile(`font:${id}`); return b ? new Uint8Array(await b.arrayBuffer()) : null; },
    save: (id, b) => db.putFile(`font:${id}`, new Blob([b as Uint8Array<ArrayBuffer>], { type: 'font/ttf' })), newId: uid,
    families: (b, name) => { const fam = /\.woff2?$/i.test(name) ? byFileName(name) : familyNames(b); return fam.length ? fam : byFileName(name); },
  });
  if (r.added.length) await db.setMeta(LIB, lib); return r;
}
/** What an add did, in toasts: the files refused (each kind once, with their names), those already here, those given
 *  a free name, how many were added. `notFont`: the caller's own «not a font» string. */
export async function toastAddReport(r: AddReport, notFont: 'subFontNotFont' | 'uifNotFont' = 'subFontNotFont'): Promise<void> {
  const [{ toast }, { t, localDigits }] = await Promise.all([import('../ui/dom'), import('../i18n')]);
  const names = (l: string[]) => l.slice(0, 3).join(', ') + (l.length > 3 ? ', …' : ''); const mb = (n: number) => localDigits(n >> 20);
  // (All of it in one message: a second one would take the first one's place before it is read.)
  const bad = [r.notFont.length ? `${t(notFont)}: ${names(r.notFont)}` : '', r.tooBig.length ? t('fontTooBig', { names: names(r.tooBig), max: mb(FONT_FILE_MAX) }) : '', r.batchFull.length ? t('fontBatchFull', { names: names(r.batchFull), max: mb(FONT_BATCH_MAX) }) : ''];
  const good = [r.added.length ? t('fontsAdded', { n: localDigits(r.added.length) }) : '', ...r.renamed.slice(0, 2).map((x) => t('fontRenamed', { name: x.from, as: x.to })), r.present.length ? t('fontAlready', { names: names(r.present) }) : ''];
  const l = [...good, ...bad].filter(Boolean); if (l.length) toast(l.join(' · '), bad.some(Boolean) && !r.added.length ? 'error' : 'info', l.length > 1 || !r.added.length ? 5000 : 2200);
}
/** A font taken out of the app: its file, its row, and its copies in mpv's fonts folder (subFont.ts mpvFontRemove) —
 *  only this font's: not when another font of the app's has a copy of the same name (two added before names were kept
 *  apart), never one of the app's own. */
export async function removeFont(id: string): Promise<void> {
  const all = await stored(); const x = all.find((y) => y.id === id); const rest = all.filter((y) => y.id !== id);
  await db.deleteFile(`font:${id}`).catch(() => undefined); await db.setMeta(LIB, rest);
  if (!x) return; const name = mpvName(x.file); const shared = rest.some((y) => mpvName(y.file).toLowerCase() === name.toLowerCase());
  // (Its families no other font of the app's has: their font-set copies — renamed copies of it — go too.)
  const only = x.families.filter((f) => !rest.some((y) => y.families.some((n) => n.toLowerCase() === f.toLowerCase())));
  await import('./subFont').then((SF) => SF.mpvFontRemove(id, shared ? null : name, x.families, only)).catch(() => undefined);
}

/* ---------- the folder ---------- */
type Lister = { listDir?(p: string): Promise<{ entries: { name: string; path: string; dir: boolean; size: number; mtime: number }[] }> };
async function list(dir: string): Promise<{ name: string; path: string; dir: boolean; size: number; mtime: number }[]> {
  const d = window.kurokawaTools as unknown as Lister | undefined; if (d?.listDir) return (await d.listDir(dir)).entries ?? [];
  const { ktPlugin } = await import('../native'); const p = ktPlugin() as unknown as { listDir?(o: { path: string }): Promise<{ entries: { name: string; path: string; dir: boolean; size: number; mtime: number }[] }> } | null;
  return p?.listDir ? (await p.listDir({ path: dir })).entries ?? [] : [];
}
/** The folder's fonts, their names read once (and again when a file's size or time changes), the whole folder
 *  walked (sub-folders too, up to 8 deep, 3000 fonts). Big folders: `onEach` told as it goes, the page let breathe
 *  between files, and `signal` stops it (the index kept as far as it got is not saved). */
export async function folderFonts(dir = getSettings().playerFontsDir ?? '', onEach?: (done: number, total: number) => void, key = DIRIX, signal?: AbortSignal, known?: Map<string, string[]>): Promise<DirIndex['files']> {
  if (!dir) return [];
  const files: { path: string; size: number; mtime: number }[] = []; const w: Walk = { unreadable: 0, error: '', rootFailed: false, skipped: {} };
  // (PLY2: a folder that cannot be listed is counted and its error kept — never read as «no fonts»; a kind no
  // renderer here reads counted as skipped.)
  const walk = async (d: string, depth: number) => {
    let es: Awaited<ReturnType<typeof list>>;
    try { es = await list(d); } catch (e) { w.unreadable++; w.error = String((e as Error)?.message ?? e).slice(0, 300); if (depth === 0) w.rootFailed = true; return; }
    for (const e of es) { if (signal?.aborted || files.length >= 3000) return; if (e.dir && depth < 8) await walk(e.path, depth + 1); else if (!e.dir && FONT_RE.test(e.name)) files.push(e); else if (!e.dir && SKIP_RE.test(e.name)) { const k = e.name.split('.').pop()!.toLowerCase(); w.skipped[k] = (w.skipped[k] ?? 0) + 1; } }
  };
  await walk(dir, 0); if (key === DIRIX) walked = w;
  const old = (await db.getMeta<DirIndex>(key)); const had = new Map((old?.dir === dir ? old.files : []).map((x) => [x.path, x]));
  const out: DirIndex['files'] = []; let i = 0;
  for (const f of files) {
    if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
    const h = had.get(f.path);
    if (h && h.size === f.size && h.mtime === f.mtime) out.push(h);
    else { const name = f.path.split(/[\\/]/).pop() ?? f.path; let fam: string[] = known?.get(f.path) ?? []; if (!known?.has(f.path) && f.size < 60 << 20) { let b = await readLocal(f.path); if (b && /\.woff2?$/i.test(name)) b = await (await import('../../../../shared/font-ts/webfont')).toSfnt(b); if (b) fam = familyNames(b); } out.push({ ...f, families: fam.length ? fam : byFileName(name) }); }
    onEach?.(++i, files.length);
    if (i % 16 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  await db.setMeta(key, { dir, files: out }); return out;
}
/** The folder's index as kept (none when another folder was indexed). */
export async function folderIndex(dir = getSettings().playerFontsDir ?? ''): Promise<DirIndex['files'] | null> { const ix = await db.getMeta<DirIndex>(DIRIX); return ix && ix.dir === dir ? ix.files : null; }
/** Whether the folder's listing differs from the index kept (a cheap compare: paths, sizes, times). */
export async function folderChanged(dir = getSettings().playerFontsDir ?? ''): Promise<boolean> {
  if (!dir) return false; const ix = await folderIndex(dir); if (!ix) return true;
  const files: { path: string; size: number; mtime: number }[] = [];
  const walk = async (d: string, depth: number) => { for (const e of await list(d).catch(() => [])) { if (files.length >= 3000) return; if (e.dir && depth < 8) await walk(e.path, depth + 1); else if (!e.dir && FONT_RE.test(e.name)) files.push(e); } };
  await walk(dir, 0);
  if (files.length !== ix.length) return true; const m = new Map(ix.map((x) => [x.path, x]));
  return files.some((f) => { const h = m.get(f.path); return !h || h.size !== f.size || h.mtime !== f.mtime; });
}
export async function forgetFolderIndex(): Promise<void> { await db.deleteMeta(DIRIX); }
/** A computer's installed fonts (Windows', macOS' and Linux's font folders, the user's own included), read once and
 *  kept; read again at most once a day, and only the files that changed. */
let sysLoading: Promise<DirIndex['files']> | null = null;
export async function systemFonts(): Promise<DirIndex['files']> {
  const d = window.kurokawaTools as unknown as { fontDirs?(): Promise<string[]>; fontIndex?(dirs: string[]): Promise<DirIndex['files']> } | undefined;
  // (A phone: its installed fonts — the folders mpv's libass reads — listed by the plugin, names read there.)
  const pl = d?.fontDirs ? null : (await import('../native')).ktPlugin() as unknown as { systemFonts?(): Promise<{ fonts: DirIndex['files'] }> } | null;
  if (!d?.fontDirs && !pl?.systemFonts) return [];
  const old = await db.getMeta<DirIndex & { at?: number }>(SYSIX);
  if (old?.files.length && old.at && Date.now() - old.at < 86400000) return old.files;
  if (pl?.systemFonts) { sysLoading ??= (async () => { const all = (await pl.systemFonts!()).fonts ?? []; await db.setMeta(SYSIX, { dir: 'android', files: all, at: Date.now() }); return all; })().finally(() => { sysLoading = null; }); return sysLoading; }
  if (!d?.fontDirs) return [];
  sysLoading ??= (async () => {
    const dirs = await d.fontDirs!(); const all: DirIndex['files'] = [];
    // (Read by the computer's side, seeking only the names in each file; else one folder at a time from here.)
    if (d.fontIndex) all.push(...await d.fontIndex(dirs)); else for (const dir of dirs) all.push(...await folderFonts(dir, undefined, `${SYSIX}:${dir}`).catch(() => []));
    await db.setMeta(SYSIX, { dir: dirs.join('|'), files: all, at: Date.now() }); return all;
  })().finally(() => { sysLoading = null; });
  return sysLoading;
}

/** The fonts a subtitle names (its styles and its \fn overrides). */
export function fontsUsed(ass: string): string[] {
  const out = new Set<string>(); let fmt: string[] = [];
  for (const line of ass.split(/\r?\n/)) {
    if (/^Format:/i.test(line) && fmt.length === 0 && /Fontname/i.test(line)) fmt = line.slice(7).split(',').map((x) => x.trim().toLowerCase());
    else if (/^Style:/i.test(line)) { const parts = line.slice(6).split(','); const i = fmt.indexOf('fontname'); const n = (parts[i >= 0 ? i : 1] ?? '').trim().replace(/^@/, ''); if (n) out.add(n); }
  }
  for (const m of ass.matchAll(/\\fn@?([^\\}]+)/g)) out.add(m[1].trim());
  return [...out];
}
/** For JASSUB: each wanted family (lower-cased) and the address of its file. */
/** The font files for these family names (the user's library, the computer's installed fonts, the fonts folder): bytes by family. */
export async function fontFiles(families: string[]): Promise<Record<string, Uint8Array>> {
  // (PL1: the one resolver's order — the reader's folder and the app's fonts, then the computer's; a video's own and a
  // pack's are handed in by the caller first. Each name's regular face; the default font is the caller's to add.)
  const FS = await import('./fontSources'); const { resolveFonts } = await import('./fontResolve');
  const files = await FS.gatherFonts({}); const own = files.filter((x) => x.kind !== 'bundled'); const r = await FS.withChoices(resolveFonts(families, own), files); const out: Record<string, Uint8Array> = {};
  // (A font chosen for the name, or a look-alike: its copy under the name asked, as every drawer has it.)
  for (const p of FS.picksOf(r)) { const b = p.other ? (await FS.drawnBytes(p.refs[0], p.asked).catch(() => null))?.bytes : await FS.fontBytes(p.refs[0]); if (b) out[p.asked.toLowerCase()] = b; }
  return out;
}
export async function availableFor(ass: string): Promise<Record<string, string>> {
  const want = new Set(fontsUsed(ass).map((x) => x.toLowerCase())); if (!want.size) return {};
  const out: Record<string, string> = {};
  for (const f of await library()) for (const fam of f.families) { const k = fam.toLowerCase(); if (want.has(k) && !out[k]) { const blob = await db.getFile(`font:${f.id}`); if (blob) out[k] = URL.createObjectURL(blob); } }
  // (A computer's installed fonts: a subtitle naming «Arial» or a font the user installed gets it without anything set.)
  // (Not with «Never use system fonts for subtitles» on: then such a font is fetched online or drawn in the fallback.)
  if (getSettings().playerSystemFonts !== false && getPrefs().subNoSystemFonts !== true && [...want].some((k) => !out[k])) {
    for (const f of await systemFonts().catch(() => [])) for (const fam of f.families) { const k = fam.toLowerCase(); if (want.has(k) && !out[k]) { const b = await readLocal(f.path); if (b) out[k] = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'font/ttf' })); } }
  }
  if (getSettings().playerFontsDir) {
    let ix = (await db.getMeta<DirIndex>(DIRIX)); if (!ix || ix.dir !== getSettings().playerFontsDir) ix = { dir: getSettings().playerFontsDir!, files: await folderFonts() };
    for (const f of ix.files) for (const fam of f.families) { const k = fam.toLowerCase(); if (want.has(k) && !out[k]) { const b = await readLocal(f.path); if (b) out[k] = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'font/ttf' })); } }
  }
  return out;
}
