// Subtitle files beside a video, as REX Player loads them (SubtitleOps.kt autoloadLocalSubtitles / isSubtitleFile,
// autoloadNetworkSubtitles, shouldSkipNetworkSubtitleAutoload): every file whose name starts with the video's and whose
// extension is a subtitle one. The page reads the text formats it knows (SRT, ASS/SSA, WebVTT); every other — Blu-ray
// .sup, DVD .idx (its .sub beside it), TTML, SAMI, LRC… — goes to mpv by its path, which reads them itself. Beside a
// video played from a direct web address, the usual names are tried at the same address. Pure (tests/rexsubs.cjs).
import { safeDecode } from '../safeDecode';

/** REX's list of subtitle extensions. */
export const SIDECAR_EXT = ['srt', 'vtt', 'ass', 'ssa', 'sub', 'idx', 'sup', 'xml', 'ttml', 'dfxp', 'itt', 'ebu', 'imsc', 'usf', 'sbv', 'srv1', 'srv2', 'srv3', 'json', 'sami', 'smi', 'mpl', 'pjs', 'stl', 'rt', 'psb', 'cap', 'scc', 'vttx', 'lrc', 'krc', 'txt', 'pgs'];
/** The ones the page reads and draws itself. */
const PAGE_EXT = new Set(['srt', 'ass', 'ssa', 'vtt']);
const extOf = (p: string): string => { const n = p.split(/[\\/]/).pop() ?? p; const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i + 1).toLowerCase() : ''; };
export const isSidecarSub = (p: string): boolean => SIDECAR_EXT.includes(extOf(p));
/** A picture subtitle (Blu-ray PGS, DVD VobSub): mpv only. */
export const isPictureSidecar = (p: string): boolean => /^(sup|idx|pgs)$/.test(extOf(p));

/** The files beside `video` (files.ts siblingFiles: already those whose name starts with the video's) split into
 *  those the page reads and those handed to mpv (none without mpv: the page cannot draw them). A VobSub pair goes
 *  as its .idx, which brings its .sub; a .sub alone (MicroDVD, SubViewer) goes to mpv as it is. */
export function sidecarPlan(video: string, files: string[], hasMpv: boolean, max = 8): { page: string[]; mpv: string[] } {
  // (Those found are already the video's: the same name beside it, or saved for it in its show's Subtitles folder.)
  const mine = files.filter((f) => f !== video && isSidecarSub(f));
  const idx = new Set(mine.filter((f) => extOf(f) === 'idx').map((f) => f.replace(/\.[^.]+$/, '').toLowerCase()));
  const page: string[] = []; const mpv: string[] = [];
  for (const f of mine) {
    const e = extOf(f);
    if (PAGE_EXT.has(e)) { page.push(f); continue; }
    if (e === 'sub' && idx.has(f.replace(/\.[^.]+$/, '').toLowerCase())) continue;
    if (hasMpv) mpv.push(f);
  }
  return { page: page.slice(0, max), mpv: mpv.slice(0, max) };
}

const VIDEO_PATH = /\.(mkv|mp4|m4v|webm|avi|mov|wmv|flv|ts|m2ts|mts|mpg|mpeg|ogv|3gp)$/i;
const SITES = /(^|\.)(youtube\.com|youtu\.be|googlevideo\.com|twitch\.tv|vimeo\.com|dailymotion\.com|facebook\.com|tiktok\.com|instagram\.com|twitter\.com|x\.com)$/i;
/** REX's rule: no sidecar subtitles for a site's video (YouTube and the like), an address that is not a media file's,
 *  a playlist, or a stream with no name of its own. */
export function skipNetworkSidecars(url: string, name: string): boolean {
  let u: URL; try { u = new URL(url); } catch { return true; }
  if (!/^https?:$/.test(u.protocol)) return true;
  const n = name.trim().toLowerCase();
  if (/\.m3u8?$/i.test(u.pathname) || /\.m3u8?$/.test(n)) return true;
  if (!n || n === 'network stream') return true;
  if (SITES.test(u.hostname)) return true;
  return !VIDEO_PATH.test(safeDecode(u.pathname));
}
/** The addresses tried beside a direct media address: the same folder, the video's name, each usual extension (the
 *  .sub only for mpv). The address's query is not carried: it signs the video, not another file. */
export function networkSidecars(url: string, name: string, hasMpv: boolean): { url: string; name: string; mpvOnly: boolean }[] {
  if (skipNetworkSidecars(url, name)) return [];
  const u = new URL(url); const path = u.pathname; const cut = path.lastIndexOf('/'); if (cut < 0) return [];
  const file = safeDecode(path.slice(cut + 1)); const stem = file.replace(/\.[^.]+$/, ''); if (!stem) return [];
  const dir = `${u.origin}${path.slice(0, cut + 1)}`;
  return (['srt', 'ass', 'ssa', 'vtt', 'sub'] as const).filter((e) => e !== 'sub' || hasMpv).map((e) => ({ url: `${dir}${encodeURIComponent(`${stem}.${e}`)}`, name: `${stem}.${e}`, mpvOnly: e === 'sub' }));
}

/** (REX autoloadNetworkFileSubtitles) Of a network storage's folder listing, the subtitle files of `videoName`: the
 *  same name at the start and a subtitle extension. */
export function sidecarsAmong<T extends { name: string; dir: boolean }>(videoName: string, entries: T[], max = 8): T[] {
  const stem = videoName.replace(/\.[^.]+$/, '').toLowerCase(); if (!stem) return [];
  return entries.filter((e) => !e.dir && e.name !== videoName && isSidecarSub(e.name) && e.name.toLowerCase().startsWith(stem)).slice(0, max);
}

/** (REX) A network video's subtitle files fetched at once, each handed to `add` as it arrives; resolves when all are in
 *  or after `waitMs` (the listing counted too), whichever is first — the video opens then, the slower ones still
 *  arriving (views/files.ts remoteSidecars). Never rejects: a file that fails is left out. */
export async function fetchSidecars<T>(list: () => Promise<T[]>, fetchOne: (x: T, i: number) => Promise<string>, add: (paths: string[]) => void, waitMs: number): Promise<void> {
  const all = (async () => { try { const subs = await list(); await Promise.all(subs.map(async (x, i) => { try { add([await fetchOne(x, i)]); } catch { /* one missing */ } })); } catch { /* not listed */ } })();
  let tm: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([all, new Promise<void>((ok) => { tm = setTimeout(ok, waitMs); })]); clearTimeout(tm);
}

/* ---------- the phone's own file picker (subPicker.ts) ---------- */
export type PickEntry = { name: string; path: string; dir: boolean; size: number; mtime: number };
export const dirOf = (p: string): string => p.replace(/\/[^/]*$/, '') || '/';
const stemOf = (p: string): string => (p.split('/').pop() ?? p).replace(/\.[^.]+$/, '').toLowerCase();
/** Where the picker opens (pure; tests/rexsubs.cjs). */
export function pickerStart(o: { atVideo: boolean; folder: string; last: string }, videoPath: string | undefined, firstRoot: string): string {
  if (o.atVideo && videoPath && videoPath.startsWith('/')) return dirOf(videoPath);
  return o.folder || o.last || firstRoot;
}
/** The folder's rows: folders first, then the subtitle files — those matching the video's name first. */
export function pickerRows(entries: PickEntry[], videoPath?: string): (PickEntry & { match: boolean })[] {
  const stem = videoPath ? stemOf(videoPath) : '';
  const dirs = entries.filter((e) => e.dir && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const files = entries.filter((e) => !e.dir && (isSidecarSub(e.name) || /\.(zip|gz)$/i.test(e.name))).map((e) => ({ ...e, match: !!stem && e.name.toLowerCase().startsWith(stem) }));
  files.sort((a, b) => Number(b.match) - Number(a.match) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return [...dirs.map((d) => ({ ...d, match: false })), ...files];
}

