// The subtitle looks of the appearance bar (P9): a look is the style as one — edge, font, size, colours, thickness,
// position, alignment, line spacing, box opacity and how styled subtitles take it. Three seeds (English, Foreign,
// Arabic) until the reader saves their own (12 at most, kept in the subtitle prefs). Pure (tests/subpresets.cjs).
export interface LookValues {
  background: 'none' | 'shadow' | 'box'; font: string; size: number; color: string; outline: string; outlineWidth: number;
  pos: number; align: 'left' | 'center' | 'right'; assMode: import('./subPrefs').AssMode; bgOpacity: number; spacing: number;
  /** Text opacity (20–100 %) and the box's colour, as Harbor's presets keep them; a look saved before them has none. */ opacity?: number; boxColor?: string;
}
export interface SubLook { id: string; name: string; /** A seed's name is said in the reader's language. */ seed?: 'english' | 'foreign' | 'arabic'; values: LookValues }
const base: LookValues = { background: 'shadow', font: '', size: 90, color: '#ffffff', outline: '#000000', outlineWidth: 2, pos: 100, align: 'center', assMode: 'no', bgOpacity: 60, spacing: 0, opacity: 100, boxColor: '#000000' };
export const SEED_LOOKS: SubLook[] = [
  { id: 'english', name: 'English', seed: 'english', values: { ...base } },
  { id: 'foreign', name: 'Foreign', seed: 'foreign', values: { ...base, background: 'none', size: 125, pos: 98 } },
  { id: 'arabic', name: 'Arabic', seed: 'arabic', values: { ...base, background: 'none', size: 125, pos: 98, assMode: 'force' } },
];
export const MAX_LOOKS = 12;
/** What the prefs hold now, as a look's values. */
export interface StyleNow { subBackground: LookValues['background']; subFont: string; subSize: number; subColor: string; subOutline: string; subOutlineWidth: number; subPos: number; subBgOpacity: number; subOpacity?: number; subBoxColor?: string }
export function snapshot(p: StyleNow, s: { align: LookValues['align']; assMode: LookValues['assMode']; spacing: number }): LookValues {
  return { background: p.subBackground, font: p.subFont, size: p.subSize, color: p.subColor.toLowerCase(), outline: p.subOutline.toLowerCase(), outlineWidth: p.subOutlineWidth, pos: p.subPos, align: s.align, assMode: s.assMode, bgOpacity: p.subBgOpacity, spacing: s.spacing, opacity: p.subOpacity ?? 100, boxColor: (p.subBoxColor ?? '#000000').toLowerCase() };
}
/** (A look saved before opacity and box colour counts as opaque on black.) */
const OLDER: Partial<LookValues> = { opacity: 100, boxColor: '#000000' };
export function matches(look: SubLook, now: LookValues): boolean { const v = { ...OLDER, ...look.values }; return (Object.keys(v) as (keyof LookValues)[]).every((k) => String(v[k]).toLowerCase() === String(now[k]).toLowerCase()); }
/** A look split into what the player's prefs and the subtitle prefs keep. */
export function patchOf(v: LookValues): { prefs: Partial<StyleNow>; sub: { align: LookValues['align']; assMode: LookValues['assMode']; spacing: number } } {
  return { prefs: { subBackground: v.background, subFont: v.font, subSize: v.size, subColor: v.color, subOutline: v.outline, subOutlineWidth: v.outlineWidth, subPos: v.pos, subBgOpacity: v.bgOpacity, subOpacity: v.opacity ?? 100, subBoxColor: v.boxColor ?? '#000000' }, sub: { align: v.align, assMode: v.assMode, spacing: v.spacing } };
}
/** A new look named by the reader, kept after the others (the oldest past twelve let go). */
export function addLook(list: SubLook[], name: string, v: LookValues): { list: SubLook[]; id: string } {
  const id = `${name.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`;
  return { list: [...list, { id, name: name.trim(), values: v }].slice(-MAX_LOOKS), id };
}
export const overwriteLook = (list: SubLook[], id: string, v: LookValues): SubLook[] => list.map((x) => (x.id === id ? { ...x, values: v } : x));
export const removeLook = (list: SubLook[], id: string): SubLook[] => list.filter((x) => x.id !== id);
/** Steps of the advanced menu: the outline 1–6 by halves, the position 0–100 by 2, the spacing 0–12 by 1, the size 40–250 by 5. */
export const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
export const stepOutline = (cur: number, d: number): number => Math.round(clamp((Number.isFinite(cur) ? cur : 2) + d, 1, 6) * 2) / 2;
export const stepSize = (cur: number, d: number): number => clamp(Math.round((cur + d) / 5) * 5, 40, 250);
