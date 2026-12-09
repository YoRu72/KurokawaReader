// The player's main subtitle font: a font file of the reader's own (added to the app, kept in its storage) or the
// system's. Plain subtitles (SRT, VTT, the page's lines) are drawn in it; styled ones (ASS files, a video's own)
// take it too when the reader asks — each style's font replaced, the file handed to libass (JASSUB here, mpv on a
// phone) —, and a clip burnt with the subtitles keeps it.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { ktPlugin } from '../native';
import { getPrefs, updatePrefs } from './prefs';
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

const FONT_ACCEPT = '.ttf,.otf,.ttc,.otc,.woff,.woff2';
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

/** The text a styled subtitle is drawn from: in the main font when the reader wants it so. */
export function styledText(ass: string): string { const p = getPrefs(); return p.subFontAss ? assWithFont(ass, effectiveFont()) : ass; }

/** On a phone with mpv: one fonts folder for its libass (the app's own files/subfonts — the reader's folder copied
 *  there, fontDir.ts), the default font and the reader's main font put in it, and mpv told to use them: the main
 *  font (else the default) for plain subtitles and as the fallback for a styled one's missing fonts. The video's
 *  attachments mpv reads itself (embeddedfonts, KtMpv.java). */
/** (PLY2) The fonts folder of the phone's mpv as mpv has it now (its spelling changes with each renderer rebuild). */
let mpvDir: string | null = null; let putDone: Promise<string | null> | null = null; const putFams = new Set<string>();
export const mpvFontsDirNow = (): string | null => mpvDir;
/** The app's own fonts (Uthman, the Latin companion) and the font in use when it is one added to the app put in mpv's
 *  fonts folder (files/subfonts — where the reader's folder is copied too); the folder's path. Once per family. */
async function mpvPutFonts(fam: string): Promise<string | null> {
  const pl = ktPlugin() as unknown as { fontsPut?(o: { name: string; b64: string }): Promise<{ path: string; dir: string }>; writeTempBytes?(o: { name: string; sub: string; b64: string }): Promise<{ path: string }> } | null;
  if (!pl?.fontsPut && !pl?.writeTempBytes) return null;
  const b64of = (b: Uint8Array) => { let s0 = ''; for (let i = 0; i < b.length; i += 0x8000) s0 += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s0); };
  const put = async (name: string, b: Uint8Array): Promise<string> => (pl.fontsPut ? (await pl.fontsPut({ name, b64: b64of(b) })).dir : (await pl.writeTempBytes!({ name, sub: 'subfont', b64: b64of(b) })).path.replace(/[\\/][^\\/]*$/, ''));
  putDone ??= (async () => { const FS = await import('./fontSources'); const d = await put('uthman.ttf', await FS.bundledFileBytes()); await put('latin.ttf', await FS.latinFileBytes()).catch(() => ''); return d; })().catch(() => null);
  let dir = await putDone;
  if (fam && !putFams.has(fam.toLowerCase())) {
    // (The app's own fonts are in place whatever happens here: a library that cannot be read only leaves this one out.)
    try {
      const F = await import('./fonts'); const f = (await F.library()).find((x) => x.families.some((n) => n.toLowerCase() === fam.toLowerCase()));
      const blob = f ? await db.getFile(`font:${f.id}`) : null; const lb = blob ? new Uint8Array(await blob.arrayBuffer()) : null;
      let there = false;
      if (f && lb && !isWoff(lb)) { dir = (await put(f.file.replace(/[^\w.-]/g, '_'), lb).catch(() => dir)) ?? dir; there = true; }
      // (0.26.7: a font of the reader's folder that is not in mpv's folder — the folder read on a computer-like path, or
      // a copy from before — is put there too, so the chosen family is really there for libass.)
      if (!f) { const ix = (await F.folderIndex().catch(() => null)) ?? []; const g = ix.find((x) => x.families.some((n) => n.toLowerCase() === fam.toLowerCase()));
        if (g && dir && !g.path.startsWith(dir.replace(/\/+$/, '') + '/')) { const { readLocal } = await import('./files'); const b = await readLocal(g.path).catch(() => null); if (b && !isWoff(b)) { dir = (await put((g.path.split(/[\\/]/).pop() ?? 'font.ttf').replace(/[^\w.-]/g, '_'), b).catch(() => dir)) ?? dir; there = true; } }
        else if (g) there = true; }
      // (Remembered only once the family's file is really in the folder: a font added to the app later is still put.)
      if (there) putFams.add(fam.toLowerCase());
    } catch { /* the family's own file not put */ }
  }
  return dir;
}
/** (PLY2) Before the phone's mpv loads a file: its fonts put in place, and the folder and the REAL family as open
 *  options (libass reads both when it builds its renderer, which happens as the file's subtitle is chosen). */
export async function mpvOpenFonts(): Promise<Record<string, string>> {
  await refreshPlaceholder(); const fam = effectiveFont(); mpvFamNow = fam; const dir = await mpvPutFonts(fam).catch(() => null);
  const { fontOpenOptions } = await import('./subEngine'); if (dir) mpvDir = dir;
  // (0.26.7: «In styled subtitles too» from the open on, not only after a change.)
  return fontOpenOptions(fam, dir, forceStyled(), getPrefs().subNoSystemFonts !== false);
}
/** (No system fonts) With libass's font provider off, mpv has one family for every missing face and letter: the one
 *  for the script of the subtitle on now — the user's font when he chose one, else for Arabic the placeholder (or the
 *  app's Uthman), for any other script the app's Inter (in the same folder). Written only when it changes. */
let mpvFamNow = '';
export async function mpvScriptFont(arabic: boolean, set: (name: string, value: string) => void): Promise<void> {
  const p = getPrefs(); if (p.subNoSystemFonts === false || p.subFont) return;
  const { LATIN_DEFAULT } = await import('./subFallback'); const fam = arabic ? placeholderNow : LATIN_DEFAULT; if (fam === mpvFamNow) return; mpvFamNow = fam;
  const { fontChangeWrites } = await import('./subEngine');
  for (const [n, v] of fontChangeWrites(fam, mpvDir, forceStyled(), true)) { set(n, v); if (n === 'sub-fonts-dir') mpvDir = v; }
}
/** Whether styled subtitles take the user's font (his «In styled subtitles too»). */
const forceStyled = (): boolean => !!getPrefs().subFontAss;
/** (0.26.7) Font files a subtitle needs put in mpv's fonts folder (a pack's, a torrent's, the fonts added to the app,
 *  the video's attachments read by ffmpeg — libass reads only that folder and the video's own attachments): those not
 *  there yet are written, then the renderer rebuilt ONCE. WOFF/WOFF2 are left out (libass cannot read them). Returns
 *  how many were put. */
const putRefs = new Set<string>();
export async function mpvPutNeeded(files: { ref: string; name: string; bytes: () => Promise<Uint8Array | null> }[], set: (name: string, value: string) => void): Promise<number> {
  const pl = ktPlugin() as unknown as { fontsPut?(o: { name: string; b64: string }): Promise<{ path: string; dir: string }> } | null; if (!pl?.fontsPut) return 0;
  const b64of = (b: Uint8Array) => { let s0 = ''; for (let i = 0; i < b.length; i += 0x8000) s0 += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s0); };
  let n = 0;
  for (const f of files) {
    if (putRefs.has(f.ref)) continue; const b = await f.bytes().catch(() => null); if (!b || b.length < 12) continue;
    if (isWoff(b)) { putRefs.add(f.ref); continue; }
    try { const r = await pl.fontsPut({ name: f.name.replace(/[^\w.-]/g, '_'), b64: b64of(b) }); if (r?.dir && !mpvDir) mpvDir = r.dir; putRefs.add(f.ref); n++; } catch { /* the next */ }
  }
  if (n) mpvFontsReady(set);
  return n;
}
/** WOFF / WOFF2 by their first bytes. */
export const isWoff = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x77 && b[1] === 0x4f && b[2] === 0x46 && (b[3] === 0x46 || b[3] === 0x32);
/** New fonts in the folder: the renderer rebuilt once (the track untouched). */
export function mpvFontsReady(set: (name: string, value: string) => void): void {
  void import('./subEngine').then(({ fontsReadyWrites }) => { for (const [n, v] of fontsReadyWrites(mpvDir)) { set(n, v); if (n === 'sub-fonts-dir') mpvDir = v; } });
}
/** (PLY2) The font changed while mpv plays: the family written (both slots), then the renderer rebuilt — the track is
 *  never touched. */
export async function mpvFontChanged(set: (name: string, value: string) => void): Promise<void> {
  const fam = effectiveFont(); mpvFamNow = fam; const dir = await mpvPutFonts(fam).catch(() => null); if (dir && !mpvDir) mpvDir = dir;
  const { fontChangeWrites } = await import('./subEngine');
  for (const [n, v] of fontChangeWrites(fam, mpvDir, forceStyled(), getPrefs().subNoSystemFonts !== false)) { set(n, v); if (n === 'sub-fonts-dir') mpvDir = v; }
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
    const F = await import('./fonts'); const sh = openSheet(t('subFont'), t('close'));
    const file = h('input', { type: 'file', multiple: true, hidden: true, ...(ktPlugin() ? {} : { accept: FONT_ACCEPT }), onchange: async (e: Event) => {
      const fs = Array.from((e.target as HTMLInputElement).files ?? []); if (!fs.length) return;
      const before = new Set((await F.library()).map((x) => x.id)); const n = await F.addFonts(fs);
      if (!n) { toast(t('subFontNotFont'), 'error'); return; }
      const added = (await F.library()).filter((x) => !before.has(x.id)); toast(t('fontsAdded', { n: localDigits(n) }));
      putFams.clear();   // (0.26.7: a file just added is put in mpv's folder even when its family was there before)
      if (added[0]) void pick(added[0].families[0]); else void draw();
    } }) as HTMLInputElement;
    // (PLY2: a face that cannot be loaded is not taken — the one in use stays, and a toast says so; the subtitle never
    // loses its face, and a change never touches the track — the caller only restyles / rebuilds the renderer.)
    const pick = async (fam: string) => {
      if (fam && fam !== getPrefs().subFont) {
        faces.delete(fam);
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
    sh.body.replaceChildren(h('p', { class: 'hint' }, t('subFontHint')), q, list, file, h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal', onclick: () => file.click() }, icon('plus'), t('subFontAdd'))));
    const defaultRow = async (): Promise<HTMLElement> => {
      const x = await phLine(); const name = PLACEHOLDER_AR[0] ?? '';
      const short = x.state === 'present' ? t('phRowHere') : x.state === 'fetching' ? t('phRowGetting') : x.state === 'off' ? t('phRowOff', { fallback: UTHMAN_LABEL }) : x.state === 'removed' ? t('phRowRemoved', { fallback: UTHMAN_LABEL }) : t('phRowAbsent', { fallback: UTHMAN_LABEL });
      const act = x.act ? h('button', { type: 'button', class: 'btn tonal small kt-ph-rowact', 'data-act': 'ph-get', onclick: (e: Event) => { e.stopPropagation(); void import('./placeholderFont').then((m) => m.ensurePlaceholder({ force: true })); } }, icon(x.act === 'retry' ? 'refresh' : 'download'), x.act === 'retry' ? t('phRetry') : t('phGetNow')) : undefined;
      const r = row('', t('subFontBundled', { name }), short, act, placeholderNow.toLowerCase() === name.toLowerCase() ? name : ''); r.dataset.state = x.state; return r;
    };
    // (Its state changing while the picker is open: the list drawn again.)
    void import('./placeholderFont').then((m) => m.watchStatus(list, () => { if (list.isConnected) void draw(); }));
    const draw = async () => {
      const lib = await F.library(); const cur = getPrefs().subFont; const k = q.value.trim().toLowerCase(); const hit = (n: string) => !k || n.toLowerCase().includes(k);
      const known = new Set(lib.flatMap((x) => x.families)); const folder = ((await F.folderIndex().catch(() => null)) ?? []).filter((x) => x.families[0] && !known.has(x.families[0]));
      const seen = new Set<string>();
      list.replaceChildren(
        // (The default — Bahij Nassim — with a short state, its face previewed only once it is here; the app's own Uthman as
        // a choice of its own, in its real face.)
        ...(hit(PLACEHOLDER_AR[0] ?? '') ? [await defaultRow()] : []),
        ...(hit(UTHMAN_LABEL) ? [row(UTHMAN_SUB_FONT, t('phUthRow', { name: UTHMAN_LABEL }), t('subFontBundledHint'))] : []),
        ...lib.filter((x) => hit(x.families[0] ?? x.file)).map((x) => row(x.families[0] ?? x.file, x.families[0] ?? x.file, `${x.file} · ${formatBytes(x.size)}`, iconButton('trash', t('remove'), (ev) => { ev.stopPropagation(); /* (undo-redo) held, with Undo */ void F.removeFontWithUndo(x, () => void draw()); }))),
        ...folder.filter((x) => hit(x.families[0]) && !seen.has(x.families[0]) && seen.add(x.families[0])).slice(0, 200).map((x) => row(x.families[0], x.families[0], x.path.split(/[\\/]/).pop() ?? '')),
        ...(cur && !known.has(cur) && !seen.has(cur) ? [row(cur, cur, t('subFontInstalled'))] : []),
      );
    };
    await draw();
  };
  return [
    h('div', { class: 'row' }, h('span', null, t('subFontDefault'), h('small', { class: 'src' }, t('subFontDefaultHint'))), h('button', { type: 'button', class: 'btn tonal small sub-font-btn', 'data-row': 'subfont', onclick: () => void choose() }, icon('type'), name)),
    h('label', { class: 'row switch-row' }, h('span', null, t('subFontAss'), h('small', { class: 'src' }, t('subFontAssHint'))), h('input', { type: 'checkbox', role: 'switch', checked: getPrefs().subFontAss, onchange: (e: Event) => { updatePrefs({ subFontAss: (e.target as HTMLInputElement).checked }); changed(); } })),
    noSystemRow(changed),
    ...placeholderRows(),
  ];
}
/** «Never use system fonts for subtitles» (subFallback.ts): on unless turned off; the player's renderer built again. */
export function noSystemRow(changed?: () => void): HTMLElement {
  return h('label', { class: 'row switch-row', 'data-row': 'subnosys' }, h('span', { class: 'grow' }, t('subNoSys'), h('small', { class: 'src', style: { display: 'block' } }, t('subNoSysHint'))),
    h('input', { type: 'checkbox', role: 'switch', checked: getPrefs().subNoSystemFonts !== false, onchange: (e: Event) => { updatePrefs({ subNoSystemFonts: (e.target as HTMLInputElement).checked }); changed?.(); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); } }));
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
