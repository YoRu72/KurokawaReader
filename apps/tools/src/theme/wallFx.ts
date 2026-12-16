// The wallpaper's effects (a picture of the reader's own, theme/bgLib.ts Look.fx): the picture's opacity, vignette and
// grain — painted on the background's canvas with the picture, so a still one has them baked once with its blur —, and
// the app's surfaces over it: each bar (the sidebar, the title bar, a phone's bottom bar, the Downloads status bar; never
// the player's), the panels and cards (with the computer's raised sheet), the sheets and menus — their opacity, the blur
// behind them, a tint, a hairline, a shadow. Laid on the page as CSS variables and rules in ONE style element (never
// on <html>'s own style: the background watches that), only for what the reader changed — the rest stays the theme's.
// Text stays readable: a surface the reader made clearer tells the scrim (theme/animbg.ts sceneDom) it has no least
// veil of its own, and the scrim then veils it exactly as far as its text needs (4.9:1), whatever its opacity — with
// «Keep text readable» off too. Where the blur cannot be drawn or should not be (no backdrop-filter, the system asks
// for less transparency, the theme's blur off, the solid panels chosen) every surface is a solid tone instead.
// Loaded with the background or the wallpaper's sheet only.
import { contrast, over, type RGBA } from './themes';
import { shiftHue } from './hues';
import { getSettings, updateSettings } from '../settings';
import { BARS, cleanFx, FX_DEFAULTS, parseHex, hexOf, type BarKey, type Fx, type Look, type Surf } from './bgLib';

/** The surfaces: what each is on the page, and in the sheet's previews. */
export const SURF_SEL: Record<BarKey | 'pan' | 'sht', string> = {
  rail: '.nav-rail', top: '.view>.topbar', nav: '.bottom-nav', status: '.dl-status',
  pan: '.card,.task-card,.video-row,.video-folder,.files-section,.release-group,.doh-card,.screen-step,.files-job',
  sht: '.sheet',
};
const MOCK: Record<BarKey | 'pan' | 'sht', string> = { rail: '.wfx-m-rail', top: '.wfx-m-top', nav: '.wfx-m-nav', status: '.wfx-m-status', pan: '.wfx-m-card', sht: '.wfx-m-sht' };
/** What each surface is made of when the reader gives it an opacity but no colour (the theme's opaque tones). */
const BASE: Record<BarKey | 'pan' | 'sht', string> = {
  rail: 'var(--wfx-bar-base)', top: 'var(--wfx-bar-base)', nav: 'var(--wfx-bar-base)', status: 'var(--wfx-bar-base)', pan: 'var(--wfx-pan-base)', sht: 'var(--wfx-sht-base)',
};
/** An opacity given no value yet (a colour chosen alone): about the theme's own. */
const DEF_OP = { bar: 0.85, pan: 0.85, sht: 0.92 };
/** The least opacity of a surface drawn solid instead of blurred. */
const SOLID_OP = 0.92;
/** A tinted surface's colour drawn toward the ground until every text role reads at this over it. */
const TINT_TARGET = 4.9;
const mix = (a: RGBA, b: RGBA, k: number): RGBA => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, 1];
const pc = (v: number): string => `${+(v * 100).toFixed(1)}%`;

/** What the effects are laid against: the theme's ground and text roles, the picture's own colour, solid or not. */
export interface FxCtx { ground: RGBA; texts: RGBA[]; pic: RGBA | null; solid: boolean; rtl: boolean }
/** A colour made fit for text: out of the yellows, and drawn toward the ground until the text reads on it. */
export function readableTint(c: RGBA, ctx: Pick<FxCtx, 'ground' | 'texts'>): RGBA {
  let t = shiftHue([c[0], c[1], c[2], 1]); const texts = ctx.texts.length ? ctx.texts : [[128, 128, 128, 1] as RGBA];
  for (let i = 0; i < 40 && texts.some((x) => contrast(x, t) < TINT_TARGET); i++) t = mix(t, ctx.ground, 0.06);
  return t;
}
/** Each surface the reader changed: its rules' variables (name → value), and which of its rules are on. */
export function fxVars(fx: Fx, ctx: FxCtx): { vars: Record<string, string>; on: string[] } {
  const vars: Record<string, string> = {}; const on: string[] = [];
  const surf = (key: BarKey | 'pan' | 'sht', s: Surf, defOp: number): void => {
    if (s.op !== undefined || s.tint) {
      // (Solid instead of blurred: a surface that asked for a blur takes a solid tone instead — the same text contrast.)
      let op = s.op ?? defOp; if (ctx.solid && (s.blur ?? 0) > 0) op = Math.max(op, SOLID_OP);
      const c = s.tint === 'pic' ? ctx.pic : s.tint ? parseHex(s.tint) : null;
      const base = c ? hexOf(readableTint(c, ctx)) : BASE[key];
      vars[`--wfx-${key}-bg`] = op >= 0.999 ? base : `color-mix(in srgb,${base} ${pc(op)},transparent)`; on.push(key);
    }
    if (s.blur !== undefined) { vars[`--wfx-${key}-f`] = s.blur > 0 && !ctx.solid ? `blur(${s.blur}px) saturate(1.2)` : 'none'; on.push(`${key}-b`); }
    const line = 'var(--wfx-line)';
    if (key === 'pan' ? s.line !== undefined || s.shadow !== undefined : s.line !== undefined) {
      const edge = key === 'rail' ? `inset ${ctx.rtl ? 1 : -1}px 0 0 ${line}` : key === 'top' ? `inset 0 -1px 0 ${line}` : key === 'pan' || key === 'sht' ? `inset 0 0 0 1px ${line}` : `inset 0 1px 0 ${line}`;
      const parts: string[] = []; if (s.line !== false) parts.push(edge);
      const k = s.shadow ?? 0; if (key === 'pan' && k > 0) parts.push(`0 ${(2 + k * 10).toFixed(1)}px ${(6 + k * 30).toFixed(1)}px -${(2 + k * 4).toFixed(1)}px rgb(0 0 0 / ${(0.12 + k * 0.38).toFixed(2)})`);
      vars[`--wfx-${key}-bs`] = parts.length ? parts.join(',') : 'none'; on.push(`${key}-l`);
    }
  };
  for (const b of BARS) surf(b, fx.bars[b], DEF_OP.bar);
  surf('pan', fx.pan, DEF_OP.pan); surf('sht', fx.sht, DEF_OP.sht);
  return { vars, on };
}
/** Where each group may change the page: bars not where they are kept solid («content only») or the picture is not
 *  shown (away from the home pages); panels not where the content is solid («behind the sidebar»). */
const GATE: Record<BarKey | 'pan' | 'sht', string> = { rail: ':not(.abg-content):not(.abg-away)', top: ':not(.abg-content):not(.abg-away)', nav: ':not(.abg-content):not(.abg-away)', status: ':not(.abg-content):not(.abg-away)', pan: ':not(.abg-side):not(.abg-away)', sht: ':not(.abg-away)' };
/** The rules of the surfaces that are on: the page's (`root` «html.wfx») or a preview's («.wfx-prev»). */
function rules(on: string[], root: 'page' | 'mock'): string {
  const out: string[] = [];
  for (const id of on) {
    const [key, part] = id.split('-') as [BarKey | 'pan' | 'sht', string | undefined];
    const pre = root === 'page' ? `html.wfx${GATE[key]}${part === 'b' ? ':not(.abg-glasslight)' : ''}` : '.wfx-prev';
    // (Panels on a computer: the Downloads rows lie on the sheet as rows, not boxes — the sheet takes the panels' look.)
    const sel = root === 'page' ? (key === 'pan' ? `:is(${SURF_SEL.pan}):not(html.pc .downloads-view .task-card)` : `:is(${SURF_SEL[key]})`) : MOCK[key];
    const v = `var(--wfx-${id === key ? `${key}-bg` : `${key}-${part === 'b' ? 'f' : 'bs'}`})`;
    const decl = part === 'b' ? `-webkit-backdrop-filter:${v}!important;backdrop-filter:${v}!important` : part === 'l' ? `box-shadow:${v}!important;border-color:transparent!important${key === 'top' ? ';-webkit-mask-image:none!important;mask-image:none!important' : ''}` : `background-color:${v}!important`;
    out.push(`${pre} ${sel}{${decl}}`);
    // (The computer's raised sheet is the panels' too: drawn on each page's body instead of its fixed layer, so the
    //  scrim can veil it — and the text on it — exactly as far as that text needs.)
    if (root === 'page' && key === 'pan' && part === undefined) out.push(`html.pc.wfx${GATE.pan} body::after{background:transparent!important}`,
      `html.pc.wfx${GATE.pan} ${DESK}{background-color:var(--wfx-desk-bg)!important}`,
      `html.pc.wfx.abg-scene${GATE.pan} ${DESK}:not([data-abg-bare]){background-image:linear-gradient(rgb(var(--abg-g) / var(--abg-p,var(--abg-p0,0))),rgb(var(--abg-g) / var(--abg-p,var(--abg-p0,0))))!important}`);
    // (Its blur is never a live backdrop blur — the whole page's backdrop drawn again at every scrolled frame,
    //  measured 4–5× slower to scroll —: it is baked into a still picture under it — bakeSheetBlur.)
    if (root === 'mock' && key === 'pan' && part !== 'l') out.push(`.wfx-prev .wfx-m-desk{${part === undefined ? `background:${v.replace('pan-bg', 'desk-bg')}` : decl.replace(/!important/g, '')}}`);
  }
  return out.join('\n');
}
/** The computer's raised sheet when the panels' look is the reader's: each page's own body. */
const DESK = '.view>.body';
/** The desk sheet's colour: the panels' opacity on the sheet's own tone (never quite none: a body with no surface at
 *  all would be bare text to the scrim, which veils each line apart). */
function deskVar(fx: Fx, ctx: FxCtx): string | null {
  const s = fx.pan; if (s.op === undefined) return null;
  const op = Math.max(0.06, ctx.solid && (s.blur ?? 0) > 0 ? Math.max(s.op, SOLID_OP) : s.op);
  return op >= 0.999 ? 'var(--wfx-desk-base)' : `color-mix(in srgb,var(--wfx-desk-base) ${pc(op)},transparent)`;
}
/** The base tones and the hairline, on the page and in the previews. */
const BASE_VARS = `--wfx-bar-base:var(--th-solid-low,var(--md-surface-container-low,var(--md-surface)));--wfx-pan-base:var(--th-solid-mid,var(--md-surface-container,var(--md-surface)));--wfx-sht-base:var(--th-solid-high,var(--md-surface-container-high,var(--md-surface)));--wfx-desk-base:var(--th-solid-low,var(--md-surface-container-low,var(--md-surface)));--wfx-line:color-mix(in srgb,var(--md-on-surface) 16%,transparent)`;
const BASE_CSS = `html,.wfx-prev{${BASE_VARS}}
html.wfx.abg body{background-color:transparent!important}`;
const STYLE_ID = 'kt-wallfx';
/** The surfaces' selectors the reader gave an opacity or a colour: the scrim takes them as they are (no least veil). */
let floorSel = '';
export const fxFloor = (el: Element): number | undefined => (floorSel && el.matches(floorSel) ? 0 : undefined);
/** Some surface made clearer than the theme's (its text then over the picture). */
export const fxClear = (): boolean => !!floorSel;
/** The raised sheet's blur, baked into the background (a still picture): its place (CSS pixels) and blur (px). */
export interface SheetBlur { x: number; y: number; w: number; h: number; r: number; blur: number }
let sheetBlurPx = 0;
/** The blur the raised sheet asks for now (0: none, or drawn solid). */
export const fxSheetBlur = (): number => sheetBlurPx;
/** The picture under the raised sheet blurred, on the background's canvas (which reaches 16 px past the window). */
export function bakeSheetBlur(g: CanvasRenderingContext2D, w: number, h: number, k: number, s: SheetBlur): void {
  if (s.blur <= 0 || s.w < 8 || s.h < 8) return;
  const copy = document.createElement('canvas'); copy.width = w; copy.height = h; const cg = copy.getContext('2d'); if (!cg) return;
  cg.drawImage(g.canvas, 0, 0);
  const x = (s.x + 16) * k, y = (s.y + 16) * k, sw = s.w * k, sh = s.h * k, b = s.blur * k;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath(); if (g.roundRect) g.roundRect(x, y, sw, sh, document.documentElement.dir === 'rtl' ? [0, s.r * k, 0, 0] : [s.r * k, 0, 0, 0]); else g.rect(x, y, sw, sh); g.clip();
  // (Blurred from a little round the sheet, so its edges take the picture beyond them, not a soft dark rim.)
  g.filter = `blur(${b.toFixed(1)}px)`; g.drawImage(copy, x - b * 2, y - b * 2, sw + b * 4, sh + b * 4, x - b * 2, y - b * 2, sw + b * 4, sh + b * 4);
  g.restore(); copy.width = copy.height = 0;
}
/** More panels for the scrim: a computer's page bodies, while they are the raised sheet. */
let deskSel = '';
export const fxPanels = (): string => deskSel;
/** Solid instead of blurred: no backdrop-filter here, the system asks for less transparency, the theme's blur is off,
 *  or the wallpaper's solid panels are chosen. */
export function wantSolid(glassLight: boolean): boolean {
  const can = typeof CSS !== 'undefined' && (CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'));
  return !can || matchMedia('(prefers-reduced-transparency: reduce)').matches || document.documentElement.dataset.glass === 'off' || glassLight;
}
/** The effects on the page (null: none — everything the theme's own again). Written only when they change. */
export function applyPageFx(fx: Fx | null, ctx: FxCtx | null): void {
  const html = document.documentElement;
  if (!fx || !ctx) { clearPageFx(); return; }
  const { vars, on } = fxVars(fx, ctx); const desk = deskVar(fx, ctx); if (desk) vars['--wfx-desk-bg'] = desk;
  const text = `${BASE_CSS}\nhtml.wfx{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';')}}\n${rules(on, 'page')}`;
  let el = document.getElementById(STYLE_ID); if (!el) { el = document.createElement('style'); el.id = STYLE_ID; document.head.append(el); }
  if (el.textContent !== text) el.textContent = text;
  deskSel = desk && html.classList.contains('pc') ? `html.pc:not(.abg-side):not(.abg-away) ${DESK}` : '';
  sheetBlurPx = html.classList.contains('pc') && !ctx.solid ? fx.pan.blur ?? 0 : 0;
  floorSel = [...on.filter((x) => !x.includes('-')).map((k) => (k === 'pan' ? SURF_SEL.pan : SURF_SEL[k as BarKey | 'sht'])), deskSel].filter(Boolean).join(',');
  if (!html.classList.contains('wfx')) html.classList.add('wfx');
}
export function clearPageFx(): void {
  document.getElementById(STYLE_ID)?.remove(); floorSel = ''; deskSel = ''; sheetBlurPx = 0;
  if (document.documentElement.classList.contains('wfx')) document.documentElement.classList.remove('wfx');
}
/** The effects on a preview (the wallpaper sheet's): its own variables and rules, the mock surfaces in it; each mock
 *  surface veiled as the page's scrim would veil it over the picture's farthest colour from the ground (`worst`). */
export function applyMockFx(root: HTMLElement, fx: Fx, ctx: FxCtx, worst: RGBA | null): void {
  const { vars, on } = fxVars(fx, ctx); const desk = deskVar(fx, ctx); if (desk) vars['--wfx-desk-bg'] = desk;
  let st = root.querySelector<HTMLStyleElement>(':scope>style.wfx-rules'); if (!st) { st = document.createElement('style'); st.className = 'wfx-rules'; root.prepend(st); }
  const id = root.dataset.wfxId || (root.dataset.wfxId = Math.random().toString(36).slice(2, 9));
  const text = `[data-wfx-id="${id}"]{${BASE_VARS};${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';')}}\n${rules(on, 'mock').replace(/\.wfx-prev/g, `[data-wfx-id="${id}"]`)}`;
  if (st.textContent !== text) st.textContent = text;
  root.classList.add('wfx-prev');
  // (The preview has no scrim: each mock surface gets the veil the page's would, from its own colour over `worst`.)
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('.wfx-m'))) {
    let need = 0;
    if (worst) {
      const bg = getComputedStyle(el).backgroundColor; const m = /rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/.exec(bg);
      let tint: RGBA = [0, 0, 0, 0];
      if (m?.[1]) { const v = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); tint = [v[0], v[1], v[2], v[3] ?? 1]; } else if (m?.[2]) { const v = m[2].split(/[ /]+/).filter(Boolean).map(parseFloat); tint = [v[0] * 255, v[1] * 255, v[2] * 255, v[3] ?? 1]; }
      const under = el.classList.contains('wfx-m-card') && root.querySelector('.wfx-m-desk') ? over(parseCssColour(getComputedStyle(root.querySelector('.wfx-m-desk')!).backgroundColor), worst) : worst;
      const ok = (s: number): boolean => { const b = mix(over(tint, under), ctx.ground, s); return ctx.texts.every((t) => contrast(t, b) >= TINT_TARGET); };
      if (!ok(0)) { let lo = 0, hi = 1; for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; } need = hi; }
    }
    el.style.setProperty('--wfx-p', need.toFixed(3));
  }
}
const parseCssColour = (v: string): RGBA => { const m = /rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/.exec(v); if (m?.[1]) { const x = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [x[0], x[1], x[2], x[3] ?? 1]; } if (m?.[2]) { const x = m[2].split(/[ /]+/).filter(Boolean).map(parseFloat); return [x[0] * 255, x[1] * 255, x[2] * 255, x[3] ?? 1]; } return [0, 0, 0, 0]; };

/* ---------- the picture's own: opacity, vignette, grain (on the background's canvas) ---------- */
let noise: HTMLCanvasElement | null = null;
/** A small tile of grey noise (made once): laid over the picture in «overlay», so mid grey changes nothing. */
function noiseTile(): HTMLCanvasElement | null {
  if (noise) return noise; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); if (!g) return null;
  const im = g.createImageData(128, 128); let s = 1234567;
  for (let i = 0; i < im.data.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; const v = 128 + ((s >> 8) % 120) - 60; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); noise = c; return c;
}
/** The picture's effects laid over it on the canvas (`ground`: the theme's ground it fades into). */
export function paintPicFx(g: CanvasRenderingContext2D, w: number, h: number, k: number, fx: Fx, ground: RGBA): void {
  const col = (a: number): string => `rgba(${Math.round(ground[0])},${Math.round(ground[1])},${Math.round(ground[2])},${+a.toFixed(4)})`;
  g.setTransform(1, 0, 0, 1, 0, 0); g.filter = 'none'; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  // (Opacity: the picture faded into the ground.)
  if (fx.op < 0.999) { g.fillStyle = col(1 - fx.op); g.fillRect(0, 0, w, h); }
  if (fx.vig > 0.001) {
    const r = Math.hypot(w, h) / 2; const gr = g.createRadialGradient(w / 2, h / 2, r * (0.72 - fx.vig * 0.42), w / 2, h / 2, r);
    gr.addColorStop(0, col(0)); gr.addColorStop(1, col(Math.min(0.92, fx.vig * 0.92))); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }
  const tile = fx.grain > 0.001 ? noiseTile() : null;
  if (tile) {
    const pat = g.createPattern(tile, 'repeat');
    if (pat) { pat.setTransform(new DOMMatrix([Math.max(1, k), 0, 0, Math.max(1, k), 0, 0])); g.globalCompositeOperation = 'overlay'; g.globalAlpha = Math.min(0.6, fx.grain * 0.45); g.fillStyle = pat; g.fillRect(0, 0, w, h); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }
}

/* ---------- presets ---------- */
/** What a preset sets: the picture's veil and blur, and the effects. */
export type PresetLook = Pick<Look, 'dim' | 'blur' | 'fx'>;
const bars = (s: Surf): Fx['bars'] => ({ rail: { ...s }, top: { ...s }, nav: { ...s }, status: { ...s } });
const fxOf = (o: Partial<Fx>): Fx => cleanFx({ ...FX_DEFAULTS, ...o });
/** The built-in presets: one tap sets the groups (the picture's veil and blur kept where a preset says nothing). */
export const PRESETS: { id: string; key: string; make: (cur: Look) => PresetLook }[] = [
  { id: 'theme', key: 'wfxPresetTheme', make: (c) => ({ dim: c.dim, blur: c.blur, fx: fxOf({}) }) },
  { id: 'clear', key: 'wfxPresetClear', make: (c) => ({ dim: Math.min(c.dim, 0.15), blur: 0, fx: fxOf({ bars: bars({ op: 0.3, blur: 14, line: true }), pan: { op: 0.38, blur: 12, line: true, shadow: 0.3 }, sht: { op: 0.62, blur: 24 } }) }) },
  { id: 'frost', key: 'wfxPresetFrost', make: (c) => ({ dim: Math.min(c.dim, 0.15), blur: 0, fx: fxOf({ bars: bars({ op: 0.55, blur: 30, line: true }), pan: { op: 0.6, blur: 24, line: true, shadow: 0.4 }, sht: { op: 0.74, blur: 36 } }) }) },
  { id: 'solid', key: 'wfxPresetSolid', make: (c) => ({ dim: c.dim, blur: c.blur, fx: fxOf({ bars: bars({ op: 1, blur: 0, line: true }), pan: { op: 1, blur: 0, line: true, shadow: 0.5 }, sht: { op: 1, blur: 0 } }) }) },
  { id: 'dim', key: 'wfxPresetDim', make: () => ({ dim: 0.5, blur: 6, fx: fxOf({ op: 0.85, vig: 0.45 }) }) },
  { id: 'bars', key: 'wfxPresetBars', make: (c) => ({ dim: Math.min(c.dim, 0.1), blur: 0, fx: fxOf({ bars: bars({ op: 0.22, blur: 16, line: false }), pan: { op: 1, blur: 0, line: true, shadow: 0.2 }, sht: { op: 1, blur: 0 } }) }) },
];
/** The same look (a preset chosen shows as chosen). */
export const samePreset = (a: PresetLook, b: PresetLook): boolean => Math.abs(a.dim - b.dim) < 0.005 && Math.abs(a.blur - b.blur) < 0.5 && JSON.stringify(cleanFx(a.fx)) === JSON.stringify(cleanFx(b.fx));

/* ---------- the reader's own presets (in the settings: they travel in the backup) ---------- */
export const PRESETS_MAX = 12;
export interface OwnPreset { id: string; name: string; look: PresetLook }
const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** The list from anywhere: cleaned, at most PRESETS_MAX, ids unique. */
export function cleanPresets(v: unknown): OwnPreset[] {
  const out: OwnPreset[] = []; const seen = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>; const l = (o.look && typeof o.look === 'object' ? o.look : {}) as Record<string, unknown>;
    const id = typeof o.id === 'string' && /^[a-z0-9]{4,16}$/.test(o.id) ? o.id : ''; const name = typeof o.name === 'string' ? [...o.name.replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, 32).join('') : '';
    if (!id || !name || seen.has(id)) continue; seen.add(id);
    out.push({ id, name, look: { dim: num(l.dim, 0, 0.8, 0.15), blur: Math.round(num(l.blur, 0, 40, 0)), fx: cleanFx(l.fx) } });
    if (out.length >= PRESETS_MAX) break;
  }
  return out;
}
export const ownPresets = (): OwnPreset[] => cleanPresets((getSettings() as { wallFxPresets?: unknown }).wallFxPresets);
/** A preset of the reader's own saved (false: the list is full, or the name empty). */
export function savePreset(name: string, look: PresetLook): OwnPreset | null {
  const list = ownPresets(); if (list.length >= PRESETS_MAX) return null;
  const p = cleanPresets([{ id: Math.random().toString(36).slice(2, 10).padEnd(6, '0'), name, look }])[0]; if (!p) return null;
  updateSettings({ wallFxPresets: [...list, p] }); return p;
}
/** Removed; returns how to put it back. */
export function removePreset(id: string): () => void {
  const list = ownPresets(); const at = list.findIndex((x) => x.id === id); if (at < 0) return () => undefined;
  const gone = list[at]; updateSettings({ wallFxPresets: list.filter((x) => x.id !== id) });
  return () => { const now = ownPresets(); if (now.some((x) => x.id === id)) return; const next = now.slice(); next.splice(Math.min(at, next.length), 0, gone); updateSettings({ wallFxPresets: next.slice(0, PRESETS_MAX) }); };
}
