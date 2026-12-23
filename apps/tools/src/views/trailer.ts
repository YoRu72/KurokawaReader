// A film's, a series' or an anime's trailer played in the app. With the Video add-on on, the player's own screen opens
// at once («Getting the trailer…», how far), yt-dlp fetches the whole trailer into the app's cache (360p or 720p by the
// connection), and the app's player plays the file — on a computer and a phone alike. Joining picture and sound that
// fails once is tried again as one progressive file. A trailer kept is played again at once; the eight played last stay
// two weeks. Without the add-on (or when the fetch fails and the user asks) the trailer opens on YouTube as before.
import { t } from '../i18n';
import { toast } from '../ui/dom';
import { getEngine, isVideo } from '../engine';
import { openExternal } from '../native';
import type { Task } from '../engine/types';
import { getSettings } from '../settings';
import { resolveQuality, trailerArgs, trailerId, trailerUrl, sweepKept, type Kept, type TrailerQuality } from '../video/trailerPlan';

const KEY = 'kt.trailers';
const readKept = (): Kept => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Kept; return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const writeKept = (k: Kept): void => { try { localStorage.setItem(KEY, JSON.stringify(k)); } catch { /* full */ } };
const conn = (): { saveData?: boolean; effectiveType?: string; downlink?: number } | undefined => (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; downlink?: number } }).connection;

/** The app's cache folder for trailers (the system's temporary folder on a computer, the app's cache on a phone); '' when there is none. */
let cacheDir: Promise<string> | null = null;
function trailerDir(): Promise<string> {
  cacheDir ??= (async () => { const IO = await import('../capture/io'); const io = IO.captureIO(); if (io.kind === 'web') return ''; const f = await io.tempBytes('.nomedia', new Uint8Array(0), 'kurokawa-trailers'); return f.replace(/[\\/][^\\/]*$/, ''); })().catch(() => '');
  return cacheDir;
}
const fileOf = (x: Task): number => (x.files.find((f) => isVideo(f.path)) ?? x.files[0])?.index ?? 0;

/** The trailer `id` (YouTube) of `title`: played in the app with the Video add-on, else opened on YouTube. */
export async function playTrailer(id: string, title: string): Promise<void> {
  const yt = trailerId(id); if (!yt) return;
  const url = trailerUrl(yt);
  const { videoEnabled } = await import('../video/ytdlp');
  if (!videoEnabled()) { await openExternal(url); return; }
  const eng = getEngine(); const label = `${t('tvTrailer')} · ${title}`;
  const pref = getSettings().trailerQuality ?? 'auto'; const q: TrailerQuality = resolveQuality(pref, conn());
  let tasks: Task[] = []; try { tasks = await eng.list(); } catch { /* none yet */ }
  // (The kept ones swept first: gone from the list, too old, beyond the eight played last.)
  const sw = sweepKept(readKept(), Date.now(), new Set(tasks.map((x) => x.id)));
  for (const d of sw.drop) void eng.remove(d, true).catch(() => undefined);
  const kept = sw.keep; writeKept(kept);
  // (Kept: this size, or — the size picked by the connection — the other one: a trailer already here is not fetched again for a few more lines.)
  const here = [`${yt}:${q}`, ...(pref === 'auto' ? [`${yt}:${q === '720p' ? '360p' : '720p'}`] : [])].map((k) => kept[k]?.task).map((tid) => tasks.find((x) => x.id === tid && x.state === 'done')).find(Boolean);
  // (A phone's yt-dlp needs its Python pack; without it the trailer failed with «pack:python». Not asked for one already here.)
  if (!here && !(await (await import('../packs')).ensurePacks(['python'], t('packWhyVideo')))) return;
  const { openStart } = await import('../player/starting');
  let task: Task | null = null; let off: (() => void) | null = null;
  const start = openStart({ title: label, onCancel: () => { off?.(); off = null; if (task && task.state !== 'done') { void eng.remove(task.id, true).catch(() => undefined); delete kept[`${yt}:${q}`]; writeKept(kept); } } });
  const failOpts = (u: string, retry: () => void) => ({ title: t('trailerFailed'), retry, extra: { label: t('trailerOnYoutube'), icon: 'external', run: () => void openExternal(u) } });
  let playing = false;
  const play = async (x: Task) => {
    if (playing) return; playing = true; off?.(); off = null; kept[`${yt}:${q}`] = { task: x.id, at: Date.now() }; writeKept(kept);
    const { playTaskFile } = await import('./player');
    await playTaskFile(x, fileOf(x), { start, name: label });
  };
  // (A kept file that will not play — gone from the cache —: Try again fetches it anew.)
  const playOrFail = (x: Task): void => { void play(x).catch((e) => { playing = false; start.fail(String((e as Error).message ?? e), failOpts(url, () => { void eng.remove(x.id, true).catch(() => undefined); for (const k of Object.keys(kept)) if (kept[k].task === x.id) delete kept[k]; writeKept(kept); void attempt(true); })); }); };
  if (here) { start.status(t('trailerGetting')); playOrFail(here); return; }
  async function attempt(merged: boolean): Promise<void> {
    start.status(t('trailerGetting'));
    let ffmpeg = true; try { ffmpeg = await (await import('../video/choice')).ffmpegHere(); } catch { /* assume here */ }
    const join = merged && ffmpeg;
    let fragments: number | undefined; try { fragments = (await import('../video/choice')).fragmentsNow(); } catch { /* yt-dlp's own */ }
    const dir = await trailerDir();
    try {
      task = await eng.add({ source: { url }, name: label, ...(dir ? { dir } : {}), meta: { kind: 'trailer', noRetry: true, title: label },
        video: { title: label, site: 'YouTube', label: q, outName: `trailer-${yt}-${q}`, container: 'mp4', args: trailerArgs(q, { merged: join, outName: `trailer-${yt}-${q}`, fragments }) } });
    } catch (e) { start.fail(String((e as Error).message ?? e), failOpts(url, () => void attempt(merged))); return; }
    if (start.cancelled) { void eng.remove(task.id, true).catch(() => undefined); return; }
    kept[`${yt}:${q}`] = { task: task.id, at: Date.now() }; writeKept(kept);
    const mine = task.id;
    const seen = async (ts: Task[]): Promise<void> => {
      const x = ts.find((y) => y.id === mine); if (!x || start.cancelled) return;
      task = x;
      if (x.state === 'done') { playOrFail(x); return; }
      if (x.state === 'failed') {
        off?.(); off = null; void eng.remove(x.id, true).catch(() => undefined); delete kept[`${yt}:${q}`]; writeKept(kept);
        // (Joining failed — no ffmpeg after all, a format the joiner refused —: once more as one progressive file.)
        if (join) { void attempt(false); return; }
        const words = await import('../downloads/errors'); await words.videoWords().catch(() => undefined);
        start.fail(words.failureOf(x.error, 'video')?.text ?? x.error ?? t('trailerFailed'), failOpts(url, () => void attempt(true))); return;
      }
      start.status(t('trailerGetting'), x.total > 0 ? (x.done / x.total) * 100 : undefined);
    };
    off?.(); off = eng.onChange((ts) => void seen(ts));
    try { await seen(await eng.list()); } catch { /* the next change says */ }
  }
  try { await attempt(true); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
}
