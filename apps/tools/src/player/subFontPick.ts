// The subtitle font picker's extras (subFont.ts fontRows): a sample line drawn as the subtitles will be (the font, its
// size, colour, outline or box), the ready-made fonts, a font that did not load marked in red, and WOFF / WOFF2 kept
// out — neither mpv's libass nor a clip's can read them, on a computer or a phone.
import { h } from '../ui/dom';
import { t } from '../i18n';
import { getPrefs } from './prefs';
import { outlineRing, rgbA, textOpacity, SUB_SHADOW } from './subLook';
import { db } from '../db';
import { cueFamily, cssFamily, presetFaces, SUB_PRESETS, isPreset, presetNote } from './subFace';
export { SUB_PRESETS, isPreset, presetFaces, cssFamily, presetNote };

const CSS = `
.kt-subprev { position: relative; height: 104px; margin: 4px 0 10px; border-radius: 14px; overflow: hidden; background: radial-gradient(120% 90% at 30% 20%, #4b5563 0%, #1f2937 55%, #0b0f17 100%); }
.kt-subprev::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to top, rgb(0 0 0 / .45), transparent 60%); }
.kt-subprev-line { position: absolute; inset-inline: 6%; bottom: 14px; z-index: 1; display: flex; justify-content: center; }
.kt-subprev-line span { padding: 1px 8px; border-radius: .25em; line-height: 1.2; text-align: center; letter-spacing: -.005em; max-width: 80%; }
.kt-subprev-line span.box { padding: .18em .5em; -webkit-backdrop-filter: blur(2px); backdrop-filter: blur(2px); }
.kt-fontpick-sheet .sub-font-row { flex-shrink: 0; }
.kt-fontpick-sheet .kt-subprev { flex-shrink: 0; }
.sub-font-row.broken { box-shadow: inset 0 0 0 1px var(--md-error, #d32f2f); }
.sub-font-row.broken .sub-font-sample, .sub-font-row.broken .src { color: var(--md-error, #d32f2f); }
.sub-font-row.woff .sub-font-sample { opacity: .6; }
`;
const style = () => { if (!document.getElementById('kt-subprev-css')) document.head.append(h('style', { id: 'kt-subprev-css' }, CSS)); };

/** The sample line; `update(family)` draws it again with the prefs now and that family. */
export function previewBox(): { el: HTMLElement; update(family: string): void } {
  style();
  const line = h('span', { dir: 'auto' }, t('subPreviewLine'));
  const el = h('div', { class: 'kt-subprev', role: 'img', 'aria-label': t('subPreview') }, h('div', { class: 'kt-subprev-line' }, line));
  const update = (family: string) => {
    const p = getPrefs();
    presetFaces(family); const s = line.style;
    s.fontFamily = cueFamily(family, p.subNoSystemFonts !== true); s.color = p.subColor || '#fff';
    s.fontSize = `${Math.round(Math.max(14, Math.min(40, 22 * (p.subSize || 100) / 100)))}px`; s.fontWeight = p.subBold ? '700' : '500'; s.fontStyle = p.subItalic ? 'italic' : '';
    // (The player's edges — anime.css .kt-cue, subLook.ts —: the box in its colour at its opacity, the outline's ring at
    // this smaller size, Harbor's shadow; the whole line at the text opacity.)
    const bg = p.subBackground; s.background = ''; s.textShadow = ''; line.classList.toggle('box', bg === 'box'); s.opacity = String(textOpacity(p.subOpacity));
    if (bg === 'box') s.background = rgbA(p.subBoxColor, (p.subBgOpacity ?? 60) / 100);
    else if (bg === 'none') s.textShadow = outlineRing(p.subOutline || '#000', Math.min(6, (p.subOutlineWidth ?? 2) * 0.55)) || 'none';
    else s.textShadow = SUB_SHADOW;
  };
  return { el, update };
}
/** A ready-made font's row title shown in its own stack. */
export function presetLook(row: HTMLElement, fam: string): void { presetFaces(fam); const s = row.querySelector<HTMLElement>('.sub-font-sample'); if (s) s.style.fontFamily = cssFamily(fam); }
/** A row whose font did not load: marked in red, its title saying so (its remove stays). */
export function markBroken(row: HTMLElement): void { style(); row.classList.add('broken'); row.title = t('fontBrokenHint'); const s = row.querySelector<HTMLElement>('small.src'); if (s) s.textContent = t('fontBrokenHint'); }
/** A row of a web font (WOFF) that cannot be opened: shown, not usable for subtitles. */
export function markWoff(row: HTMLElement): void { style(); row.classList.add('woff'); const s = row.querySelector<HTMLElement>('small.src'); if (s) s.textContent = t('subFontWoffRow'); }

const isWoffBytes = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x77 && b[1] === 0x4f && b[2] === 0x46 && (b[3] === 0x46 || b[3] === 0x32);
/** A file (an upload) is WOFF / WOFF2, by its first bytes, and cannot be turned into a plain font (a good one is:
 *  fontNet/webfont.ts). */
export async function woffFile(f: Blob): Promise<boolean> { try { return isWoffBytes(new Uint8Array(await f.slice(0, 4).arrayBuffer())) && !(await (await import('../../../../shared/font-ts/webfont')).toSfnt(new Uint8Array(await f.arrayBuffer()))); } catch { return false; } }
/** A family of the app's fonts or of the reader's folder that is such a file. */
export async function woffFamily(fam: string): Promise<boolean> {
  const k = fam.toLowerCase(); const F = await import('./fonts');
  const f = (await F.library()).find((x) => x.families.some((n) => n.toLowerCase() === k));
  if (f) { const b = await db.getFile(`font:${f.id}`).catch(() => null); return b ? woffFile(b) : /\.woff2?$/i.test(f.file); }
  const g = ((await F.folderIndex().catch(() => null)) ?? []).find((x) => x.families.some((n) => n.toLowerCase() === k));
  if (!g || !/\.woff2?$/i.test(g.path)) return false; const b = await (await import('./files')).readLocal(g.path).catch(() => null); return !b || woffFile(new Blob([b as Uint8Array<ArrayBuffer>]));
}
