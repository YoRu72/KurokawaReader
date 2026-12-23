// The part of the themes a page starts with: what a theme is, the choice of how much blur a device can afford, and a
// theme laid on <html>. The built-in glass themes, their notices and the gallery's previews are themes.ts, which passes all
// of this on; an app whose start is counted (Kurokawa Tools) imports this file there and fetches themes.ts when a glass
// theme is in use. Shared by the apps like themes.ts: its only import is `./app`, each app's own small file.
import { APP_THEME } from './app';

export type Mode = 'light' | 'dark';
export type DarkTone = 'default' | 'grey' | 'black';
export type BlurPref = 'auto' | 'full' | 'reduced' | 'off';
export type Blur = 'full' | 'reduced' | 'off';

/** The opaque surfaces a theme stands on: the page's ground, then the M3 surface containers. */
export interface Surfaces { ground: string; lowest: string; low: string; mid: string; high: string; highest: string }
export interface TextRoles { on: string; variant: string; dim: string; outline: string; outlineVariant: string }
export interface Roles { primary: string; onPrimary: string; primaryContainer: string; onPrimaryContainer: string; secondaryContainer: string; onSecondaryContainer: string; tertiaryContainer: string; onTertiaryContainer: string }

/** One mode (dark or light) of a theme. Colours are CSS; the alphas and tints are what makes it glass. */
export interface ModeTokens {
  /** Surfaces; absent: the app's own for this mode and dark tone (so a chosen dark tone stays). */
  surfaces?: Surfaces;
  text?: TextRoles;
  /** The theme's own colours, used when the accent is «the theme's». */
  roles?: Roles;
  /** The page's background: CSS image layers (gradients; may use var(--md-primary) and the other roles). */
  bg: string;
  /** A picture from the theme's pack laid under `bg`'s layers (its asset name), and a veil over it. */
  picture?: string; veil?: string;
  /** A blur over the background itself (px; the reader's own picture, softened). */
  bgBlur?: number;
  /** The brightest and the darkest colour the background shows once blurred (the contrast test reads them). */
  extremes: [string, string];
  /** Tints of the glass layers: bars and the rail, cards, sheets/dialogs/menus; rgba() or {from surface, alpha}. */
  pane: Tint; card: Tint; sheet: Tint;
  /** Alpha of the surface containers (chips, fields, rows) laid on the glass. */
  fill: number;
  /** Blur radius (px) and saturation of the full glass; hairline edge colour; inner sheen; depth shadow. */
  blur: number; sat: number; edge: string; sheen: string; shadow: string;
  /** The scrim under a sheet. */
  scrim?: string;
  /** A theme of the reader's whose background moves (a computer, when the animated background matches the theme):
   *  the design and its three colours; `bg` is then its still stand-in. */
  anim?: 'drift' | 'flow'; animColors?: [string, string, string];
  /** The colour of progress lines (unset: the accent). */
  progress?: string;
}
export type Tint = string | { from: keyof Surfaces; a: number };
export interface ThemeDef {
  id: string;
  /** A theme the reader made (theme/custom.ts): its base theme's id. */
  custom?: boolean; base?: string;
  /** The name: an i18n key of the app's, or a proper name shown as is. */
  nameKey?: string; name?: string;
  /** Who made it (shown «by …»); its licence notice (shipped in the app and in its pack). */
  by?: string; notice?: string;
  /** No glass at all: the app's look as it was. */
  classic?: boolean;
  /** A theme made for one mode only forces it. */
  force?: Mode;
  dark?: ModeTokens; light?: ModeTokens;
  /** Corner radii (px) replacing the app's --sh-* scale. */
  radius?: Partial<Record<'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl', number>>;
  /** Pictures fetched on demand: the pack's id, its size (shown before downloading) and its assets by mode. */
  pack?: { id: string; size: number; assets: Partial<Record<Mode, string>> };
  /** Uses the reader's accent (true) or carries its own roles. */
  followsAccent?: boolean;
  /** An app with the theme editor's extras (APP_THEME.themeExtras): how close together things sit, the interface's
   *  size (× the app's own), and colours of its own while one of the backgrounds is shown (by its id, per mode). */
  density?: 'compact' | 'comfortable'; scale?: number; perBg?: Record<string, Partial<Record<Mode, Partial<Roles>>>>;
  /** A theme drawn from a palette of its own (theme/palettes.ts, an app's own): its colours are its identity, so the
   *  calm rules for the glass themes (near-neutral grounds) do not bind it; the no-yellow rule and contrast still do. */
  palette?: boolean;
  /** A theme of the reader's own that came as a file: the interface's font pair it goes with (custom.ts MyTheme.font). */
  font?: string;
}

/* ---------- the app's own surfaces (the same values as base.css), by mode and dark tone ---------- */
export const APP_SURFACES: Record<'light' | DarkTone, Surfaces> = {
  default: { ground: '#121314', lowest: '#0c0d0e', low: '#1a1b1d', mid: '#1e2022', high: '#282a2d', highest: '#323437' },
  grey: { ground: '#1c1b1f', lowest: '#0f0e11', low: '#232227', mid: '#28272b', high: '#323135', highest: '#3d3c41' },
  black: { ground: '#000000', lowest: '#000000', low: '#0e0f10', mid: '#151617', high: '#1f2022', highest: '#2a2b2e' },
  light: { ground: '#f7f8fa', lowest: '#ffffff', low: '#f1f3f5', mid: '#eaedf0', high: '#e3e6ea', highest: '#dcdfe4' },
};
/** Muted text over the grey dark tone (base.css sets the same). */
export const GREY_DIM = '#a9abb0';
export const APP_TEXT: Record<Mode, TextRoles> = {
  dark: { on: '#e4e4e6', variant: '#c6c8cc', dim: '#9a9ca1', outline: '#8e9196', outlineVariant: '#44474c' },
  light: { on: '#1a1c1e', variant: '#43474c', dim: '#6b7077', outline: '#767a80', outlineVariant: '#c5c8cd' },
};

/** The soft charcoal the default stands on (and a neutral paper in light); kept colours use the app's own instead. */
export const FROST_GRAPHITE: Surfaces = { ground: '#17181b', lowest: '#111214', low: '#1c1d20', mid: '#222326', high: '#2a2b2e', highest: '#333437' };
export const FROST_LIGHT: Surfaces = { ground: '#ebebe9', lowest: '#fbfbfa', low: '#f5f5f3', mid: '#efefed', high: '#e6e6e3', highest: '#dddddb' };

/** What each app says of its themes (src/theme/app.ts, the app's own): everything else here is the same in both. */
export interface AppTheme {
  /** The theme a fresh install starts with, and what an unknown id falls back to. */ defaultTheme: string;
  /** The main theme's (id 'classic', no glass: the app's own stylesheet) name key. */ mainNameKey: string;
  /** The main theme opens the gallery (downloaded themes then follow the built-in ones), or closes it. */ mainFirst: boolean;
  /** The main theme's own light palette (unset: the app's surfaces and text as they are). */ mainLight?: { surfaces: Surfaces; text: TextRoles; roles: Roles };
  /** The main theme's dark roles where they are not the default accent's. */ mainDarkRoles?: Partial<Roles>;
  /** The main theme carries a pencil (a copy of it among the reader's own); a «Default» tag when it is the default. */ mainCopyable: boolean; mainTag: boolean;
  /** The moving backgrounds ('drift', 'flow') are offered; otherwise a theme that has one shows its still stand-in. */ animBg: boolean;
  /** The large radius a copied theme without its own is scaled from. */ radiusLg: number;
  /** The editor offers accents, surface tint, density, size, progress colour and colours per background (the app's
   *  stylesheet reads data-density and --th-progress; the app applies `scale` and `perBg`). */ themeExtras?: boolean;
}
export const CLASSIC: ThemeDef = { id: 'classic', nameKey: APP_THEME.mainNameKey, classic: true, followsAccent: true };

/** Every theme there is, in the gallery's order: the main one here, the built-in glass themes put in by themes.ts. */
export const THEMES: ThemeDef[] = [CLASSIC];
export const DEFAULT_THEME = APP_THEME.defaultTheme;
const byId = (id: string | undefined): ThemeDef | undefined => THEMES.find((x) => x.id === id);
export const themeById = (id: string | undefined): ThemeDef => byId(id) ?? byId(DEFAULT_THEME) ?? CLASSIC;
/** A theme made by the reader: added (or replaced) among «My themes»; removed again. */
export function upsertTheme(def: ThemeDef): void { const i = THEMES.findIndex((x) => x.id === def.id); if (i >= 0) THEMES[i] = def; else THEMES.push(def); }
export function removeTheme(id: string): void { const i = THEMES.findIndex((x) => x.id === id && x.custom); if (i >= 0) THEMES.splice(i, 1); }
/** A theme that came in a pack (its tokens in the pack's header): before the main theme when it closes the list. */
export function registerTheme(def: ThemeDef): void {
  if (!def || typeof def.id !== 'string' || THEMES.some((x) => x.id === def.id) || !(def.dark || def.light)) return;
  const at = APP_THEME.mainFirst ? -1 : THEMES.findIndex((x) => x.classic); THEMES.splice(at < 0 ? THEMES.length : at, 0, { ...def, classic: false, custom: false });
}

/* ---------- colour arithmetic (sRGB), for alpha blending and WCAG contrast ---------- */
export type RGBA = [number, number, number, number];
export function parseColor(c: string): RGBA {
  const s = c.trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (m) { let x = m[1]; if (x.length === 3) x = x.split('').map((k) => k + k).join(''); const n = parseInt(x.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1]; }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) { const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]); return [+m[1], +m[2], +m[3], a]; }
  throw new Error(`colour not understood: ${c}`);
}
/** `top` laid over the opaque `under`. */
export function over(top: RGBA, under: RGBA): RGBA { const a = top[3]; return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1]; }
export function luminance(c: RGBA): number { const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
export function contrast(a: RGBA, b: RGBA): number { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
export const css = (c: RGBA): string => `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])}${c[3] < 1 ? ` / ${+c[3].toFixed(3)}` : ''})`;

/* ---------- what a theme resolves to for a reader's choices ---------- */
export interface Choice { theme: string; mode: Mode; darkTone: DarkTone; useThemeColours: boolean; keepColours?: boolean }
export interface Resolved { def: ThemeDef; mode: Mode; tokens: ModeTokens | null; surfaces: Surfaces; text: TextRoles; roles: Roles | null; pane: RGBA; card: RGBA; sheet: RGBA }
/** The mode a theme shows in: forced by a one-mode theme, else the reader's (a theme without it: Frost's). */
export const modeFor = (def: ThemeDef, wanted: Mode): Mode => def.force ?? wanted;
export function resolve(c: Choice): Resolved {
  const def = themeById(c.theme); const mode = modeFor(def, c.mode);
  const own = mode === 'dark' ? def.dark : def.light;
  const frost = byId('frost'); const tokens = def.classic ? null : own ?? (mode === 'dark' ? frost?.dark : frost?.light) ?? null;
  const appS = mode === 'light' ? APP_SURFACES.light : APP_SURFACES[c.darkTone];
  // (An app with the editor's extras, whose stylesheet sets the same: the grey dark tone's brightest surface is lighter than the others' tones, so its muted text is a step lighter, to read at 4.5:1 there too.)
  const grey = APP_THEME.themeExtras && mode === 'dark' && c.darkTone === 'grey' ? { dim: GREY_DIM } : null;
  if (def.classic) { const L = mode === 'light' ? APP_THEME.mainLight : undefined; return { def, mode, tokens: null, surfaces: L?.surfaces ?? appS, text: L?.text ?? { ...APP_TEXT[mode], ...grey }, roles: null, pane: [0, 0, 0, 0], card: [0, 0, 0, 0], sheet: [0, 0, 0, 0] }; }
  // (Frost follows the dark tone: the refined graphite for the default, unless the earlier colours were kept.)
  const surfaces = tokens?.surfaces ?? (mode === 'dark' ? (c.darkTone === 'default' && !c.keepColours ? FROST_GRAPHITE : appS) : c.keepColours ? appS : FROST_LIGHT);
  const text = { ...(tokens?.text ?? APP_TEXT[mode]), ...(tokens?.surfaces ? null : grey) };
  const tint = (t: Tint): RGBA => { if (typeof t === 'string') return parseColor(t); const b = parseColor(surfaces[t.from]); return [b[0], b[1], b[2], t.a]; };
  return { def, mode, tokens, surfaces, text, roles: c.useThemeColours ? tokens?.roles ?? null : null, pane: tokens ? tint(tokens.pane) : [0, 0, 0, 0], card: tokens ? tint(tokens.card) : [0, 0, 0, 0], sheet: tokens ? tint(tokens.sheet) : [0, 0, 0, 0] };
}

/* ---------- blur: what the reader chose, what the device can afford ---------- */
export interface Env { platform: 'android' | 'desktop' | 'web'; phone: boolean; webkitGtk: boolean; deviceMemory?: number; reducedTransparency: boolean; reducedMotion: boolean; lowBattery: boolean }
/** Per platform, measured (see the report in the change that brought this file): Android and phone-sized web
 *  get Reduced; a computer Full; WebKitGTK (the Linux Tauri shell) Reduced. */
export function platformDefault(env: Env): Blur { if (env.webkitGtk) return 'reduced'; if (env.platform === 'android' || env.phone) return 'reduced'; return 'full'; }
export function resolveBlur(pref: BlurPref, env: Env): { blur: Blur; why: 'chosen' | 'platform' | 'memory' | 'transparency' | 'motion' | 'battery' } {
  if (pref !== 'auto') return { blur: pref, why: 'chosen' };
  if (env.reducedTransparency) return { blur: 'off', why: 'transparency' };
  const base = platformDefault(env);
  if (base === 'full') {
    if (env.deviceMemory !== undefined && env.deviceMemory <= 4) return { blur: 'reduced', why: 'memory' };
    if (env.reducedMotion) return { blur: 'reduced', why: 'motion' };
    if (env.lowBattery) return { blur: 'reduced', why: 'battery' };
  } else if (env.deviceMemory !== undefined && env.deviceMemory <= 2) return { blur: 'off', why: 'memory' };
  else if (env.lowBattery) return { blur: 'off', why: 'battery' };
  return { blur: base, why: 'platform' };
}
/** The environment as this browser tells it (the battery is read by the app, which may know more). */
export function readEnv(platform: Env['platform'], lowBattery = false): Env {
  const mm = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return {
    platform, phone: mm('(max-width: 719px)') || mm('(pointer: coarse)'),
    webkitGtk: /Linux/.test(ua) && /AppleWebKit/.test(ua) && !/Chrome|Chromium|Android/.test(ua),
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    reducedTransparency: mm('(prefers-reduced-transparency: reduce)'), reducedMotion: mm('(prefers-reduced-motion: reduce)'), lowBattery,
  };
}

/* ---------- applying it ---------- */
const SET = new Set<string>();
function put(html: HTMLElement, k: string, v: string): void { html.style.setProperty(k, v); SET.add(k); }
export const ROLE_VARS: [keyof Roles, string][] = [['primary', '--md-primary'], ['onPrimary', '--md-on-primary'], ['primaryContainer', '--md-primary-container'], ['onPrimaryContainer', '--md-on-primary-container'], ['secondaryContainer', '--md-secondary-container'], ['onSecondaryContainer', '--md-on-secondary-container'], ['tertiaryContainer', '--md-tertiary-container'], ['onTertiaryContainer', '--md-on-tertiary-container']];
export interface ApplyState extends Choice { blur: Blur; /** Object URLs of a downloaded theme's pictures, by asset name. */ pictures?: Record<string, string> }
/** Sets the theme on <html>; returns the mode shown and the ground colour (for the browser's bar). Classic clears everything. */
export function applyTheme(html: HTMLElement, st: ApplyState): { mode: Mode; ground: string; glass: boolean } {
  for (const k of SET) html.style.removeProperty(k); SET.clear();
  const r = resolve(st);
  html.dataset.theme = r.def.id;
  if (r.def.density) html.dataset.density = r.def.density; else delete html.dataset.density;
  if (!r.tokens) { delete html.dataset.glass; delete html.dataset.picture; delete html.dataset.anim; return { mode: r.mode, ground: r.surfaces.ground, glass: false }; }
  const t = r.tokens; html.dataset.glass = st.blur;
  const S = r.surfaces; const g = parseColor(S.ground);
  put(html, '--md-surface', S.ground); put(html, '--th-ground', S.ground);
  const fillOf = (hex: string) => { const c = parseColor(hex); return css([c[0], c[1], c[2], t.fill]); };
  put(html, '--md-surface-container-lowest', fillOf(S.lowest)); put(html, '--md-surface-container-low', fillOf(S.low)); put(html, '--md-surface-container', fillOf(S.mid));
  put(html, '--md-surface-container-high', fillOf(S.high)); put(html, '--md-surface-container-highest', fillOf(S.highest));
  // (Opaque versions, for what floats over moving content without a blur of its own.)
  for (const [k, v] of [['lowest', S.lowest], ['low', S.low], ['mid', S.mid], ['high', S.high], ['highest', S.highest]] as const) put(html, `--th-solid-${k}`, v);
  put(html, '--md-on-surface', r.text.on); put(html, '--md-on-surface-variant', r.text.variant); put(html, '--md-on-surface-dim', r.text.dim); put(html, '--md-outline', r.text.outline); put(html, '--md-outline-variant', r.text.outlineVariant);
  if (r.roles) for (const [k, v] of ROLE_VARS) put(html, v, r.roles[k]);
  // (Without blur, «solid» glass: the tint laid over the background's middle tone, opaque — the same palette, nothing seen through.)
  const [hi, lo] = t.extremes.map((x) => over(parseColor(x), g)); const mid: RGBA = [(hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, (hi[2] + lo[2]) / 2, 1];
  for (const [name, tint] of [['pane', r.pane], ['card', r.card], ['sheet', r.sheet]] as const) { put(html, `--g-${name}-t`, css(tint)); put(html, `--g-${name}-s`, css(over([tint[0], tint[1], tint[2], Math.max(tint[3], .82)], mid))); }
  put(html, '--g-blur', `${t.blur}px`); put(html, '--g-sat', String(t.sat)); put(html, '--g-edge', t.edge); put(html, '--g-sheen', t.sheen); put(html, '--g-shadow', t.shadow);
  if (t.scrim) put(html, '--md-scrim', t.scrim);
  if (t.progress) put(html, '--th-progress', t.progress);
  const pic = t.picture ? st.pictures?.[t.picture] : undefined;
  put(html, '--th-bg', [t.veil && pic ? t.veil : '', pic ? `url("${pic}")` : '', t.bg].filter(Boolean).join(', ') || 'none');
  if (pic && t.bgBlur) { put(html, '--th-bg-filter', `blur(${t.bgBlur}px)`); put(html, '--th-bg-bleed', `${Math.round(t.bgBlur * 2)}px`); }
  if (pic) html.dataset.picture = '1'; else delete html.dataset.picture;
  if (t.anim) { html.dataset.anim = t.anim; (t.animColors ?? []).forEach((c, i) => put(html, `--th-anim-${'abc'[i]}`, c)); } else delete html.dataset.anim;
  for (const [k, v] of Object.entries(r.def.radius ?? {})) put(html, `--sh-${k}`, `${v}px`);
  return { mode: r.mode, ground: S.ground, glass: true };
}

/* ---------- moving earlier settings to themes (once) ---------- */
export interface OldLook { uiMode?: string; darkTone?: string; accent?: string; accentCustom?: string }
/** What an install gets the first time this code runs: everyone the new default; who had chosen their own dark
 *  tone or accent keeps those colours under the glass. `stored` is null on a fresh install. */
export function migrateLook(stored: OldLook | null): { theme: string; keepColours: boolean } {
  if (!stored) return { theme: DEFAULT_THEME, keepColours: false };
  const custom = (stored.darkTone !== undefined && stored.darkTone !== 'default') || (stored.accent !== undefined && stored.accent !== 'graphite');
  return { theme: DEFAULT_THEME, keepColours: custom };
}
