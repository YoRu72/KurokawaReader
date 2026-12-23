// «Sync to speech» while streaming (a direct link, a debrid link, HLS — not a file on this device): the same three
// stretches of sound as for a file (subsync.ts windowsFor), each read out of the link by ffmpeg with the stream's own
// headers, one after the other, never the whole stream. The picture comes first: a stretch is begun only with 20 s of
// video loaded ahead (or as much as the player keeps, or all there is to the end) and let go when that falls under 5 s;
// each gives up after 45 s — what was read of it still counts when it is enough to go on. A refusal by the server (403,
// 429, one connection at a time, the line shut) ends it for this playing, and it is not asked again by itself. Not for
// a torrent still coming (a far read would steal its pieces), a live channel, or a link that cannot be sought.
// The short reads by link and headers after Harbor's src-tauri/src/subsync/extract.rs and what a stream may be asked
// for after its src/lib/subtitles/autosync/pipeline.ts (MIT, see NOTICE.md); the engine, its checks and gate are ours.
// No page and no player here (tests/subsyncstream.cjs runs it as it is); the player's side is streamSoundRun.ts.
import { speechOf, type SpeechWindow } from './subsync';
import type { Route } from './subsyncRun';

export const LINK = { ahead: 20, low: 5, limitMs: 45_000, useful: 20, waitMs: 60_000, waitAutoMs: 300_000, noteMs: 15 * 60_000 };
const RATE = 8000;

/* ---------- pure: the arguments, what the log says, when it may run ---------- */
export interface LinkAsk { url: string; headers?: Record<string, string>; /** What the player calls itself when the stream names nobody. */ ua?: string }
/** (Not the player's own range, nor a packed answer: ffmpeg asks for its own.) */
const SKIP = /^(range|accept-encoding|host|connection|content-(length|type))$/i;
/** The ffmpeg arguments of one stretch: the seek before the input (the server's ranges), the headers as the player
 *  sends them, only the chosen sound track (one the link does not have — HLS lists its own —: the one ffmpeg takes by
 *  itself, no second ask), mono 8 kHz samples. `-v warning`: a server's «HTTP error 429» is one. */
export function soundArgs(k: LinkAsk, w: { start: number; len: number }, audio: number, out: string): string[] {
  const hs = Object.entries(k.headers ?? {}).map(([n, v]) => [n.trim(), String(v).replace(/[\r\n]+/g, ' ').trim()] as const).filter(([n, v]) => /^[\w-]+$/.test(n) && v && !SKIP.test(n));
  const ua = hs.find(([n]) => /^user-agent$/i.test(n))?.[1] ?? k.ua; const rest = hs.filter(([n]) => !/^user-agent$/i.test(n));
  return ['-y', '-hide_banner', '-nostdin', '-v', 'warning', ...(ua ? ['-user_agent', ua] : []), ...(rest.length ? ['-headers', rest.map(([n, v]) => `${n}: ${v}\r\n`).join('')] : []),
    '-rw_timeout', '15000000', '-ss', w.start.toFixed(2), '-t', String(w.len), '-i', k.url, '-vn', '-sn', '-dn', '-map', `0:a:${Math.max(0, audio)}?`, '-ac', '1', '-ar', String(RATE), '-f', 's16le', out];
}
/** The server's refusal in ffmpeg's log: its status (400–599), −1 when it only shut the line; 0, none. */
export function refusalIn(log: string): number {
  const m = /HTTP error ([45]\d\d)|Server returned ([45]\d\d|[45]XX)/i.exec(log); if (m) { const s = m[1] ?? m[2]; return /XX/i.test(s) ? Number(s[0]) * 100 : Number(s); }
  return /Connection reset by peer|Connection refused/i.test(log) ? -1 : 0;
}
/** (With sound enough read, only a real «no» ends it — not one part of an HLS list missing or a line shut at the end.) */
const refused = (log: string, enough: boolean): boolean => { const n = refusalIn(log); return enough ? [401, 403, 429, 503, 509].includes(n) : n !== 0; };

/** What the player has ahead: seconds loaded, whether its cache takes no more, whether that is all there is to the end. */
export interface Room { s: number; full: boolean; toEnd: boolean }
export const roomToStart = (r: Room): boolean => r.s >= LINK.ahead || r.toEnd || (r.full && r.s > 1);
/** Why a stretch being read is let go now, or null. (A player that never keeps much ahead: half of what it had.) */
export function stopWhy(o: { gone: boolean; ms: number; room: Room; had: number; limitMs?: number }): 'gone' | 'stall' | 'limit' | null {
  if (o.gone) return 'gone'; if (!o.room.toEnd && o.room.s < Math.min(LINK.low, o.had / 2)) return 'stall';
  return o.ms >= (o.limitMs ?? LINK.limitMs) ? 'limit' : null;
}
/** Why the sound of what plays cannot be read by its link: no link (or no ffmpeg), still downloading, live or of no
 *  length (or one that keeps growing) or not to be sought, or the subtitle on is the video's own — timed already. */
export type WhyNot = 'link' | 'downloading' | 'live' | 'own';
export function whyNotLink(o: { url: string; task?: { kind: string; state: string }; duration: number; grew?: boolean; seekable?: boolean; own?: boolean }): WhyNot | null {
  if (!/^https?:\/\//i.test(o.url)) return 'link';
  if (o.task && !/^(done|seeding)$/.test(o.task.state) && (o.task.kind === 'torrent' || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/i.test(o.url))) return 'downloading';
  if (!(o.duration > 0) || !Number.isFinite(o.duration) || o.grew || o.seekable === false) return 'live';
  return o.own ? 'own' : null;
}
/** May it run by itself: the network allows it («Wi-Fi only»), ffmpeg is here, the server has not refused, not done
 *  for this subtitle just now, and no delay is kept for it already. */
export const autoMay = (o: { network: boolean; ffmpeg: boolean; refused: boolean; done: boolean; kept: boolean }): boolean => o.network && o.ffmpeg && !o.refused && !o.done && !o.kept;

/* ---------- the reading ---------- */
export type LinkEnd = 'done' | 'refused' | 'slow' | 'none' | 'gone';
export interface LinkRead {
  route: Pick<Route, 'run' | 'temp' | 'remove' | 'cancel'>; ask: LinkAsk; audio: number; windows: { start: number; len: number }[];
  room(): Promise<Room>; gone(): boolean; /** `wait`: not reading yet — more of the video is to load first. */ step(done: number, of: number, wait: boolean): void;
  waitMs?: number; limitMs?: number; tickMs?: number; read(path: string): Promise<Uint8Array | null>;
}
export const nap = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
let seq = 0;
/** The stretches read one after the other, and how it ended; what was read before a refusal or a slow line is given. */
export async function readLink(o: LinkRead): Promise<{ ws: SpeechWindow[]; end: LinkEnd }> {
  const ws: SpeechWindow[] = []; const of = o.windows.length; const tick = o.tickMs ?? 500; let weak = 0;
  // (A player that no longer answers — closed meanwhile — never holds the stop back.)
  let seen: Room = { s: 0, full: false, toEnd: false }; const look = async () => { seen = await Promise.race([o.room().catch(() => seen), nap(2000).then(() => seen)]); return seen; };
  for (let i = 0; i < of;) {
    // (Room first: said while waiting, for a while only.)
    let room = await look(); const t0 = Date.now();
    while (!roomToStart(room)) { if (o.gone()) return { ws, end: 'gone' }; if (Date.now() - t0 >= (o.waitMs ?? LINK.waitMs)) return { ws, end: 'slow' }; o.step(i, of, true); await nap(tick); room = await look(); }
    if (o.gone()) return { ws, end: 'gone' }; o.step(i, of, false);
    const w = o.windows[i]; const id = `sync-link-${Date.now()}-${++seq}`; const out = await o.route.temp(`${id}.pcm`); const began = Date.now();
    let ended: { code: number; log: string } | null = null; const run = o.route.run({ id, args: soundArgs(o.ask, w, o.audio, out) }).catch(() => ({ code: 1, log: '' })).then((x) => { ended = x; });
    let why: ReturnType<typeof stopWhy> = null; let last = 0;
    while (!ended) {
      await Promise.race([run, nap(tick)]); if (ended) break;
      // (Stopped: up to 6 s for the program to end and leave what it wrote.)
      if (why) { if (Date.now() - last > 6000) break; continue; }
      why = o.gone() ? 'gone' : stopWhy({ gone: false, ms: Date.now() - began, room: await look(), had: room.s, limitMs: o.limitMs }); if (why && !ended) { last = Date.now(); void o.route.cancel?.(id); }
    }
    const b = why === 'gone' ? null : await o.read(out).catch(() => null); void o.route.remove?.(out).catch(() => undefined);
    if (why === 'gone' || o.gone()) return { ws, end: 'gone' };
    const log = (ended as { log: string } | null)?.log ?? ''; const enough = !!b && b.length >= Math.min(LINK.useful, w.len / 2) * RATE * 2;
    if (enough) ws.push(speechOf({ start: w.start, rate: RATE, pcm: new Int16Array(b!.buffer.slice(b!.byteOffset, b!.byteOffset + (b!.length & ~1))) }));
    if (refused(log, enough)) return { ws, end: 'refused' };
    if (enough) { i++; continue; }
    // (It ended by itself with nothing to go on: this link cannot be read — or only this stretch, when another could.)
    if (!why) { if (!ws.length) return { ws, end: 'none' }; i++; continue; }
    if (++weak >= 2) return { ws, end: 'slow' }; if (why === 'limit') i++;
  }
  o.step(of, of, false); return { ws, end: 'done' };
}
