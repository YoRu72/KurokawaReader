// Capture — the contact sheet's geometry (pure): columns × rows or columns and as many rows as needed, the gap, the
// outer margin, the header band (show · episode · resolution · runtime · file name), the optional strip of dominant
// colours, each tile's time label, the output width; a long batch split into several sheets. Also used by the
// stand-alone grid tool (CP2) for any list of pictures. The drawing itself is gridDraw.ts.
export type LabelPos = 'tl' | 'tr' | 'bl' | 'br';
export interface GridOptions {
  cols: number;
  /** Rows per sheet; 0 = as many as needed (up to `maxRows`, then another sheet). */
  rows: number;
  maxRows: number;
  gap: number; margin: number; radius: number;
  /** A theme-safe colour name or a custom #rrggbb. */
  background: string;
  labels: boolean; labelPos: LabelPos; /** Label text height, percent of the tile's height. */ labelSize: number;
  header: boolean; palette: boolean;
  /** The sheet's width in pixels. */
  width: number;
  format: 'png' | 'jpg' | 'webp'; quality: number;
}
export type GridPreset = 'storyboard' | 'compact' | 'strip';
export const GRID_PRESETS: Record<GridPreset, GridOptions> = {
  storyboard: { cols: 3, rows: 0, maxRows: 8, gap: 12, margin: 24, radius: 8, background: 'ink', labels: true, labelPos: 'bl', labelSize: 7, header: true, palette: true, width: 1920, format: 'jpg', quality: 90 },
  compact: { cols: 5, rows: 0, maxRows: 10, gap: 2, margin: 0, radius: 0, background: 'black', labels: false, labelPos: 'br', labelSize: 6, header: false, palette: false, width: 1920, format: 'jpg', quality: 88 },
  strip: { cols: 1, rows: 0, maxRows: 12, gap: 8, margin: 12, radius: 12, background: 'ink', labels: true, labelPos: 'tl', labelSize: 6, header: true, palette: false, width: 1080, format: 'jpg', quality: 88 },
};
/** The background choices that read well in light and dark (no yellow, amber or orange). */
export const GRID_BACKGROUNDS: Record<string, string> = { ink: '#101317', black: '#000000', slate: '#263238', white: '#ffffff', paper: '#f3f4f6', teal: '#00363a', violet: '#21184a' };
export const gridColour = (bg: string): string => GRID_BACKGROUNDS[bg] ?? (/^#[0-9a-f]{6}$/i.test(bg) ? bg : GRID_BACKGROUNDS.ink);

export interface Rect { x: number; y: number; w: number; h: number }
export interface Sheet { width: number; height: number; header: Rect | null; palette: Rect | null; tiles: (Rect & { index: number })[] }

/** The sheets for `n` pictures of aspect `aspect` (width / height). */
export function layoutGrid(n: number, aspect: number, o: GridOptions): Sheet[] {
  const cols = Math.max(1, Math.min(12, Math.floor(o.cols) || 1)); const W = Math.max(160, Math.round(o.width)); const gap = Math.max(0, Math.round(o.gap)); const margin = Math.max(0, Math.round(o.margin));
  const tw = Math.max(16, Math.floor((W - 2 * margin - (cols - 1) * gap) / cols)); const th = Math.max(9, Math.round(tw / (aspect > 0 ? aspect : 16 / 9)));
  const perRows = o.rows > 0 ? Math.floor(o.rows) : Math.max(1, Math.floor(o.maxRows) || 8);
  const per = cols * perRows; const sheets: Sheet[] = [];
  const headH = o.header ? Math.max(48, Math.round(W * 0.04)) : 0; const palH = o.palette ? Math.max(14, Math.round(th * 0.12)) : 0;
  // (The tiles' block centred when the columns leave a few pixels over.)
  const used = cols * tw + (cols - 1) * gap; const x0 = Math.floor((W - used) / 2);
  for (let from = 0; from < Math.max(1, n); from += per) {
    const k = Math.min(per, n - from); const rows = o.rows > 0 ? perRows : Math.max(1, Math.ceil(k / cols));
    const top = margin + (headH ? headH + gap : 0);
    const tiles = Array.from({ length: Math.max(0, k) }, (_, j) => ({ index: from + j, x: x0 + (j % cols) * (tw + gap), y: top + Math.floor(j / cols) * (th + gap), w: tw, h: th }));
    const gridBottom = top + rows * th + (rows - 1) * gap;
    const palette = palH ? { x: x0, y: gridBottom + gap, w: used, h: palH } : null;
    const height = (palette ? palette.y + palette.h : gridBottom) + margin;
    sheets.push({ width: W, height, header: headH ? { x: x0, y: margin, w: used, h: headH } : null, palette, tiles });
    if (n <= 0) break;
  }
  return sheets;
}
/** A tile's label box (the time), in the corner asked for. */
export function labelRect(tile: Rect, pos: LabelPos, sizePct: number, textW: number): Rect {
  const h = Math.max(12, Math.round((tile.h * sizePct) / 100) + 8); const w = Math.min(tile.w - 8, Math.round(textW + h * 0.8)); const pad = Math.max(4, Math.round(tile.h * 0.03));
  return { x: pos.endsWith('l') ? tile.x + pad : tile.x + tile.w - pad - w, y: pos.startsWith('t') ? tile.y + pad : tile.y + tile.h - pad - h, w, h };
}
/** The header's line: show · episode · resolution · runtime · file name (the parts known). */
export function headerLine(o: { show?: string; ep?: string; width?: number; height?: number; duration?: number; file?: string }): string {
  const rt = o.duration ? (() => { const s = Math.round(o.duration); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; })() : '';
  return [o.show, o.ep ? `#${o.ep}` : '', o.width && o.height ? `${o.width}×${o.height}` : '', rt, o.file].filter((x) => x && String(x).trim()).join(' · ');
}
