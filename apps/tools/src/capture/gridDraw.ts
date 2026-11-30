// Capture — the contact sheet drawn (the page's canvas): the tiles in the layout grid.ts made, each with its time
// in a corner when asked, the header line, the strip of dominant colours; one picture per sheet.
import { layoutGrid, labelRect, gridColour, type GridOptions } from './grid';

export interface GridItem { image: Uint8Array | Blob; label?: string; color?: [number, number, number] }
const light = (hex: string) => { const m = /^#?(..)(..)(..)/.exec(hex); if (!m) return false; const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16)); return 0.299 * r + 0.587 * g + 0.114 * b > 150; };
const rr = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); if (r > 0 && 'roundRect' in g) (g as CanvasRenderingContext2D & { roundRect(x: number, y: number, w: number, h: number, r: number): void }).roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };

/** The sheets as encoded pictures. `aspect`: the pictures' width / height. */
export async function drawGrid(items: GridItem[], aspect: number, o: GridOptions, header: string): Promise<{ bytes: Uint8Array; width: number; height: number }[]> {
  const sheets = layoutGrid(items.length, aspect, o); const bg = gridColour(o.background); const ink = light(bg) ? '#14171a' : '#f1f3f5'; const out: { bytes: Uint8Array; width: number; height: number }[] = [];
  for (const sh of sheets) {
    const c = document.createElement('canvas'); c.width = sh.width; c.height = sh.height; const g = c.getContext('2d')!;
    g.fillStyle = bg; g.fillRect(0, 0, sh.width, sh.height);
    if (sh.header) { g.fillStyle = ink; g.font = `600 ${Math.round(sh.header.h * 0.42)}px system-ui, 'KT Uthman', sans-serif`; g.textBaseline = 'middle'; g.direction = 'ltr'; g.textAlign = 'left'; g.fillText(header, sh.header.x, sh.header.y + sh.header.h / 2, sh.header.w); }
    for (const tl of sh.tiles) {
      const it = items[tl.index]; const bmp = await createImageBitmap(it.image instanceof Blob ? it.image : new Blob([it.image as Uint8Array<ArrayBuffer>]));
      g.save(); rr(g, tl.x, tl.y, tl.w, tl.h, o.radius); g.clip();
      // (A picture of another shape filled into the tile, its middle kept.)
      const ar = bmp.width / bmp.height; let sw = bmp.width, sh2 = bmp.height, sx = 0, sy = 0; if (ar > tl.w / tl.h) { sw = bmp.height * (tl.w / tl.h); sx = (bmp.width - sw) / 2; } else { sh2 = bmp.width / (tl.w / tl.h); sy = (bmp.height - sh2) / 2; }
      g.drawImage(bmp, sx, sy, sw, sh2, tl.x, tl.y, tl.w, tl.h); bmp.close(); g.restore();
      if (o.labels && it.label) {
        const fs = Math.max(10, Math.round((tl.h * o.labelSize) / 100)); g.font = `600 ${fs}px system-ui, sans-serif`; const r = labelRect(tl, o.labelPos, o.labelSize, g.measureText(it.label).width);
        g.fillStyle = 'rgba(0,0,0,.62)'; rr(g, r.x, r.y, r.w, r.h, Math.min(8, r.h / 2)); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(it.label, r.x + r.w / 2, r.y + r.h / 2 + 1);
      }
    }
    if (sh.palette) { const cs = sh.tiles.map((x) => items[x.index].color).filter((x): x is [number, number, number] => !!x); const w = sh.palette.w / Math.max(1, cs.length); cs.forEach((col, i) => { g.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; g.fillRect(Math.round(sh.palette!.x + i * w), sh.palette!.y, Math.ceil(w), sh.palette!.h); }); }
    const type = o.format === 'png' ? 'image/png' : o.format === 'webp' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, type, o.quality / 100)); if (!blob) throw new Error('encode');
    out.push({ bytes: new Uint8Array(await blob.arrayBuffer()), width: sh.width, height: sh.height }); c.width = c.height = 0;
  }
  return out;
}
