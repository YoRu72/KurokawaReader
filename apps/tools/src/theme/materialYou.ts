// Material You: on Android 12 and later the app's accent taken from the phone's own colours (the system's accent,
// drawn from the wallpaper), kept as a custom accent so the start paints it with no wait, and read again at each start
// (a new wallpaper, a new colour). A colour in the yellow, amber or orange band is moved out of it (never used here).
import { getSettings, updateSettings } from '../settings';
import { ktPlugin } from '../native';

type Plug = { systemAccent?(): Promise<{ color?: string | null }> };
const plug = (): Plug | null => ktPlugin() as unknown as Plug | null;
/** Whether the phone gives its colours (Android 12+, the plugin with the method). */
export async function materialYouAvailable(): Promise<boolean> { const p = plug(); if (!p?.systemAccent) return false; try { return !!(await p.systemAccent()).color; } catch { return false; } }

function hsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16); const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; const d = mx - mn;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1)); let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360;
  return [hh, s * 100, l * 100];
}
function hex(hh: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l / 100 - 1)) * s / 100; const x = c * (1 - Math.abs(((hh / 60) % 2) - 1)); const m = l / 100 - c / 2;
  const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
/** `c` (#rrggbb) as the accent: a hue between orange-red and yellow-green (15°–75°) moved to the nearer side of it. */
export function safeAccent(c: string): string | null {
  if (!/^#[0-9a-f]{6}$/i.test(c)) return null;
  const [hh, s, l] = hsl(c.toLowerCase());
  if (s < 8 || hh < 15 || hh > 75) return c.toLowerCase();
  return hex(hh < 45 ? 355 : 95, s, l);
}

/** The phone's colour now → the accent (when the switch is on). */
export async function refreshMaterialYou(): Promise<void> {
  const s = getSettings(); if (!s.materialYou) return;
  const p = plug(); const got = p?.systemAccent ? await p.systemAccent().catch(() => null) : null; const c = got?.color ? safeAccent(got.color) : null;
  if (c && (s.accent !== 'custom' || s.accentCustom !== c)) updateSettings({ accent: 'custom', accentCustom: c });
}
/** The switch: on → the phone's colour taken (the accent in use kept, to give back); off → that accent given back. */
export async function setMaterialYou(on: boolean): Promise<boolean> {
  const s = getSettings();
  if (!on) { updateSettings({ materialYou: false, accent: s.accentPrev && s.accentPrev !== 'custom' ? s.accentPrev : 'graphite', accentPrev: undefined }); return true; }
  const p = plug(); const got = p?.systemAccent ? await p.systemAccent().catch(() => null) : null; const c = got?.color ? safeAccent(got.color) : null;
  if (!c) return false;
  updateSettings({ materialYou: true, accentPrev: s.materialYou ? s.accentPrev : s.accent, accent: 'custom', accentCustom: c });
  return true;
}
