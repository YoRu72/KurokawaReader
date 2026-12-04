// Capture on the web build: a run's zip handed over to be saved, and its pictures kept in memory (for this visit only)
// so the section can show them; a picture made again (swapped, nudged) kept the same way.
const urls = new Map<string, string>();
const mime = (n: string) => (/\.png$/i.test(n) ? 'image/png' : /\.webp$/i.test(n) ? 'image/webp' : /\.gif$/i.test(n) ? 'image/gif' : 'image/jpeg');
export const webUrl = (p: string): string | null => urls.get(p) ?? null;
export function putWeb(path: string, bytes: Uint8Array): void { const u = urls.get(path); if (u) URL.revokeObjectURL(u); urls.set(path, URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime(path) }))); }
export function dropWeb(path: string): void { const u = urls.get(path); if (u) URL.revokeObjectURL(u); urls.delete(path); }
export async function webBytes(path: string): Promise<Uint8Array | null> { const u = urls.get(path); if (!u) return null; return new Uint8Array(await (await fetch(u)).arrayBuffer()); }
/** The zip downloaded; its files named `web:<run>/<name>` and kept to be shown. */
export async function keepZip(run: string, res: { dir: string; files: string[]; count: number; zip?: Blob }, name: string, hand = true): Promise<{ dir: string; files: string[]; count: number }> {
  if (!res.zip) return res; const { unzipStore } = await import('./zip');
  const files = unzipStore(new Uint8Array(await res.zip.arrayBuffer())).map((f) => { const p = `web:${run}/${f.name}`; putWeb(p, f.bytes); return p; });
  // (Tools 0.25.1: auto-save off — kept in memory only, saved when the user asks.)
  if (hand) download(res.zip, `${name.replace(/\.[^.]+$/, '') || 'capture'}.zip`);
  return { dir: `web:${run}`, files, count: files.length };
}
export function download(b: Blob, name: string): void { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 8000); }
