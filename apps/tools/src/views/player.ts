// Playing a video: in another app (another app on a phone; the system's player on a computer) or in the
// app's own player — the Player add-on, installed on the spot the first time it is chosen. Which one is asked each
// time until a choice is remembered (Settings → Player). The web has only the in-app way.
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { t } from '../i18n';
import { pushLayer } from '../ui/backstack';
import { openExternal, ktPlugin, nativePlatform, openFolder } from '../native';
import { getSettings, updateSettings } from '../settings';
import { getEngine, isVideo } from '../engine';
import type { Task } from '../engine/types';
import { forgetPlayerOpen } from '../player/returnTo';
import { casting } from '../cast/active';
import type { ServerPlay } from '../video/mediaServer';

type PlayOpts = { task?: Task; fileIndex?: number; localPath?: string; playlist?: { url: string; name: string; localPath?: string; task?: Task; fileIndex?: number; meta?: Task['meta']; subtitles?: PlayOpts['subtitles']; startAt?: number; server?: ServerPlay; /** Its address asked only when it plays (its url a `kt-lazy:` stub). */ resolve?: () => Promise<string>; /** Its lasting id (player/source.ts memKey). */ memKey?: string }[]; meta?: Task['meta']; /** The file's lasting id when its address is not one (player/source.ts). */ memKey?: string;
  /** A media server's item: the player tells the server what plays (src/video/mediaServer.ts). */ server?: ServerPlay; subtitles?: { url: string; name: string; lang?: string; isDefault?: boolean }[]; headers?: Record<string, string>; startAt?: number; forCaller?: boolean;
  /** An online source as the site gives it (its headers, HLS or not): another app gets it through the relay; the app's own player gets `inAppUrl()` (the proxy the web view needs). */ origin?: { url: string; headers: Record<string, string>; hls?: boolean }; inAppUrl?: () => Promise<string>;
  /** The app's own player: a fresh address when the one it plays has expired (src/player/streamGuard.ts). */ renew?: () => Promise<string>;
  /** The screen opened at once while the source is still being found (src/player/starting.ts): the real player takes its place. */ start?: import('../player/starting').Start;
  /** Its subtitles were asked about already (a video brought back from a television — src/cast/run.ts). */ picked?: import('../subs/before').PickedSubs;
  /** Called when the player is left (back, the end): the chooser the stream was picked in is put back. */ after?: () => void;
  /** The way to choose another stream when this one fails (the chooser again). */ another?: () => void;
  /** The start asked again (Try again on the start's failure sheet). */ retry?: () => void;
  /** A stream picked by itself: told when it does not start (src/player/player.ts). */ startup?: { ms: number; fail: (why: string) => boolean; stub?: (durationSec: number) => boolean } };
export type { PlayOpts };
export type PlayWith = 'ask' | 'app' | 'external';
export const canPlayExternally = (): boolean => { const p = nativePlatform(); return p === 'android' || p === 'desktop'; };

export async function openPlayer(url: string, name: string, opts: PlayOpts = {}): Promise<void> {
  try { await openPlayerNow(url, name, opts); } finally { opts.start?.handover(); }
}
async function openPlayerNow(url: string, name: string, opts: PlayOpts): Promise<void> {
  // (One question at most: the hand-over's own chooser — the app's own player or the outside way — asks it, with the
  // default for this kind of video; «Watch videos with» in Settings feeds that default. No second sheet before it.)
  const how: 'app' | 'external' = !casting() && canPlayExternally() && getSettings().playerWith !== 'app' ? 'external' : 'app';
  // (A video opened from a folder: its folder's other videos become the queue, in name order, when the player's setting says.)
  if (!opts.playlist && opts.localPath && !opts.task) { try { const { getPrefs } = await import('../player/prefs'); if (getPrefs().autoQueueFolder !== false) { const { siblingFiles, localFileUrl } = await import('../player/files'); const sibs = (await siblingFiles(opts.localPath)).filter((p) => /\.(mkv|mp4|m4v|webm|avi|mov|wmv|flv|ts|m2ts|mts|mpg|mpeg|ogv|3gp)$/i.test(p)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); if (sibs.length > 1 && sibs.includes(opts.localPath)) { const pl = []; for (const p of sibs) { const u = p === opts.localPath ? url : await localFileUrl(p); if (u) pl.push({ url: u, name: p.split('/').pop() ?? p, localPath: p }); } if (pl.length > 1) opts = { ...opts, playlist: pl }; } } } catch { /* alone */ } }
  // (A file moved or renamed since it was watched: its place comes with it, before it opens.)
  await import('../player/followFile').then((f) => f.beforePlay({ url, name, ...opts })).catch(() => undefined);
  if (how === 'external') {
    // (Another app: the player for this kind of source, the relay when the source needs headers, subtitles and the
    // start handed over, and what the app tells back fed to the same «watched» hook — src/player/external.)
    const ext = await import('../player/external/run'); const { serviceOf } = await import('../player/external/logic');
    const srcUrl = opts.origin?.url ?? url; const headers = opts.origin?.headers ?? opts.headers;
    const key = opts.localPath ?? srcUrl.replace(/^http:\/\/127\.0\.0\.1:\d+/, 'stream:');
    const service = serviceOf({ taskKind: opts.task?.kind, localPath: opts.localPath, headers, online: !!opts.origin });
    const handled = await ext.playExternally({ src: ext.sourceFor({ url: srcUrl, name, localPath: opts.localPath, headers, hls: opts.origin?.hls, subtitles: opts.subtitles, startAt: opts.startAt, key }), service, key, task: opts.task, fileIndex: opts.fileIndex, meta: opts.meta, fallback: () => void inApp(url, name, opts) });
    if (handled) { forgetPlayerOpen(); return; }
    if (await external(url, name, opts.localPath)) { forgetPlayerOpen(); return; }
  }
  await inApp(url, name, opts);
}
/** The app's own player (the Player add-on), with mpv on a phone when it is here. */
async function inApp(url: string, name: string, opts: PlayOpts): Promise<void> {
  if (!url && opts.inAppUrl) { try { url = await opts.inAppUrl(); } catch (e) { const why = String((e as Error).message ?? e); if (opts.start && !opts.start.cancelled) { opts.start.fail(why, { retry: opts.retry, another: opts.another ?? opts.after }); return; } toast(why, 'error'); return; } }
  if (opts.start?.cancelled) return;
  // (A television plays: what is opened goes to it, without a player here — src/cast.)
  if (casting() && !opts.forCaller) { const { start: _s, retry: _r, ...rest } = opts; void _s; void _r; (await import('../player/player')).openPlayer({ url, name, ...rest }); return; }
  // (Where it goes back to — the app's own player only, not another app's, nor a video handed in by another app.)
  if (!opts.forCaller) await import('../player/returnTo').then((r) => r.notePlayerOpen(opts.task?.meta ?? opts.meta)).catch(() => undefined);
  if (!getSettings().addons.includes('player')) {
    // (Offered in the download card, with its ffmpeg; declined or offline: the system's own controls this time.)
    const { needAddon } = await import('../addons/need');
    // (Where mpv is the only player — Android, Windows —: another app plays it then, never the web view's.)
    if (!(await needAddon('player', t('addonWhyPlayer')))) { const plat = nativePlatform(); if (plat === 'android' || plat === 'desktop') { if (!(await external(url, name, opts.localPath))) toast(t('stateFailed'), 'error'); return; } bare(url, name, opts.task?.meta ?? opts.meta); return; }
  }
  // (mpv is the player: on Android shipped in the APK, on Windows with the program. Its files missing or damaged there
  // are fetched again first (the repair pack), the card saying why; still not there, nothing plays and it is said — never
  // the web view. A shell without it (the Linux/macOS dev shell, the browser and its tests): the web view's.)
  let engine: 'mpv' | 'web' = 'web'; const plat = nativePlatform();
  if (plat === 'android' || plat === 'desktop') {
    const M = await import('../player/mpv'); const pr = await M.mpvProbe(); let here = pr.available;
    const P = await import('../packs'); const only = plat === 'android' ? !!pr.bundled : P.mpvPackHere();
    if (!here && only) { if (await P.ensurePacks(['mpv'], t(plat === 'android' ? 'packWhyMpvPhone' : 'packWhyMpvPc'), { start: true, force: true }).catch(() => false)) here = await M.mpvAvailable(); if (!here) { toast(t('mpvFilesMissing'), 'error', 8000); return; } }
    if (here) engine = 'mpv';
  }
  if (opts.start?.cancelled) return;
  // (Subtitles chosen before a stream starts, when that is on: views/subsBefore.ts.)
  const m = opts.task?.meta ?? opts.meta; let picked = opts.picked;
  if (!picked && getSettings().subsBefore && !opts.localPath && !opts.forCaller && (m?.anilistId || m?.imdbId)) { picked = await import('./subsBefore').then((B) => B.chooseBefore({ meta: m, name })).catch(() => undefined); if (opts.start?.cancelled) return; }
  const { start: _s, retry: _r, ...rest } = opts; void _s; void _r;
  const { openPlayer: full } = await import('../player/player'); full({ url, name, ...rest, engine, ...(picked ? { picked } : {}) });
}
/** Handed to another app: the phone's chooser (the file itself, or the local stream while it comes), or the
 *  computer's default player for a file. False when there is no way, so the in-app player takes it. */
async function external(url: string, name: string, localPath?: string): Promise<boolean> {
  const p = ktPlugin() as unknown as { openWith?(o: { url?: string; path?: string; mime: string; title: string }): Promise<void> } | null;
  try {
    if (p?.openWith) { await p.openWith({ url: localPath ? undefined : url, path: localPath, mime: 'video/*', title: name }); return true; }
    if (localPath && (await openFolder(localPath))) return true;
    if (window.kurokawaTools) { await openExternal(url); return true; }
  } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  return false;
}
/** The browser's own <video> (when the Player add-on cannot be fetched): the browser build and the Linux dev shell only. */
function bare(url: string, name: string, meta?: { anilistId?: number; episode?: number }): void {
  const video = h('video', { src: url, controls: true, autoplay: true, playsinline: true, class: 'kt-video' }) as HTMLVideoElement;
  const root = h('div', { class: 'player-view', role: 'dialog', 'aria-label': name },
    h('div', { class: 'player-bar' }, iconButton('back', t('back'), close), h('span', { class: 'grow', dir: 'auto' }, name)), video);
  const unBack = pushLayer({ kind: 'player', name: 'plain player', on: () => root.isConnected, back: () => { close(); return true; } });
  let watched = false; video.addEventListener('ended', () => { watched = true; });
  function close() { unBack(); video.pause(); video.removeAttribute('src'); video.load(); root.remove(); const at = location.hash; void import('../player/returnTo').then((r) => r.playerClosed({ watched, meta, at })); }
  video.addEventListener('error', () => { toast(t('stateFailed'), 'error'); close(); void openExternal(url); });
  document.body.append(root);
}
/** The files whose episodes run without a gap around `cur`'s; all of them when its episode is not known or nothing is missing. */
function inRow<F extends { index: number }>(vids: F[], cur: F | undefined, placeOf: ((g: F) => { season?: number; episode?: number }) | null): F[] {
  const at = cur && placeOf?.(cur); if (!at || at.episode === undefined) return vids;
  const by = new Map<number, F>(); for (const g of vids) { const p = placeOf!(g); if (p.episode !== undefined && p.season === at.season && !by.has(p.episode)) by.set(p.episode, g); }
  let a = at.episode, b = at.episode; while (by.has(a - 1)) a--; while (by.has(b + 1)) b++;
  const row = new Set<F>(); for (let n = a; n <= b; n++) { const g = by.get(n); if (g) row.add(g); }
  return [...by.values()].every((g) => row.has(g)) ? vids : vids.filter((g) => row.has(g));
}
/** A task's file in the player: streamed while it comes, or the finished file from disk; the task's other videos as the playlist. */
import { localPathOf } from '../engine/localPath';
export async function playTaskFile(x: Task, fileIndex: number, extra: Pick<PlayOpts, 'start' | 'after' | 'another' | 'startup'> & { /** The player's title (default: the file's name). */ name?: string; /** The episode the file was opened as (watchWith). */ place?: { season?: number; episode?: number } } = {}): Promise<void> {
  const eng = getEngine();
  // (A download still coming, played from where the user is — a card's Stream button —: the player's own screen opens at
  // once and waits for the stream's address and first data; Back there stops it and leaves the page as it was.)
  const { fileComplete } = await import('../player/source');
  // (PLY2: a file whole on disk is played as a local file — the task stopped or paused or not, the engine running or not.)
  if (!extra.start && !fileComplete(x, fileIndex) && eng.streamUrl) {
    const { openStart } = await import('../player/starting'); const first = x.files.find((g) => g.index === fileIndex) ?? x.files[0];
    const start = openStart({ title: first?.path.split('/').pop() ?? x.name, meta: x.meta, onCancel: () => undefined }); start.status(t('streamStarting'));
    try { await playTaskFile(x, fileIndex, { ...extra, start }); } catch (e) { start.fail(String((e as Error).message ?? e), { retry: () => void playTaskFile(x, fileIndex, { ...extra, start }) }); }
    return;
  } const { name: named, place, ...rest } = extra; const f = x.files.find((g) => g.index === fileIndex) ?? x.files[0]; const name = named || (f?.path.split('/').pop() ?? x.name);
  const localOf = (g: { index: number }) => localPathOf(x, g.index);
  const { localFileUrl } = await import('../player/files');
  const urlOf = async (g: { index: number; path: string; done: number; size: number }) => { const lp = localOf(g); if (fileComplete(x, g.index) && lp) { const u = await localFileUrl(lp); if (u) return u; } if (eng.streamUrl) return eng.streamUrl(x.id, g.index); return null; };
  const url = f ? await urlOf(f) : null; if (!url) { if (extra.start) { extra.start.fail(t('playerCantPlay'), { another: extra.another ?? extra.after }); return; } if (eng.open) await eng.open(x.id, fileIndex); else toast(t('playerCantPlay'), 'error'); return; }
  // (An anime download's file: its own episode in the meta the player reads — a batch's meta names none, a stream's only
  // the first —: what is marked watched, AniList, Continue watching, the skip times. epIndex.ts episodeOfFile.)
  const anime = !!(x.meta as { anilistId?: number } | undefined)?.anilistId;
  const [E, S] = anime ? await Promise.all([import('../anime/epIndex'), import('../anime/epState')]) : [null, null];
  const series = !anime && !!x.meta?.imdbId && (x.meta.episode !== undefined || x.meta.season !== undefined); const TV = series ? await import('../tv/fileEps') : null;
  const placeOf = (g: { index: number }): { season?: number; episode?: number } => (place?.episode !== undefined && g.index === f?.index ? { season: place.season ?? x.meta?.season, episode: place.episode } : E && S ? { season: x.meta?.season, episode: E.episodeOfFile(x, g.index, S.keptFileEps(x)) } : TV ? TV.tvEpisodeOfFile(x, g.index) : { season: x.meta?.season, episode: x.meta?.episode });
  const taskOf = (g: { index: number; path: string }): Task => (E || TV ? { ...x, meta: { ...x.meta, ...placeOf(g) } as Task['meta'] } : x);
  // (A download of several episodes: the show's next ones come from it too — streams/batch.ts.)
  if (f && (E || TV) && x.files.length > 1) { const at = placeOf(f); const eps = x.files.filter((g) => isVideo(g.path)).map(placeOf).filter((e): e is { season?: number; episode: number } => e.episode !== undefined); const id = anime ? `anime:${(x.meta as { anilistId?: number }).anilistId}` : x.meta!.imdbId!;
    // (An anime's files read by their names alone, and this one's says another number: they count from the first season.)
    const sure = !E || !S || !!(x.meta?.fileEps ?? S.keptFileEps(x)) || E.episodeInName(f.path) === at.episode;
    void import('../streams/batch').then((B) => B.noteDownload(id, x, { ...at, season: anime ? 1 : at.season }, anime ? eps.map((e) => ({ season: 1, episode: e.episode })) : eps, sure)); }
  // (The other files still coming are not asked for a stream now: on a phone that prepares each one — its first pieces
  // put first — and they would share the download with the one watched. «stream:/<task>/<file>» stands in until the
  // player opens it (player.ts streamOf), the key its place is kept under.)
  // (Of a known show only the episodes in a row with this one: from 5 the next is 6 — asked for in the same batch —, not
  // the 7 that happens to be here.)
  const vids = inRow(x.files.filter((g) => isVideo(g.path) && g.priority > 0), f, E || TV ? placeOf : null);
  const playlist = vids.length > 1 ? await Promise.all(vids.map(async (g) => ({ url: g.index === f?.index ? url : !fileComplete(x, g.index) && eng.streamUrl ? `stream:/${x.id}/${g.index}` : (await urlOf(g)) ?? '', name: g.path.split('/').pop() ?? g.path, localPath: fileComplete(x, g.index) ? localOf(g) : undefined, task: taskOf(g), fileIndex: g.index }))) : undefined;
  await openPlayer(url, name, { task: f ? taskOf(f) : x, fileIndex, localPath: f && fileComplete(x, f.index) ? localOf(f) : undefined, playlist: playlist?.filter((p) => p.url), ...rest });
}
