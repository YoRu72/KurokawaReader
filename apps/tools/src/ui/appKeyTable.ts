// The app's own keys on a computer (outside the player): one table — each action, its default keys and the reader's
// own (kept on this device, «kt.app.keys») —, read by ui/pcKeys.ts and listed in Settings → Shortcuts beside the
// player's. Combos are written as the player's are (player/keyTable.ts). «goPlace» holds a modifier and any digit 1–9
// (written «Ctrl+Digit»): the place of the menu by its number. Pure: tested alone.
import { comboLabel } from '../player/keyTable';

export interface AppAction { id: string; label: string; keys: string[] }
export const APP_ACTIONS: AppAction[] = [
  { id: 'focusSearch', label: 'akFocusSearch', keys: ['Slash'] },
  { id: 'commandBox', label: 'akCommandBox', keys: ['Ctrl+KeyK'] },
  { id: 'showKeys', label: 'akShowKeys', keys: ['Shift+Slash'] },
  { id: 'openSearch', label: 'akOpenSearch', keys: ['Ctrl+Shift+KeyK'] },
  { id: 'openSettings', label: 'akOpenSettings', keys: ['Ctrl+Comma'] },
  { id: 'nextPlace', label: 'akNextPlace', keys: ['Ctrl+Tab'] },
  { id: 'prevPlace', label: 'akPrevPlace', keys: ['Ctrl+Shift+Tab'] },
  { id: 'goPlace', label: 'akGoPlace', keys: ['Ctrl+Digit'] },
  { id: 'fullscreen', label: 'akFullscreen', keys: ['F11'] },
  { id: 'scaleUp', label: 'akScaleUp', keys: ['Ctrl+Equal', 'Ctrl+Shift+Equal', 'Ctrl+NumpadAdd'] },
  { id: 'scaleDown', label: 'akScaleDown', keys: ['Ctrl+Minus', 'Ctrl+NumpadSubtract'] },
  { id: 'scaleReset', label: 'akScaleReset', keys: ['Ctrl+Digit0'] },
];
export const APP_STORE = 'kt.app.keys';
export type AppCustom = Partial<Record<string, string[]>>;

/** A combo as goPlace takes it: a digit 1–9 with its modifiers becomes «modifiers+Digit». */
export const placeForm = (c: string): string => c.replace(/Digit[1-9]$/, 'Digit');
/** The keys the app or the system keep (a string key of the app's), whatever the action. */
export function appReserved(c: string, id?: string): string | null {
  if (/^Alt\+F4$/.test(c) || /^Ctrl\+(KeyW|KeyQ|KeyN|Shift\+KeyN)$/.test(c)) return 'scReservedSystem';
  if (/^Ctrl\+(KeyZ|KeyY|Shift\+KeyZ|KeyC|KeyV|KeyX|KeyA)$/.test(c)) return 'scReservedUndo';
  if (c === 'Escape' || c === 'Enter' || c === 'Backspace' || c === 'Tab' || c === 'Shift+Tab' || c === 'F5' || c === 'Ctrl+KeyR' || c === 'Ctrl+KeyF' || c === 'Alt+ArrowLeft') return 'scReservedApp';
  // (A key with no modifier would be typed into every list's own type-to-find: «/» and «?» are the two allowed.)
  if (!/^(Ctrl|Alt)\+/.test(c) && !/^F([1-9]|1[0-9]|2[0-4])$/.test(c) && !/^Shift\+F/.test(c) && c !== 'Slash' && c !== 'Shift+Slash') return 'akNeedsMod';
  if (id === 'goPlace' && !/Digit$/.test(c)) return 'akNeedsDigit';
  if (id !== 'goPlace' && /Digit$/.test(c)) return 'akNeedsMod';
  return null;
}
export function appKeysOf(custom: AppCustom = {}): Record<string, string[]> {
  const taken = new Set(Object.values(custom).flatMap((ks) => ks ?? []));
  const out: Record<string, string[]> = {}; for (const a of APP_ACTIONS) out[a.id] = custom[a.id] ?? a.keys.filter((k) => !taken.has(k)); return out;
}
export function appCollisions(custom: AppCustom = {}): Record<string, string[]> {
  const taken = new Set(Object.values(custom).flatMap((ks) => ks ?? [])); const out: Record<string, string[]> = {};
  for (const a of APP_ACTIONS) { if (custom[a.id]) continue; const lost = a.keys.filter((k) => taken.has(k)); if (lost.length) out[a.id] = lost; }
  return out;
}
/** The action a key runs (and, for goPlace, the place's number 1–9). */
export function appActionFor(c: string | null, custom: AppCustom = {}): { id: string; n?: number } | null {
  if (!c) return null; const t = appKeysOf(custom);
  for (const a of APP_ACTIONS) if (a.id !== 'goPlace' && t[a.id].includes(c)) return { id: a.id };
  const d = /Digit([1-9])$/.exec(c); if (d && t.goPlace.includes(placeForm(c))) return { id: 'goPlace', n: Number(d[1]) };
  return null;
}
/** Whether two combos are pressed the same: «Ctrl+Digit» (goPlace's) is any of Ctrl+1–9. */
const sameKey = (a: string, b: string): boolean => a === b || (/Digit[1-9]$/.test(a) && placeForm(a) === b) || (/Digit[1-9]$/.test(b) && placeForm(b) === a);
export function appUsedBy(c: string, custom: AppCustom, except?: string): string | null { const t = appKeysOf(custom); for (const a of APP_ACTIONS) if (a.id !== except && t[a.id].some((k) => sameKey(k, c))) return a.id; return null; }
export function appRebind(custom: AppCustom, id: string, c0: string, slot = 0): { custom: AppCustom; conflict?: string; reserved?: string } {
  const c = id === 'goPlace' ? placeForm(c0) : c0;
  const why = appReserved(c, id); if (why) return { custom, reserved: why };
  const other = appUsedBy(c, custom, id); if (other) return { custom, conflict: other };
  const cur = [...appKeysOf(custom)[id]]; if (slot < cur.length) cur[slot] = c; else cur.push(c);
  return { custom: { ...custom, [id]: [...new Set(cur)] } };
}
export function appSwap(custom: AppCustom, id: string, c: string, slot: number, other: string): AppCustom {
  const t = appKeysOf(custom); const mine = [...t[id]]; const old = mine[slot]; // (The key handed over only where the other action may take it: goPlace's «Ctrl+Digit» is no single key's.)
  const theirs = t[other].map((k) => (sameKey(k, c) ? old : k)).filter((k): k is string => !!k && !appReserved(other === 'goPlace' ? placeForm(k) : k, other)).map((k) => (other === 'goPlace' ? placeForm(k) : k));
  if (slot < mine.length) mine[slot] = c; else mine.push(c);
  return { ...custom, [id]: [...new Set(mine)], [other]: [...new Set(theirs)] };
}
export function appClearKey(custom: AppCustom, id: string, slot: number): AppCustom { const cur = [...appKeysOf(custom)[id]]; cur.splice(slot, 1); return { ...custom, [id]: cur }; }
export function appResetKey(custom: AppCustom, id: string): AppCustom { const n = { ...custom }; delete n[id]; return n; }
export function loadAppKeys(): AppCustom { try { const v = JSON.parse(localStorage.getItem(APP_STORE) || '{}') as AppCustom; return v && typeof v === 'object' ? v : {}; } catch { return {}; } }
export function saveAppKeys(c: AppCustom): void { try { if (Object.keys(c).length) localStorage.setItem(APP_STORE, JSON.stringify(c)); else localStorage.removeItem(APP_STORE); } catch { /* private */ } }
/** A combo as read: «Ctrl+1–9» for goPlace's. */
export const appComboLabel = (c: string): string => (/Digit$/.test(c) ? `${c === 'Digit' ? '' : comboLabel(c.replace(/\+?Digit$/, '')) + '+'}1–9` : comboLabel(c));

/** The sizes of Settings → Appearance → Interface size, in order; one step up or down from `cur` (0: back to 100). */
export const SCALES = [75, 85, 90, 100, 110, 125];
export function scaleStep(cur: number, dir: 1 | -1 | 0): number {
  if (dir === 0) return 100;
  const i = SCALES.findIndex((v) => v >= cur); const at = i < 0 ? SCALES.length - 1 : SCALES[i] === cur ? i : dir > 0 ? i - 1 : i;
  return SCALES[Math.max(0, Math.min(SCALES.length - 1, at + dir))];
}
