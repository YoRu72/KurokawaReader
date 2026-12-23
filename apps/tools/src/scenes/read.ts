// An episode's subtitles read for the scene search: the files beside it, else its own text tracks (all of them written out
// by one run of ffmpeg, the reader's languages first), and one small picture of a scene when it is on screen.
import { getSettings } from '../settings';
import { siblingFiles, readLocal } from '../player/files';
import { sidecarPlan } from '../player/sidecarSubs';
import { decodeSubtitle, langOfTrack, parseCues, sniffFormat } from '../player/subs';
import { captureIO } from '../capture/io';
import { trackOf, type SceneTrack } from './text';
import { getPic, putPic } from './store';

const TEXT: Record<string, 'srt' | 'ass'> = { subrip: 'srt', srt: 'srt', ass: 'ass', ssa: 'ass', webvtt: 'srt', mov_text: 'srt', text: 'srt', tx3g: 'srt' };
const MAX_TRACKS = 3;
const readBytes = (b: Uint8Array, name: string, lang?: string): SceneTrack | null => { const text = decodeSubtitle(b); const tr = trackOf(parseCues(text, sniffFormat(name, text)), name, lang); return tr.text.length ? tr : null; };
/** The reader's languages first, then in the file's order; one track a language. */
export function chooseTracks<T extends { lang?: string; name: string }>(list: T[], langs: string[], max = MAX_TRACKS): (T & { code?: string })[] {
  const rank = (c?: string) => { const i = c ? langs.indexOf(c) : -1; return i < 0 ? 99 : i; }; const got = new Set<string>();
  return list.map((x, i) => ({ ...x, code: langOfTrack(x), i })).filter((x) => !/\b(signs?|songs?|forced)\b/i.test(x.name)).sort((a, b) => rank(a.code) - rank(b.code) || a.i - b.i)
    .filter((x) => { const k = x.code ?? `?${x.i}`; if (got.has(k)) return false; got.add(k); return true; }).slice(0, max);
}
/** How many subtitle files the page can read stand beside it. */
export const sidesOf = async (path: string): Promise<number> => sidecarPlan(path, await siblingFiles(path).catch(() => []), false, 99).page.length;
/** Every line of the episode's subtitles; [] when it has none that can be read. */
export async function readEpisode(path: string, id: string): Promise<SceneTrack[]> {
  const langs = getSettings().subLangs ?? []; const out: SceneTrack[] = [];
  const beside = sidecarPlan(path, await siblingFiles(path).catch(() => []), false).page.map((p) => ({ path: p, name: p.split(/[\\/]/).pop() ?? p }));
  for (const f of chooseTracks(beside, langs)) { const b = await readLocal(f.path).catch(() => null); const tr = b && readBytes(b, f.name, f.code); if (tr) out.push(tr); }
  if (out.length && (!langs[0] || out.some((x) => x.lang === langs[0]))) return out;
  const io = captureIO(); if (io.kind === 'web') return out;
  const probe = await io.probe(path); const have = new Set(out.map((x) => x.lang));
  const subs = chooseTracks(probe.subs.filter((s) => TEXT[s.codec]).map((s) => ({ ...s, name: s.title ?? '' })), langs).filter((s) => !s.code || !have.has(s.code)).slice(0, MAX_TRACKS - out.length);
  if (!subs.length) return out;
  const files: string[] = [];
  try {
    const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-i', path];
    for (const [k, s] of subs.entries()) { const ext = TEXT[s.codec]; const f = await io.temp(`scene-${id}-${k}.${ext}`, ''); files.push(f); args.push('-map', `0:${s.index}`, '-c:s', ext, '-f', ext, f); }
    const r = await io.ff(args, `scene-${id}`); if (r.code !== 0) throw new Error(/pack:ffmpeg/.test(r.log) ? 'pack:ffmpeg' : 'ffmpeg');
    for (const [k, s] of subs.entries()) { const b = await io.read(files[k]); const tr = b && readBytes(b, `x.${TEXT[s.codec]}`, s.code); if (tr) out.push({ ...tr, name: s.name || s.code || '' }); }
  } finally { for (const f of files) await io.remove(f).catch(() => undefined); }
  return out;
}

/* ---------- the pictures: one at a time, those on screen first (the newest asked for) ---------- */
const queue: { key: string; path: string; t: number; done: (u: string | null) => void; wanted: () => boolean }[] = []; let busy = false; const live = new Map<string, string>(); let n = 0;
const WIDTH = 320;
export function picOf(path: string, t: number, wanted: () => boolean): Promise<string | null> {
  const key = `${path}|${Math.round(t * 10)}`; const had = live.get(key); if (had) return Promise.resolve(had);
  return new Promise((done) => { queue.unshift({ key, path, t, done, wanted }); void run(); });
}
async function run(): Promise<void> {
  if (busy) return; busy = true;
  try {
    for (let j = queue.shift(); j; j = queue.shift()) {
      if (!j.wanted()) { j.done(null); continue; }
      let blob = await getPic(j.key);
      if (!blob) { try { const io = captureIO(); const src = io.kind === 'web' ? await import('../player/files').then((m) => m.localFileUrl(j!.path)) ?? j.path : j.path; const r = await io.frame(src, j.t, { width: WIDTH, format: 'jpg', quality: 70, tile: WIDTH }, `scn${++n}`); const b = r.tile ?? r.bytes; if (b && b.length > 200) { blob = new Blob([b as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }); void putPic(j.key, blob); } } catch { /* no picture: the cover stays */ } }
      const u = blob ? URL.createObjectURL(blob) : null; if (u) live.set(j.key, u); j.done(u);
    }
  } finally { busy = false; }
}
/** The page left: nothing more is asked, the addresses let go. */
export function stopPics(): void { for (const j of queue.splice(0)) j.done(null); for (const u of live.values()) URL.revokeObjectURL(u); live.clear(); }

/* ---------- a scene found: a clip, a GIF ---------- */
/** The viewer's subtitle style as a burnt subtitle takes it (player.ts subLookNow, outside the player). */
export async function styleNow(): Promise<import('../player/clipArgs').SubStyle> {
  const [{ getPrefs }, { subPrefs }, FR] = await Promise.all([import('../player/prefs'), import('../player/subPrefs'), import('../player/fontResolve')]);
  const P = getPrefs(); const sp = subPrefs(); const fam = P.subFont || FR.DEFAULT_SUB_FONT; let cell: number | undefined;
  try { const C = await import('../player/clipArgs'); const b = fam === FR.UTHMAN_SUB_FONT ? await (await import('../player/fontSources')).bundledFileBytes() : (await (await import('../player/fonts')).fontFiles([fam]))[fam]; cell = (b && C.fontCell(b)) || undefined; } catch { /* the usual face's, then */ }
  return { font: fam, size: P.subSize, color: P.subColor, outline: P.subOutline, outlineWidth: P.subOutlineWidth, bold: P.subBold, italic: P.subItalic, pos: P.subPos, background: P.subBackground, bgOpacity: P.subBgOpacity / 100, opacity: (P.subOpacity ?? 100) / 100, boxColor: P.subBoxColor, colorAlpha: (P.subColorAlpha ?? 255) / 255, outlineAlpha: (P.subOutlineAlpha ?? 255) / 255, align: 'center', spacing: sp.spacing, by: 'page', cell, assMode: sp.assMode };
}
