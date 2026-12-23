// The player's main subtitle font: a font file of the reader's own (added to the app, kept in its storage) or the
// system's. Plain subtitles (SRT, VTT, the page's lines) are drawn in it; styled ones (ASS files, a video's own)
// take it too when the reader asks — each style's font replaced, the file handed to libass (JASSUB here, mpv on a
// phone) —, and a clip burnt with the subtitles keeps it.
import { h, icon, iconButton, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { ktPlugin } from '../native';
import { getPrefs, updatePrefs } from './prefs';
import { subPrefs } from './subPrefs';
import { db } from '../db';
import { assWithFont } from './assFont';
import { UTHMAN_SUB_FONT, UTHMAN_LABEL, PLACEHOLDER_AR, setDefaultSubFont, fontLabel } from './fontResolve';
export { assWithFont };
/** (PLY2) The default face in force: the main Arabic font «Bahij Nassim» when the device has it (the app's fonts, the
 *  fonts folder) and its switch is on, else the app's Uthman meanwhile. Read again after a folder scan or a font added
 *  (refreshPlaceholder); fontResolve.ts DEFAULT_SUB_FONT follows it. */
let placeholderNow = UTHMAN_SUB_FONT;
export async function refreshPlaceholder(): Promise<string> {
  try {
    const F = await import('./fonts'); const { placeholderFamily } = await import('./fontResolve');
    const names = [...(await F.library()).flatMap((x) => x.families), ...((await F.folderIndex().catch(() => null)) ?? []).flatMap((x) => x.families)];
    placeholderNow = placeholderFamily(names, PLACEHOLDER_AR, getPrefs().subFontAutoGet !== false);
  } catch { /* the app's own */ }
  setDefaultSubFont(placeholderNow);
  return placeholderNow;
}
export const placeholderFont = (): string => placeholderNow;
/** The subtitle font in use: the reader's choice, else Bahij Nassim (Uthman while it is not on the device). */
export const effectiveFont = (): string => getPrefs().subFont || placeholderNow;

const FONT_ACCEPT = '.ttf,.otf,.ttc,.otc';
const faces = new Map<string, Promise<boolean>>();

/** The family loaded into the page (once): the app's default font, one added to the app, or one of the reader's
 *  folder; false when it is none of them (a computer's installed font, which the page has by itself). */
export function ensureFace(family: string): Promise<boolean> {
  if (!family) return Promise.resolve(false);
  let p = faces.get(family);
  if (!p) {
    p = (async () => {
      let bytes: ArrayBuffer | null = null;
      if (family.toLowerCase() === UTHMAN_SUB_FONT.toLowerCase()) { const FS = await import('./fontSources'); bytes = (await FS.bundledBytes()).buffer as ArrayBuffer; }
      else {
        const F = await import('./fonts'); const f = (await F.library()).find((x) => x.families.some((n) => n.toLowerCase() === family.toLowerCase()));
        if (f) { const blob = await db.getFile(`font:${f.id}`); if (blob) bytes = await blob.arrayBuffer(); }
        else { const ix = (await F.folderIndex().catch(() => null)) ?? []; const g = ix.find((x) => x.families.some((n) => n.toLowerCase() === family.toLowerCase())); if (g) { const { readLocal } = await import('./files'); const b = await readLocal(g.path); if (b) bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; } }
      }
      if (!bytes) return false;
      const face = new FontFace(family, bytes); await face.load(); document.fonts.add(face); return true;
    })().catch(() => false).then((ok) => { if (!ok) faces.delete(family); return ok; });   // (a face not there yet — Bahij before its fetch — asked again later)
    faces.set(family, p);
  }
  return p;
}

/** A font's title previewed in its own face only when that face is really loaded here (document.fonts.check); else it
 *  stays in the interface's font — never a system fallback. */
function previewIn(el: HTMLElement, fam: string): void {
  el.style.fontFamily = ''; el.dataset.face = '';
  if (!fam) return;
  void ensureFace(fam).then((ok) => { const q = `16px "${fam.replace(/"/g, '')}"`; if (ok && document.fonts.check(q)) { el.style.fontFamily = `"${fam}", var(--font-ui)`; el.dataset.face = fam; } });
}

/** The text a styled subtitle is drawn from: in the main font with «Use my style» (S10). */
export function styledText(ass: string): string { return forceStyled() ? assWithFont(ass, effectiveFont()) : ass; }

/** mpv's fonts folder for its libass (a phone: the app's own files/subfonts — the reader's folder copied there,
 *  fontDir.ts —; a computer: the shell's temporary «mpvfonts»): the app's own fonts and the font in use put in it, and
 *  the subtitle font set (fontSet.ts) made from them, which mpv is told to use — for plain subtitles and as the fallback
 *  of a styled one's missing fonts. The video's attachments mpv reads itself (embeddedfonts). */
/** (PLY2) The fonts folder of mpv as mpv has it now (its spelling changes with each renderer rebuild). */
let mpvDir: string | null = null; let putDone: Promise<string | null> | null = null; const putFams = new Set<string>();
export const mpvFontsDirNow = (): string | null => mpvDir;
/** Where a font file is written for mpv: the phone's plugin (fontsPut, or its temporary files), or the computer's shell
 *  (its temporary files); the folder's path back. null where there is neither. */
function fontHost(): { put(name: string, b: Uint8Array): Promise<string>; remove?(name: string): Promise<unknown> } | null {
  const b64of = (b: Uint8Array) => { let s0 = ''; for (let i = 0; i < b.length; i += 0x8000) s0 += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s0); };
  const dirOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
  const pl = ktPlugin() as unknown as { fontsPut?(o: { name: string; b64: string }): Promise<{ path: string; dir: string }>; fontsRemove?(o: { name: string }): Promise<unknown>; writeTempBytes?(o: { name: string; sub: string; b64: string }): Promise<{ path: string }> } | null;
  if (pl?.fontsPut) return { put: async (name, b) => (await pl.fontsPut!({ name, b64: b64of(b) })).dir, remove: pl.fontsRemove ? (name) => pl.fontsRemove!({ name }) : undefined };
  if (pl?.writeTempBytes) return { put: async (name, b) => dirOf((await pl.writeTempBytes!({ name, sub: 'subfont', b64: b64of(b) })).path) };
  const k = (window as unknown as { kurokawaTools?: { writeTempBytes?(o: { name: string; sub: string; b64: string }): Promise<string>; mpvFontRemove?(name: string): Promise<unknown> } }).kurokawaTools;
  if (k?.writeTempBytes) return { put: async (name, b) => dirOf(String(await k.writeTempBytes!({ name: `kt-${name}`, sub: 'mpvfonts', b64: b64of(b) }))), remove: k.mpvFontRemove ? (name) => k.mpvFontRemove!(name) : undefined };
  return null;
}
/** A family's font file: the app's Uthman, the app's Latin font, one added to the app or one of the reader's font
 *  folder (a web font as the plain file it was made from); its file name. null when it is none of them. */
export async function familyFile(fam: string): Promise<{ name: string; bytes: Uint8Array } | null> {
  const k = fam.toLowerCase(); const FS = await import('./fontSources');
  if (k === UTHMAN_SUB_FONT.toLowerCase()) return { name: 'uthman.ttf', bytes: await FS.bundledFileBytes() };
  const { LATIN_DEFAULT } = await import('./subFallback'); if (k === LATIN_DEFAULT.toLowerCase()) return { name: 'latin.ttf', bytes: await FS.latinFileBytes() };
  const F = await import('./fonts'); const f = (await F.library()).find((x) => x.families.some((n) => n.toLowerCase() === k));
  if (f) { const b = await FS.fontBytes(`db:${f.id}`); return b && !isWoff(b) ? { name: (await import('./fontAdd')).mpvName(f.file).replace(/\.woff2?$/i, '.ttf'), bytes: b } : null; }
  const g = ((await F.folderIndex().catch(() => null)) ?? []).find((x) => x.families.some((n) => n.toLowerCase() === k)); if (!g) return null;
  const b = await FS.fontBytes(`path:${g.path}`).catch(() => null);
  return b && !isWoff(b) ? { name: (await import('./fontFileName')).fontFileName((g.path.split(/[\\/]/).pop() ?? 'font.ttf').replace(/\.woff2?$/i, '.ttf')), bytes: b } : null;
}
/** The app's own fonts (Uthman, the Latin companion) and the font in use put in mpv's fonts folder under their own
 *  names (a styled subtitle may name them), then the subtitle font set (fontSet.ts) of the family in use: that font,
 *  the main Arabic font (Bahij Nassim, Uthman meanwhile) and the app's Latin font, all named as it — so libass fills
 *  the letters one lacks from the next. The folder's path. */
let setNow = '';
async function mpvPutFonts(fam: string): Promise<string | null> {
  const host = fontHost(); if (!host) return null;
  putDone ??= (async () => { const FS = await import('./fontSources'); const d = await host.put('uthman.ttf', await FS.bundledFileBytes()); await host.put('latin.ttf', await FS.latinFileBytes()).catch(() => ''); return d; })().catch(() => null);
  let dir = await putDone;
  const { LATIN_DEFAULT } = await import('./subFallback'); putFams.add(UTHMAN_SUB_FONT.toLowerCase()); putFams.add(LATIN_DEFAULT.toLowerCase());
  // (The family's own file, under its own name, once it is really there.)
  if (fam && !putFams.has(fam.toLowerCase())) { try { const f = await familyFile(fam); if (f) { dir = (await host.put(f.name, f.bytes).catch(() => dir)) ?? dir; putFams.add(fam.toLowerCase()); } } catch { /* the set without it */ } }
  const members = [...new Set([fam, placeholderNow, LATIN_DEFAULT].filter(Boolean).map((x) => x.toLowerCase()))];
  // (The bundled Noto Sans JP last in the set, when seeded: libass's only fallback for CJK letters the others lack.)
  const FSrc = await import('./fontSources'); const cjk0 = await FSrc.cjkBytes(dir).catch(() => null); const cjk = cjk0 && cjk0.length > 1000 ? cjk0 : null;
  const key = `${fam.toLowerCase()}:${members.join('|')}:${scriptNow ?? ''}:${cjk ? 'cjk' : ''}`;
  if (fam && key !== setNow) {
    try {
      const S = await import('../../../../shared/font-ts/fontSet'); let rank = 0;
      // (The track's script decides which member comes first — fontSet.ts orderForScript —: its digits are then that font's.)
      const files: { m: string; bytes: Uint8Array }[] = []; for (const m of members) { const f = await familyFile(m).catch(() => null); if (f) files.push({ m, bytes: f.bytes }); }
      // (Inter after Uthman: drawn at LATIN_BESIDE_UTHMAN of its size, on Uthman's baseline. Beside another font, as it is.)
      let fit: import('../../../../shared/font-ts/fontSet').SetFit | undefined;
      for (const { m, bytes } of [...S.orderForScript(files, scriptNow), ...(cjk ? [{ m: 'noto sans jp', bytes: cjk }] : [])]) { const b = S.intoSet(bytes, rank, fam, m === LATIN_DEFAULT.toLowerCase() ? fit : undefined);
        if (b && rank === 0 && m === UTHMAN_SUB_FONT.toLowerCase()) { const box = S.lineBox(bytes); if (box) fit = { scale: S.LATIN_BESIDE_UTHMAN, box }; } if (!b) continue; dir = (await host.put(S.setFileName(rank, fam, S.isOtf(bytes)), b).catch(() => dir)) ?? dir; rank++; }
      // (Two more families for per-run fonts — runAss.ts —: every member, Arabic first and Latin first.)
      const { RUN_FAMILY } = await import('./runAss');
      // (Inter at the same size in both — fitted to Uthman's line box when Uthman is in the set —, so a mixed line's runs match.)
      const uthBytes = files.find((f) => f.m === UTHMAN_SUB_FONT.toLowerCase())?.bytes; const uthBox = uthBytes ? S.lineBox(uthBytes) : null;
      for (const [sc, runFam] of [['arabic', RUN_FAMILY.ar], ['latin', RUN_FAMILY.lat]] as const) { let r2 = 0; let fit2: import('../../../../shared/font-ts/fontSet').SetFit | undefined = uthBox ? { scale: S.LATIN_BESIDE_UTHMAN, box: uthBox } : undefined;
        for (const { m, bytes } of S.orderForScript(files, sc)) { const b = S.intoSet(bytes, r2, runFam, m === LATIN_DEFAULT.toLowerCase() ? fit2 : undefined);
          if (!b) continue; dir = (await host.put(S.setFileName(r2, runFam, S.isOtf(bytes)), b).catch(() => dir)) ?? dir; r2++; } }
      if (rank) setNow = key;
    } catch { /* the folder as it was */ }
  }
  return dir;
}
/** The script of the subtitle mpv draws (fontSet.ts scriptOfLang): the set's first member follows it. */
let scriptNow: import('../../../../shared/font-ts/fontSet').SetScript = null;
/** The subtitle mpv draws changed language: the set ordered for its script and the renderer rebuilt, when it differs. */
export async function mpvFontScript(lang: string | undefined, set: (name: string, value: string) => void, get?: (name: string) => Promise<string | null>): Promise<void> {
  const { scriptOfLang } = await import('../../../../shared/font-ts/fontSet'); const sc = scriptOfLang(lang); if (!sc || sc === scriptNow) return;
  scriptNow = sc; const dir = await mpvPutFonts(effectiveFont()).catch(() => null); if (dir && !mpvDir) mpvDir = dir; mpvFontsReady(set, get);
}
/** (PLY2) Before mpv loads a file: its fonts put in place, and the folder and the family as open options (libass
 *  reads both when it builds its renderer, which happens as the file's subtitle is chosen). */
export async function mpvOpenFonts(): Promise<Record<string, string>> {
  await refreshPlaceholder(); const fam = effectiveFont();
  // (Ordered at the open for the first subtitle language the reader wants — the track most likely picked.)
  { const { scriptOfLang } = await import('../../../../shared/font-ts/fontSet'); const { getSettings } = await import('../settings'); scriptNow = scriptOfLang((getSettings().subLangs ?? [])[0]) ?? scriptNow; }
  const dir = await mpvPutFonts(fam).catch(() => null);
  const { fontOpenOptions } = await import('./subEngine'); if (dir) mpvDir = dir;
  // (0.26.7: «Use my style» from the open on, not only after a change.)
  return fontOpenOptions(fam, dir, forceStyled(), getPrefs().subNoSystemFonts === true);
}
/** Whether styled subtitles take the user's font (S10: «Use my style»). */
const forceStyled = (): boolean => subPrefs().assMode === 'force';
/** (0.26.7) Font files a subtitle needs put in mpv's fonts folder (a pack's, a torrent's, the fonts added to the app,
 *  the video's attachments read by ffmpeg — libass reads only that folder and the video's own attachments): those not
 *  there yet are written, then the renderer rebuilt ONCE. WOFF/WOFF2 are left out (libass cannot read them). Returns
 *  how many were put. */
const putRefs = new Set<string>();
/** Whether a found font was put in mpv's folder already (by its reference; `ref#name`: its copy under that name). */
export const mpvHas = (ref: string): boolean => putRefs.has(ref);
/** A font that is in that folder already, by the name asked. */
export const mpvThere = (at: string): void => { putRefs.add(at); };
/** The file name of a font's copy under the name a subtitle asks (names of other scripts told apart by their mark). */
export const aliasFile = (asked: string, i: number): string => { let h = 0x811c9dc5; for (const c of asked) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0; return `sub-as_${h.toString(16)}-${i}.ttf`; };
/** The copies of other families' fonts put under these names (the user's choice changed, a look-alike no more needed)
 *  taken out of mpv's fonts folder — also those of an earlier run, their file names being always the same. */
export async function mpvForget(asked: string[]): Promise<void> {
  const host = fontHost(); for (const a of asked) {
    const k = a.trim().replace(/^@/, '').trim().toLowerCase(); for (const r of [...putRefs]) if (r.endsWith(`#${k}`)) putRefs.delete(r);
    for (let i = 0; i < 8; i++) { const n = aliasFile(k, i); putBy.delete(n); if (host?.remove) await host.remove(n).catch(() => undefined); }
  }
}
/** (Font guards) Each name put by mpvPutNeeded and the font last written under it: a font of the app's removed takes
 *  its own copies with it (mpvFontRemove), never one another font wrote since under the same name. */
const putBy = new Map<string, string>();
/** A font taken out of the app (fonts.ts removeFont): its copies in mpv's fonts folder removed — the one under its own
 *  name (`name`; null when another font of the app's still has a copy so named), those a subtitle put (ref «db:id»)
 *  and the font sets named after `setFams` (its families no other font of the app's has: the set's members are copies
 *  of it renamed to that family — left, libass would still draw the family from them; windrive found them).
 *  The phone's plugin and the computer's shell remove only a «kt-» file of that folder, never the app's own fonts. */
export async function mpvFontRemove(id: string, name: string | null, families: string[], setFams: string[] = []): Promise<void> {
  const host = fontHost(); for (const f of families) putFams.delete(f.toLowerCase());
  const ref = `db:${id}`; const its = (r: string): boolean => r === ref || r.startsWith(`${ref}#`); for (const r of [...putRefs]) if (its(r)) putRefs.delete(r);
  const S = setFams.length ? await import('../../../../shared/font-ts/fontSet') : null; if (S) setNow = '';
  const sets = S ? setFams.flatMap((f) => [0, 1, 2, 3].flatMap((r) => [S.setFileName(r, f), S.setFileName(r, f, true)])) : [];
  const names = [...(name ? [name] : []), ...[...putBy].filter(([, r]) => its(r)).map(([n]) => n), ...sets];
  for (const n of names) { putBy.delete(n); if (host?.remove) await host.remove(n).catch(() => undefined); }
}
export async function mpvPutNeeded(files: { ref: string; /** `ref#name`, the name it was asked by: looked at once. */ at?: string; name: string; bytes: () => Promise<Uint8Array | null> }[], set: (name: string, value: string) => void): Promise<number> {
  const host = fontHost(); if (!host) return 0;
  let n = 0;
  for (const f of files) {
    if (putRefs.has(f.ref)) { if (f.at) putRefs.add(f.at); continue; } const b = await f.bytes().catch(() => null); if (!b || b.length < 12) continue;
    if (isWoff(b)) { putRefs.add(f.ref); if (f.at) putRefs.add(f.at); continue; }
    try { const nm = f.name.replace(/[^\w.-]/g, '_'); const d = await host.put(nm, b); if (d && !mpvDir) mpvDir = d; putRefs.add(f.ref); if (f.at) putRefs.add(f.at); putBy.set(nm, f.ref); n++; } catch { /* the next */ }
  }
  if (n) mpvFontsReady(set);
  return n;
}
/** WOFF / WOFF2 by their first bytes. */
export const isWoff = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x77 && b[1] === 0x4f && b[2] === 0x46 && (b[3] === 0x46 || b[3] === 0x32);
/** New fonts in the folder: the renderer rebuilt once (the track untouched). The folder's spelling read back from mpv
 *  when it is not known here (`get`). */
export function mpvFontsReady(set: (name: string, value: string) => void, get?: (name: string) => Promise<string | null>): void {
  void (async () => {
    if (!mpvDir && get) mpvDir = await get('sub-fonts-dir').catch(() => null);
    const { fontsReadyWrites } = await import('./subEngine'); for (const [n, v] of fontsReadyWrites(mpvDir)) { set(n, v); if (n === 'sub-fonts-dir') mpvDir = v; }
  })();
}
/** (PLY2) The font changed while mpv plays (or the main Arabic font arrived): the set made again, the family written
 *  (both slots), then the renderer rebuilt — the track is never touched. */
export async function mpvFontChanged(set: (name: string, value: string) => void): Promise<void> {
  const fam = effectiveFont(); const dir = await mpvPutFonts(fam).catch(() => null); if (dir && !mpvDir) mpvDir = dir;
  const { fontChangeWrites } = await import('./subEngine');
  for (const [n, v] of fontChangeWrites(fam, mpvDir, forceStyled(), getPrefs().subNoSystemFonts === true)) { set(n, v); if (n === 'sub-fonts-dir') mpvDir = v; }
}

/**
 * The «Font» row of the subtitle style: the font now (written in itself), and a sheet to choose another — the
 * system's, one of the fonts added to the app, or a font file added from here —; and «In styled subtitles too».
 * `changed` is told after each change.
 */
export function fontRows(changed: () => void): HTMLElement[] {
  const name = h('span', { class: 'sub-font-now', dir: 'auto' });
  const show = () => { const f = getPrefs().subFont; name.textContent = f ? fontLabel(f) : t('subFontBundled', { name: fontLabel(mainName()) }); previewIn(name, f || placeholderNow); };
  show(); void refreshPlaceholder().then(show);
  const choose = async () => {
    const F = await import('./fonts'); const SP = await import('./subFontPick'); const { openMenu } = await import('./menu/host'); const sh = openMenu(t('subFont')); const pv = SP.previewBox();
    const file = h('input', { type: 'file', multiple: true, hidden: true, ...(ktPlugin() ? {} : { accept: FONT_ACCEPT }), onchange: async (e: Event) => {
      const all = Array.from((e.target as HTMLInputElement).files ?? []); const fs: File[] = [];
      // (A web font is turned into a plain one as it is added — fonts.ts —; one that cannot be opened is refused.)
      for (const f of all) if (await SP.woffFile(f)) toast(t('subFontWoffNo', { name: f.name }), 'error'); else fs.push(f);
      if (!fs.length) return;
      // (Font guards — fontAdd.ts —: each file refused for its own reason, the rest of the choice added.)
      const r = await F.addFontsReport(fs); await F.toastAddReport(r); if (!r.added.length) return;
      const added = r.added;
      putFams.clear();   // (0.26.7: a file just added is put in mpv's folder even when its family was there before)
      if (added[0]) void pick(added[0].families[0]); else void draw();
    } }) as HTMLInputElement;
    // (PLY2: a face that cannot be loaded is not taken — the one in use stays, and a toast says so; the subtitle never
    // loses its face, and a change never touches the track — the caller only restyles / rebuilds the renderer.)
    const pick = async (fam: string) => {
      if (fam && fam !== getPrefs().subFont) {
        faces.delete(fam);
        if (await SP.woffFamily(fam).catch(() => false)) { toast(t('subFontWoffNo', { name: fam }), 'error'); return; }
        // (A1: a font a phone's mpv cannot be given is refused, as a face that does not load.)
        if (ktPlugin() && (await import('./engine')).nativePlatformIs('android') && fam !== UTHMAN_SUB_FONT && !SP.isPreset(fam) && !(await familyFile(fam).catch(() => null))) { toast(t('subFontCantLoad', { name: fam }), 'error'); return; }
        if (!(await ensureFace(fam))) {
          // (One of the app's or the folder's that does not load: refused. A computer's installed face the page has by itself.)
          const F = await import('./fonts'); const ours = (await F.library()).some((x) => x.families.includes(fam)) || ((await F.folderIndex().catch(() => null)) ?? []).some((x) => x.families.includes(fam));
          if (ours) { toast(t('subFontCantLoad', { name: fam }), 'error'); return; }
        }
      }
      updatePrefs({ subFont: fam }); show(); changed(); void draw();
    };
    const row = (fam: string, label: string, sub: string, extra?: HTMLElement, face = fam) => { const on = getPrefs().subFont === fam; const title = h('span', { class: 'sub-font-sample', ...(fam && fam !== UTHMAN_SUB_FONT ? { dir: 'auto' } : {}) }, label); previewIn(title, face);   // (the app's own rows: words of the interface, in its direction)
      return h('div', { class: 'dest-row sub-font-row' + (on ? ' on' : ''), role: 'button', tabindex: 0, 'data-font': fam || 'default', onclick: () => void pick(fam) }, icon(on ? 'check' : 'type'), h('span', { class: 'grow' }, title, sub ? h('small', { class: 'src', dir: fam && fam !== UTHMAN_SUB_FONT ? 'ltr' : 'auto', title: sub }, sub) : null), extra ?? null); };
    // (PL1: the choice limited to the default, the fonts added to the app and those of the reader's font folder; a
    // search field for big folders. The default — Bahij Nassim, Uthman while it is not here — first, with where it stands.)
    const q = h('input', { type: 'search', class: 'search-input small', dir: 'auto', placeholder: t('fontsSearch'), 'aria-label': t('fontsSearch'), oninput: () => void draw() }) as HTMLInputElement;
    const list = h('div', { class: 'dest-list kt-fontlist' }); sh.el.classList.add('p12-solid', 'kt-fontpick-sheet');
    sh.body.replaceChildren(h('p', { class: 'hint' }, t('subFontHint')), pv.el, q, list, file, h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal', onclick: () => file.click() }, icon('plus'), t('subFontAdd'))));
    const defaultRow = async (): Promise<HTMLElement> => {
      const x = await phLine(); const name = PLACEHOLDER_AR[0] ?? '';
      const short = x.state === 'present' ? t('phRowHere') : x.state === 'fetching' ? t('phRowGetting') : x.state === 'off' ? t('phRowOff', { fallback: UTHMAN_LABEL }) : x.state === 'removed' ? t('phRowRemoved', { fallback: UTHMAN_LABEL }) : t('phRowAbsent', { fallback: UTHMAN_LABEL });
      const act = x.act ? h('button', { type: 'button', class: 'btn tonal small kt-ph-rowact', 'data-act': 'ph-get', onclick: (e: Event) => { e.stopPropagation(); void import('./placeholderFont').then((m) => m.ensurePlaceholder({ force: true })); } }, icon(x.act === 'retry' ? 'refresh' : 'download'), x.act === 'retry' ? t('phRetry') : t('phGetNow')) : undefined;
      const r = row('', t('subFontBundled', { name }), short, act, placeholderNow.toLowerCase() === name.toLowerCase() ? name : ''); r.dataset.state = x.state; return r;
    };
    // (Its state changing while the picker is open: the list drawn again.)
    void import('./placeholderFont').then((m) => m.watchStatus(list, () => { if (list.isConnected) void draw(); }));
    // (A font of the app's that does not load: marked in red, with its remove; a WOFF one: shown as not for subtitles.)
    const mark = (fam: string, r: HTMLElement): HTMLElement => { void SP.woffFamily(fam).then((w) => (w ? SP.markWoff(r) : ensureFace(fam).then((ok) => { if (!ok) SP.markBroken(r); }))); return r; };
    const draw = async () => {
      // (The owner's rule: the Amiri family is never offered — not from the added fonts, the fonts folder or an old choice.)
      const { isBlocked } = await import('../../../../shared/font-ts/normalise'); const lib = (await F.library()).filter((x) => !isBlocked(x.families[0] ?? x.file)); const cur = getPrefs().subFont; pv.update(cur && !isBlocked(cur) ? cur : placeholderNow); const k = q.value.trim().toLowerCase(); const hit = (n: string) => !k || n.toLowerCase().includes(k);
      const known = new Set(lib.flatMap((x) => x.families)); const folder = ((await F.folderIndex().catch(() => null)) ?? []).filter((x) => x.families[0] && !known.has(x.families[0]) && !isBlocked(x.families[0]));
      const seen = new Set<string>();
      list.replaceChildren(
        // (The default — Bahij Nassim — with a short state, its face previewed only once it is here; the app's own Uthman as
        // a choice of its own, in its real face.)
        ...(hit(PLACEHOLDER_AR[0] ?? '') ? [await defaultRow()] : []),
        ...(hit(UTHMAN_LABEL) ? [row(UTHMAN_SUB_FONT, t('phUthRow', { name: UTHMAN_LABEL }), t('subFontBundledHint'))] : []),
        ...SP.SUB_PRESETS.filter((p) => hit(t(p.key)) || hit(p.fam)).map((p) => { const r = row(p.fam, t(p.key), SP.presetNote(p.fam), undefined, ''); SP.presetLook(r, p.fam); return r; }),
        ...lib.filter((x) => hit(x.families[0] ?? x.file)).map((x) => mark(x.families[0] ?? x.file, row(x.families[0] ?? x.file, x.families[0] ?? x.file, `${x.file} · ${formatBytes(x.size)}`, iconButton('trash', t('remove'), (ev) => { ev.stopPropagation(); /* (undo-redo) held, with Undo */ void F.removeFontWithUndo(x, () => void draw()); })))),
        ...folder.filter((x) => hit(x.families[0]) && !seen.has(x.families[0]) && seen.add(x.families[0])).slice(0, 200).map((x) => row(x.families[0], x.families[0], x.path.split(/[\\/]/).pop() ?? '')),
        ...(cur && !known.has(cur) && !seen.has(cur) && !isBlocked(cur) ? [row(cur, cur, t('subFontInstalled'))] : []),
      );
    };
    await draw();
  };
  return [
    h('div', { class: 'row', 'data-keys': t('subFontKeys') }, h('span', null, t('subFontDefault'), h('small', { class: 'src' }, t('subFontDefaultHint'))), h('button', { type: 'button', class: 'btn tonal small sub-font-btn', 'data-row': 'subfont', onclick: () => void choose() }, icon('type'), name)),
    noSystemRow(changed),
    ...placeholderRows(),
  ];
}
/** «Never use system fonts for subtitles» (subFallback.ts): off unless turned on (system fonts allowed); the player's renderer built again. */
export function noSystemRow(changed?: () => void): HTMLElement {
  return h('label', { class: 'row switch-row', 'data-row': 'subnosys' }, h('span', { class: 'grow' }, t('subNoSys'), h('small', { class: 'src', style: { display: 'block' } }, t('subNoSysHint'))),
    h('input', { type: 'checkbox', role: 'switch', checked: getPrefs().subNoSystemFonts === true, onchange: (e: Event) => { updatePrefs({ subNoSystemFonts: (e.target as HTMLInputElement).checked }); changed?.(); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); } }));
}
/** The main Arabic font wanted (its switch on). */
const mainOn = (): boolean => getPrefs().subFontAutoGet !== false;
/** The default's name as the settings show it: Bahij Nassim, or Uthman when the user turned it off. */
const mainName = (): string => (mainOn() ? PLACEHOLDER_AR[0] ?? placeholderNow : placeholderNow);
/** Where the main Arabic font stands, in one line: on the device; being fetched / could not be fetched / not there yet
 *  (Uthman meanwhile, with «Try again» / «Get it now»); removed by hand or turned off (Uthman). */
async function phLine(): Promise<{ state: string; text: string; act?: 'retry' | 'get' }> {
  const m = await import('./placeholderFont'); const name = PLACEHOLDER_AR[0] ?? ''; const fallback = UTHMAN_LABEL; const st = m.placeholderState();
  if (!mainOn()) return { state: 'off', text: t('phOff', { name, fallback }) };
  if (placeholderNow.toLowerCase() === name.toLowerCase() || st.status === 'present') return { state: 'present', text: t('phPresent', { name }) };
  if (st.status === 'fetching') return { state: 'fetching', text: t('phFetching', { name, fallback }) };
  if (st.removed) return { state: 'removed', text: t('phRemoved', { name, fallback }), act: 'get' };
  if (st.status === 'failed') { const why = st.why === 'offline' ? t('phWhyOffline') : st.why === 'challenge' ? t('phWhyCheck') : ''; return { state: 'failed', text: t('phFailed', { name, fallback, why: why ? ` (${why})` : '' }), act: 'retry' }; }
  return { state: 'none', text: t('phNone', { name, fallback }), act: 'get' };
}
/** (0.26.7) The main Arabic font's switch and where it stands: on the device, being fetched, or could not be fetched
 *  (Uthman meanwhile, with «Try again»). placeholderFont.ts. */
function placeholderRows(): HTMLElement[] {
  const line = h('div', { class: 'row kt-ph-status', 'aria-live': 'polite' });
  // (No window listener per row: the status lines on screen are kept weakly in a list placeholderFont.ts redraws when its
  // state changes — a closed sheet leaves nothing registered.)
  void refreshPlaceholder().then(() => import('./placeholderFont')).then((m) => m.watchStatus(line, drawPlaceholder));
  const toggled = async (on: boolean): Promise<void> => {
    updatePrefs({ subFontAutoGet: on }); const m = await import('./placeholderFont');
    // (Live: off → Uthman at once; on → Bahij Nassim when it is here, else fetched now.)
    await refreshPlaceholder(); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { placeholder: true } })); drawPlaceholder(line);
    if (on) void m.ensurePlaceholder({ ahead: true });
  };
  return [h('label', { class: 'row switch-row', 'data-row': 'ph-auto' }, h('span', null, t('phAuto', { name: PLACEHOLDER_AR[0] ?? '' }), h('small', { class: 'src' }, t('phAutoHint', { name: PLACEHOLDER_AR[0] ?? '', fallback: UTHMAN_LABEL }))), h('input', { type: 'checkbox', role: 'switch', checked: mainOn(), onchange: (e: Event) => void toggled((e.target as HTMLInputElement).checked) })), line];
}
/** One status line drawn from the main font's state. */
function drawPlaceholder(line: HTMLElement): void {
  void import('./placeholderFont').then(async (m) => {
    const x = await phLine(); line.dataset.state = x.state;
    line.replaceChildren(h('small', { class: 'src grow', dir: 'auto' }, x.text), ...(x.act ? [h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'ph-get', onclick: () => { void m.ensurePlaceholder({ force: true }); } }, icon(x.act === 'retry' ? 'refresh' : 'download'), x.act === 'retry' ? t('phRetry') : t('phGetNow'))] : []));
  });
}
