// The subtitle panel's size (P8): 720 × 460 at first (three columns where another player has two), 420 × 320 at least, 920 × 720 at most, and never past the window
// (48 px kept across it, 120 px kept for the controls below it); the size the reader dragged kept on this device.
// The grip answers the arrows (24 px, 48 with Shift) and Home (back to the first size). Pure but for the storage.
export interface PanelSize { width: number; height: number }
export const DEFAULT_PANEL_SIZE: PanelSize = { width: 720, height: 460 };
const MIN_W = 420, MIN_H = 320, MAX_W = 920, MAX_H = 720, INLINE_MARGIN = 48, CONTROLS_SPACE = 120;
const KEY = 'kt.player.subPanelSize';
export function clampPanelSize(s: PanelSize, vp: PanelSize): PanelSize {
  const aw = Math.max(1, vp.width - INLINE_MARGIN), ah = Math.max(1, vp.height - CONTROLS_SPACE);
  const maxW = Math.min(MAX_W, aw), maxH = Math.min(MAX_H, ah); const minW = Math.min(MIN_W, maxW), minH = Math.min(MIN_H, maxH);
  return { width: Math.round(Math.min(maxW, Math.max(minW, s.width))), height: Math.round(Math.min(maxH, Math.max(minH, s.height))) };
}
/** The size a key asks for on the grip, or null for another key. */
export function keySize(s: PanelSize, key: string, shift: boolean): PanelSize | null {
  const st = shift ? 48 : 24;
  switch (key) {
    case 'ArrowLeft': return { ...s, width: s.width - st }; case 'ArrowRight': return { ...s, width: s.width + st };
    case 'ArrowUp': return { ...s, height: s.height + st }; case 'ArrowDown': return { ...s, height: s.height - st };
    case 'Home': return { ...DEFAULT_PANEL_SIZE }; default: return null;
  }
}
const vp = (): PanelSize => ({ width: window.innerWidth, height: window.innerHeight });
export function readPanelSize(): PanelSize {
  try { const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PanelSize> | null; if (typeof p?.width === 'number' && typeof p.height === 'number') return clampPanelSize({ width: p.width, height: p.height }, vp()); } catch { /* stale */ }
  return clampPanelSize(DEFAULT_PANEL_SIZE, vp());
}
export function savePanelSize(s: PanelSize): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ } }
export const fitPanelSize = (s: PanelSize): PanelSize => clampPanelSize(s, vp());
