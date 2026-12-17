// Colour schemes of other programs taken in as themes of the reader's own (H20): a Base16 / Base24 scheme (.yaml,
// .yml, .json), a Kodi skin's colours file (.xml) and a Spicetify color.ini (one theme per scheme in it). Each is read
// into a palette — grounds from deepest to most raised, text from strongest to faintest, an edge, an accent and a
// second one — and the palette laid onto the app's own roles: the six surfaces, the text roles, the M3 roles made from
// the two accents (hues.ts rolesFrom), every colour first kept out of yellow, amber and orange (hues.ts allowedHex).
// The theme is opaque and plain (no glass, a solid ground): the reader can add the rest in the editor. Pure but for
// fromBase; loaded only when a file is chosen in Appearance → My themes.
import { allowedHex, mixHex, rolesFrom, hsl } from './hues';
import { fromBase } from './custom';
import { themeById, parseColor, luminance, type DarkTone, type Mode } from './themes';
import type { MyTheme } from './custom';

export interface Palette { name: string; light?: boolean; bg: string[]; ink: string[]; edge?: string; accent?: string; accentAlt?: string; danger?: string }
export type ForeignFormat = 'base16' | 'kodi' | 'spicetify';
export class ForeignError extends Error { constructor(public code: 'unknown' | 'empty') { super(code); } }

/* ---------- colour arithmetic on #rrggbb ---------- */
const HEX6 = /^#?([0-9a-f]{6})$/i;
/** Any colour the files write — «#rrggbb», «rrggbb», «aarrggbb» (Kodi), «rgb(…)», a name — as #rrggbb, or null. */
export function hexOf(raw: string, over = '#000000'): string | null {
  const v = raw.trim().replace(/;.*$/, '').trim(); if (!v || /^\$(VAR|INFO)\[/i.test(v)) return null;
  const m6 = HEX6.exec(v); if (m6) return `#${m6[1].toLowerCase()}`;
  const m8 = /^#?([0-9a-f]{2})([0-9a-f]{6})$/i.exec(v);
  if (m8) { const a = parseInt(m8[1], 16) / 255; return a >= 0.999 ? `#${m8[2].toLowerCase()}` : mixHex(over, `#${m8[2]}`, a); }
  try { const c = parseColor(v); return '#' + [0, 1, 2].map((i) => Math.round(c[i]).toString(16).padStart(2, '0')).join(''); } catch { return null; }
}
const lum = (h: string): number => luminance(parseColor(h));
const chroma = (h: string): number => { const c = parseColor(h); return (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / 255; };
const toward = (h: string, light: boolean, k: number): string => mixHex(h, light ? '#000000' : '#ffffff', k);
const away = (h: string, light: boolean, k: number): string => mixHex(h, light ? '#ffffff' : '#000000', k);
const uniq = (xs: (string | null | undefined)[]): string[] => [...new Set(xs.filter((x): x is string => !!x))];
const hueGap = (a: string, b: string): number => { const d = Math.abs(hsl(parseColor(a))[0] - hsl(parseColor(b))[0]); return Math.min(d, 360 - d); };
const redHue = (h: string): boolean => { const [x, s] = hsl(parseColor(h)); return s > 0.25 && (x < 20 || x > 330); };

/* ---------- Base16 / Base24 ---------- */
export function looksBase16(text: string): boolean {
  return /system\s*:\s*["']?base(16|24)/i.test(text) || (/(^|\n)\s*["']?base00["']?\s*:/i.test(text) && /(^|\n)\s*["']?base0[dD]["']?\s*:/i.test(text));
}
export function parseBase16(text: string): Palette | null {
  const slots: Record<string, string> = {}; const re = /(?:^|\n)\s*["']?(base[0-9a-f]{2})["']?\s*:\s*["']?#?([0-9a-f]{6})["']?/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) slots[m[1].toLowerCase()] = `#${m[2].toLowerCase()}`;
  if (!slots.base00 || !slots.base05) return null;
  const field = (k: string) => new RegExp(`(?:^|\\n)\\s*["']?${k}["']?\\s*:\\s*["']?([^"'\\n]+?)["']?\\s*,?\\s*(?:\\n|$)`, 'i').exec(text)?.[1].trim();
  const variant = field('variant'); const light = variant ? /light/i.test(variant) : undefined;
  const pool = ['base08', 'base09', 'base0a', 'base0b', 'base0c', 'base0e'].map((k) => slots[k]).filter(Boolean);
  const alt = [...pool].sort((a, b) => chroma(b) - chroma(a))[0];
  return { name: field('name') ?? field('scheme') ?? 'Base16', light,
    bg: uniq([...(light === true ? [] : [slots.base11, slots.base10]), slots.base00, slots.base01, slots.base02, slots.base03]),
    ink: uniq([slots.base05, slots.base04, slots.base03]), edge: slots.base02, accent: slots.base0d ?? alt, accentAlt: alt, danger: slots.base08 };
}

/* ---------- Kodi ---------- */
export const looksKodi = (text: string): boolean => /<color\s+name\s*=/i.test(text);
export function parseKodi(text: string, name: string): Palette | null {
  const raw = new Map<string, string>(); const re = /<color\s+name\s*=\s*"([^"]+)"\s*>\s*([^<]+?)\s*<\/color>/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(text))) raw.set(m[1].toLowerCase(), m[2]);
  const solid = [...raw.values()].map((v) => (/^#?[0-9a-f]{8}$/i.test(v.trim()) && !/^#?ff/i.test(v.trim()) ? null : hexOf(v))).filter((x): x is string => !!x);
  if (!solid.length && !raw.size) return null;
  const pick = (names: string[]) => { for (const n of names) { const v = raw.get(n.toLowerCase()); const h = v ? hexOf(v) : null; if (h) return h; } return null; };
  const canvas = pick(['background', 'main_bg_100', 'panel_color', 'pagebackground', 'black']) ?? [...solid].sort((a, b) => lum(a) - lum(b))[0];
  if (!canvas) return null;
  const all = (names: string[]) => names.map((n) => raw.get(n.toLowerCase())).map((v) => (v ? hexOf(v, canvas) : null));
  const ink = uniq(all(['white', 'main_fg_100', 'white100', 'grey', 'lightgrey', 'main_fg_70', 'white70', 'midgrey', 'main_fg_50', 'main_fg_30', 'disabled', 'darkgrey']));
  const bg = uniq([canvas, ...all(['main_bg_100', 'panel_color', 'primary_background', 'secondary_background', 'dialog_tint', 'dialog_header_tint', 'main_back', 'main_soft', 'main_hard', 'pagebackground'])]);
  const coloured = [...raw.values()].map((v) => hexOf(v)).filter((x): x is string => !!x && chroma(x) > 0.05).sort((a, b) => chroma(b) - chroma(a));
  const accent = pick(['button_focus', 'highlight', 'selected', 'mainblue', 'focus', 'highlight_color']) ?? coloured[0];
  return { name, light: ink[0] ? lum(canvas) > lum(ink[0]) : undefined, bg, ink, edge: all(['border_alpha', 'overlay_hard', 'list_separator', 'overlay_soft']).find(Boolean) ?? undefined,
    accent, accentAlt: coloured.find((c) => accent && hueGap(c, accent) > 40), danger: pick(['invalid', 'red', 'error', 'notification_error']) ?? undefined };
}

/* ---------- Spicetify ---------- */
const SP_BG = ['player', 'shadow', 'sidebar', 'main', 'card', 'main-elevated', 'tab-active', 'background', 'secondary', 'crust', 'mantle', 'base', 'surface0', 'surface1'];
const SP_INK = ['text', 'subtext', 'selected-row', 'overlay2', 'overlay1', 'overlay0', 'subtext1', 'button-disabled'];
export const looksSpicetify = (text: string): boolean => /^\s*\[[^\]]+\]\s*$/m.test(text) && /(^|\n)\s*(text|main|sidebar|player|button|subtext)\s*=/i.test(text);
export function parseSpicetify(text: string, name: string): Palette[] {
  const secs: { name: string; map: Record<string, string> }[] = []; let cur: (typeof secs)[number] | null = null;
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*\[([^\]]+)\]\s*$/.exec(line); if (head) { cur = { name: head[1].trim(), map: {} }; secs.push(cur); continue; }
    const kv = cur && /^\s*([a-z0-9-]+)\s*=\s*(.+)$/i.exec(line); if (!kv || !cur) continue;
    const h = hexOf(kv[2]); if (h) cur.map[kv[1].toLowerCase()] = h;
  }
  const out: Palette[] = [];
  for (const s of secs) {
    const map = s.map; const bgAll = uniq(SP_BG.map((k) => map[k])); if (Object.keys(map).length < 3 || !bgAll.length || !map.text) continue;
    const light = /latte|light|day|dawn/i.test(s.name) || lum(map.main ?? bgAll[0]) > 0.4;
    const bg = [...bgAll].sort((a, b) => (light ? lum(b) - lum(a) : lum(a) - lum(b)));
    const danger = map['notification-error'] ?? map.red ?? map.notification;
    const pool = Object.values(map).filter((v) => chroma(v) > 0.04 && v !== danger).sort((a, b) => chroma(b) - chroma(a));
    const accent = map.button ?? pool[0] ?? map.text;
    out.push({ name: s.name && s.name.toLowerCase() !== 'base' ? `${name} ${s.name}` : name, light, bg, ink: uniq(SP_INK.map((k) => map[k])), edge: map.misc ?? map['highlight-elevated'] ?? map['selected-row'],
      accent, accentAlt: pool.find((c) => hueGap(c, accent) > 40), danger });
  }
  return out;
}

/** A file's name as a theme's: no extension, «-» and «_» as spaces, a trailing «colors» left out. */
export const nameFromFile = (f?: string): string => (f ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\bcolou?r(s|scheme)?\b/gi, '').replace(/\s+/g, ' ').trim();
/** The format of a file of another program's (null: none of them). */
export function formatOf(text: string): ForeignFormat | null {
  if (looksBase16(text)) return 'base16';
  if (looksSpicetify(text)) return 'spicetify';
  if (looksKodi(text)) return 'kodi';
  return null;
}
export function readForeign(text: string, file?: string): { format: ForeignFormat; palettes: Palette[] } {
  const format = formatOf(text); if (!format) throw new ForeignError('unknown');
  const label = nameFromFile(file);
  const palettes = format === 'base16' ? [parseBase16(text)].filter((p): p is Palette => !!p).map((p) => (label && p.name === 'Base16' ? { ...p, name: label } : p))
    : format === 'spicetify' ? parseSpicetify(text, label || 'Spicetify') : [parseKodi(text, label || 'Kodi')].filter((p): p is Palette => !!p);
  if (!palettes.length) throw new ForeignError('empty');
  return { format, palettes };
}

/** A palette laid onto one mode's values: six surfaces, the text roles, the roles from the two accents. */
export function projectMode(p: Palette): { mode: Mode; surfaces: Record<'ground' | 'lowest' | 'low' | 'mid' | 'high' | 'highest', string>; text: Record<'on' | 'variant' | 'dim' | 'outline' | 'outlineVariant', string>; accent: string; second: string; danger: string } {
  const keep = (h: string) => allowedHex(h).hex;
  const bg = uniq(p.bg.map((x) => hexOf(x))).map(keep); const ink = uniq(p.ink.map((x) => hexOf(x))).map(keep);
  const canvas = bg[0] ?? (p.light ? '#f7f8fa' : '#121314');
  const light = p.light ?? lum(canvas) > 0.4;
  // (The grounds after the canvas, from the nearest to it onward; missing ones stepped from what there is.)
  const pool = bg.slice(1).filter((x) => x !== canvas).sort((a, b) => (light ? lum(b) - lum(a) : lum(a) - lum(b)));
  const [low, mid, high] = pool.length >= 3 ? pool : pool.length === 2 ? [pool[0], pool[1], toward(pool[1], light, 0.06)]
    : pool.length === 1 ? [mixHex(canvas, pool[0], 0.34), mixHex(canvas, pool[0], 0.67), pool[0]] : [toward(canvas, light, 0.04), toward(canvas, light, 0.08), toward(canvas, light, 0.13)];
  const on = ink[0] ?? (light ? '#141418' : '#f0f0f5');
  const variant = ink[1] ?? mixHex(on, canvas, 0.25); const dim = ink[2] ?? mixHex(on, canvas, 0.45);
  const edge = keep(hexOf(p.edge ?? '') ?? mixHex(canvas, on, 0.3));
  let accent = keep(hexOf(p.accent ?? '') ?? on); const alt = p.accentAlt ? keep(hexOf(p.accentAlt) ?? accent) : null;
  if (chroma(accent) < 0.03 && alt && chroma(alt) > chroma(accent)) accent = alt;
  const second = alt && alt !== accent ? alt : mixHex(accent, on, 0.35);
  const d = hexOf(p.danger ?? ''); const danger = d && redHue(d) ? d : light ? '#dc2626' : '#ef5a5a';
  return { mode: light ? 'light' : 'dark', surfaces: { ground: canvas, lowest: away(canvas, light, 0.3), low, mid, high, highest: toward(high, light, 0.06) },
    text: { on, variant, dim, outline: mixHex(edge, on, 0.35), outlineVariant: edge }, accent, second, danger };
}

/** A palette as a theme of the reader's own: one mode (the palette's), opaque, a solid ground. */
export function paletteTheme(p: Palette, darkTone: DarkTone): MyTheme {
  const x = projectMode(p); const my = fromBase(themeById('frost'), darkTone, (p.name || 'Theme').slice(0, 60));
  const other: Mode = x.mode === 'dark' ? 'light' : 'dark'; delete my[other]; my.force = x.mode; my.accent = 'theme';
  const v = my[x.mode] ?? fromBase(themeById('frost'), darkTone, '')[x.mode]!; my[x.mode] = v;
  v.surfaces = x.surfaces; v.text = x.text; v.accent = x.accent; v.accent2 = x.second;
  v.roles = rolesFrom({ accent: x.accent, second: x.second, dark: x.mode === 'dark', ground: x.surfaces.ground, surface: x.surfaces.low, text: x.text.on, muted: x.text.dim });
  v.tint = x.surfaces.low; v.strength = 0.96; v.blur = 0; v.sat = 1; v.sheen = 0; v.edge = x.mode === 'dark' ? 0.06 : 0.3;
  v.bg = { kind: 'solid', colors: [v.roles.primaryContainer, v.roles.tertiaryContainer, v.roles.secondaryContainer].map((c) => c.slice(0, 7)) as [string, string, string], solid: x.surfaces.ground, veil: 0.2, picBlur: 0 };
  return my;
}
