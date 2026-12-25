// «Watch now» with picking by itself: the last link reused while it is young; else the sources gathered and, as the
// wait setting says, the pick made once (the release group of the last episode first, then the first stream or the
// first matching the pattern); nothing picked — the list. A picked stream that does not start (an error, or nothing
// within the start-up time) gives way to the next one after it, from where it would have started, as many times as
// set; a message names the source it moved to; Back stops it; the user's own choice is never replaced. A torrent
// cached on a debrid service plays from the service's link (./resolve.ts); not cached, or the service failing, peer
// to peer as before — a refused key, an account not premium or too many requests said. A stream already downloaded
// plays from the disk first.
import { toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import type { TorrentResult } from '../anime/providers';
import { gather, type Session, type Target } from './gather';
import type { StreamItem } from './parse';
import { canPlayExternally } from '../views/player';
import { markDead, shortIsStub, STUB_TTL_MS, PREFLIGHT_STUB_TTL_MS } from './dead';
import { runtimeMinutes } from './score';
import { rightFor } from './favoured';
import { onStreamStarted } from './hooks';
import { lastLinkKey, pickPrefs, isEffectivelyEnabled, effectivePrefs, pickStream, lastLink, saveLastLink, dropLastLink, saveBinge, bingeOf, fallbackActive, FallbackRun, nextCandidate, UNLIMITED, HARD_TIMEOUT_MS, type PickCtx, type PickPrefs } from './pick';

/** What a failing start is told: the reason; true when the next stream is taken (the failing start then ends quietly). */
export type StartFail = (why: string) => boolean;
export interface Startup { ms: number; fail: StartFail; stub?: (durationSec: number) => boolean }
export interface WatchTarget {
  title: string; target: Target;
  /** The title the release group and the last link belong to, and this episode's place. */
  parentId: string; type: string; videoId: string; season?: number; episode?: number;
  meta: Task['meta'];
  /** A torrent started with the app's own watcher. */
  torrent: (r: TorrentResult, startup?: Startup, /** The torrent has no file of the episode. */ lacks?: () => void) => Promise<void>;
  /** The list to choose from (nothing picked, or «Another stream»). */
  list: () => void;
  /** Picking by itself is off: the app's own «Watch now». */
  plain: () => Promise<void>;
  /** Played on from the previous episode (the next-episode rules — src/streams/nextUp.ts). */
  next?: boolean;
  /** The episode's file in a torrent's (−1: not in it), and whether a download holds it whole (./batch.ts). */
  fileOf?: (x: Task) => number; here?: () => Promise<boolean>;
  /** Not from the batch in use: it lacks the episode, or another source was asked for. */
  fresh?: boolean;
  /** Started by the card's countdown: the picked stream announced with 3-2-1 first; any input cancels (the list). */
  countdown?: boolean;
}
// (Another app plays it: failing over is off — what happens there is not seen from here.)
const external = (): boolean => canPlayExternally() && getSettings().playerWith === 'external';
const torrentsHere = (): boolean => !!getEngine().streamUrl;
/** The last link's key for this episode. */
export const lastKeyFor = (w: Pick<WatchTarget, 'type' | 'videoId' | 'parentId' | 'season' | 'episode'>): string => lastLinkKey(w.type, w.videoId, w.parentId, w.season, w.episode);

/** The pick as the wait setting says: at once on each arrival (0), after N seconds or when every source answered, or
 *  on each arrival with no limit (the list after a minute all the same); settled once. */
export async function waitForPick(s: Session, ctx: PickCtx, p: PickPrefs = ctx.prefs, cancelled: () => boolean = () => false): Promise<StreamItem | null> {
  const secs = p.streamAutoPlayTimeoutSeconds; const unlimited = secs >= UNLIMITED;
  return new Promise<StreamItem | null>((resolve) => {
    let settled = false; let busy = false; let again = false; let timer: ReturnType<typeof setTimeout> | undefined; let off = () => {};
    const end = (x: StreamItem | null) => { if (settled) return; settled = true; clearTimeout(timer); off(); resolve(x); };
    const elapsed = { v: secs === 0 };
    const evaluate = async () => {
      if (settled) return; if (cancelled()) { end(null); return; }
      if (busy) { again = true; return; } busy = true;
      try {
        const arrived = s.groups.some((g) => g.state !== 'loading'); const full = elapsed.v || !s.loading || unlimited;
        // (Before the wait is over only the release group's own match may start; after it, the full pick.)
        const r = await pickStream(s.items(), full ? ctx : { ...ctx, prefs: { ...ctx.prefs, streamAutoPlayMode: 'MANUAL' } });
        if (r.pick) { end(r.pick); return; }
        if (!s.loading) { end(null); return; }
        if (secs === 0 && arrived) { end(null); return; }
        if (elapsed.v && !unlimited && secs > 0) { end(null); return; }
      } finally { busy = false; if (again && !settled) { again = false; void evaluate(); } }
    };
    off = s.subscribe(() => void evaluate());
    timer = setTimeout(() => { if (unlimited) { end(null); return; } elapsed.v = true; void evaluate(); }, unlimited ? HARD_TIMEOUT_MS : secs * 1000);
  });
}

/** «Watch now» for a target: the last link, the pick, or the list. */
export async function watchAuto(w: WatchTarget): Promise<void> {
  // (The batch the show's last episode was streamed from first — ./batch.ts —, whatever the settings pick.)
  if (!w.fresh && await (await import('./batch')).goOnInBatch(w)) return;
  // (The next episode played on: «I choose» with next-episode playing or the release group becomes «the first stream»,
  // for the pick and for failing over alike.)
  const prefs = w.next ? effectivePrefs(pickPrefs(), true) : pickPrefs(); const key = lastKeyFor(w);
  if (prefs.streamReuseLastLinkEnabled) {
    const e = lastLink(key, prefs.streamReuseLastLinkCacheHours);
    if (e?.item) { await play(w, e.item, prefs, { auto: true, session: null }); return; }
  }
  if (!isEffectivelyEnabled(prefs)) { await w.plain(); return; }
  const { openStart } = await import('../player/starting');
  let stop = false; const start = openStart({ title: w.title, meta: w.meta, onCancel: () => { stop = true; } }); start.status(t('watchFinding'), 8);
  const session = await gather(w.target); if (stop) return;
  const ctx = ctxOf(w, prefs, await audioLangs());
  let pick = await waitForPick(session, ctx, prefs, () => stop || start.cancelled); if (stop || start.cancelled) return;
  // (A picked link that is a stub — an add-on's «not available» clip, a dead link — gives way to the next at once.)
  if (pick && ctx.stub && (await ctx.stub(pick))) { const run = new FallbackRun(prefs.streamAutoPlayFallbackMaxSources); run.mark(pick, false); pick = await nextCandidate(run, pick, ctx, () => session.items(), () => session.loading); if (stop || start.cancelled) return; }
  if (pick && w.countdown) {
    const p = pick; const go = await start.countdown(3, (n) => t('nextPlaysIn', { name: p.sourceKind === 'builtin' ? t('streamBuiltin') : p.sourceName, n: localDigits(n) }));
    if (start.cancelled) return;
    if (!go) { start.close(); w.list(); return; }
  }
  start.close();
  if (!pick) { w.list(); return; }
  await play(w, pick, prefs, { auto: true, session });
}
/** Whether a direct link is a stub (./preflight.ts: under 5 MiB, 404 or 410): remembered a while (./dead.ts). */
const isStub = async (s: StreamItem): Promise<boolean> => { if (!s.url) return false; const r = await (await import('./preflight')).preflightCheck(s.url, s.headers); const stub = !r.ok && r.reason === 'stub'; if (stub) markDead(s, `preflight_stub_${r.sizeBytes ?? 0}b`, PREFLIGHT_STUB_TTL_MS); return stub; };
/** The user's audio languages (the player's), for the best pick. */
const audioLangs = async (): Promise<string[]> => { try { return ((await import('../player/prefs')).getPrefs().audioLangs ?? []).map((x) => x.slice(0, 2).toLowerCase()); } catch { return []; } };
/** What the best pick knows of the title: its kind, release date and length. */
const titleFacts = (w: WatchTarget) => { const x = w.target; return x.kind === 'title' ? { kind: x.type, released: x.released, runtime: runtimeMinutes(x.runtime) } : { kind: 'series' as const }; };
const ctxOf = (w: WatchTarget, prefs: PickPrefs, langs: string[] = []): PickCtx => ({ prefs, torrents: torrentsHere(), binge: bingeOf(w.parentId), season: w.season, episode: w.episode, titles: [w.title], stub: isStub, score: { ...titleFacts(w), langs, ...rightFor(w.target) }, ...(w.next ? { nextEpisode: true } : {}) });

/** One stream started: kept as the last link and the release group; a picked one with failover when that is on. */
export async function play(w: WatchTarget, s: StreamItem, prefs: PickPrefs = pickPrefs(), o: { auto: boolean; session: Session | null; run?: FallbackRun }): Promise<void> {
  // (Kept without the services' cache answers: by the time it is played again they are asked afresh. Kept once the
  // player shows its picture — a stream that never starts is not reused —; at once for the outside player, which
  // says nothing back.)
  const key = lastKeyFor(w); const keep = () => { saveLastLink(key, { ...s, cached: {} }); if (s.bingeGroup) saveBinge(w.parentId, s); void import('./batch').then((B) => B.noteStream(w, s)); };
  if (external()) { onStreamStarted(null); keep(); } else onStreamStarted(keep);
  let run = o.run; const active = o.auto && fallbackActive(prefs, external());
  if (active && !run) { run = new FallbackRun(prefs.streamAutoPlayFallbackMaxSources); run.mark(s, false); }
  // (Short enough to be an add-on's «not available» clip: remembered and passed over — ./dead.ts.)
  const facts = titleFacts(w);
  const stub = (d: number): boolean => { if (!shortIsStub({ durationSec: d, runtimeMinutes: 'runtime' in facts ? facts.runtime : undefined, anime: w.target.kind === 'anime', bytes: s.size })) return false; markDead(s, `stub_${Math.round(d)}s`, STUB_TTL_MS); return true; };
  const startup: Startup | undefined = active && run ? { ms: prefs.streamAutoPlayFallbackStartupTimeoutSeconds * 1000, fail: (why) => failOver(w, s, prefs, run!, o.session, why), stub } : undefined;
  // (Already downloaded: the file from the disk, before any service or peer is asked — ./localFirst.ts.)
  const local = s.url || s.infoHash ? await localDone(w, s) : null;
  if (local) { const { playTaskFile } = await import('../views/player'); await playTaskFile(local.task, local.fileIndex, startup ? { startup } : {}); return; }
  if (s.url) await playUrl(w, s, startup);
  else if (s.infoHash) await playHash(w, s, startup);
  else { toast(t('streamCantPlay'), 'error'); w.list(); }
}
const localDone = async (w: WatchTarget, s: StreamItem) => {
  const tasks = await Promise.resolve().then(() => getEngine().list()).catch(() => [] as Task[]);
  return tasks.length ? (await import('./localFirst')).completedFor(tasks, s, { season: w.season, episode: w.episode }) : null;
};
/** The next stream after a failed one, or the end: its last link forgotten and the reason shown. */
function failOver(w: WatchTarget, failed: StreamItem, prefs: PickPrefs, run: FallbackRun, session: Session | null, why: string): boolean {
  // (A stream picked by itself that did not play is passed by for a while — ./dead.ts.)
  markDead(failed, 'load-failed', STUB_TTL_MS);
  if (run.left <= 0 || run.cancelled) { dropLastLink(lastKeyFor(w)); return false; }
  void (async () => {
    const { openStart } = await import('../player/starting');
    const start = openStart({ title: w.title, meta: w.meta, onCancel: () => { run.cancelled = true; } }); start.status(t('streamTryingNext'), 10);
    const s = session ?? (await gather(w.target));
    const next = await nextCandidate(run, failed, ctxOf(w, prefs, await audioLangs()), () => s.items(), () => s.loading);
    if (start.cancelled || run.cancelled) return;
    if (!next) { dropLastLink(lastKeyFor(w)); start.fail(t('streamFallbackNone', { why }), { another: w.list }); return; }
    run.mark(next, true); start.close();
    toast(t('streamFellBack', { name: next.sourceKind === 'builtin' ? t('streamBuiltin') : next.sourceName }), 'info', 4000);
    await play(w, next, prefs, { auto: true, session: s, run });
  })();
  return true;
}
async function playHash(w: WatchTarget, s: StreamItem, startup?: Startup): Promise<void> {
  // (The services down — two failures of theirs in a row — the torrent goes peer to peer at once for a while.)
  const R = await import('./resolve'); const services = R.debridStreak.down ? [] : await R.streamServices();
  if (services.length) {
    const { openStart } = await import('../player/starting');
    const ac = new AbortController(); const hint = R.hintOf(w);
    const start = openStart({ title: w.title, meta: w.meta, onCancel: () => ac.abort() }); start.status(t('streamDebridLink', { service: services[0].name }));
    await R.checkCached(s, services, ac.signal);
    const holder = services.find((d) => s.cached?.[d.id] === true);
    if (holder) start.status(t('streamDebridLink', { service: holder.name }));
    let r = holder ? await R.resolveViaDebrids(s, services, ac.signal, hint) : null;
    // (A failure on the service's side tried once more after a moment, the same stream from the same service.)
    if (r && R.debridSide(r) && !start.cancelled) { await new Promise((ok) => setTimeout(ok, 1500)); if (!start.cancelled) r = await R.resolveViaDebrids(s, services, ac.signal, hint); }
    if (start.cancelled) return;
    if (r && R.debridStreak.note(r)) toast(t('streamDebridDown', { service: (holder ?? services[0]).name }), 'info', 6000);
    if (r?.ok) {
      // (The link failing to start is let go, so the next try asks the service again.)
      const up: Startup | undefined = startup && { ms: startup.ms, stub: startup.stub, fail: (why) => { R.dropPrepared(s, r.via, hint); return startup.fail(why); } };
      await playUrl(w, { ...s, url: r.data.url, headers: undefined, filename: r.data.name, ...(r.data.size ? { videoSize: r.data.size, ...(s.videoSize && s.videoSize !== r.data.size ? { videoHash: undefined } : {}) } : {}) }, up, start);   // (another size: another file than the one the add-on's fingerprint is of)
      return;
    }
    start.close();
    const why = r && R.accountTrouble(r); if (why) toast(why, 'error', 6000);
  }
  await w.torrent(s.release, startup);
}
async function playUrl(w: WatchTarget, s: StreamItem, startup?: Startup, opened?: import('../player/starting').Start): Promise<void> {
  const { openPlayer } = await import('../views/player'); const { openStart } = await import('../player/starting');
  const headers = s.headers ?? {}; const label = s.filename || s.release.title || w.title;
  const start = opened ?? openStart({ title: w.title, meta: w.meta, onCancel: () => undefined }); start.status(t('streamStarting'));
  const meta = { ...(w.meta ?? {}), provider: s.sourceName, ...(s.filename ? { filename: s.filename } : {}), ...(s.videoSize ? { videoSize: s.videoSize } : {}), videoHash: s.videoHash } as Task['meta'];
  // (An add-on link that only redirects to the file: followed once here, so the player's seeks skip the add-on.)
  const url = await import('./playRedirect').then((m) => m.resolvePlayRedirect(s.url!, s.headers)).catch(() => s.url!);
  const inAppUrl = async () => { const S = await import('../anime/stream'); return S.playableUrl({ url, type: /\.m3u8(\?|$)/i.test(url) ? 'm3u8' : 'mp4' } as never, headers); };
  await openPlayer('', label, { meta, origin: { url, headers, hls: /\.m3u8(\?|$)/i.test(url) }, inAppUrl, start, another: w.list, retry: () => void playUrl(w, s, startup), ...(startup ? { startup } : {}) });
}
