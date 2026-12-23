// The subtitles a television is given: plain text only, as WebVTT (a Chromecast) and SRT (DLNA) — an ASS file's words
// without its styles —, with the timing the player had. From the player when it was open; for the next episode from the
// source's own list, or the text tracks inside a file on this device.
import { cuesToSrt, decodeSubtitle, parseCues, sniffFormat, type Cue } from '../player/subs';
import { DEFAULT_SUB_LANGS, normLang, pickByLang } from '../player/langPrefs';
import type { PlayerSource } from '../player/source';

export interface TvSub { name: string; lang: string; vtt: string; srt: string }
const MAX = 12;
const clean = (n: string): string => n.replace(/\.(srt|ass|ssa|vtt|sub)$/i, '');

const stamp = (s: number): string => { const ms = Math.max(0, Math.round(s * 1000)); const p = (n: number, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600e3))}:${p(Math.floor(ms / 60e3) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`; };
export function cuesToVtt(cues: Cue[]): string {
  const text = (x: string) => x.replace(/<[^>]*>/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/-->/g, '→').replace(/\n{2,}/g, '\n').trim();
  return `WEBVTT\n\n${cues.filter((c) => text(c.text)).map((c) => `${stamp(c.start)} --> ${stamp(c.end)}${c.top ? ' line:5%' : ''}\n${text(c.text)}`).join('\n\n')}\n`;
}
export function tvSub(x: { name: string; lang?: string; cues: Cue[] }, delay = 0): TvSub {
  const cues = delay ? x.cues.map((c) => ({ ...c, start: c.start + delay, end: c.end + delay })).filter((c) => c.end > 0) : x.cues;
  return { name: clean(x.name), lang: normLang(x.lang) ?? '', vtt: cuesToVtt(cues), srt: cuesToSrt(cues) };
}
const fromText = (name: string, lang: string | undefined, text: string): TvSub | null => { const cues = parseCues(text, sniffFormat(name, text)); return cues.length ? tvSub({ name, lang, cues }) : null; };

type Stream = { index: number; codec_type?: string; codec_name?: string; tags?: Record<string, string>; disposition?: Record<string, number> };
type Tool = { ffmpeg?(o: { id: string; args: string[] }): Promise<{ code: number }>; ffprobe?(o: unknown): Promise<unknown>; writeTemp?(...o: unknown[]): Promise<unknown> };
const TEXT = /^(subrip|srt|ass|ssa|webvtt|mov_text|text|tx3g)$/;
/** The text tracks inside a file on this device, all read in one pass (the file is long; the television is waiting). */
async function insideOf(path: string): Promise<(TvSub & { stream: number; def: boolean })[]> {
  const d = window.kurokawaTools as unknown as Tool | undefined; const p = (await import('../native')).ktPlugin() as unknown as Tool | null; const x = d?.ffmpeg ? d : p;
  if (!x?.ffmpeg || !x.ffprobe || !x.writeTemp) return [];
  const probe = (x === d ? await x.ffprobe(path) : JSON.parse(((await x.ffprobe({ path })) as { json: string }).json)) as { streams?: Stream[] } | null;
  const st = (probe?.streams ?? []).filter((s) => s.codec_type === 'subtitle' && TEXT.test(s.codec_name ?? '')).slice(0, MAX); if (!st.length) return [];
  const id = Date.now(); const files: string[] = []; const args = ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-i', path];
  for (const s of st) {
    const ext = /^(ass|ssa)$/.test(s.codec_name ?? '') ? 'ass' : 'srt'; const n = `cast-${id}-${s.index}.${ext}`;
    const f = x === d ? String(await x.writeTemp(n, '')) : ((await x.writeTemp({ name: n, text: '' })) as { path: string }).path;
    files.push(f); args.push('-map', `0:${s.index}`, '-c:s', ext, '-f', ext, f);
  }
  if ((await x.ffmpeg({ id: `cast-${id}`, args })).code !== 0) return [];
  const { readLocal } = await import('../player/files'); const out: (TvSub & { stream: number; def: boolean })[] = [];
  for (let i = 0; i < st.length; i++) {
    const b = await readLocal(files[i]); const lang = st[i].tags?.language ?? st[i].tags?.LANGUAGE; const one = b && b.length > 8 ? fromText(files[i], lang, decodeSubtitle(b, undefined, lang)) : null;
    if (one) out.push({ ...one, name: st[i].tags?.title ?? st[i].tags?.TITLE ?? '', stream: st[i].index, def: !!st[i].disposition?.default });
  }
  return out;
}

/** What the player had: its tracks (their timing as set), which one was on (−1: none), or the file's own track mpv drew. */
export interface Had { list: TvSub[]; on: number; stream?: number }
/** What the episode before it was shown with there: the same language again, or none again. */
export interface Like { off: boolean; lang?: string }
/** «Find subtitles automatically» (../subs/auto), as the player does for a video with none: the best, only when sure. The
 *  television waits for it, so 12 s at most. */
async function foundFor(src: PlayerSource): Promise<TvSub | null> {
  const A = await import('../subs/auto'); if (!A.autoOn() || !(await A.networkAllows())) return null;
  const { parseFilename } = await import('../anime/anitomy'); const m = src.task?.meta ?? src.meta; const f = parseFilename(src.name); const till = Date.now() + 12_000;
  const look = A.autoFind({ title: m?.title ?? f.title ?? '', year: m?.title ? undefined : f.year, anilistId: m?.anilistId, imdbId: m?.imdbId, season: m?.season ?? f.season, episode: m?.episode ?? f.episode,
    videoName: (src.localPath ?? src.name).split(/[\\/]/).pop(), stop: () => Date.now() > till });
  const got = (await Promise.race([look, new Promise<null>((ok) => window.setTimeout(() => ok(null), 12_000))]))?.applied; if (!got) return null;
  return fromText(got.file.name, got.r.language, decodeSubtitle(got.file.bytes, undefined, got.r.language));
}
/** The tracks a television is given with a video, and the one shown (−1: none). `had` from the player when it was open. */
export async function subsOf(src: PlayerSource, prefs: string[] = DEFAULT_SUB_LANGS, had?: Had, like?: Like): Promise<{ list: TvSub[]; on: number }> {
  const list: TvSub[] = [...(had?.list ?? [])]; let on = had?.on ?? -1; const mine = had ? undefined : src.picked?.file;
  if (!had) {
    // (Chosen before the start: views/subsBefore.ts.)
    const own = mine ? fromText(mine.name, mine.lang, decodeSubtitle(mine.bytes, undefined, mine.lang)) : null; if (own) { list.push(own); on = 0; }
    let files: { url: string; name: string; lang?: string; isDefault?: boolean }[] = src.subtitles ?? [];
    // (The show's subtitle pack first, as when another player opens it.)
    try { const P = await (await import('../player/external/packSubs')).packForExternal(src.task?.meta ?? src.meta, src.localPath?.split(/[\\/]/).pop() ?? src.name, 'desktop'); if (P) files = [...P.subs, ...files.map((f) => ({ ...f, isDefault: false }))]; } catch { /* none */ }
    for (const s of files.slice(0, MAX)) {
      try {
        let b: Uint8Array | null;
        if (/^blob:/.test(s.url)) b = new Uint8Array(await (await fetch(s.url)).arrayBuffer());
        else if (/^https?:/.test(s.url)) { const { request } = await import('../http'); const r = await request(s.url, { binary: true, timeoutMs: 8000 }); b = r.status < 400 ? Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)) : null; }
        else b = await (await import('../player/files')).readLocal(s.url.replace(/^file:\/\//, ''));
        const one = b && fromText(s.name, s.lang, decodeSubtitle(b, undefined, s.lang)); if (!one) continue;
        if (s.isDefault && on < 0) on = list.length; list.push(one);
      } catch { /* the next */ }
    }
  }
  if (src.localPath && !(had && on >= 0)) {
    // (A long file on a slow disk: the video goes without after 20 s.)
    const inside = await Promise.race([insideOf(src.localPath).catch(() => []), new Promise<never[]>((ok) => window.setTimeout(() => ok([]), 20_000))]);
    const at = list.length; list.push(...inside.map(({ name, lang, vtt, srt }) => ({ name, lang, vtt, srt })));
    const own = had ? inside.findIndex((x) => x.stream === had.stream) : -1; if (own >= 0) on = at + own;
  }
  if (had) return { list, on };
  if (src.picked?.off || (like?.off && !mine)) return { list, on: -1 };
  if (!list.length) { const x = await foundFor(src).catch(() => null); if (x) { list.push(x); on = 0; } }
  const again = like?.lang && !mine ? list.findIndex((x) => x.lang === like.lang) : -1; if (again >= 0) return { list, on: again };
  if (on < 0 && list.length) { const best = pickByLang(list, (x) => x.lang || undefined, prefs); on = best ? list.indexOf(best) : 0; }
  return { list, on };
}
