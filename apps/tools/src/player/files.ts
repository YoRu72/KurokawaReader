// Local files for the player: a URL the <video> can read (the desktop's file://, the phone's stream server),
// and the files beside a video (subtitles of the same name).
import { ktPlugin } from '../native';
type Desk = { fileUrl?(p: string): Promise<string>; siblings?(p: string): Promise<string[]> };
type Plug = { localUrl?(o: { path: string }): Promise<{ url: string }>; siblings?(o: { path: string }): Promise<{ paths: string[] }> };
export async function localFileUrl(path: string): Promise<string | null> {
  const d = window.kurokawaTools as unknown as Desk | undefined; if (d?.fileUrl) return d.fileUrl(path);
  const p = ktPlugin() as unknown as Plug | null; if (p?.localUrl) return (await p.localUrl({ path })).url;
  return null;
}
/** An address the page itself can fetch a local file from: the web view's own way on a phone, the file's on a computer. */
export async function fileAddress(path: string): Promise<string | null> { const conv = window.Capacitor?.convertFileSrc; return conv && path.startsWith('/') ? conv.call(window.Capacitor, path) : localFileUrl(path); }
export async function siblingFiles(path: string): Promise<string[]> {
  const d = window.kurokawaTools as unknown as Desk | undefined; const p = ktPlugin() as unknown as Plug | null;
  const own = d?.siblings ? (await d.siblings(path).catch(() => [])) ?? [] : p?.siblings ? (await p.siblings({ path }).catch(() => ({ paths: [] }))).paths ?? [] : [];
  return [...own, ...(await subsFolderOf(path)), ...(fetchedBeside.get(path) ?? [])];
}
/** (REX) A video fetched from a network storage to be played: the subtitle files fetched beside it from its folder there
 *  (views/files.ts), found as if beside it. */
const fetchedBeside = new Map<string, string[]>();
export function addFetchedSiblings(video: string, subs: string[]): void {
  const was = fetchedBeside.get(video) ?? []; const more = subs.filter((x) => !was.includes(x)); if (!more.length) return;
  fetchedBeside.set(video, [...was, ...more]);
  // (One that arrives after the video opened: the player takes it then — subtitles.ts, kt-fetched-subs.)
  window.dispatchEvent(new CustomEvent('kt-fetched-subs', { detail: { video, subs: more } }));
}
/** (AN3-E) The subtitles saved for this video in its show's «Subtitles» folder (named after the video): found as if beside it. */
async function subsFolderOf(path: string): Promise<string[]> {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')); if (cut <= 0) return [];
  const dir = path.slice(0, cut); const sep = path[cut];
  try { const L = await import('../anime/library'); const { subsFor } = await import('../downloads/layout'); return subsFor(path, (await L.list(`${dir}${sep}Subtitles`)).filter((e) => !e.dir).map((e) => e.path)); } catch { return []; }
}
/** A local file's bytes: through the desktop bridge, or fetched from the phone's stream server. */
export async function readLocal(path: string): Promise<Uint8Array | null> {
  const d = window.kurokawaTools as (typeof window.kurokawaTools & { readFile?(p: string): Promise<ArrayBuffer> }) | undefined;
  if (d?.readFile) { try { return new Uint8Array(await d.readFile(path)); } catch { return null; } }
  const u = await localFileUrl(path); if (!u) return null; try { const r = await fetch(u); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; }
}
