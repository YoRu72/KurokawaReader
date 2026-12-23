// Capture — a recipe (what one run makes: N stills, a grid, both, M GIFs; the filters, the subtitles, the format,
// the naming, the folder) and the named presets kept in the settings, shared by the player's Capture sheet and the
// Capture section. Pure apart from reading and writing the settings through the two functions given.
import type { NamingOptions } from './naming';
import { GRID_PRESETS, type GridOptions } from './grid';
import { cleanLook } from './gifLook';

export type StillFormat = 'png' | 'jpg' | 'webp';
export interface Recipe {
  /** «pick»: chosen stills (smart, or a fixed count with «random» off); «all»: every frame, or every distinct one. */
  mode: 'pick' | 'all';
  /** All frames: one still per visually distinct frame (held frames and still shots once). */
  allDistinct: boolean;
  /** All frames: the segment (seconds), or none for the whole episode. */
  range?: { a: number; b: number } | null;
  stills: boolean; grid: boolean; gifs: boolean;
  count: number; gifCount: number;
  skipRanges: boolean; dropDupes: boolean; rejectBad: boolean; random: boolean;
  subs: 'off' | 'drawn';
  /** A subtitle file chosen for a video that has none (a path). */
  subFile?: string;
  format: StillFormat; quality: number;
  /** Width of the stills; 0 = the source's (never larger than it). */
  width: number;
  naming: NamingOptions;
  /** Make a folder for this batch (on by default), named after the episode file or a custom name. */
  folder: { make: boolean; mode: 'episode' | 'custom'; custom: string };
  /** Where to save (a path on a computer, the chosen folder on a phone; empty = the default). */
  dest: string;
  grid_: GridOptions;
  gif: { minLen: number; maxLen: number; byLine: boolean; width: number; fps: number;
    /** The GIFs' look (quality and the Advanced fold; its fps and width are the two above). */
    look?: import('./gifLook').GifLook };
}
export interface Preset { id: string; name: string; /** A built-in preset's name is its string key. */ builtin?: boolean; recipe: Recipe }
/** The Capture section's own choices. */
export interface SectionPrefs {
  /** Run the recipe by itself when a file is added (on by default); off: each episode waits for «Smart pick». */
  auto: boolean;
  /** Results in a docked side panel (a computer) / a sheet (a phone) instead of under the episode (off by default). */
  side: boolean;
  /** Keep the episodes listed across restarts (on by default). */
  keep: boolean;
  /** The preset the section runs (its own; the player's sheet keeps `lastPreset`). */
  preset?: string;
  recipe?: Recipe;
  /** Tools 0.25.1: «Save captures automatically» — off by default for everyone (results stay in the app until saved). */
  autoSave?: boolean;
  /** The one-time notice that captures are no longer saved by themselves was closed. */
  saveNotice?: boolean;
  /** Tools 0.25.1: a video fetched from a link — kept in the app's cache (default), saved to the device, or asked each time. */
  linkVideo?: 'cache' | 'phone' | 'ask';
  /** Delete the cached video once its captures are all saved (off by default). */
  dropVideoAfterSave?: boolean;
}
export const SECTION_DEFAULTS: SectionPrefs = { auto: true, side: false, keep: true, autoSave: false };
export const sectionPrefs = (st: CaptureStore | undefined): SectionPrefs => ({ ...SECTION_DEFAULTS, ...(st?.section ?? {}), recipe: st?.section?.recipe ? cleanRecipe(st.section.recipe) : undefined });
export interface CaptureStore { presets: Preset[]; last?: Recipe; lastPreset?: string; section?: Partial<SectionPrefs>;
  /** «GIF engine»: Automatic (the High-quality GIF add-on when it is installed) / Built-in / Add-on. */
  gifEngine?: 'auto' | 'builtin' | 'addon';
  /** The GIF look last chosen (quality and the Advanced fold), shared by the player's sheet, the editor and «frames → GIF». */
  gifLook?: import('./gifLook').GifLook;
  /** The GIF section's own presets (gif/store.ts). */
  gifPresets?: import('../gif/store').Preset[] }

export const DEFAULT_RECIPE: Recipe = {
  mode: 'pick', allDistinct: true, range: null,
  stills: true, grid: false, gifs: false, count: 12, gifCount: 4,
  skipRanges: true, dropDupes: true, rejectBad: true, random: true,
  subs: 'off', format: 'png', quality: 92, width: 0,
  naming: { preset: 'file', includeTime: true, custom: '' },
  folder: { make: true, mode: 'episode', custom: '' }, dest: '',
  grid_: { ...GRID_PRESETS.storyboard },
  gif: { minLen: 2, maxLen: 6, byLine: false, width: 480, fps: 12 },
};
const R = (x: Partial<Recipe>): Recipe => ({ ...DEFAULT_RECIPE, ...x, naming: { ...DEFAULT_RECIPE.naming, ...(x.naming ?? {}) }, folder: { ...DEFAULT_RECIPE.folder, ...(x.folder ?? {}) }, grid_: { ...DEFAULT_RECIPE.grid_, ...(x.grid_ ?? {}) }, gif: { ...DEFAULT_RECIPE.gif, ...(x.gif ?? {}) } });
/** The built-in presets (their names are string keys). */
export const BUILTIN_PRESETS: Preset[] = [
  { id: 'b:stills', name: 'capPresetStills', builtin: true, recipe: R({}) },
  { id: 'b:storyboard', name: 'capPresetStoryboard', builtin: true, recipe: R({ stills: true, grid: true, count: 12, random: false, format: 'jpg', grid_: { ...GRID_PRESETS.storyboard } }) },
  { id: 'b:compact', name: 'capPresetCompact', builtin: true, recipe: R({ stills: false, grid: true, count: 20, format: 'jpg', grid_: { ...GRID_PRESETS.compact } }) },
  { id: 'b:strip', name: 'capPresetStrip', builtin: true, recipe: R({ stills: false, grid: true, count: 6, format: 'jpg', grid_: { ...GRID_PRESETS.strip } }) },
  { id: 'b:gifs', name: 'capPresetGifs', builtin: true, recipe: R({ stills: false, grid: false, gifs: true, gifCount: 4 }) },
];
/** A recipe read from storage made whole and sane (missing parts filled, numbers in range). */
export function cleanRecipe(x: unknown): Recipe {
  const r = R((x && typeof x === 'object' ? x : {}) as Partial<Recipe>);
  const n = (v: unknown, lo: number, hi: number, d: number) => { const k = Math.round(Number(v)); return Number.isFinite(k) ? Math.min(hi, Math.max(lo, k)) : d; };
  r.count = n(r.count, 1, 200, 12); r.gifCount = n(r.gifCount, 1, 30, 4); r.quality = n(r.quality, 30, 100, 92); r.width = n(r.width, 0, 7680, 0);
  if (!['png', 'jpg', 'webp'].includes(r.format)) r.format = 'png'; if (r.subs !== 'drawn') r.subs = 'off';
  r.grid_.cols = n(r.grid_.cols, 1, 12, 3); r.grid_.rows = n(r.grid_.rows, 0, 40, 0); r.grid_.width = n(r.grid_.width, 320, 8192, 1920); r.grid_.gap = n(r.grid_.gap, 0, 64, 8); r.grid_.margin = n(r.grid_.margin, 0, 128, 16);
  if (r.gif.look) { r.gif.look = cleanLook({ ...r.gif.look, fps: r.gif.fps, width: r.gif.width }); }
  r.gif.minLen = Math.min(10, Math.max(0.5, Number(r.gif.minLen) || 2)); r.gif.maxLen = Math.min(15, Math.max(r.gif.minLen, Number(r.gif.maxLen) || 6));
  if (!r.stills && !r.grid && !r.gifs) r.stills = true; if (r.mode !== 'all') r.mode = 'pick'; r.allDistinct = r.allDistinct !== false;
  if (r.range && !(Number.isFinite(r.range.a) && Number.isFinite(r.range.b) && r.range.b > r.range.a)) r.range = null;
  return r;
}
/** The presets: the built-in ones, then the user's. */
export function allPresets(st: CaptureStore | undefined): Preset[] { return [...BUILTIN_PRESETS, ...(st?.presets ?? []).filter((p) => !p.builtin).map((p) => ({ ...p, recipe: cleanRecipe(p.recipe) }))]; }
/** A preset saved (a new name, or one of the user's replaced). */
export function savePreset(st: CaptureStore | undefined, name: string, recipe: Recipe, id?: string): CaptureStore {
  const own = (st?.presets ?? []).filter((p) => !p.builtin); const pid = id ?? `u:${Date.now().toString(36)}`;
  const next = own.some((p) => p.id === pid) ? own.map((p) => (p.id === pid ? { ...p, name, recipe: cleanRecipe(recipe) } : p)) : [...own, { id: pid, name: name.trim() || 'Preset', recipe: cleanRecipe(recipe) }];
  return { ...(st ?? {}), presets: next.slice(-30), lastPreset: pid };
}
export function removePreset(st: CaptureStore | undefined, id: string): CaptureStore { return { ...(st ?? { presets: [] }), presets: (st?.presets ?? []).filter((p) => p.id !== id) }; }
/** One of the user's presets given another name (a built-in one keeps its own). */
export function renamePreset(st: CaptureStore | undefined, id: string, name: string): CaptureStore {
  const nm = name.trim(); if (!nm) return st ?? { presets: [] };
  return { ...(st ?? { presets: [] }), presets: (st?.presets ?? []).map((p) => (p.id === id && !p.builtin ? { ...p, name: nm } : p)) };
}
