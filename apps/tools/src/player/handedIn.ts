// A video handed in by another app («Open with» Kurokawa Player): the phone keeps it (native KtHanded) until the page
// takes it — main.ts asks before drawing its first screen, then again on each «kt:handed» event —, so a cold start
// cannot lose it, and the player's own opening screen (starting.ts) is the first thing shown, never another page
// before it. The page under it is the normal first one: Back from the player leads there.
import { openStart, type Start } from './starting';
import { forgetPlayerOpen } from './returnTo';
import { ktPlugin } from '../native';

export type Handed = { url: string; name?: string; path?: string; position?: number; /** (LIB-12) Another app's list (MX Player's «video_list»), this one among them. */ playlist?: { url: string; name: string; path?: string }[]; headers?: Record<string, string>; subs?: string[]; meta?: { title?: string; anilistId?: number; imdbId?: string; season?: number; episode?: number } };
export type Taken = { play?: Handed; waiting?: boolean; name?: string; id?: number } | null;
type Plugin = { takePlay?(): Promise<Taken>; playerDone?(o: { position: number; duration: number; endBy: string }): Promise<void> };

/** The player for a handed-in video (also the «kt:play» event's detail: the tests' and the shells' way in). */
export function play(d: Handed, start?: Start): Promise<void> {
  if (!d?.url) { start?.close(); return Promise.resolve(); }
  const playlist = Array.isArray(d.playlist) && d.playlist.length > 1 ? d.playlist.filter((x) => x && typeof x.url === 'string' && x.url).map((x) => ({ url: x.url, name: x.name || x.url.split('/').pop() || 'video', ...(x.path ? { localPath: x.path } : {}), ...(d.headers && /^https?:/i.test(x.url) ? { headers: d.headers } : {}) })) : undefined;
  return import('../views/player').then((m) => m.openPlayer(d.url, d.name || 'video', { localPath: d.path, startAt: d.position, headers: d.headers, forCaller: true, ...(playlist && playlist.length > 1 ? { playlist } : {}), ...(d.meta ? { meta: d.meta } : {}), ...(start ? { start } : {}), subtitles: (d.subs ?? []).map((u, i) => ({ url: u, name: u.split('/').pop()?.split('?')[0] || `subtitle ${i + 1}`, isDefault: i === 0 })) }));
}

let start: Start | null = null;
/** Hand-overs left on the opening screen (its Back): what then arrives for them is not played. */
const dropped = new Set<number>();
/** Hand-overs already played: a «waiting» for one of them answered earlier (the start's, taken before its «kt:handed»
 *  played it) opens nothing — no second opening screen over the video, no 'replaced' to the player just started. */
const played = new Set<number>();
let playing = 0;

function nothingPlayed(): void { void (ktPlugin() as unknown as Plugin | null)?.playerDone?.({ position: 0, duration: 0, endBy: 'user' })?.catch(() => undefined); }
function opening(name: string | undefined, id: number): Start {
  if (start && !start.cancelled) return start;
  const st = openStart({ title: name || '', onCancel: () => { if (start === st) { start = null; dropped.add(id); }
    // (The app that handed it over waits for an answer — MX Player's result —: nothing was played.)
    nothingPlayed(); } });
  // (A video playing already — an earlier hand-over, or one of the app's own —: stopped now, the new one takes its place.)
  document.querySelectorAll('.player-view.kt-player:not(.kt-start)').forEach((el) => el.dispatchEvent(new CustomEvent('kt-close', { detail: 'replaced' })));
  // (Not a place to come back to at the next start: a video another app handed over — as views/player.ts inApp.)
  forgetPlayerOpen();
  start = st; return st;
}

/** What the phone holds: `r` when already asked (the start), else asked now (its «kt:handed» event). Shown at once —
 *  the opening screen while it is still coming (the engine starting), then the player in its place. */
export async function handed(r?: Taken): Promise<void> {
  if (r === undefined) r = (await (ktPlugin() as unknown as Plugin | null)?.takePlay?.().catch(() => null)) ?? null;
  const id = r?.id ?? 0;
  if (r?.play) {
    // (Told again: the phone only knows that the caller waits once the video is ready — MainActivity playingForCaller —,
    // so the first answer, from Back before that, went nowhere and the caller would wait for ever.)
    if (dropped.delete(id)) { nothingPlayed(); return; }
    if (id) played.add(id);
    const st = opening(r.play.name, id); start = null; playing++;
    try { await play(r.play, st); } finally { playing--; }
  } else if (r?.waiting) { if (!dropped.has(id) && !(id && played.has(id))) opening(r.name, id); }
  // (Nothing coming — the hand-over failed —: the opening screen closed, none left black.)
  else if (start && !playing) { start.close(); start = null; }
}
