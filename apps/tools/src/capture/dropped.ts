// A file dropped on the window (Capture's section, the GIF section): where it is on this computer. A dropped file carries
// no path in the app's window, so it is found by its name and size — among the downloads, then the computer's file index.
// And episodes dropped on another page, waiting for the Capture section to open and take them (ui/dropAreas.ts).
import { downloadVideos } from './live';

/** Its own path when the window gives one, else the download or the file index entry of the same name and size. */
export async function pathOfDropped(f: File): Promise<string | null> {
  const own = (f as File & { path?: string }).path; if (own) return own;
  const d = window.kurokawaTools as unknown as { pathForFile?(f: File): string | Promise<string>; fileSearch?(o: { text: string; sizeMin?: number; sizeMax?: number; limit?: number }): Promise<{ hits?: { path: string; size: number; name: string }[] }> } | undefined;
  try { const p = await d?.pathForFile?.(f); if (p) return p; } catch { /* none */ }
  try { const hit = (await downloadVideos()).find((v) => v.name === f.name); if (hit) return hit.path; } catch { /* none */ }
  try { const r = await d?.fileSearch?.({ text: f.name, sizeMin: f.size, sizeMax: f.size, limit: 5 }); const hit = r?.hits?.find((x) => x.name === f.name && (!x.size || x.size === f.size)); if (hit) return hit.path; } catch { /* none */ }
  return null;
}
let waiting: File[] = [];
export const CAP_FILES = 'kt:cap-files';
/** Files for Capture: taken by the section when it opens, or at once by the one open. */
export function handToCapture(fs: File[]): void { waiting = fs; window.dispatchEvent(new Event(CAP_FILES)); }
export const takeHanded = (): File[] => waiting.splice(0);
