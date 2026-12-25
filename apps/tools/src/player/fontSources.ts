// The places the font resolver (fontResolve.ts) asks, read for one video and its subtitle: the video's attachments,
// a «fonts»/«attachments» folder beside the video or the subtitle (and a pack's or a torrent's font files), the
// reader's folder and the fonts added to the app, the computer's installed fonts, the app's own font. Each file named
// by its own name table (never by its file name). What the drawers take from here: font files' addresses for the
// page's renderer, their bytes for saved frames, clips and Capture, and the report for the subtitle sheet.
import { db } from '../db';
import { getSettings } from '../settings';
import { readLocal } from './files';
import { getPrefs } from './prefs';
import { UTHMAN_SUB_FONT, normName, resolveFonts, type FontFile, type FontKind, type FontReport } from './fontResolve';

export interface FontContext {
  /** The video's own file (its attachments read by ffmpeg), when there is one on the device. */
  videoPath?: string;
  /** The subtitle's file, when it is one on the device. */
  subPath?: string;
  /** Font files that came with the subtitle (a pack's, a torrent's): their bytes, named or not. */
  beside?: { ref: string; bytes?: Uint8Array; names?: string[] }[];
}
export const BUNDLED_REF = 'bundled:uthman';
/** The app's own Uthman Taha Naskh: its address (for the page) and its bytes. */
export const bundledUrl = async (): Promise<string> => new URL((await import('../assets/fonts/UthmanTN1.woff2')).default, new URL('assets/', document.baseURI)).href;
export const bundledBytes = async (): Promise<Uint8Array> => new Uint8Array(await (await fetch(await bundledUrl())).arrayBuffer());
/** The same face as a plain TrueType file (UthmanTN1.ttf, made from the woff2 — glyph for glyph): what is written to
 *  disk for mpv and ffmpeg/libass, whose FreeType may not read WOFF/WOFF2 (the page keeps the smaller woff2). */
export const BUNDLED_FILE = 'KT-Uthman.ttf';
/** The default Latin companion: Uthman Taha Naskh has no Latin letters, so a line in the default font (or in a font
 *  found nowhere) has its Latin letters drawn by the app's own Inter — never «whatever the system has». The page has it
 *  as its interface font ('Inter'); mpv and ffmpeg/libass get Inter-Regular.ttf (a static Regular copy of the bundled
 *  Inter.woff2) in the same fonts folder as Uthman; mpv, with the system's fonts off, gets both renamed into one family
 *  as well (fontSet.ts) — its libass fills a missing letter only from fonts of the same family.
 *  Uthman keeps its own digits and punctuation (it has 0-9, ٠-٩, «» ، ؛ ؟ . , : ; ! ( ) -) on every engine. */
export const LATIN_FAMILY = 'Inter';
export const LATIN_FILE = 'KT-Latin.ttf';
export const latinFileBytes = async (): Promise<Uint8Array> => new Uint8Array(await (await fetch(new URL((await import('../assets/fonts/Inter-Regular.ttf')).default, new URL('assets/', document.baseURI)).href)).arrayBuffer());
export const latinUrl = async (): Promise<string> => new URL((await import('../assets/fonts/Inter.woff2')).default, new URL('assets/', document.baseURI)).href;
export const bundledFileBytes = async (): Promise<Uint8Array> => new Uint8Array(await (await fetch(new URL((await import('../assets/fonts/UthmanTN1.ttf')).default, new URL('assets/', document.baseURI)).href)).arrayBuffer());

type Lister = (dir: string) => Promise<{ name: string; path: string; dir: boolean; size: number }[]>;
async function lister(): Promise<Lister> {
  const d = window.kurokawaTools as unknown as { listDir?(p: string): Promise<{ entries: { name: string; path: string; dir: boolean; size: number }[] }> } | undefined;
  if (d?.listDir) return async (p) => (await d.listDir!(p)).entries ?? [];
  const { ktPlugin } = await import('../native'); const p = ktPlugin() as unknown as { listDir?(o: { path: string }): Promise<{ entries: { name: string; path: string; dir: boolean; size: number }[] }> } | null;
  return async (dir) => (p?.listDir ? (await p.listDir({ path: dir })).entries ?? [] : []);
}
const dirOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
const FONT_FILE = /\.(ttf|otf|ttc|otc)$/i; const FONT_DIR = /^(fonts?|attachments?)$/i; const INNER = /^(subs?|subtitles?|season\b.*|s\d{1,2}|disc\s*\d+|الترجم(ة|ات)|ترجم(ة|ات))$/i;
const baseOf = (p: string): string => p.replace(/^.*[\\/]/, '');
/** Whether the player looks at a font file for a subtitle or a video: in its folder, in a «fonts»/«attachments» folder
 *  beside it, or — it lying in a folder of subtitles or of one season — in the one beside that. */
export function reachesFont(font: string, file: string): boolean {
  const at = dirOf(font), d = dirOf(file); if (at === d) return true; if (!FONT_DIR.test(baseOf(at))) return false; const up = dirOf(at); return up === d || (INNER.test(baseOf(d)) && up === dirOf(d));
}
/** The font files that came beside these files (reachesFont). Loose ones only where they are few: a folder of a hundred
 *  fonts is somebody's collection, not a video's. */
const LOOSE = 40;
async function besideFolders(paths: string[]): Promise<{ path: string; size: number }[]> {
  const ls = await lister(); const out: { path: string; size: number }[] = []; const seen = new Set<string>();
  const add = (l: { path: string; size: number }[]): void => { for (const f of l) if (out.length < 120 && !out.some((x) => x.path === f.path)) out.push({ path: f.path, size: f.size }); };
  for (const p of paths) {
    const own = dirOf(p); for (const d of INNER.test(baseOf(own)) ? [own, dirOf(own)] : [own]) {
      if (!d || seen.has(d)) continue; seen.add(d); const es = await ls(d).catch(() => []);
      for (const e of es) if (e.dir && FONT_DIR.test(e.name)) add((await ls(e.path).catch(() => [])).filter((f) => !f.dir && FONT_FILE.test(f.name)));
      const loose = d === own ? es.filter((f) => !f.dir && FONT_FILE.test(f.name)) : []; if (loose.length <= LOOSE) add(loose);
    }
  }
  return out;
}
/** (Their names, read once while the app runs.) */
const besideNames = new Map<string, string[]>();

/** Every font file the places hold (names read; the folder's and the computer's from their kept indexes). */
export async function gatherFonts(ctx: FontContext): Promise<FontFile[]> {
  const F = await import('./fonts'); const files: FontFile[] = [];
  if (ctx.videoPath) try { const E = await import('./embedded'); if (E.canReadEmbedded()) for (const a of await E.attachedFontFiles(ctx.videoPath)) files.push({ kind: 'file', names: a.names, ref: `url:${a.url}`, size: a.size }); } catch { /* none */ }
  for (const b of ctx.beside ?? []) files.push({ kind: 'beside', names: b.names ?? (b.bytes ? F.familyNames(b.bytes) : []), ref: b.ref });
  const near = [ctx.videoPath, ctx.subPath].filter((x): x is string => !!x && !/^[a-z]+:\/\//i.test(x));
  if (near.length) for (const f of await besideFolders(near).catch(() => [])) { const k = `${f.path}|${f.size}`; let names = besideNames.get(k); if (!names) { const b = await readLocal(f.path).catch(() => null); if (!b) continue; besideNames.set(k, (names = F.familyNames(b))); } files.push({ kind: 'beside', names, ref: `path:${f.path}`, size: f.size }); }
  for (const x of await F.library().catch(() => [])) files.push({ kind: 'folder', names: x.families, ref: `db:${x.id}`, size: x.size });
  const st = getSettings();
  if (st.playerFontsDir) { const ix = (await F.folderIndex().catch(() => null)) ?? []; for (const x of ix) files.push({ kind: 'folder', names: x.families, ref: `path:${x.path}`, size: x.size }); }
  // (A computer's installed fonts only with «Never use system fonts for subtitles» off — subFallback.ts.)
  if (st.playerSystemFonts !== false && getPrefs().subNoSystemFonts !== true) for (const x of await F.systemFonts().catch(() => [])) files.push({ kind: 'computer', names: x.families, ref: `path:${x.path}`, size: x.size });
  files.push({ kind: 'bundled', names: [UTHMAN_SUB_FONT, 'KT Uthman', 'Uthman Taha Naskh'], ref: BUNDLED_REF });
  return files;
}

/** The bundled CJK face (Noto Sans JP) as put in mpv's fonts folder at start (desktop-tauri fontseed.rs, KtMpv.java). */
export const CJK_FILE = 'kt-NotoSansJP-Regular.otf';
export async function cjkBytes(dirNow?: string | null): Promise<Uint8Array | null> {
  const dir = dirNow || (await import('./subFont')).mpvFontsDirNow(); if (!dir) return null;
  return readLocal(`${dir.replace(/[\\/]+$/, '')}/${CJK_FILE}`).catch(() => null);
}
let cjkHere = false;
/** Whether that face is there (read once it is; asked again while it is not — the folder known only after mpv's first open). */
export async function cjkSeeded(dirNow?: string | null): Promise<boolean> { if (!cjkHere) cjkHere = ((await cjkBytes(dirNow).catch(() => null))?.length ?? 0) > 1000; return cjkHere; }
/** Fonts embedded in a subtitle's own [Fonts] part (assFonts.ts), by reference: those of the last subtitles, 32 MB of them. */
const inAss = new Map<string, Uint8Array>();
function holdInAss(fonts: [string, Uint8Array][]): void {
  for (const [ref, b] of fonts) { inAss.delete(ref); inAss.set(ref, b); }
  let sum = 0; for (const b of inAss.values()) sum += b.length;
  for (const [ref, b] of inAss) { if (sum <= 32 << 20 || inAss.size <= fonts.length) break; inAss.delete(ref); sum -= b.length; }
}
/** A font's bytes by its reference; a web font (WOFF, WOFF2) as the plain file it was made from, which is what every
 *  drawer can read (fontNet/webfont.ts, loaded only for one), an Arabic font of the nineties with a map of its letters
 *  (fontNet/oldArabic.ts). */
export async function fontBytes(ref: string): Promise<Uint8Array | null> {
  const b = await rawBytes(ref); if (!b || b.length < 12) return b; const web = b[0] === 0x77 && b[1] === 0x4f && b[2] === 0x46;
  const had = plainOf.get(ref); if (had?.from === b.length) return had.bytes;
  let p = web ? await (await import('../../../../shared/font-ts/webfont')).toSfnt(b) : b; if (!p) return b;
  if (p.length < 4 << 20) p = (await import('../../../../shared/font-ts/oldArabic')).withArabicMap(p) ?? p;
  if (p === b) { remade.delete(ref); return b; } remade.add(ref);
  if (plainOf.size > 5) plainOf.delete([...plainOf.keys()][0]); plainOf.set(ref, { from: b.length, bytes: p }); return p;
}
/** The fonts whose bytes are not the file's own: a drawer that reads the file itself needs a copy. */
const remade = new Set<string>();
const plainOf = new Map<string, { from: number; bytes: Uint8Array }>();
async function rawBytes(ref: string): Promise<Uint8Array | null> {
  if (ref.startsWith('assfont:')) return inAss.get(ref) ?? null;
  if (ref === 'cjk') return cjkBytes().catch(() => null);
  if (ref === BUNDLED_REF) return bundledFileBytes().catch(() => null);
  if (ref.startsWith('path:')) return readLocal(ref.slice(5)).catch(() => null);
  if (ref.startsWith('db:')) { const b = await db.getFile(`font:${ref.slice(3)}`).catch(() => null); return b ? new Uint8Array(await b.arrayBuffer()) : null; }
  if (ref.startsWith('url:')) { try { return new Uint8Array(await (await fetch(ref.slice(4))).arrayBuffer()); } catch { return null; } }
  return null;
}
/** Whether a font has to be handed over under the name asked: found by a name libass does not look at (the typographic
 *  family, name ID 16 — «Foo» on a file whose own family is «Foo Heavy»), it would be reported found and drawn in
 *  another font. Read once per font and name. */
const underAsked = new Map<string, boolean>();
/** A found font as libass has to get it for the name a subtitle asks: as it is when it has that name, else a copy
 *  renamed to it (its weight and slant kept). One rule for the page, mpv and ffmpeg. */
export async function drawnBytes(ref: string, asked: string): Promise<{ bytes: Uint8Array; renamed: boolean } | null> {
  const k = `${ref}\n${normName(asked)}`; const b = await fontBytes(ref); if (!b) return null; const other = remade.has(ref); if (underAsked.get(k) === false) return { bytes: b, renamed: other };
  const S = await import('../../../../shared/font-ts/fontSet'); const names = S.libassNames(b); const want = normName(asked);
  const c = names.length && !names.some((n) => normName(n) === want) ? S.asFamily(b, asked.trim().replace(/^@/, '')) : null;
  underAsked.set(k, !!c); return { bytes: c ?? b, renamed: !!c || other };
}
/** Each found font's asked name as the subtitle writes it, and its references. */
export const picksOf = (r: FontReport): { asked: string; kind: FontKind; refs: string[]; /** Another family's font drawn for the name (the user's choice, or a look-alike): only ever as a copy under it. */ other?: boolean }[] => Object.entries(r.found).map(([k, p]) => ({ asked: (r.asked ?? []).find((x) => normName(x) === k) ?? k, kind: p.kind, refs: p.refs, ...(p.chosen || p.like ? { other: true } : {}) }));
/** A font's address for the page (made ones listed in `made`, to let go with the renderer). */
export async function fontUrl(ref: string, made: string[]): Promise<string | null> {
  if (ref === BUNDLED_REF) return bundledUrl();
  if (ref.startsWith('url:')) return ref.slice(4);
  const b = await fontBytes(ref); if (!b) return null; const u = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: 'font/ttf' })); made.push(u); return u;
}

/** A report with the user's own choices in it, and the look-alikes of the fonts found nowhere (fontNet/choices.ts). A
 *  computer's font he chose himself is taken also where its fonts are not used otherwise. */
export async function withChoices(r: FontReport, files: FontFile[]): Promise<FontReport> {
  const C = await import('./fontNet/choices'); const all = [...files]; const have = new Set(files.flatMap((f) => f.names.map(normName)));
  const own = (r.asked ?? []).map(C.choiceFor).filter((c) => c?.computer && !have.has(normName(c.family ?? '')));
  if (own.length) { const want = new Set(own.map((c) => normName(c!.family!))); for (const x of await (await import('./fonts')).systemFonts().catch(() => [])) if (x.families.some((n) => want.has(normName(n)))) all.push({ kind: 'computer', names: x.families, ref: `path:${x.path}`, size: x.size }); }
  return C.applyChoices(r, all);
}
/** The copies, each under the name it stands for, of the fonts chosen for a name and of the look-alikes (at most `max`
 *  names, the newest): for a computer's outside mpv, which reads a folder of fonts. */
export async function otherCopies(max = 24): Promise<{ name: string; bytes: Uint8Array }[]> {
  const names = (await import('./fontNet/choices')).allOthers().slice(0, max); if (!names.length) return [];
  const files = await gatherFonts({}); const r = await withChoices(resolveFonts(names, files), files); const { aliasFile } = await import('./subFont'); const out: { name: string; bytes: Uint8Array }[] = [];
  for (const p of picksOf(r)) if (p.other) for (const [i, ref] of p.refs.slice(0, 4).entries()) { const b = (await drawnBytes(ref, p.asked).catch(() => null))?.bytes; if (b) out.push({ name: aliasFile(normName(p.asked), i), bytes: b }); }
  return out;
}
/** The fonts a styled subtitle names, the default when it names none it can find, and its report. */
export async function resolveFor(ass: string, ctx: FontContext): Promise<{ report: FontReport; files: FontFile[] }> {
  const F = await import('./fonts'); const files = await gatherFonts(ctx);
  // (The subtitle's own embedded fonts — its [Fonts] part — are the file's own, as a video's attachments are.)
  const own = (await import('./assFonts')).assSectionFonts(ass).map((f) => ({ ...f, ref: `assfont:${f.name}:${f.bytes.length}` })); holdInAss(own.map((f) => [f.ref, f.bytes]));
  for (const f of own) { files.unshift({ kind: 'file', names: F.familyNames(f.bytes), ref: f.ref, size: f.bytes.length }); }
  const report = await withChoices(resolveFonts(F.fontsUsed(ass), files), files);
  // (A system font is taken only when it has the subtitle's letters: one that would leave them to the system's own
  // glyph fallback counts as missing.)
  const sys = Object.entries(report.found).filter(([, p]) => p.kind === 'computer' && !p.chosen);
  if (sys.length) {
    const { sampleOf, covers } = await import('./fontCover'); const { dialogueText } = await import('./subFallback'); const cps = sampleOf(dialogueText(ass), 40);
    for (const [k, p] of sys) { const b = await fontBytes(p.refs[0]).catch(() => null); if (b && covers(b, cps) === false) { delete report.found[k]; report.counts.computer--; report.missing.push((report.asked ?? []).find((x) => x.toLowerCase() === k) ?? k); } }
  }
  return { report, files };
}
/** For the page's renderer: every file of each found font (all its faces: libass picks bold and italic), and the
 *  default font as its fallback — never the renderer's own Latin-only one. */
export async function rendererFonts(ass: string, ctx: FontContext, made: string[]): Promise<{ urls: string[]; fallback: { name: string; url: string; family: string }; report: FontReport; faces: Record<string, string> }> {
  const { report } = await resolveFor(ass, ctx); const urls: string[] = [];
  for (const pick of picksOf(report)) for (const ref of pick.refs) {
    if (ref === BUNDLED_REF && !pick.other) continue; const d = await drawnBytes(ref, pick.asked).catch(() => null); let u: string | null = null;
    if (d && !d.renamed && ref.startsWith('url:')) u = ref.slice(4); else if (d) { u = URL.createObjectURL(new Blob([d.bytes as Uint8Array<ArrayBuffer>], { type: 'font/ttf' })); made.push(u); }
    if (u && !urls.includes(u)) urls.push(u);
  }
  // (The Latin companion loaded too, for the default's missing Latin letters.)
  const lu = await latinUrl().catch(() => ''); if (lu && !urls.includes(lu)) urls.push(lu);
  // (The fallback: the user's font, the placeholder, the app's own — subFallback.ts; never a system font.)
  // One face per script (an Arabic file's Latin lines, a Latin file's Arabic ones): each style whose font is missing
  // given the face for its lines (assStyle.ts, through the renderer's setStyle); the renderer's fallback the face of most.
  const SB = await import('./subFallback'); const st = SB.scriptTexts(ass);
  const faceUrl = async (fb: import('./subFallback').FallbackFace): Promise<string | null> => (fb.ref === 'bundled' ? bundledUrl() : fb.ref === 'latin' ? lu || null : fontUrl(fb.ref, made));
  const arF = await SB.fallbackFor(st.ar || '\u0639\u0631\u0628\u064a'); const otF = await SB.fallbackFor(st.other || 'Latin');
  const main = st.ar.length > st.other.length ? arF : otF; const url = await faceUrl(main).catch(() => null);
  for (const f of [arF, otF]) { const u = await faceUrl(f).catch(() => null); if (u && !urls.includes(u)) urls.push(u); }
  const faces = SB.styleFaces(ass, report.missing, (a) => (a ? arF : otF).family);
  // (The fallback as mpv's font set — fontSet.ts —: the face of the file's main script first, the other script's face
  // renamed into the same family after it, so a letter the first lacks comes from the second and the digits are the
  // first's, never a whole other font's.)
  const set = await fallbackSet(main, main === arF ? otF : arF, made).catch(() => null);
  if (set) { for (const u of set) if (!urls.includes(u)) urls.push(u); return { urls, fallback: { name: main.family.toLowerCase(), url: set[0], family: main.family }, report, faces }; }
  return { urls, fallback: url ? { name: main.family.toLowerCase(), url, family: main.family } : { name: UTHMAN_SUB_FONT.toLowerCase(), url: await bundledUrl(), family: UTHMAN_SUB_FONT }, report, faces };
}
/** Two faces as one family named as the first (TrueType / OpenType only; null when the first is not): their addresses. */
async function fallbackSet(first: import('./subFallback').FallbackFace, second: import('./subFallback').FallbackFace, made: string[]): Promise<string[] | null> {
  const S = await import('../../../../shared/font-ts/fontSet');
  const bytesOf = (fb: import('./subFallback').FallbackFace): Promise<Uint8Array | null> => (fb.ref === 'bundled' ? bundledFileBytes() : fb.ref === 'latin' ? latinFileBytes() : fontBytes(fb.ref));
  const a = await bytesOf(first); const b = first.family === second.family ? null : await bytesOf(second).catch(() => null); if (!a) return null;
  const box = first.ref === 'bundled' && second.ref === 'latin' ? S.lineBox(a) : null;
  const files = [S.intoSet(a, 0, first.family), b ? S.intoSet(b, 1, first.family, box ? { scale: S.LATIN_BESIDE_UTHMAN, box } : undefined) : null];
  if (!files[0]) return null;
  return files.filter((f): f is Uint8Array => !!f).map((f) => { const u = URL.createObjectURL(new Blob([f as Uint8Array<ArrayBuffer>], { type: 'font/ttf' })); made.push(u); return u; });
}
/** For ffmpeg/libass (saved frames, clips, Capture) and mpv: the found fonts' bytes by a file name, with the default
 *  font among them. */
export async function fontsForLibass(ass: string, ctx: FontContext): Promise<{ files: { name: string; bytes: Uint8Array }[]; report: FontReport }> {
  const { report } = await resolveFor(ass, ctx); const out: { name: string; bytes: Uint8Array }[] = []; let i = 0;
  for (const pick of picksOf(report)) for (const ref of pick.refs) { if (ref === BUNDLED_REF && !pick.other) continue; const b = (await drawnBytes(ref, pick.asked).catch(() => null))?.bytes; if (b) out.push({ name: `f${i++}-${(ref.split(/[\\/]/).pop() ?? 'font').replace(/[^\w.-]+/g, '_').slice(-60)}`.replace(/(\.(ttf|otf|ttc|otc))?$/i, (m) => m || '.ttf'), bytes: b }); }
  const u = await bundledFileBytes().catch(() => null); if (u) out.push({ name: BUNDLED_FILE, bytes: u });
  const lt = await latinFileBytes().catch(() => null); if (lt) out.push({ name: LATIN_FILE, bytes: lt });
  return { files: out, report };
}
/** How many came from each place, for the sheet's line. */
export const countOf = (r: FontReport, k: FontKind): number => r.counts[k];
