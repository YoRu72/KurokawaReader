// «Sync to speech»'s reading of the file (subsync.ts does the rest): the sound of three stretches taken out by ffmpeg
// — the app's own, on a computer, or the pack's on a phone: the same route as the file's inner subtitles
// (embedded.ts) — as 8 kHz mono samples into a temporary file and read back; never the whole file in memory. And the
// text of a subtitle inside the file that mpv shows (the phone's player draws those itself).
import { ktPlugin } from '../native';
import { readLocal } from './files';
import { speechOf, dialogueSpans, windowsFor, type SpeechWindow, type Span } from './subsync';
import { parseCues } from './subs';

type Run = (o: { id: string; args: string[] }) => Promise<{ code: number; log: string }>;
export type Route = { run: Run; temp(name: string): Promise<string>; probe(path: string): Promise<{ streams?: { index: number; codec_type: string; codec_name?: string }[] } | null>; remove?(p: string): Promise<unknown>; /** A run ended before its end. */ cancel?(id: string): Promise<unknown>; phone: boolean };
function route(): Route | null {
  const d = window.kurokawaTools as unknown as { ffmpeg?: Run; writeTemp?(n: string, t: string): Promise<string>; ffprobe?(p: string): Promise<never>; removeFile?(p: string): Promise<unknown>; ffmpegCancel?(id: string): Promise<unknown> } | undefined;
  if (d?.ffmpeg && d.writeTemp && d.ffprobe) return { run: (o) => d.ffmpeg!(o), temp: (n) => d.writeTemp!(n, ''), probe: (p) => d.ffprobe!(p), remove: d.removeFile ? (p) => d.removeFile!(p) : undefined, cancel: async (id) => d.ffmpegCancel?.(id).catch(() => undefined), phone: false };
  const p = ktPlugin() as unknown as { ffmpeg?: Run; writeTemp?(o: { name: string; text: string }): Promise<{ path: string }>; ffprobe?(o: { path: string }): Promise<{ json: string }>; ffmpegCancel?(o: { id: string }): Promise<unknown> } | null;
  if (p?.ffmpeg && p.writeTemp && p.ffprobe) return { run: (o) => p.ffmpeg!(o), temp: async (n) => (await p.writeTemp!({ name: n, text: '' })).path, probe: async (x) => JSON.parse((await p.ffprobe!({ path: x })).json), cancel: async (id) => p.ffmpegCancel?.({ id }).catch(() => undefined), phone: true };
  return null;
}
/** The same ffmpeg route for others that read a local file's sound (introFind.ts), or null where there is none. */
export const audioRoute = (): Route | null => route();
/** A file on this device with ffmpeg's route to it (a stream has its own way: streamSound.ts). */
export const canSyncSpeech = (localPath?: string): boolean => !!localPath && !!route();
/** On a phone the ffmpeg pack is fetched first when missing (asked, as for clips); on a computer it is the app's own. */
export async function readyToSync(why: string): Promise<boolean> {
  const r = route(); if (!r) return false; if (!r.phone) return true;
  return (await import('../packs')).ensurePacks(['ffmpeg'], why);
}

const PICTURE = /pgs|dvd_sub|dvb_sub|xsub|vobsub|hdmv/i;
/** A subtitle inside the file, by its place among the file's subtitles (mpv's sub id − 1): its text, or «picture». */
export async function innerSubtitle(path: string, order: number): Promise<{ ass?: string; cues: { start: number; end: number; text: string }[] } | 'picture' | null> {
  const r = route(); if (!r) return null;
  const subs = ((await r.probe(path).catch(() => null))?.streams ?? []).filter((s) => s.codec_type === 'subtitle'); const s = subs[order]; if (!s) return null;
  if (PICTURE.test(s.codec_name ?? '')) return 'picture';
  const ass = /ass|ssa/.test(s.codec_name ?? ''); const tmp = await r.temp(`sync-sub-${Date.now()}.${ass ? 'ass' : 'srt'}`);
  const x = await r.run({ id: `sync-sub-${Date.now()}`, args: ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-i', path, '-map', `0:${s.index}`, '-c:s', ass ? 'ass' : 'srt', '-f', ass ? 'ass' : 'srt', tmp] });
  const b = x.code === 0 ? await readLocal(tmp) : null; void r.remove?.(tmp).catch(() => undefined); if (!b) return null;
  const text = new TextDecoder().decode(b); return { ass: ass ? text : undefined, cues: parseCues(text, ass ? 'ass' : 'srt') };
}

/** The dialogue of a track, and the speech of the stretches where it has the most lines (each read in turn; `step`
 *  told before each, and once more at the end). `audio`: which audio track (its place among the file's). */
export async function readSpeech(path: string, duration: number, sp: Span[], audio: number, step: (done: number, of: number) => void, gone: () => boolean): Promise<SpeechWindow[]> {
  const r = route(); if (!r) throw new Error('ffmpeg');
  const ws = windowsFor(duration, sp); const out: SpeechWindow[] = [];
  for (let i = 0; i < ws.length; i++) {
    if (gone()) break; step(i, ws.length); const w = ws[i];
    const tmp = await r.temp(`sync-${Date.now()}-${i}.pcm`);
    const x = await r.run({ id: `sync-${Date.now()}-${i}`, args: ['-y', '-hide_banner', '-nostdin', '-v', 'error', '-ss', w.start.toFixed(2), '-t', String(w.len), '-i', path, '-vn', '-sn', '-map', `0:a:${Math.max(0, audio)}?`, '-ac', '1', '-ar', '8000', '-f', 's16le', tmp] });
    const b = x.code === 0 ? await readLocal(tmp) : null; void r.remove?.(tmp).catch(() => undefined);
    if (!b || b.length < 16000) continue;
    const pcm = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~1)));
    out.push(speechOf({ start: w.start, rate: 8000, pcm }));
  }
  step(ws.length, ws.length);
  return out;
}
export { dialogueSpans };
