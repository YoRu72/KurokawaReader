// The subtitle font as the page draws it: a family's CSS stack for the overlay, the preview and the pop-out window.
// The ready-made choices (Serif, Rounded, System, Arabic sans) are plain families for mpv — Times New Roman, the bundled
// Fredoka, the system's, the bundled Vazirmatn — and a stack of their own here, their web faces fetched when chosen.

/** The ready-made subtitle fonts: the family mpv is given, and the words they are offered by. */
export const SUB_PRESETS = [
  { fam: 'Times New Roman', key: 'subPresetSerif' },
  { fam: 'Fredoka', key: 'subPresetRounded' },
  { fam: 'Segoe UI', key: 'subPresetSystem' },
  { fam: 'Vazirmatn', key: 'subPresetArabic' },
] as const;
const STACK: Record<string, { faces: string; generic: string; css?: string }> = {
  'times new roman': { faces: '"Fraunces", Georgia, "Times New Roman"', generic: 'serif', css: 'family=Fraunces:opsz,wght@9..144,400..700' },
  'segoe ui': { faces: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui', generic: 'sans-serif' },
  fredoka: { faces: '"Fredoka", "SF Pro Rounded"', generic: 'sans-serif', css: 'family=Fredoka:wght@300..700' },
  vazirmatn: { faces: '"Vazirmatn", "Noto Sans Arabic"', generic: 'sans-serif', css: 'family=Vazirmatn:wght@100..900' },
  inter: { faces: '"Inter", -apple-system', generic: 'sans-serif' },
};
const quote = (fam: string): string => `"${fam.replace(/["\\]/g, '')}"`;
export const isPreset = (fam: string): boolean => SUB_PRESETS.some((p) => p.fam.toLowerCase() === fam.trim().toLowerCase());

/** The family's faces, without a generic family (the app's own fonts may follow). */
export function faceStack(fam: string): string { const s = STACK[fam.trim().toLowerCase()]; return s ? s.faces : `${quote(fam)}, "Inter"`; }
/** The whole stack, with the system's faces at its end unless the reader keeps subtitles off them. */
export function cssFamily(fam: string, system = true): string {
  const s = STACK[fam.trim().toLowerCase()]; const tail = system ? `, system-ui, ${s?.generic ?? 'sans-serif'}` : '';
  return `${faceStack(fam)}${tail}`;
}
/** The stack a whole cue is drawn in: the family, then the app's own Arabic and Latin faces. */
export function cueFamily(fam: string, system = true): string {
  const head = !fam ? '' : STACK[fam.trim().toLowerCase()] ? `${faceStack(fam)}, ` : `${quote(fam)}, `;
  return `${head}'KT Uthman', 'Inter'${system ? ', system-ui, sans-serif' : ''}`;
}
/** A ready-made font's web faces asked for (once): their stylesheet added to the page. */
export function presetFaces(fam: string): void {
  const css = STACK[fam.trim().toLowerCase()]?.css; if (!css || typeof document === 'undefined') return;
  const href = `https://fonts.googleapis.com/css2?display=swap&${css}`;
  if (document.querySelector(`link[data-sub-face="${CSS.escape(href)}"]`)) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.crossOrigin = 'anonymous'; l.dataset.subFace = href; document.head.append(l);
}
