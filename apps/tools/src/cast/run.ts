// A video played on a television, from the page's side: the video given an address of this device's own (the relay for a
// site's, the app's server for a file), its subtitles made plain text, then handed to the engine (kt-core's cast/), which
// alone speaks to the television and serves it. What the television tells once a second becomes a video (video.ts), so
// the place is kept, the episode is marked watched and the watching services, the media server and the system's media
// controls are told exactly as by the player. At the end of one the next goes there too; while it plays, so does
// anything else opened in the app (active.ts).
import { toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { ktPlugin, nativePlatform } from '../native';
import type { Task } from '../engine/types';
import type { Segment } from '../player/segments';
import { keysOf, memoryOfSource, type PlayerSource } from '../player/source';
import { getPrefs, remember } from '../player/prefs';
import { keepPlace } from '../player/resume';
import { mpvStart, watchedAt } from '../player/nextRules';
import { mediaSessionOff, mediaSessionOn, type SessionControls } from '../player/mediaSession';
import { castCall, castHere, find, type Device, type Status } from './bridge';
import { CAST_KEY, castTaker } from './active';
import { CastVideo, asVideo, nextLabel } from './video';
import { subsOf, type Had, type Like, type TvSub } from './subs';
import { posterFor } from './poster';

type Meta = Task['meta'];
type Way = { url: string; token?: string };
export interface Start { src: PlayerSource; at?: number; dur?: number; had?: Had; like?: Like; segs?: Segment[]; watched?: boolean; subDelay?: number }
export interface Next { label: string; auto: boolean; go(): Promise<void> }
export interface Cast {
  device: Device; src: PlayerSource; key: string; meta: Meta; title: string; line: string; art: string; video: CastVideo; tag: string;
  /** opening: on its way to the television; on: it has it; over: played to the end; error: `error` says why. */
  phase: 'opening' | 'on' | 'over' | 'error'; error: string; wait: boolean; /** The television has begun it. */ begun?: boolean;
  subs: { name: string; lang: string }[]; sub: number; volume: number | null; next: Next | null; /** The next one is being opened. */ going: boolean;
  watched: boolean; segs: Segment[]; subDelay: number; at: number; had?: Had; like?: Like; given?: TvSub[]; way?: Way; savedAt: number; offs: (() => void)[];
}
export const STEP = 10;

let now: Cast | null = null; let poll = 0; let asking = false; let deaf = 0; let linger = 0; let tags = 0;
const hear = new Set<() => void>();
export const current = (): Cast | null => now;
export function onCast(f: () => void): () => void { hear.add(f); return () => hear.delete(f); }
const changed = (): void => { for (const f of [...hear]) f(); };

type Shell = {
  relayOpen?(o: unknown): Promise<Way>; relayClose?(o: { token: string }): Promise<unknown>; localUrl?(o: { path: string }): Promise<{ url: string }>; streamDone?(o: { id: string }): Promise<unknown>;
};
const onPhone = (): boolean => nativePlatform() === 'android';
const shell = (): Shell => ((onPhone() ? ktPlugin() : window.kurokawaTools) ?? {}) as unknown as Shell;
const own = (u: string): boolean => /^http:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(u);

/** An address on this device for the video: the engine reads it there and nowhere else. */
async function reach(src: PlayerSource): Promise<Way> {
  const s = shell();
  if (onPhone()) {
    if (src.localPath && s.localUrl) return { url: (await s.localUrl({ path: src.localPath })).url };
    if (own(src.url)) return { url: src.url };
  }
  try { return await s.relayOpen!({ url: src.localPath ? '' : src.url, file: src.localPath || undefined, headers: src.headers ?? {}, name: src.name, subs: [] }); }
  catch (e) { if (own(src.url)) return { url: src.url }; throw e; }
}
/** What this video held, let go once the television has the next one (or has stopped). `keep`: its stream plays on here. */
function free(c: Cast, keep = false): void {
  if (c.way?.token) void shell().relayClose?.({ token: c.way.token }).catch(() => undefined); c.way = undefined;
  if (!keep && !onPhone() && c.src.task?.kind === 'torrent' && now?.src.task?.id !== c.src.task.id) void shell().streamDone?.({ id: c.src.task.id }).catch(() => undefined);
}

function make(device: Device, src: PlayerSource, o: Omit<Start, 'src'>): Cast {
  const meta = src.task?.meta ?? src.meta; const mem = memoryOfSource(src); const at = o.at ?? 0;
  const c: Cast = {
    device, src, key: keysOf(src).key, meta, title: meta?.title || src.name, line: meta?.episode ? t('episodeN', { n: localDigits(meta.episode) }) : meta?.title && meta.title !== src.name ? src.name : '',
    art: meta?.cover ?? '', tag: `${Date.now().toString(36)}-${++tags}`, phase: 'opening', error: '', wait: true, subs: [], sub: -1, volume: null, next: null, going: false,
    watched: !!o.watched, segs: o.segs ?? [], subDelay: o.subDelay ?? 0, at, had: o.had, like: o.like, savedAt: 0, offs: [],
    video: new CastVideo({ play: () => tell(c, 'play'), pause: () => tell(c, 'pause'), seek: (to) => tell(c, 'seek', { to }) }, at, o.dur && isFinite(o.dur) ? o.dur : mem?.duration ?? 0),
  };
  return c;
}
/** Those that follow a video follow this one. */
function follow(c: Cast): void {
  const v = asVideo(c.video); const gone = () => now !== c; let scr: { watched(): void; close(): void } | null = null; let srv: { watched?(): void; close(): void } | null = null;
  if (c.meta?.imdbId) void import('../sync/playerHook').then((m) => { if (!gone()) scr = m.attachScrobble(v, c.meta!); }).catch(() => undefined);
  if (c.src.server) { const sp = c.src.server; void import('../video/mediaServer').then((m) => { if (!gone()) srv = m.attachServerReport(v, sp); }).catch(() => undefined); }
  else if (c.meta?.srv) void import('../media/report').then((m) => { if (!gone()) srv = m.attachServerReport(v, c.meta!); }).catch(() => undefined);
  // (Parental controls: the day's time runs on a television too, and ends it there.)
  let curf: { close(): void } | null = null; if (localStorage.getItem('kt.parental')) void import('../views/parental').then((m) => { if (!gone()) curf = m.attachCurfew(v, () => { if (!gone()) stop(); }); }).catch(() => undefined);
  const ctl: SessionControls = { step: STEP, seekBy: (d) => { v.currentTime += d; }, seekTo: (s) => { v.currentTime = s; }, stop: () => stop(), ...(c.next ? { next: () => goNext() } : {}), extras: { background: () => true } };
  let off = mediaSessionOn(c.src, v, ctl);
  let desk: (() => void) | null = null; if (!onPhone()) void import('../player/deskSession').then((m) => { if (!gone()) desk = m.deskSessionOn(c.src, v, ctl, true); }).catch(() => undefined);
  c.offs.push(() => { scr?.close(); srv?.close(); curf?.close(); off(); desk?.(); mediaSessionOff(); });
  told.set(c, { watched: () => { scr?.watched(); srv?.watched?.(); }, next: () => { off(); ctl.next = c.next ? () => goNext() : undefined; off = mediaSessionOn(c.src, v, ctl); } });
}
const told = new WeakMap<Cast, { watched(): void; next(): void }>();

/** The video played on this television from now on (the player it came from is closed by then). */
export async function castTo(device: Device, s: Start): Promise<void> {
  const was = now; if (was) leave(was);
  window.clearTimeout(linger); const c = make(device, s.src, s); now = c; castTaker(take); follow(c); void import('./bar').then((m) => m.castBar()); changed();
  await open(c); if (was) free(was);
}
async function open(c: Cast): Promise<void> {
  c.phase = 'opening'; c.error = ''; c.wait = true; c.begun = false; changed();
  try {
    c.way ??= await reach(c.src);
    if (!c.given) { const g = await subsOf(c.src, getSettings().subLangs, c.had, c.like); c.given = g.list; c.sub = g.on; c.subs = g.list.map(({ name, lang }) => ({ name, lang })); }
  } catch { fail(c, 'source'); return; }
  if (now !== c) { free(c, true); return; }
  try {
    const hls = /\.m3u8(\?|$)/i.test(c.src.url) || /\.m3u8(\?|$)/i.test(c.src.name);
    const r = await castCall('load', { device: c.device, url: c.way.url, name: c.src.name, mime: hls ? 'application/vnd.apple.mpegurl' : 'video/mp4', title: c.title, line: c.line, poster: posterFor(c.art), dur: c.video.duration > 0 ? c.video.duration : 0, start: c.at, sub: c.sub, subs: c.given, tag: c.tag });
    if (now !== c) return;
    c.phase = 'on'; feed(c, r); deaf = 0; if (!poll) poll = window.setInterval(() => void look(), 1000); record(c);
    void nextOf(c).then((n) => { if (now !== c || !n) return; c.next = n; told.get(c)?.next(); changed(); }).catch(() => undefined);
  } catch { fail(c, 'lost'); }
}
function fail(c: Cast, why: string): void { if (now !== c) return; c.at = c.video.currentTime || c.at; c.phase = 'error'; c.error = why; c.wait = false; keep(c); changed(); }

async function look(): Promise<void> {
  const c = now; if (!c || c.phase !== 'on' || asking) return; asking = true;
  try { const s = await castCall('status'); deaf = 0; if (now === c && c.phase === 'on' && (!s.tag || s.tag === c.tag)) feed(c, s); }
  catch { if (++deaf > 5) fail(c, 'lost'); }
  finally { asking = false; }
}
function feed(c: Cast, s: Status): void {
  // (Stopped with its own remote, or another device took it over.)
  if (s.state === 'stopped' || (!s.open && s.state !== 'ended' && s.state !== 'error')) { toast(t('tvcEnded', { name: `⁨${c.device.name}⁩` })); end(c); return; }
  if (s.state === 'error') { c.video.feed({ ...s, pos: c.video.currentTime }); fail(c, s.error || 'lost'); return; }
  c.video.feed(s); if (s.hasVolume) c.volume = s.volume; c.sub = s.sub; c.wait = s.state === 'loading' || s.state === 'buffering'; if (!c.wait) c.begun = true;
  const d = c.video.duration; const at = c.video.currentTime; const P = getPrefs();
  if (Math.abs(at - c.savedAt) >= 5) { c.savedAt = at; keep(c); }
  if (s.state === 'ended') { if (P.markWatched) seen(c); keep(c); void over(c, s.open); return; }
  if (d > 0 && P.markWatched && at >= watchedAt(d, c.segs, P.watchedAt)) seen(c);
  changed();
}
function keep(c: Cast): void {
  const pos = c.video.ended && c.video.duration > 0 ? c.video.duration : c.video.currentTime; if (!(pos > 0) || !(c.video.duration > 0)) return;
  keepPlace(c.key, { pos, duration: c.video.duration, speed: 1, subDelay: c.subDelay }, c.src);
}
function seen(c: Cast): void {
  if (c.watched) return; c.watched = true; const m = c.meta; told.get(c)?.watched(); remember(c.key, { watched: true });
  void import('../downloads/episodeCache').then((x) => x.noteWatched(c.src.task)).catch(() => undefined);
  if (m?.anilistId && m.episode) void import('../anime/progress').then((p) => p.markWatched(m.anilistId!, m.episode!, m.title));
  if (m?.imdbId) void import('../tv/library').then((l) => l.markWatched(m.imdbId!, m.season, m.episode));
}

// ---- what comes after
async function nextOf(c: Cast): Promise<Next | null> {
  const list = c.src.playlist ?? [];
  if (list.length > 1) { const x = list[list.findIndex((y) => y.url === c.src.url) + 1]; return x ? { label: x.name, auto: true, go: () => openItem(x, list) } : null; }
  const m = c.meta; if (!m || !(m.anilistId || m.imdbId)) return null;
  const Q = await import('../library/queue');
  const me = m.anilistId ? { kind: 'anime' as const, mid: String(m.anilistId), season: 1, episode: m.episode } : { kind: 'tv' as const, mid: m.imdbId!, season: m.season, episode: m.episode };
  const q = Q.navOf(me).next; const queued = q ? { label: q.name, auto: !Q.stopAtEnd(), go: async () => { await (await import('../library/queuePlay')).playItem(q); } } : null;
  if (queued && Q.itemOf(me)) return queued;
  const N = await import('../streams/nextUp'); const up = m.episode ? await N.nextOf(m).catch(() => null) : null; if (!up) return queued;
  const { pickPrefs, lastLinkKey } = await import('../streams/pick'); const w = up.w;
  return { label: up.label, auto: N.autoNext(pickPrefs(), { parentId: w.parentId, key: lastLinkKey(w.type, w.videoId, w.parentId, w.season, w.episode), ready: !!up.ready }), go: async () => N.goNext(up, () => undefined) };
}
/** A playlist's file: its address asked for only now when it had none yet (as the player's openItem). */
async function openItem(x: PlayerSource, list: PlayerSource[]): Promise<void> {
  let url: string | null | undefined = x.url;
  if (url.startsWith('kt-lazy:') && x.resolve) url = await x.resolve();
  else if (x.task && !x.localPath && url.startsWith('stream:/')) url = await (await import('../engine')).getEngine().streamUrl?.(x.task.id, x.fileIndex ?? 0);
  if (!url) throw new Error('no address');
  const n = { ...x, url }; take({ ...n, playlist: list.map((y) => (y === x ? n : y)) });
}
export function goNext(): void {
  const c = now; if (!c?.next || c.going) return; c.going = true; changed();
  void c.next.go().catch(() => toast(t('noNextFile'), 'error')).finally(() => window.setTimeout(() => { if (now === c && c.going) { c.going = false; changed(); if (c.phase === 'over') hold(c, 85); } }, 20_000));
}
/** `fresh` false: it ended a while ago, with this page asleep — the television does not start again by itself hours later. */
async function over(c: Cast, fresh = true): Promise<void> {
  if (c.phase === 'over') return; c.phase = 'over'; c.wait = false; changed(); hold(c, 85);
  c.next ??= await nextOf(c).catch(() => null); if (now !== c || c.going) return;
  if (!c.next) { end(c, true); return; }
  if (fresh && c.next.auto && getPrefs().autoplayNext) { hold(c, 300); goNext(); } else changed();
}
/** Nothing more asked for: the television is let go. */
function hold(c: Cast, s: number): void { window.clearTimeout(linger); linger = window.setTimeout(() => { if (now === c && c.phase === 'over') end(c, true); }, s * 1000); }

/** Something opened in the app while the television plays: it goes there. */
function take(src: PlayerSource): void {
  const c = now; if (!c) return; void import('../player/returnTo').then((r) => r.forgetPlayerOpen());
  if (keysOf(src).key === c.key && (c.phase === 'on' || c.phase === 'opening')) { void import('./controls').then((m) => m.castControls()); return; }
  const m = src.task?.meta ?? src.meta; const next = c.going; const show = (x: Meta) => (x?.anilistId ? `al:${x.anilistId}` : x?.imdbId ? `tt:${x.imdbId}` : '');
  const go = (s: PlayerSource) => {
    const P = getPrefs(); const at = mpvStart({ startAt: s.startAt, mem: memoryOfSource(s), resume: P.resume, autoResumeAsk: P.autoResumeAsk });
    void castTo(c.device, { src: s, at, like: !show(m) || show(m) !== show(c.meta) ? undefined : c.subs.length ? { off: c.sub < 0, lang: c.subs[c.sub]?.lang || undefined } : c.like });
  };
  // (Subtitles chosen before a stream starts, when that is on: as for the player here. The next episode, with nobody at
  // hand: only after one that was shown with a subtitle chosen so, and never waiting for an answer. The casting ended
  // meanwhile: it plays here.)
  if (!getSettings().subsBefore || src.picked || src.localPath || !show(m) || (next && !c.src.picked?.file)) { go(src); return; }
  void import('../views/subsBefore').then((B) => B.chooseBefore({ meta: m!, name: src.name, wait: next ? 30 : undefined })).catch(() => undefined).then((picked) => { const s = { ...src, picked: picked ?? {} }; if (now) go(s); else if (!next) playHere(s); });
}
/** Played by this device. */
function playHere(src: PlayerSource): void {
  if (src.engine) { void import('../player/player').then((m) => m.openPlayer(src)); return; }
  const { url, name, ...opts } = src; void import('../views/player').then((m) => m.openPlayer(url, name, opts));
}

// ---- the person's
function tell(c: Cast, m: string, o: Record<string, unknown> = {}): void { if (now === c && c.phase === 'on') void castCall(m, o).then(() => look()).catch(() => undefined); }
export function toggle(): void { const v = now?.video; if (!v) return; if (v.paused) void v.play(); else v.pause(); changed(); }
export function seekTo(s: number): void { if (now) { now.video.currentTime = s; changed(); } }
export function volumeTo(x: number): void { if (now) { now.volume = x; tell(now, 'volume', { to: x }); } }
export function subTo(i: number): void { if (now) { now.sub = i; tell(now, 'sub', { i }); changed(); } }
export function retry(): void {
  const c = now; if (!c || c.phase !== 'error') return; c.phase = 'opening'; c.wait = true; changed();
  // (It may have come back at another address; a site's address may have run out.)
  void (async () => {
    if (c.error === 'source') { free(c, true); if (c.src.renew) { try { c.src = { ...c.src, url: await c.src.renew() }; } catch { /* the one it had */ } } }
    else if (c.error === 'lost' || c.error === 'unreached') c.device = (await find()).find((d) => d.id === c.device.id) ?? c.device;
    if (now === c) await open(c);
  })();
}
export function stop(): void { const c = now; if (!c) return; if (c.phase !== 'error') void castCall('stop').catch(() => undefined); end(c); }
/** The television let go and the video carried on here, where it was. */
export function here(): void {
  const c = now; if (!c) return; const at = c.video.currentTime || c.at; void castCall('stop').catch(() => undefined); end(c, false, true);
  playHere({ ...c.src, picked: c.src.picked ?? {}, startAt: at > 1 && !c.video.ended ? at : undefined });
}

function leave(c: Cast): void { if (c.phase !== 'error') keep(c); for (const f of c.offs.splice(0)) f(); if (c.watched && c.src.task) { const tk = c.src.task; window.setTimeout(() => void import('../downloads/episodeCache').then((x) => x.afterPlayback(tk)).then((gone) => { if (gone) toast(t('episodeDeletedWatched')); }).catch(() => undefined), 3000); } }
function end(c: Cast, close = false, stay = false): void {
  if (now !== c) return; if (close) void castCall('stop').catch(() => undefined);
  now = null; castTaker(null); window.clearInterval(poll); poll = 0; window.clearTimeout(linger); try { localStorage.removeItem(CAST_KEY); } catch { /* none */ }
  leave(c); free(c, stay); changed();
}

// ---- the app's page loaded again while the television plays on
function record(c: Cast): void {
  const { url, name, localPath, fileIndex, memKey, engine } = c.src;
  try { localStorage.setItem(CAST_KEY, JSON.stringify({ tag: c.tag, device: c.device, key: c.key, src: { url, name, localPath, fileIndex, memKey, engine, meta: c.meta }, subs: c.subs, watched: c.watched, token: c.way?.token })); } catch { /* full */ }
}
export async function resume(): Promise<void> {
  let k: { tag: string; device: Device; key: string; src: PlayerSource; subs: Cast['subs']; watched: boolean; token?: string } | null = null;
  try { k = JSON.parse(localStorage.getItem(CAST_KEY) ?? 'null'); } catch { /* none */ }
  if (!k || now || !castHere()) return;
  const s = await castCall('status').catch(() => null); if (now) return;
  if (!s?.open || s.tag !== k.tag || s.state === 'stopped' || s.state === 'error') { localStorage.removeItem(CAST_KEY); return; }
  const c = make(k.device, k.src, { at: s.pos, dur: s.dur, watched: k.watched }); Object.assign(c, { key: k.key, tag: k.tag, subs: k.subs, phase: 'on', way: { url: '', token: k.token } });
  now = c; castTaker(take); follow(c); feed(c, s); poll = window.setInterval(() => void look(), 1000); void import('./bar').then((m) => m.castBar());
  void nextOf(c).then((n) => { if (now === c && n) { c.next = n; told.get(c)?.next(); changed(); } }).catch(() => undefined);
}

/** The line under the title, in the bar and over the controls. */
export function stateLine(c: Cast): string {
  const name = `⁨${c.device.name}⁩`;
  if (c.phase === 'error') return errorLine(c); if (c.going) return t('tvcGoing'); if (c.phase === 'opening' || (c.phase === 'on' && !c.begun)) return t('tvcConnecting', { name }); if (c.phase === 'over') return c.next ? t('tvcNext', { name: `⁨${nextLabel(c.title, c.next.label)}⁩` }) : t('tvcOver');
  return [c.line, t('tvcOn', { name })].filter(Boolean).join(' · ');
}
export function errorLine(c: Cast): string {
  const name = `⁨${c.device.name}⁩`;
  return c.error === 'unreached' ? t(onPhone() ? 'tvcErrUnreached' : 'tvcErrFirewall', { name }) : c.error === 'refused' ? t('tvcErrRefused', { name }) : c.error === 'slow' ? t('tvcErrSlow', { name }) : c.error === 'source' ? t('tvcErrSource') : t('tvcErrLost', { name });
}
