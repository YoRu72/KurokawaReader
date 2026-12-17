// The interface's font: one of the font pairs (a display face for headings, a text face for the rest) or a font of
// the reader's own (added to the app's fonts), over the pair. Loaded only when chosen (settings.ts applyChrome imports
// this module then): the pair's web faces fetched as their stylesheet, the reader's font from the app's storage. The
// default — Inter with Sultan — needs nothing of this. Letters a pair lacks (Arabic, CJK) keep the app's own fonts.
import { db } from '../db';

export type UiPairId = 'default' | 'sentient-switzer' | 'fraunces-inter' | 'general-sans' | 'cabinet-switzer' | 'plex' | 'plus-jakarta' | 'manga' | 'spooky' | 'system';
/** `face`: instead of a stylesheet, one of Harbor's display faces (its id in repo/tools/fonts.json) — fetched once,
 *  checked and kept on the device (theme/displayFaces.ts), the app's own font until then. */
export interface UiPair { id: UiPairId; name: string; display: string; sans: string; css: string[]; face?: string }

const FS = 'https://api.fontshare.com/v2/css?display=swap';
const GF = 'https://fonts.googleapis.com/css2?display=swap';
/** The pairs, the app's own first. `css`: the web stylesheets of the pair's faces (none for the app's and the system's). */
export const UI_PAIRS: UiPair[] = [
  { id: 'default', name: 'Inter + Sultan', display: '', sans: '', css: [] },
  { id: 'sentient-switzer', name: 'Sentient + Switzer', display: '"Sentient", "Iowan Old Style", "Georgia", serif', sans: '"Switzer", "Inter", system-ui, sans-serif', css: [`${FS}&f[]=sentient@400,500,600,700&f[]=switzer@400,500,600,700`] },
  { id: 'fraunces-inter', name: 'Fraunces + Inter', display: '"Fraunces", "Iowan Old Style", "Georgia", serif', sans: '"Inter", system-ui, sans-serif', css: [`${GF}&family=Fraunces:opsz,wght@9..144,400..700`] },
  { id: 'general-sans', name: 'General Sans', display: '"General Sans", "Inter", system-ui, sans-serif', sans: '"General Sans", "Inter", system-ui, sans-serif', css: [], face: 'channel' },
  { id: 'cabinet-switzer', name: 'Cabinet Grotesk + Switzer', display: '"Cabinet Grotesk", "Inter", system-ui, sans-serif', sans: '"Switzer", "Inter", system-ui, sans-serif', css: [`${FS}&f[]=cabinet-grotesk@400,500,700,800&f[]=switzer@400,500,600,700`] },
  { id: 'plex', name: 'IBM Plex', display: '"IBM Plex Sans", system-ui, sans-serif', sans: '"IBM Plex Sans", system-ui, sans-serif', css: [`${GF}&family=IBM+Plex+Sans:wght@400;500;600;700`] },
  { id: 'plus-jakarta', name: 'Plus Jakarta Sans', display: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif', sans: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif', css: [`${GF}&family=Plus+Jakarta+Sans:wght@400..800`] },
  // (Harbor's manga and Spooktober headings: display faces only — the text stays in the app's font.)
  { id: 'manga', name: 'QR Ames Beta', display: '"QR Ames Beta", "Inter", system-ui, sans-serif', sans: '', css: [], face: 'manga' },
  { id: 'spooky', name: 'Halloween Nightmare', display: '"SpooktoberNightmare", "Inter", system-ui, sans-serif', sans: '', css: [], face: 'spooky' },
  { id: 'system', name: '', display: 'system-ui, -apple-system, "Segoe UI", sans-serif', sans: 'system-ui, -apple-system, "Segoe UI", sans-serif', css: [] },
];
export const pairOf = (id: string | undefined): UiPair => UI_PAIRS.find((p) => p.id === id) ?? UI_PAIRS[0];

/** A pair's web faces asked for (once each): their stylesheets added to the page, or its display face fetched. */
export function loadPairCss(p: UiPair): void {
  if (p.face) { const id = p.face; void import('./displayFaces').then((m) => m.ensureFace(id)); }
  for (const href of p.css) {
    if (document.querySelector(`link[data-ui-font="${CSS.escape(href)}"]`)) continue;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.crossOrigin = 'anonymous'; l.dataset.uiFont = href; document.head.append(l);
  }
}

/** The family a font of the reader's own is loaded as for the interface. */
export const OWN_FACE = 'KT UI Own';
let ownLoaded = '';
/** A font of the app's fonts (by its family) loaded as OWN_FACE; false when it is not there or does not load. */
export async function loadOwn(family: string): Promise<boolean> {
  if (!family) return false; if (ownLoaded === family) return true;
  try {
    const F = await import('../player/fonts'); const f = (await F.library()).find((x) => x.families.some((n) => n.toLowerCase() === family.toLowerCase())); if (!f) return false;
    const blob = await db.getFile(`font:${f.id}`); if (!blob) return false;
    const face = new FontFace(OWN_FACE, await blob.arrayBuffer(), { display: 'swap' }); await face.load();
    document.fonts.forEach((x) => { if (x.family.replace(/"/g, '') === OWN_FACE) document.fonts.delete(x); }); document.fonts.add(face); ownLoaded = family; return true;
  } catch { return false; }
}

const STYLE_ID = 'kt-ui-font-css';
/** The interface's font set on the document: the pair's (and the reader's own over it), or the app's own again. The
 *  app's fonts stay after them, so Arabic keeps Sultan and CJK the system's CJK sans. */
export async function applyUiFont(pairId: string | undefined, own: string | undefined): Promise<void> {
  const html = document.documentElement; const p = pairOf(pairId);
  const ownOk = own ? await loadOwn(own) : false;
  if (p.id === 'default' && !ownOk) { html.style.removeProperty('--font-ui'); html.style.removeProperty('--font-display'); delete html.dataset.uiFont; document.getElementById(STYLE_ID)?.remove(); return; }
  loadPairCss(p);
  const head = ownOk ? `"${OWN_FACE}", ` : '';
  const app = html.dir === 'rtl' ? "'Sultan', 'Inter'" : "'Inter', 'Sultan'";
  const sans = p.sans ? p.sans.replace(/,\s*(system-ui|sans-serif)\b.*$/, '') : app;
  html.style.setProperty('--font-ui', `${head}${sans}, ${app}, system-ui, -apple-system, 'Segoe UI', var(--font-cjk)`);
  html.style.setProperty('--font-display', `${head}${p.display ? p.display.replace(/,\s*(system-ui|serif|sans-serif)\b.*$/, '') + ', ' : ''}var(--font-ui)`);
  html.dataset.uiFont = p.id;
  if (!document.getElementById(STYLE_ID)) { const st = document.createElement('style'); st.id = STYLE_ID; st.textContent = 'html[data-ui-font] :is(h1, h2, h3) { font-family: var(--font-display); }'; document.head.append(st); }
}
