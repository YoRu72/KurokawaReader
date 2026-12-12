// The subtitle font picker's extras (subFont.ts fontRows): a sample line drawn as the subtitles will be (the font, its
// size, colour, outline or box), the ready-made fonts, a font that did not load marked in red, and WOFF / WOFF2 kept
// out — neither mpv's libass nor a clip's can read them, on a computer or a phone.
import { h } from '../ui/dom';
import { t } from '../i18n';
import { getPrefs } from './prefs';
import { db } from '../db';
import { cueFamily, cssFamily, presetFaces, SUB_PRESETS, isPreset, presetNote } from './subFace';
export { SUB_PRESETS, isPreset, presetFaces, cssFamily, presetNote };

const CSS = `
.kt-subprev { position: relative; height: 104px; margin: 4px 0 10px; border-radius: 14px; overflow: hidden; background: radial-gradient(120% 90% at 30% 20%, #4b5563 0%, #1f2937 55%, #0b0f17 100%); }
.kt-subprev::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to top, rgb(0 0 0 / .45), transparent 60%); }
.kt-subprev-line { position: absolute; inset-inline: 6%; bottom: 14px; z-index: 1; display: flex; justify-content: center; }
.kt-subprev-line span { padding: 1px 8px; border-radius: 6px; line-height: 1.25; text-align: center; letter-spacing: -.005em; }
.kt-fontpick-sheet .sub-font-row { flex-shrink: 0; }
.kt-fontpick-sheet .kt-subprev { flex-shrink: 0; }
.sub-font-row.broken { box-shadow: inset 0 0 0 1px var(--md-error, #d32f2f); }
.sub-font-row.broken .sub-font-sample, .sub-font-row.broken .src { color: var(--md-error, #d32f2f); }
.sub-font-row.woff .sub-font-sample { opacity: .6; }
`;
const style = () => { if (!document.getElementById('kt-subprev-css')) document.head.append(h('style', { id: 'kt-subprev-css' }, CSS)); };

/** Outline as text shadows of a ring of offsets (the overlay's look on a still). */
function outline(c: string, w: number): string {
  const sz = Math.max(1, Math.round(w)) || 2; const o: string[] = [];
  for (let dx = -sz; dx <= sz; dx++) for (let dy = -sz; dy <= sz; dy++) { const r = Math.hypot(dx, dy); if (r > sz + 0.1 || r < 0.1) continue; o.push(`${dx * 0.55}px ${dy * 0.55}px 0 ${c}`); }
  return o.join(', ');
}
/** The sample line; `update(family)` draws it again with the prefs now and that family. */
export function previewBox(): { el: HTMLElement; update(family: string): void } {
  style();
  const line = h('span', { dir: 'auto' }, t('subPreviewLine'));
  const el = h('div', { class: 'kt-subprev', role: 'img', 'aria-label': t('subPreview') }, h('div', { class: 'kt-subprev-line' }, line));
  const update = (family: string) => {
    const p = getPrefs() as ReturnType<typeof getPrefs> & { subOutline?: string; subOutlineWidth?: number; subBgOpacity?: number; subBold?: boolean; subItalic?: boolean };
    presetFaces(family); const s = line.style;
    s.fontFamily = cueFamily(family, p.subNoSystemFonts !== true); s.color = p.subColor || '#fff';
    s.fontSize = `${Math.round(Math.max(14, Math.min(40, 22 * (p.subSize || 100) / 100)))}px`; s.fontWeight = p.subBold ? '700' : '500'; s.fontStyle = p.subItalic ? 'italic' : '';
    const bg = p.subBackground; s.background = ''; s.textShadow = '';
    if (bg === 'box') s.background = `rgb(0 0 0 / ${p.subBgOpacity ?? 0.6})`;
    else if (bg === 'none') s.textShadow = outline(p.subOutline || '#000', p.subOutlineWidth ?? 2);
    else s.textShadow = '0 1px 2px rgba(0,0,0,.95), 0 2px 6px rgba(0,0,0,.85), 0 0 18px rgba(0,0,0,.55)';
  };
  return { el, update };
}
/** A ready-made font's row title shown in its own stack. */
export function presetLook(row: HTMLElement, fam: string): void { presetFaces(fam); const s = row.querySelector<HTMLElement>('.sub-font-sample'); if (s) s.style.fontFamily = cssFamily(fam); }
/** A row whose font did not load: marked in red, its title saying so (its remove stays). */
export function markBroken(row: HTMLElement): void { style(); row.classList.add('broken'); row.title = t('fontBrokenHint'); const s = row.querySelector<HTMLElement>('small.src'); if (s) s.textContent = t('fontBrokenHint'); }
/** A row of a WOFF font: shown, not usable for subtitles. */
export function markWoff(row: HTMLElement): void { style(); row.classList.add('woff'); const s = row.querySelector<HTMLElement>('small.src'); if (s) s.textContent = t('subFontWoffRow'); }

const isWoffBytes = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x77 && b[1] === 0x4f && b[2] === 0x46 && (b[3] === 0x46 || b[3] === 0x32);
/** A file (an upload) is WOFF / WOFF2, by its first bytes. */
export async function woffFile(f: Blob): Promise<boolean> { try { return isWoffBytes(new Uint8Array(await f.slice(0, 4).arrayBuffer())); } catch { return false; } }
/** A family of the app's fonts or of the reader's folder that is WOFF / WOFF2. */
export async function woffFamily(fam: string): Promise<boolean> {
  const k = fam.toLowerCase(); const F = await import('./fonts');
  const f = (await F.library()).find((x) => x.families.some((n) => n.toLowerCase() === k));
  if (f) { const b = await db.getFile(`font:${f.id}`).catch(() => null); return b ? woffFile(b) : /\.woff2?$/i.test(f.file); }
  const g = ((await F.folderIndex().catch(() => null)) ?? []).find((x) => x.families.some((n) => n.toLowerCase() === k));
  return !!g && /\.woff2?$/i.test(g.path);
}
