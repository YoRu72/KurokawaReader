// An episode watched now (the torrent-streaming app's way, the media-server app's «auto select»): the release that best fits the show's choices —
// the wanted quality, then the lookup preference (quality, size or seeders) — found among every source, added to
// play while it comes (in order, only the episode's file when it is in a batch), and opened in the player as soon
// as its details are in. A small card says where it is and can stop it.
import { toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getEngine, isVideo, platformEngineProblem, retryPlatformEngine } from '../engine';
import type { Task } from '../engine/types';
import type { Anime } from '../anilist';
import { getSettings } from '../settings';
import { asFavoured } from '../releases/ahead';
import { buildQuery, searchAll, magnetOf, markPicks, type TorrentResult } from './providers';
import { pickFor, fitsFor, ruleOf, downloadedEpisodes, numbersOf } from './auto';
import { parseFilename } from './anitomy';
import { fileEpsOf, type FileEps, type ShowRef } from './epIndex';
import { showRefOf } from './epState';
import { batchInUse, covers, goOnInBatch, hashOfStream, lastSource, noteFiles, noteSource, releaseOfBatch, sameTorrent, sayLacks, taskOfBatch, wholeIn, type Batch } from '../streams/batch';
import { fileComplete } from '../player/source';

/** The release to use for an episode: the show's saved choices first, then the app's quality alone, then any. */
/** The best release for an episode, found the quick way: once a well-seeded, sure match is in, the slow sources
 *  are not waited for (the torrent-streaming app starts as soon as it has one). */
export async function findBest(a: Anime, ep: number): Promise<TorrentResult | null> {
  // (The releases recommended for the show, if they are known by the time the sources have answered: never waited for.)
  let picks: Record<string, 'best' | 'alt'> | null = null; void import('./info/index').then((I) => I.picksOf(a.id)).then((x) => { picks = x; }).catch(() => undefined);
  // (Whether there is enough is asked of the pick as it is without a star: a favourite few people share would have every slow
  //  source waited for. One that is there by then is still the one taken.)
  const good = (all: TorrentResult[]) => { markPicks(all, picks); const b = bestRelease(a, ep, all, false); return !!b && b.seeders >= 5 && (b.accuracy === 'high' || b.type === 'best'); };
  const all = await searchAll(await buildQuery(a, ep), () => undefined, { enough: good, grace: 2500 }); markPicks(all, picks); return bestRelease(a, ep, all);
}
export function bestRelease(a: Anime, ep: number, rs: TorrentResult[], stars = true): TorrentResult | null {
  const r = ruleOf(a.id); const q = getSettings().animeQuality;
  const base = { ...(r ? { resolution: r.resolution, group: r.group, dub: r.dub, require: r.require, avoid: r.avoid } : { resolution: q, group: '', dub: 'any' as const, require: '', avoid: '' }), ...numbersOf(a), stars };
  const any = { ...base, group: '', resolution: '' };
  const own = pickFor(rs, ep, base), pick = own ?? pickFor(rs, ep, { ...base, group: '' }) ?? pickFor(rs, ep, any) ?? pickFor(rs, ep, any, true);
  if (!pick) return null;
  // (Among the releases as good as the pick, the lookup preference decides: the torrent-streaming app's quality | size | seeders.)
  const pref = getSettings().animeLookup ?? 'quality';
  if (pref === 'quality') return pick;
  // (Only among releases of this very episode: the largest or best seeded one may be another's.)
  // (… and none of them takes the place of the group this show's own rule names, or of a favourite's.)
  const like = fitsFor(rs, ep, own ? { ...any, group: base.group } : any), same = (stars ? asFavoured(like, pick) : like).filter((x) => (x.resolution ?? parseFilename(x.title).resolution) === (pick.resolution ?? parseFilename(pick.title).resolution));
  if (!same.length) return pick;
  return [...same].sort((x, y) => (pref === 'size' ? x.size - y.size : y.seeders - x.seeders))[0];
}

/** The episode's file among a download's files: by the map kept with it, by the show's own numbering, by the names;
 *  −1 when its files name other episodes and not this one — a pack that lacks it, never another episode in its place. */
export function episodeFile(x: Task, ep: number, show?: ShowRef): number {
  const vids = x.files.filter((f) => isVideo(f.path)); if (!vids.length) return x.files[0]?.index ?? 0;
  const largest = () => [...vids].sort((p, q) => q.size - p.size)[0].index;
  if (vids.length === 1 || !ep) return largest();
  const own = x.meta as { episode?: number; fileIdx?: number; batch?: boolean } | undefined; if (own?.episode === ep && !own.batch && vids.some((f) => f.index === own.fileIdx)) return own.fileIdx!;
  // (AN3) The episode map kept with the download first (a batch numbered from the first season, parts, extras told apart).
  for (const fe of [(x.meta as { fileEps?: FileEps } | undefined)?.fileEps, show && fileEpsOf(x.files, show)]) {
    const hits = fe ? x.files.filter((f) => (fe[String(f.index)] ?? []).includes(ep)) : [];
    if (hits.length) return [...hits].sort((p, q) => q.done - p.done || q.size - p.size)[0].index;
  }
  const read = vids.map((f) => ({ f, p: parseFilename(f.path.split('/').pop() ?? f.path) })).filter((v) => !v.p.extra);
  const named = read.filter((v) => v.p.episode !== undefined && Number.isInteger(v.p.episode)); const mine = named.find((v) => v.p.episode === ep && !(show && v.p.season !== undefined && show.season && v.p.season !== show.season)); if (mine) return mine.f.index;
  if (new Set(named.map((v) => v.p.episode)).size < 2) return (read.length === 1 ? read[0].f.index : largest());
  // (Numbered from the show's first season where that season's length is not known: every number past this one's count.)
  const first = Math.min(...named.map((v) => v.p.episode!)); const count = show?.episodes ?? 0;
  return count && first > count ? named.find((v) => v.p.episode === first + ep - 1)?.f.index ?? -1 : -1;
}

/** The next episode's best release fetched while this one plays (streams/ahead.ts: the switch on, no batch in use).
 *  False: here or coming already, or nothing fits it. */
export async function preloadNext(anilistId: number, ep: number): Promise<boolean> {
  const al = await import('../anilist'); const a = await al.media(anilistId); const S = await import('./epState');
  if ((await S.haveEpisodes(a).catch(() => new Set<number>())).has(ep)) return false;
  await S.seasonInfo(a).catch(() => undefined);
  const best = await findBest(a, ep); if (!best) return false;
  const { addFor } = await import('./auto'); await addFor(a, best, ep, undefined, { hold: true, ahead: true }); return true;
}
let running: { stop(): void } | null = null;
/* ---------- the release picked before, for each show (the torrent-streaming app's «continue»): a batch is used again for the next
   episodes, its file for each episode found in it ---------- */
export type Picked = Batch;
export function rememberPick(anilistId: number, r: TorrentResult, ep?: number): void {
  const p = parseFilename(r.title); const hash = r.hash || hashOfStream(r); if (r.url && !hash && !lastSource(`anime:${anilistId}`)) return;
  noteSource(`anime:${anilistId}`, { episode: ep || undefined }, { title: r.title, hash, link: r.url ? '' : magnetOf(r), provider: r.provider, batch: r.type === 'batch' || p.batch || p.episode === undefined, ...(r.url ? { direct: true } : {}) });
}
export const pickedFor = (anilistId: number): Picked | undefined => lastSource(`anime:${anilistId}`);
/** A release of several episodes: its download marked a batch (no one episode, as addFor's), so each of its files is
 *  indexed and tracked as its own episode. */
const batchMeta = (r: TorrentResult): { episode?: undefined; batch?: true } => (r.type === 'batch' || parseFilename(r.title).batch ? { episode: undefined, batch: true } : {});
/** A download of the show that holds this episode: the episode's own, else a batch with its file. */
export async function taskFor(anilistId: number, ep: number): Promise<Task | undefined> {
  // (AN3) The episode index first: a single download, a batch's own file, whichever copy Play should take.
  try { const AL = await import('../anilist'); const S = await import('./epState'); const l = await S.localFor(await AL.media(anilistId), ep); if (l && 'task' in l) return l.task; } catch { /* the old way */ }
  const own = (await downloadedEpisodes(anilistId)).get(ep); if (own) return own;
  let tasks: Task[] = []; try { tasks = await getEngine().list(); } catch { /* none */ }
  return tasks.find((x) => (x.meta as { anilistId?: number } | undefined)?.anilistId === anilistId && x.kind === 'torrent' && x.files.some((f) => isVideo(f.path) && parseFilename(f.path.split('/').pop() ?? f.path).episode === ep));
}
/** The show as its files are matched to it, and the episode's file in a download. */
const refOf = async (a: Anime): Promise<ShowRef> => { const AL = await import('../anilist'); return showRefOf(a, AL.titlesOf(a)); };
/** What «Watch now» will play: a download holding the whole episode, else the batch in use (to go on in it), else a
 *  download holding it in part, else nothing known yet (the best release is looked for). */
export async function watchPlan(a: Anime, ep: number): Promise<{ task?: Task; picked?: Picked }> {
  const ref = await refOf(a); const task = await taskFor(a.id, ep); if (task && wholeIn(task, (x) => episodeFile(x, ep, ref))) return { task };
  const id = `anime:${a.id}`; const picked = batchInUse(id);
  if (picked && ep && covers(id, picked, 1, ep)) return { picked, ...(task && sameTorrent(task, picked.hash) ? { task } : {}) };
  return task ? { task } : {};
}
export async function watchEpisode(a: Anime, ep: number, title: string, release?: TorrentResult, after?: () => void): Promise<void> {
  // (AN3) A file of the episode on the disk (not a download of the app's): played from there first.
  if (!release) { const l = await import('./epState').then((S) => S.localFor(a, ep)).catch(() => null); if (l && 'path' in l) { const { playLocal } = await import('../views/anime'); await playLocal(a, ep, l.path, l.name); return; } }
  if (!release) {
    const plan = await watchPlan(a, ep);
    // (The batch the last episode came from: gone on in before anything is looked for.)
    if (plan.picked && await goOnInBatch(await animeTarget(a, ep, title, after))) return;
    if (!plan.task && !plan.picked) await sayLacks({ parentId: `anime:${a.id}`, season: 1, episode: ep });
    // (Picking by itself on — Settings → Streaming —, nothing downloaded yet: the stream picked from every source, the
    // next one tried when it does not start.)
    const P = await import('../streams/pick');
    if (P.isEffectivelyEnabled(P.pickPrefs()) && !plan.task) {
      const A = await import('../streams/autoplay'); await A.watchAuto(await animeTarget(a, ep, title, after));
      return;
    }
  }
  return plainEpisode(a, ep, title, release, after);
}
/** An episode as picking by itself sees it (src/streams/autoplay.ts). */
async function animeTarget(a: Anime, ep: number, title: string, after?: () => void): Promise<import('../streams/autoplay').WatchTarget> {
  const query = await buildQuery(a, ep); const ref = await refOf(a); const fileOf = (x: Task) => episodeFile(x, ep, ref);
  const meta = { anilistId: a.id, title, episode: ep || undefined, cover: a.cover, synopsis: synopsisLine(a.description) };
  return { title, target: { kind: 'anime', query }, parentId: `anime:${a.id}`, type: 'series', videoId: `anilist:${a.id}:${ep}`, season: 1, episode: ep, meta, fileOf,
    here: async () => { const x = await taskFor(a.id, ep); return !!x && wholeIn(x, fileOf); },
    torrent: (r, startup, lacks) => watchWith({ title, ...(ep ? { place: { episode: ep } } : {}), find: async () => r, meta: (best) => ({ ...meta, provider: best.provider, hash: best.hash, fileIdx: best.fileIdx, videoHash: best.hints?.videoHash, ...batchMeta(best) }), pick: fileOf, picked: (r2) => rememberPick(a.id, r2, ep), known: (x, hash) => filesKnown(a.id, x, hash, ep, ref), choose: () => void import('../views/animeEntry').then((m) => m.torrentSheet(a, ep, 'stream')), after, ...(startup ? { startup } : {}), ...(lacks ? { lacks } : {}) }),
    list: () => void import('../views/animeEntry').then((m) => m.torrentSheet(a, ep, 'stream')),
    plain: () => plainEpisode(a, ep, title, undefined, after) };
}
/** A torrent's files seen: which episodes of the show it holds, kept with the release picked (streams/batch.ts). */
function filesKnown(id: number, x: Task, hash: string, ep: number, ref: ShowRef): void {
  const vids = x.files.filter((f) => isVideo(f.path)); const fe = (x.meta as { fileEps?: FileEps } | undefined)?.fileEps ?? fileEpsOf(x.files, ref);
  const eps = vids.flatMap((f) => fe[String(f.index)] ?? []);
  // (The episode is in it and the numbers do not say so: they count otherwise than the show — nothing told by them.)
  const odd = !!ep && !eps.includes(ep) && episodeFile(x, ep, ref) >= 0;
  noteFiles(`anime:${id}`, hash, vids.length, odd ? [] : eps.map((n) => ({ episode: n })), { episode: ep || undefined });
}
/** An episode as picking by itself sees it, by its show's id (the player's stream switcher, src/player/pc/streams.ts). */
export async function animeWatchTarget(anilistId: number, ep: number): Promise<import('../streams/autoplay').WatchTarget> {
  const al = await import('../anilist'); const a = await al.media(anilistId);
  const { titleOf } = await import('../views/anime'); return animeTarget(a, ep, `${titleOf(a)} · ${t('episodeN', { n: ep })}`);
}
/** The episode after `ep` for the player's next-episode card (src/streams/nextUp.ts): null when it has not aired. A
 *  download holding it, or a batch picked before that covers it, is ready — played as it is. */
export async function nextUpAnime(anilistId: number, ep: number): Promise<import('../streams/nextUp').NextUp | null> { return upAnime(anilistId, ep + 1); }
/** Episode `n` of a show as the player's queue plays it (src/library/queuePlay.ts) — with no `n`, the one after the
 *  list's progress —: null when it has not aired. */
export async function upAnime(anilistId: number, n?: number): Promise<import('../streams/nextUp').NextUp | null> {
  const al = await import('../anilist'); const a = await al.media(anilistId);
  n ??= Math.max(a.entry?.progress ?? 0, (await import('./myLibrary')).entry(anilistId)?.progress ?? 0) + 1; const aired = a.nextAiring ? a.nextAiring.episode - 1 : a.episodes ?? 0; if (!aired || n > aired || n < 1) return null;
  const { titleOf } = await import('../views/anime'); const title = `${titleOf(a)} · ${t('episodeN', { n })}`;
  const plan = await watchPlan(a, n); const ep = n; const w = await animeTarget(a, ep, title);
  return { label: title, w, ...(a.cover ? { thumb: a.cover } : {}), ...(plan.task || plan.picked ? { ready: async () => { if (!plan.picked || !(await goOnInBatch({ ...w, next: true }))) await plainEpisode(a, ep, title); } } : {}) };
}
async function plainEpisode(a: Anime, ep: number, title: string, release?: TorrentResult, after?: () => void): Promise<void> {
  // (As in the torrent-streaming app: the releases to choose from, the best one first — unless one is already here (or a batch
  // picked before goes on), or picking by itself was chosen.)
  if (!release && !getSettings().animeWatchAuto) { const plan = await watchPlan(a, ep); if (!plan.task && !plan.picked) { const m = await import('../views/animeEntry'); await m.torrentSheet(a, ep, 'stream'); return; } }
  const ref = await refOf(a);
  return watchWith({
    title, ...(ep ? { place: { episode: ep } } : {}),
    have: release ? undefined : async () => taskFor(a.id, ep),
    find: async () => { if (release) return release; const p = (await watchPlan(a, ep)).picked; return p && !p.direct ? releaseOfBatch(p) : findBest(a, ep); },
    meta: (best) => ({ anilistId: a.id, title, episode: ep || undefined, cover: a.cover, synopsis: synopsisLine(a.description), provider: best.provider, hash: best.hash, fileIdx: best.fileIdx, ...batchMeta(best) }),
    pick: (x) => episodeFile(x, ep, ref), known: (x, hash) => filesKnown(a.id, x, hash, ep, ref),
    picked: (r) => rememberPick(a.id, r, ep),
    choose: () => void import('../views/animeEntry').then((m) => m.torrentSheet(a, ep, 'stream')),
    // (Picked in a sheet: it is put back when the player is left.)
    after,
  });
}
/** The watcher itself, for anime and for films and series: a download already there, or the release `find`
 *  gives added to play in order (only its one file when it names one), then played as soon as its files are known. */
export async function watchWith(o: { title: string; have?: () => Promise<Task | undefined>; find: () => Promise<TorrentResult | null>; meta: (r: TorrentResult) => Task['meta']; pick: (x: Task, r?: TorrentResult) => number; picked?: (r: TorrentResult) => void; choose?: () => void;
  /** The episode asked for: what its file is played as. */ place?: { season?: number; episode?: number };
  /** The torrent's files seen, before the episode's is taken. */ known?: (x: Task, hash: string) => void;
  /** The torrent has no file of the episode (`pick` gave −1): gone on another way — else it is said, with the list to choose from. */ lacks?: () => void;
  /** The chooser sheet the stream was picked in: put back when the player is left. */ after?: () => void;
  /** A release picked by itself (src/streams/autoplay.ts): told when it does not start — the download failed, or its
   *  details or first data did not come within `ms` —; true when the next one is taken (this start then ends). */
  startup?: { ms: number; fail: (why: string) => boolean } }): Promise<void> {
  running?.stop();
  const title = o.title;
  let stopped = false; let taskId = ''; let madeHere = false; let off: (() => void) | null = null; let chosen: TorrentResult | undefined; let gen = 0;
  const K = await import('../player/streamKeep');
  // (The player's own screen opens at once, from wherever the user is; everything below happens behind it. Back stops it
  // all: no more asking, no listener, and a download this start made that got nothing is taken away again.)
  const { openStart } = await import('../player/starting');
  const stop = () => { gen++; stopped = true; off?.(); off = null; if (running === me) running = null; };
  const me = { stop: () => { stop(); start.close(); } }; running = me;
  const start = openStart({ title, onCancel: () => { stop(); void leave(); }, after: o.after });
  /** Back during the start: a download made only for this stream and still empty goes; one with data is just a download. */
  async function leave() {
    if (!taskId || !madeHere) return; const id = taskId;
    const x = (await getEngine().list().catch(() => [] as Task[])).find((y) => y.id === id);
    // (Only a task this very action created — it carries the marker from its creation — ever goes; a download the user already had is never touched.)
    if (x && (x.meta as { streamMade?: boolean } | undefined)?.streamMade === true && (x.done ?? 0) <= 0) { try { await getEngine().remove(id, true); } catch { /* gone */ } K.unmark(id); } else K.unmark(id);
  }
  const fail = (why: string, retry = true) => { start.fail(why, { retry: retry ? () => void run() : undefined, another: o.choose }); };
  async function run(): Promise<void> {
    const my = ++gen; stopped = false; running = me; off?.(); off = null;
    // (On the computer aria2c may be late or stopped: started again first; still not there — why, not «get the app».)
    if (!getEngine().streamUrl && platformEngineProblem()) await retryPlatformEngine();
    if (my !== gen) return;
    const eng = getEngine();
    if (!eng.streamUrl) { const why = platformEngineProblem(); fail(why ? t('engineUnavailable', { why }) : t('watchNeedsApp'), false); return; }
    start.status(t('watchFinding'), 8);
    try {
      let task: Task | undefined = await o.have?.(); if (my !== gen) return; const existing = !!task;
      if (!task) {
        const best = await o.find(); if (my !== gen) return;
        // (Nothing found: said, with the way to choose a release by hand — searched by any name.)
        if (!best) { fail(t('watchNone')); return; }
        chosen = best; start.status(best.title, 25); o.picked?.(best);
        // (The same release already among the downloads — a batch picked before: used, not added again.)
        const same = best.hash ? taskOfBatch(await eng.list().catch(() => [] as Task[]), best.hash, (x) => o.pick(x, best)) : undefined;
        if (my !== gen) return;
        if (same) task = same; else {
          const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(o.meta(best))).catch((e) => { throw e; });
          task = await eng.add({ ...(dir ? { dir } : {}), source: best.url ? { url: best.url, ...(best.headers ? { headers: best.headers } : {}) } : { magnet: magnetOf(best) }, name: best.url ? best.title : undefined, sequential: true, files: !best.url && best.fileIdx !== undefined ? [best.fileIdx] : undefined, meta: { ...o.meta(best), streamMade: true } as Task['meta'] });
          madeHere = true; K.markMade(task.id);
          if (my !== gen) { taskId = task.id; await leave(); return; }
        }
      }
      taskId = task.id;
      const ready = (x: Task) => x.files.length > 0 && (x.kind !== 'torrent' || x.state !== 'metadata');
      const go = async (got: Task) => {
        let x = got;
        off?.(); off = null; if (my !== gen) return;
        const hash = chosen?.hash || x.infoHash || ''; if (x.kind === 'torrent' && hash) o.known?.(x, hash);
        const fi = chosen?.fileIdx !== undefined && x.files.some((f) => f.index === chosen!.fileIdx) ? chosen.fileIdx : o.pick(x, chosen);
        // (No file of this episode: another episode is never played in its place. What was added for it goes.)
        if (fi < 0) {
          if (madeHere) { await eng.remove(x.id, true).catch(() => undefined); K.unmark(x.id); } taskId = ''; madeHere = false; if (my !== gen) return;
          if (o.startup?.fail(t('releaseLacks'))) { stop(); start.close(); return; }
          if (o.lacks) { stop(); start.close(); o.lacks(); } else fail(t('releaseLacks'), false);
          return;
        }
        // (A new release: only the episode's file. One already here, a batch gone on in: this file first, the rest as they were.)
        const reuse = existing || !madeHere || (x.addedAt && Date.now() - x.addedAt > 30000);
        if (x.kind === 'torrent' && x.files.length > 1 && eng.setFiles && !(reuse && fileComplete(x, fi))) {
          const want = x.files.map((f) => (f.index === fi ? 2 : reuse ? (f.priority === 2 ? 1 : f.priority) : 0) as 0 | 1 | 2);
          const taken = await eng.setFiles(x.id, want).then(() => true, () => false); if (my !== gen) return;
          // (A computer's finished torrent takes no more files: the same torrent once more, for this file alone, beside it.)
          if (!taken && x.state === 'done' && x.source.magnet) {
            const nx = await eng.add({ ...(x.dir ? { dir: x.dir } : {}), source: { magnet: x.source.magnet }, sequential: true, files: [fi], meta: { ...x.meta, ...(chosen ? o.meta(chosen) : {}), batch: undefined, fileIdx: fi, streamMade: true } as Task['meta'] });
            taskId = nx.id; madeHere = true; K.markMade(nx.id); if (my !== gen) { await leave(); return; }
            x = nx.files.some((f) => f.index === fi) ? nx : { ...nx, files: x.files.map((f) => ({ ...f, priority: (f.index === fi ? 2 : 0) as 0 | 2, done: 0 })) };
          } else x = { ...x, state: x.state === 'done' ? 'downloading' : x.state, files: x.files.map((f, k) => ({ ...f, priority: want[k] })) };
        }
        if (x.state === 'paused' && reuse) await eng.resume(x.id).catch(() => undefined);
        if (my !== gen) return;
        start.status(t('watchOpening'), 100); running = null;
        // (The same screen goes on as the real player: its own guard says «Starting the stream…» from the first moment.)
        const { playTaskFile } = await import('../views/player'); await playTaskFile(x, fi, { start, after: o.after, another: o.choose, ...(o.place ? { place: o.place } : {}), ...(o.startup ? { startup: o.startup } : {}) });
      };
      if (ready(task)) { await go(task); return; }
      start.status(t('watchMeta'), 40);
      // (A picked release whose details do not come in time, or whose download fails, gives way to the next one.)
      const giveUp = (why: string): boolean => { if (my !== gen || !o.startup?.fail(why)) return false; stop(); start.close(); void leave(); return true; };
      const suTimer = o.startup ? window.setTimeout(() => { if (my === gen && !ready(task!)) giveUp(t('streamNoStart')); }, o.startup.ms) : 0;
      off = eng.onChange((ts) => {
        const x = ts.find((y) => y.id === taskId); if (!x || my !== gen) { if (my !== gen) window.clearTimeout(suTimer); return; }
        if (x.state === 'failed') { off?.(); off = null; window.clearTimeout(suTimer); if (giveUp(x.error ?? t('watchNone'))) return; fail(x.error ?? t('watchNone')); return; }
        if (ready(x)) window.clearTimeout(suTimer);
        if (ready(x)) { void go(x); return; }
        start.status(`${t('watchMeta')} · ${t('peersN', { n: localDigits(x.peers ?? 0) })}`, 40);
      });
    } catch (e) { if (my === gen) fail(String((e as Error).message ?? e)); }
  }
  await run();
}
/** The synopsis's first sentence or so, short enough for one line of the pause overlay. */
function synopsisLine(d?: string): string | undefined { const x = (d ?? '').replace(/\s+/g, ' ').trim(); if (!x) return undefined; const m = /^(.{40,220}?[.!?。])\s/.exec(x + ' '); return m ? m[1] : x.length > 220 ? `${x.slice(0, 217)}…` : x; }
