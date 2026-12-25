// The subtitles inside a video file — a Matroska's SRT and ASS tracks, an MP4's text — for the browser's player,
// which cannot read them by itself: ffmpeg (the add-on's, on a computer or from the pack on a phone) lists the
// file's streams and writes each text subtitle out, and the player takes them as tracks of its own. (mpv reads
// them by itself; this is for when the page plays the file.)
import { ktPlugin } from '../native';
import { readLocal } from './files';

export interface EmbeddedSub { index: number; name: string; lang?: string; codec: string; isDefault: boolean; forced: boolean; bytes: Uint8Array; ext: 'srt' | 'ass' }
type Stream = { index: number; codec_type: string; codec_name?: string; tags?: Record<string, string>; disposition?: Record<string, number> };
type Bridge = { ffmpeg(o: { id: string; args: string[] }): Promise<{ code: number; log: string }>; ffprobe(path: string): Promise<{ streams?: Stream[] } | null>; writeTemp(name: string, text: string): Promise<string> };
type Plugin = { ffmpeg(o: { id: string; args: string[] }): Promise<{ code: number; log: string }>; ffprobe(o: { path: string }): Promise<{ json: string }>; writeTemp(o: { name: string; text: string }): Promise<{ path: string }> };
const desk = (): Bridge | null => { const d = window.kurokawaTools as unknown as Partial<Bridge> | undefined; return d?.ffmpeg && d.ffprobe && d.writeTemp ? (d as Bridge) : null; };
const plug = (): Plugin | null => { const p = ktPlugin() as unknown as Partial<Plugin> | null; return p?.ffmpeg && p.ffprobe && p.writeTemp ? (p as Plugin) : null; };
export const canReadEmbedded = (): boolean => !!(desk() || plug());

const TEXT_CODECS: Record<string, 'srt' | 'ass'> = { subrip: 'srt', srt: 'srt', ass: 'ass', ssa: 'ass', webvtt: 'srt', mov_text: 'srt', text: 'srt', tx3g: 'srt' };

/** The text subtitles inside `path`, each written out and read back; none when there is no ffmpeg or no track. */
export async function embeddedSubs(path: string, onEach?: (s: EmbeddedSub) => void): Promise<EmbeddedSub[]> {
  const d = desk(); const p = plug(); if (!d && !p) return [];
  let streams: Stream[] = [];
  try { const probe = d ? await d.ffprobe(path) : JSON.parse((await p!.ffprobe({ path })).json) as { streams?: Stream[] }; streams = probe?.streams ?? []; } catch { return []; }
  const subs = streams.filter((s) => s.codec_type === 'subtitle' && TEXT_CODECS[s.codec_name ?? '']).slice(0, 12);
  const out: EmbeddedSub[] = [];
  for (let i = 0; i < subs.length; i++) {
    const s = subs[i]; const ext = TEXT_CODECS[s.codec_name ?? '']; const tags = s.tags ?? {};
    const lang = tags.language ?? tags.LANGUAGE; const title = tags.title ?? tags.TITLE;
    const name = `${title ?? (lang ? lang.toUpperCase() : `#${i + 1}`)}.${ext}`;
    try {
      const tmp = d ? await d.writeTemp(`embedded-${i}-${Date.now()}.${ext}`, '') : (await p!.writeTemp({ name: `embedded-${i}-${Date.now()}.${ext}`, text: '' })).path;
      const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-i', path, '-map', `0:${s.index}`, '-c:s', ext === 'ass' ? 'ass' : 'srt', '-f', ext === 'ass' ? 'ass' : 'srt', tmp];
      const r = d ? await d.ffmpeg({ id: `emb-${i}-${Date.now()}`, args }) : await p!.ffmpeg({ id: `emb-${i}-${Date.now()}`, args });
      if (r.code !== 0) continue;
      const bytes = await readLocal(tmp); if (!bytes || bytes.length < 8) continue;
      const one: EmbeddedSub = { index: s.index, name, lang, codec: s.codec_name ?? '', isDefault: !!s.disposition?.default, forced: !!s.disposition?.forced, bytes, ext };
      out.push(one); onEach?.(one);
    } catch { /* the next */ }
  }
  return out;
}

/** The fonts a Matroska carries for its styled subtitles (its attachments), read out by ffmpeg — only the file's
 *  head is read, so a video still coming works too — as addresses the subtitle renderer loads. Kept per file. */
const FONT_MIME = /font|truetype|opentype|sfnt/i; const FONT_NAME = /\.(ttf|otf|ttc|otc|woff2?)$/i;
export interface AttachedFont { path: string; url: string; names: string[]; size: number }
const fontCache = new Map<string, Promise<AttachedFont[]>>();
/** The video's own fonts, each with its file (in the cache), its address for the page and its names. */
export function attachedFontFiles(path: string): Promise<AttachedFont[]> {
  let c = fontCache.get(path);
  if (!c) { c = readFonts(path).catch(() => []); fontCache.set(path, c); }
  return c;
}
export async function attachedFonts(path: string): Promise<string[]> { return (await attachedFontFiles(path)).map((x) => x.url); }
/** Only their names (a finished download's): nothing of them kept — up to 200 MB a video, which no player would let go. */
export async function attachedNames(path: string): Promise<string[]> {
  const had = fontCache.get(path); if (had) return (await had).flatMap((x) => x.names);
  const l = await readFonts(path).catch(() => []); for (const x of l) URL.revokeObjectURL(x.url); return l.flatMap((x) => x.names);
}
/** The fonts kept for a video let go (its cache cleaned). */
export function dropAttached(path: string): void { const c = fontCache.get(path); fontCache.delete(path); void c?.then((l) => { for (const x of l) URL.revokeObjectURL(x.url); }); }
async function readFonts(path: string): Promise<AttachedFont[]> {
  const d = desk(); const p = plug(); if (!d && !p) return [];
  const probe = d ? await d.ffprobe(path) : JSON.parse((await p!.ffprobe({ path })).json) as { streams?: Stream[] };
  // (At most 60 fonts and 200 MB from one video.)
  const atts = (probe?.streams ?? []).filter((s) => s.codec_type === 'attachment' && (FONT_MIME.test(s.tags?.mimetype ?? '') || FONT_NAME.test(s.tags?.filename ?? ''))).slice(0, 60);
  if (!atts.length) return [];
  // (All in one run of ffmpeg: one -dump_attachment per font, each to a file of its own.)
  const tmps: string[] = []; const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error'];
  for (let i = 0; i < atts.length; i++) {
    const nm = `font-${Date.now()}-${i}${(/\.[a-z0-9]+$/i.exec(atts[i].tags?.filename ?? '') ?? ['.ttf'])[0]}`;
    const tmp = d ? await d.writeTemp(nm, '') : (await p!.writeTemp({ name: nm, text: '' })).path; tmps.push(tmp);
    args.push(`-dump_attachment:${atts[i].index}`, tmp);
  }
  args.push('-i', path); // (no output asked for: ffmpeg says so and stops, the attachments written already)
  await (d ? d.ffmpeg({ id: `fonts-${Date.now()}`, args }) : p!.ffmpeg({ id: `fonts-${Date.now()}`, args })).catch(() => undefined);
  const { familyNames } = await import('./fonts');
  const out: AttachedFont[] = []; let total = 0;
  for (const t of tmps) { const b = await readLocal(t).catch(() => null); if (!b || b.length <= 1000 || (total += b.length) > 200 << 20) continue; out.push({ path: t, url: URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>])), names: familyNames(b), size: b.length }); }
  return out;
}

/** (0.26.7) The head of a styled subtitle inside the video (its [Script Info] and styles, and the first lines): the
 *  `n`-th subtitle stream (0-based among the subtitles) written out by ffmpeg, reading only the start of the file —
 *  for the fonts report of a track mpv draws itself. '' when it cannot be read. */
export async function assHead(path: string, n: number): Promise<string> {
  const d = desk(); const p = plug(); if (!d && !p) return '';
  try {
    const name = `head-${n}-${Date.now()}.ass`; const tmp = d ? await d.writeTemp(name, '') : (await p!.writeTemp({ name, text: '' })).path;
    const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-i', path, '-map', `0:s:${n}`, '-t', '2', '-c:s', 'ass', '-f', 'ass', tmp];
    const r = d ? await d.ffmpeg({ id: `head-${Date.now()}`, args }) : await p!.ffmpeg({ id: `head-${Date.now()}`, args });
    if (r.code !== 0) return ''; const b = await readLocal(tmp); return b ? new TextDecoder().decode(b) : '';
  } catch { return ''; }
}

/** What a video says of its subtitles' fonts, for a whole season read at once (fontNet/season.ts): its attached fonts'
 *  names and the head of each styled subtitle (its styles and first lines). Null when nothing here can read it. The files
 *  written out for it are one set, written over by the next video's and emptied at the end — never a season's fonts on
 *  the disk. */
export async function fontsInside(path: string): Promise<{ names: string[]; heads: string[] } | null> {
  const d = desk(); const p = plug(); if (!d && !p) return null;
  const temp = async (n: string): Promise<string> => (d ? d.writeTemp(n, '') : (await p!.writeTemp({ name: n, text: '' })).path);
  const run = (args: string[]): Promise<unknown> => { const o = { id: `inside-${Date.now()}`, args: ['-y', '-hide_banner', '-nostdin', '-v', 'error', ...args] }; return (d ? d.ffmpeg(o) : p!.ffmpeg(o)).catch(() => undefined); };
  let streams: Stream[]; try { const probe = d ? await d.ffprobe(path) : JSON.parse((await p!.ffprobe({ path })).json) as { streams?: Stream[] }; if (!probe?.streams) return null; streams = probe.streams; } catch { return null; }
  const { familyNames } = await import('./fonts'); const names = new Set<string>(); const heads: string[] = []; const used: string[] = [];
  const atts = streams.filter((s) => s.codec_type === 'attachment' && (FONT_MIME.test(s.tags?.mimetype ?? '') || FONT_NAME.test(s.tags?.filename ?? ''))).slice(0, 60);
  if (atts.length) {
    const args: string[] = []; const at: string[] = []; for (const [i, a] of atts.entries()) { const n = `inside-font-${i}`; const f = await temp(n); used.push(n); at.push(f); args.push(`-dump_attachment:${a.index}`, f); }
    await run([...args, '-i', path]); for (const f of at) { const b = await readLocal(f).catch(() => null); if (b && b.length > 1000) for (const n of familyNames(b)) names.add(n); }
  }
  const subs = streams.filter((s) => s.codec_type === 'subtitle' && /^(ass|ssa)$/.test(s.codec_name ?? '')).slice(0, 12);
  if (subs.length) {
    const out: string[] = []; const args: string[] = []; for (const [i, s] of subs.entries()) { const n = `inside-head-${i}.ass`; const f = await temp(n); used.push(n); out.push(f); args.push('-map', `0:${s.index}`, '-t', '2', '-c:s', 'ass', '-f', 'ass', f); }
    await run(['-i', path, ...args]); for (const f of out) { const b = await readLocal(f).catch(() => null); if (b && b.length > 8) heads.push(new TextDecoder().decode(b)); }
  }
  for (const n of used) await temp(n).catch(() => ''); return { names: [...names], heads };
}
