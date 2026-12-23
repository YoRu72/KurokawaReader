// A page of a chapter made small: on the page between two chapters (readerBetween.ts) and in a chapter's preview (peek.ts).
async function decoded(b: Blob, width: number): Promise<{ from: CanvasImageSource; w: number; h: number; done: () => void }> {
  if (typeof createImageBitmap === 'function') try { const m = await createImageBitmap(b, { resizeWidth: width, resizeQuality: 'medium' }); return { from: m, w: m.width, h: m.height, done: () => m.close() }; } catch { /* a kind it does not take: as a picture of the page */ }
  const u = URL.createObjectURL(b), i = new Image(); i.src = u; try { await i.decode(); } catch (e) { URL.revokeObjectURL(u); throw e; } return { from: i, w: i.naturalWidth, h: i.naturalHeight, done: () => URL.revokeObjectURL(u) };
}
/** Of a page much higher than wide (a strip) only its beginning. Null: it is no picture. */
export async function pageThumb(b: Blob, width = 260): Promise<HTMLCanvasElement | null> {
  try { const m = await decoded(b, width); if (!m.w || !m.h) { m.done(); return null; } const c = document.createElement('canvas'), h = Math.round((width * m.h) / m.w); c.width = width; c.height = Math.max(1, Math.min(h, Math.round(width * 1.6))); c.getContext('2d')!.drawImage(m.from, 0, 0, width, h); m.done(); return c; } catch { return null; }
}
