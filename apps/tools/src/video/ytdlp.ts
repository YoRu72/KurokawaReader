// The Video add-on: yt-dlp behind the one Add bar. A link is looked at once; if it is a page a video site serves
// (or any page yt-dlp knows), what it offers comes back here — title, picture, the qualities — and the download
// runs as an ordinary task. On the desktop yt-dlp is the official binary from its GitHub releases (checked against
// their SHA2-256SUMS); on Android it runs inside the app. Both are brought up to date on their own.
import { nativePlatform as getPlatform, ktPlugin } from '../native';
import { getSettings } from '../settings';
import { isDirectFile } from '../downloads/direct';
import { shortSide, type Stream } from '../downloads/formatPick';

export const VIDEO_ADDON = 'video';
export interface VideoChoice { id: string; kind: 'video' | 'audio'; label: string; ext?: string; height?: number; fps?: number; size?: number; vcodec?: string; acodec?: string; note?: string }
export interface VideoInfo { kind: 'video'; id: string; /** The shell's name for this answer, kept a few minutes: the download reads it instead of asking the site again. */ infoId?: string; title: string; thumbnail?: string; duration?: number; site?: string; url: string; uploader?: string; choices: VideoChoice[]; audio: VideoChoice[]; subtitles: string[]; /** Languages with automatic captions only. */ autoSubs?: string[]; live: boolean; chapters: number; /** The chapters themselves, when the page tells where each begins and ends. */ marks?: Mark[]; /** The day it came out (YYYYMMDD), the channel's name and its page. */ date?: string; channel?: string; channelUrl?: string; /** Not begun yet: when it does (ms), as far as the site says. */ soon?: { at?: number }; /** Languages whose written subtitles the page has as .ass; automatic captions in the language spoken (the others are machine translations of them). */ styled?: string[]; autoOrig?: string[]; /** The page's streams and the site's own order of them: what a choice takes, and its true size, is worked out from these (src/downloads/formatPick.ts). */ streams?: Stream[]; sortBy?: string[] }
/** A chapter of a video: seconds. */
export interface Mark { title: string; start: number; end: number }
export interface ListEntry { url: string; title?: string; duration?: number; id?: string; /** Its picture, its day (YYYYMMDD), its site, and why it cannot be had (a private one's row). */ thumb?: string; date?: string; site?: string; gone?: boolean; /** A course's section (chapter) and its number, when the site tells. */ chapter?: string; chapterNo?: number; /** The part of a channel it stands in, and its place there (from 1). */ tab?: string; n?: number; /** Several videos on one page: which of them this is (from 1). */ item?: number; /** Not begun yet, or live now; whose it is. */ soon?: boolean; live?: boolean; by?: string }
/** A part of a channel's page: its videos, its shorts, its past live streams — each a list of its own. */
export interface ListTab { key: string; title: string; count: number; /** Its own address: later pages of a long part are asked from it. */ url?: string }
export interface PlaylistInfo { kind: 'playlist'; title: string; url: string; count: number; entries: ListEntry[]; tabs?: ListTab[]; /** Only the first ones were asked for, and there are more. */ more?: boolean; /** How many the list says it has. */ total?: number; channel?: string; thumbnail?: string }
export type PageInfo = VideoInfo | PlaylistInfo;

/** Sites yt-dlp is always asked about (others are, too, when the link is a web page rather than a file). */
// (The one list: desktop/ytdlp.cjs and core/kt-core videotools.rs hold copies — tests/videohosts.cjs fails when they differ.)
export const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com|dailymotion\.com|twitch\.tv|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|reddit\.com|bilibili\.com|bilibili\.tv|nicovideo\.jp|soundcloud\.com|bandcamp\.com|ok\.ru|vk\.com|vkvideo\.ru|rumble\.com|odysee\.com|streamable\.com|imgur\.com|pinterest\.com|threads\.net|9gag\.com|crunchyroll\.com|iwara\.tv|nhk\.or\.jp|abema\.tv|tver\.jp|kick\.com|archive\.org|ted\.com|bitchute\.com|mixcloud\.com|vlive\.tv|weibo\.com|douyin\.com|ixigua\.com|youku\.com|zhihu\.com|naver\.com|kakao\.com|aparat\.com|shahid\.mbc\.net)$/i;
/** A page of one of those sites — never a plain file they serve (a PDF on archive.org's download host is a file: downloads/direct.ts). */
export const isVideoHost = (url: string): boolean => { try { return VIDEO_HOSTS.test(new URL(url).hostname) && !isDirectFile(url); } catch { return false; } };
/** A link whose path names a file (an extension that is not a page): a plain download, not a page for yt-dlp. */
export const looksLikeFile = (url: string): boolean => { try { const p = new URL(url).pathname; return /\.[a-z0-9]{1,5}$/i.test(p) && !/\.(html?|php|aspx?|jsp|cgi)$/i.test(p); } catch { return false; } };

export const videoSupported = (): boolean => { const p = getPlatform(); return (p === 'desktop' && !!window.kurokawaTools?.videoInfo) || (p === 'android' && !!ktPlugin()); };
export const videoEnabled = (): boolean => videoSupported() && getSettings().addons.includes(VIDEO_ADDON);

interface Bridge { videoJsRuntime?(): Promise<{ missing: boolean; seen?: boolean; installed: string | null } | null>; videoInfo?(o: { url: string; playlist?: boolean; items?: string; upcoming?: boolean; cookiesFromBrowser?: string }): Promise<unknown>; videoCookies?(o: { op: string; url?: string; site?: string }): Promise<unknown>; videoReady?(): Promise<unknown>; videoVersion?(): Promise<VideoStatus>; videoUpdate?(o?: { changed?: boolean }): Promise<{ version: string | null; updated?: boolean; latest?: string }>; videoRollback?(): Promise<{ version: string | null }> }
/** The yt-dlp that runs: its version and that version's day, the releases followed (`channel`: only where versions are kept side by side), and the one «Go back» would bring. */
export interface VideoStatus { version: string | null; ready: boolean; date?: string; nightly?: boolean; channel?: string; back?: string | null }
const desk = (): Bridge | null => (window.kurokawaTools as unknown as Bridge | undefined) ?? null;
/** The Tauri shell's own codes for a new yt-dlp / gallery-dl that did not start (stage P5: the one before put back, or
 *  none and it was removed) in the page's language; any other error as it came. */
export async function toolError<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) {
    const m = /^kt-video:(rolledback|broken):([\w-]+)(?::(.+))?$/.exec(String((e as Error)?.message ?? e));
    if (!m) throw e;
    const { t } = await import('../i18n');
    throw new Error(m[1] === 'rolledback' ? t('videoNewFailedBack', { tool: m[2], v: m[3] ?? '' }) : t('videoNewFailed', { tool: m[2] }));
  }
}
const plug = () => ktPlugin() as unknown as { videoInfo(o: { url: string; playlist?: boolean; items?: string; upcoming?: boolean; cookieJar?: string; token?: string }): Promise<{ json: string; infoId?: string }>; videoInfoCancel?(o: { token: string }): Promise<unknown>; videoWarm?(): Promise<{ ready: boolean; ms?: number }>; videoVersion(): Promise<VideoStatus>; videoUpdate(o?: { changed?: boolean }): Promise<{ version: string | null }>; videoRollback?(): Promise<{ version: string | null }> } | null;

// (Kept ten minutes: the sheet, the add that follows and a second look at the same link cost one yt-dlp run, not three.)
const INFO_TTL = 10 * 60 * 1000;
/** The longest a look is waited for: the shells give yt-dlp 90 s (the phone 75 s); past that the sheet says so and offers «Try again». */
export const INFO_WAIT_MS = 100_000;
const cache = new Map<string, { at: number; p: Promise<PageInfo> }>();
const shellKind = (): 'tauri' | 'electron' | 'android' | 'web' => { const d = desk(); if (d?.videoInfo) return (window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ === 'tauri' ? 'tauri' : 'electron'; return plug() ? 'android' : 'web'; };
export { shellKind as videoShell };
// (Once a session on a computer: yt-dlp there and recent enough — not asked again before every look.)
let readyOnce: Promise<unknown> | null = null;
const ready = (d: Bridge): Promise<unknown> => { if (!d.videoReady) return Promise.resolve(); if (!readyOnce) { readyOnce = d.videoReady().then((r) => { if ((r as { ok?: boolean } | null)?.ok === false) readyOnce = null; return r; }, (e) => { readyOnce = null; throw e; }); } return readyOnce; };
/** The Add sheet opened: what a look needs made ready beforehand, when it is cheap — the phone's yt-dlp runtime set up
 *  (no Python process started), the computer's yt-dlp checked once a session. Quiet; nothing when the add-on is off. */
export function warmVideo(): void {
  if (!videoEnabled()) return;
  const d = desk(); if (d?.videoInfo) { void ready(d).catch(() => undefined); return; }
  // (The packs' check — what a look asks first — done now too: its answer kept a minute, this release's packs file for the session.)
  void import('../packs').then(async (m) => { const st = await m.statusKept(); if (st?.python?.version) void plug()?.videoWarm?.().catch(() => undefined); await m.packsToFetch(['python', 'ffmpeg']); }).catch(() => undefined);
}
let tokenSeq = 0;
/** A long list's first look: this many of each of its parts. A channel of thousands is read page by page by yt-dlp, and the
 *  sheet stood empty for a minute; the rest follows while the first are on screen (src/views/addVideo.ts). */
export const FIRST_ITEMS = 100;
export const firstItems = (n = FIRST_ITEMS): string => `1:${n}`;
/** What a page offers (asked once per link per session). `first`: only that many of a list; `range`: a later piece of it. Throws yt-dlp's own last error line. */
export function pageInfo(url: string, playlist = false, opts: { cookieJar?: string; signal?: AbortSignal; first?: number; /** One piece of a long list, by place: «101 to 500» (counted from 1). */ range?: [number, number]; /** It said it has not begun: when it does. */ upcoming?: boolean } = {}): Promise<PageInfo> {
  const items = opts.range ? `${opts.range[0]}:${opts.range[1]}` : opts.first ? firstItems(opts.first) : undefined; const shape = (r: unknown) => normalise(r, opts.range ? opts.range[1] - opts.range[0] + 1 : opts.first, opts.range?.[0]);
  const browser = shellKind() === 'electron' || shellKind() === 'tauri' ? getSettings().videoCookies || '' : '';
  const key = `${opts.upcoming ? 'u' : playlist ? 'p' : 'v'}${items ?? ''}|${opts.cookieJar ?? ''}|${browser}|${url}`; const hit = cache.get(key); if (hit && Date.now() - hit.at < INFO_TTL) return hit.p;
  const p = (async () => {
    const { withPacks } = await import('../packs'); const { t } = await import('../i18n');
    // (yt-dlp needs Python and ffmpeg on a phone. On a computer reading a page needs neither: ffmpeg is asked for when a choice that needs it is added — an audio file taken as it is never does.)
    const d = desk(); if (d?.videoInfo) {
      await ready(d);
      // (The Tauri shell: yt-dlp with no JavaScript runtime here — said in the answer, or a look that failed — → the
      // «deno» pack offered, once; ui/jsruntime.ts. Electron gives yt-dlp its own Node: never there.)
      // (The browser chosen in Settings → Video for a sign-in goes to the look too, not only to the download; a sign-in
      // kept by the app for the link's site wins over it in the shell.)
      let r: unknown;
      try { r = await toolError(within(d.videoInfo({ url, playlist, ...(items ? { items } : {}), ...(opts.upcoming ? { upcoming: true } : {}), ...(browser ? { cookiesFromBrowser: browser } : {}) }), INFO_WAIT_MS)); } catch (e) {
        const s = d.videoJsRuntime ? await d.videoJsRuntime().catch(() => null) : null;
        if (s && (s.seen || (s.missing && isVideoHost(url)))) {
          void import('../ui/jsruntime').then((m) => m.offerDeno());
          // (yt-dlp's own line says only «Requested format is not available»: what is missing is the runtime.)
          const { videoError } = await import('./errors'); if (s.missing && ['outdated', 'other'].includes(videoError(e, 'tauri').kind)) throw new Error(`No supported JavaScript runtime: ${String((e as Error)?.message ?? e)}`);
        }
        throw e;
      }
      if ((r as { jsRuntime?: string } | null)?.jsRuntime === 'missing') void import('../ui/jsruntime').then((m) => m.offerDeno());
      return shape(r);
    }
    const k = plug(); if (k) {
      const token = `t${++tokenSeq}`; opts.signal?.addEventListener('abort', () => void k.videoInfoCancel?.({ token }).catch(() => undefined), { once: true });
      const got = await withPacks(['python', 'ffmpeg'], t('packWhyVideo'), () => within(k.videoInfo({ url, playlist, ...(items ? { items } : {}), ...(opts.upcoming ? { upcoming: true } : {}), cookieJar: opts.cookieJar, token }), INFO_WAIT_MS, () => void k.videoInfoCancel?.({ token }).catch(() => undefined)));
      const info = shape(JSON.parse(got.json)); if (info.kind === 'video' && got.infoId && /^[0-9a-f]{16}$/.test(got.infoId)) info.infoId = got.infoId; return info;
    }
    throw new Error('yt-dlp');
  })();
  cache.set(key, { at: Date.now(), p }); p.catch(() => cache.delete(key));
  if (cache.size > 40) for (const [k, v] of cache) if (Date.now() - v.at > INFO_TTL) cache.delete(k);
  return p;
}
/** A promise given up after `ms` («timed out», which the sheet says in plain words), `onLate` told. */
function within<T>(p: Promise<T>, ms: number, onLate?: () => void): Promise<T> {
  let tm = 0; return Promise.race([p, new Promise<never>((_, rej) => { tm = window.setTimeout(() => { onLate?.(); rej(new Error('ERROR: timed out')); }, ms); })]).finally(() => clearTimeout(tm));
}
/** The looks kept are forgotten (a component arrived that changes what yt-dlp sees). */
export function forgetPageInfo(url?: string): void { if (!url) { cache.clear(); return; } for (const k of [...cache.keys()]) if (k.endsWith(`|${url}`)) cache.delete(k); }
export async function videoStatus(): Promise<VideoStatus | null> { try { const d = desk(); return (d?.videoVersion ? await d.videoVersion() : await plug()?.videoVersion()) ?? null; } catch { return null; } }
export const videoVersion = async (): Promise<string | null> => (await videoStatus())?.version ?? null;
/** The newest yt-dlp fetched. `changed`: asked because a site changed — with «Automatic» a nightly build may be taken when the newest stable is already here. */
export async function updateVideo(changed = false): Promise<string | null> { readyOnce = null; const o = { changed }; const d = desk(); if (d?.videoUpdate) return (await toolError(d.videoUpdate(o))).version; const k = plug(); return k ? (await k.videoUpdate(o)).version : null; }
/** Back to the version that worked before; the one left is not taken again. */
export async function rollbackVideo(): Promise<string | null> { readyOnce = null; cache.clear(); const p = desk()?.videoRollback?.() ?? plug()?.videoRollback?.(); return p ? (await toolError(p)).version : null; }
/** Self-healing, once a session: a look that failed the way an old yt-dlp fails (the site changed) → a newer yt-dlp
 *  looked for → the version it brought, or null when there was none newer (nothing to try again with). */
let healed: Promise<string | null> | null = null;
export function healOnce(): Promise<string | null> {
  if (!healed) healed = (async () => { const before = await videoVersion(); const after = await updateVideo(true).catch(() => { healed = null; return null; }); return after && after !== before ? after : null; })();
  return healed;
}
/** Once a day, quietly: yt-dlp follows the sites as they change, so it is kept current. One owner per build: Electron's
 *  shell checks it itself (desktop/main.cjs), so the page does only on the Tauri build and the phone — well after the
 *  first screen, and never while a video downloads (one that fails with an extractor error asks for its own check). */
export function autoUpdateVideo(): void {
  if (!videoEnabled() || shellKind() === 'electron') return;
  let last = 0; try { last = Number(localStorage.getItem('kt.video.checked') || 0); } catch { /* none */ }
  if (Date.now() - last < 86400000) return;
  const go = async (tries: number) => {
    const { getEngine } = await import('../engine'); const busy = (await getEngine().list().catch(() => [])).some((x) => x.kind === 'video' && x.state === 'downloading');
    if (busy) { if (tries < 12) setTimeout(() => void go(tries + 1), 10 * 60000); return; }
    await updateVideo(); try { localStorage.setItem('kt.video.checked', String(Date.now())); } catch { /* full */ }
    if (shellKind() === 'tauri') await (await import('../ui/jsruntime')).denoToo();
  };
  setTimeout(() => void go(0).catch(() => undefined), 20000);
}

type Fmt = { format_id: string; url?: string; manifest_url?: string; vcodec?: string | null; acodec?: string | null; width?: number; height?: number; fps?: number; tbr?: number; vbr?: number; abr?: number; asr?: number; audio_channels?: number; ext?: string; protocol?: string; filesize?: number; filesize_approx?: number; dynamic_range?: string; format_note?: string; language_preference?: number; quality?: number; source_preference?: number; preference?: number; has_drm?: boolean };
type Raw = { _type?: string; id?: string; title?: string; thumbnail?: string; duration?: number; extractor_key?: string; webpage_url?: string; original_url?: string; uploader?: string; channel?: string; formats?: Fmt[]; subtitles?: Record<string, unknown>; is_live?: boolean; chapters?: ({ title?: string; start_time?: number; end_time?: number } | number | null)[]; upload_date?: string; timestamp?: number; playlist_count?: number; thumbnails?: { url?: string; width?: number; height?: number }[]; ie_key?: string; language?: string; live_status?: string; release_timestamp?: number; channel_url?: string; uploader_url?: string; availability?: string; automatic_captions?: Record<string, unknown>; entries?: (Raw & { url?: string; chapter?: string; chapter_number?: number })[]; kind?: string; choices?: unknown; _format_sort_fields?: string[] };
const slim = (f: Fmt): Stream => { const o: Stream = { id: String(f.format_id), v: f.vcodec, a: f.acodec, w: f.width, h: f.height, fps: f.fps, tbr: f.tbr, vbr: f.vbr, abr: f.abr, asr: f.asr, ch: f.audio_channels, size: f.filesize, about: f.filesize_approx, ext: f.ext, proto: f.protocol, hdr: f.dynamic_range, lang: f.language_preference, q: f.quality, src: f.source_preference, pref: f.preference }; for (const k of Object.keys(o) as (keyof Stream)[]) if (o[k] === undefined || (o[k] === null && k !== 'v' && k !== 'a')) delete o[k]; return o; };
/** A small picture of an entry (the narrowest that is not a stamp); a YouTube video's is known from its id. */
const thumbOf = (e: Raw): string | undefined => {
  const all = (e.thumbnails ?? []).filter((x) => /^https?:/.test(x?.url ?? '')); const fit = [...all].sort((a, b) => (a.width ?? 1e4) - (b.width ?? 1e4)).find((x) => (x.width ?? 0) >= 160) ?? all[0];
  return fit?.url ?? (/^https?:/.test(e.thumbnail ?? '') ? e.thumbnail : /^youtube$/i.test(e.ie_key ?? e.extractor_key ?? '') && /^[\w-]{11}$/.test(e.id ?? '') ? `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg` : undefined);
};
const dayOf = (e: Raw): string | undefined => (/^\d{8}$/.test(e.upload_date ?? '') ? e.upload_date : e.timestamp ? new Date(e.timestamp * 1000).toISOString().slice(0, 10).replace(/-/g, '') : undefined);
/** A page's subtitle files told apart: which are .ass, which automatic ones are machine translations. (A computer's shell
 *  says it in one number, 1 as it is · 2 translated · 3 .ass; the phone hands over yt-dlp's own lists.) */
const subKind = (x: unknown): { ass: boolean; translated: boolean } => (Array.isArray(x) ? { ass: x.some((f: { ext?: string }) => f?.ext === 'ass'), translated: x.length > 0 && x.every((f: { url?: string }) => /[?&]tlang=/.test(f?.url ?? '')) } : { ass: x === 3, translated: x === 2 });
const marksOf = (j: Raw): Mark[] => (j.chapters ?? []).flatMap((c, i) => (c && typeof c === 'object' && typeof c.start_time === 'number' && typeof c.end_time === 'number' && c.end_time > c.start_time ? [{ title: String(c.title ?? '') || `${i + 1}`, start: c.start_time, end: c.end_time }] : []));
/** A list's answer: its videos in one row, a channel's parts (Videos, Shorts, Live: lists inside the list) told apart — taken
 *  as videos themselves they were three «videos» with the channel's id, and a follow never found anything new in them. */
function listOf(j: Raw, first?: number, from = 1): PlaylistInfo {
  const raw = (j.entries ?? []).filter(Boolean); const nested = raw.some((e) => Array.isArray(e.entries));
  const entries: ListEntry[] = []; const tabs: ListTab[] = []; let more = false;
  const put = (list: typeof raw, tab?: string) => {
    // (A video read in full has the media file's own passing address in `url`: its page is what a download is given. Several on one page: told apart by their place.)
    const page = (e: typeof raw[number]) => (e.formats ? e.webpage_url ?? e.original_url ?? e.url : e.url ?? e.webpage_url ?? e.original_url) ?? '';
    const times = new Map<string, number>(); for (const e of list) times.set(page(e), (times.get(page(e)) ?? 0) + 1);
    list.forEach((e, i) => { const u = page(e); const th = thumbOf(e); const date = dayOf(e); entries.push({ url: u, title: e.title, duration: e.duration, id: e.id, chapter: e.chapter, chapterNo: e.chapter_number, ...(th ? { thumb: th } : {}), ...(date ? { date } : {}), ...(e.ie_key || e.extractor_key ? { site: e.ie_key ?? e.extractor_key } : {}), ...(/^\[(private|deleted|unavailable) video\]$/i.test(e.title ?? '') ? { gone: true } : {}), ...(e.live_status === 'is_upcoming' ? { soon: true } : e.live_status === 'is_live' ? { live: true } : {}), ...(e.channel ?? e.uploader ? { by: e.channel ?? e.uploader } : {}), ...(tab ? { tab } : {}), ...(tab || from > 1 ? { n: from + i } : {}), ...(e.formats && (times.get(u) ?? 0) > 1 ? { item: from + i } : {}) }); });
    if (first && list.length >= first) more = true;
  };
  if (!nested) put(raw);
  else {
    const loose = raw.filter((e) => !Array.isArray(e.entries)); if (loose.length) put(loose);
    raw.filter((e) => Array.isArray(e.entries)).forEach((e, i) => {
      const u = String(e.webpage_url ?? e.original_url ?? ''); const m = /\/(videos|shorts|streams|live|podcasts|releases)\/?(?:[?#]|$)/i.exec(u); let key = m ? m[1].toLowerCase().replace('streams', 'live') : `part${i + 1}`; if (tabs.some((x) => x.key === key)) key = `part${i + 1}`;
      const flat = (x: typeof raw): typeof raw => x.filter(Boolean).flatMap((y) => (Array.isArray(y.entries) ? flat(y.entries) : [y])); const list = flat(e.entries!);
      if (!list.length) return; tabs.push({ key, title: e.title ?? '', count: list.length, ...(u ? { url: u } : {}) }); put(list, key);
    });
  }
  return { kind: 'playlist', title: j.title ?? '', url: j.webpage_url ?? j.original_url ?? '', count: entries.length, entries, ...(tabs.length ? { tabs } : {}), ...(more ? { more } : {}), ...(!tabs.length && j.playlist_count ? { total: j.playlist_count } : {}), ...(j.channel ?? j.uploader ? { channel: j.channel ?? j.uploader } : {}), ...(thumbOf(j) ? { thumbnail: thumbOf(j) } : {}) };
}
/** yt-dlp's `-J` shaped for the sheet: one choice per height (the best stream of it, with the best audio when the
 *  stream has none), the four best audio streams, the subtitle languages, a list's videos. The one place it is done: the
 *  shells hand over what yt-dlp said. Already-shaped info passes through. */
export function normalise(input: unknown, first?: number, from?: number): PageInfo {
  const j = input as Raw;
  if (j.kind === 'video' && Array.isArray(j.choices)) return j as unknown as VideoInfo;
  if (j.kind === 'playlist' && Array.isArray(j.entries) && !j._type) return j as unknown as PlaylistInfo;
  if (j._type === 'playlist') return listOf(j, first, from);
  const fmts = (j.formats ?? []).filter((f) => (f.url || f.manifest_url) && !f.has_drm);
  const has = (c?: string | null) => !!c && c !== 'none';
  const video = fmts.filter((f) => has(f.vcodec)); const audioOnly = fmts.filter((f) => !has(f.vcodec) && has(f.acodec));
  const hdr = (f: Fmt) => !!f.dynamic_range && /HDR|HLG/i.test(f.dynamic_range);
  // (The size of a picture is its short side: an upright 1080 × 1920 is 1080p, as yt-dlp and the sites count it.)
  const tall = (f: Fmt) => shortSide({ w: f.width, h: f.height });
  const byHeight = new Map<string, { f: Fmt; score: number }>();
  for (const f of video) { const key = `${tall(f)}${hdr(f) ? ' HDR' : ''}`; const score = (f.fps ?? 0) * 1000 + (f.tbr ?? 0) + (has(f.acodec) ? 1 : 0); const prev = byHeight.get(key); if (!prev || score > prev.score) byHeight.set(key, { f, score }); }
  const abr = (f: Fmt) => f.abr ?? f.tbr ?? 0; const size = (f?: Fmt) => (f ? f.filesize ?? f.filesize_approx ?? 0 : 0);
  const audios = [...audioOnly].sort((a, b) => abr(b) - abr(a)); const best = audios[0];
  const choices: VideoChoice[] = [...byHeight.values()].map((v) => v.f).sort((a, b) => tall(b) - tall(a)).map((f) => {
    const muxed = has(f.acodec); const sz = size(f) + (muxed ? 0 : size(best)); const hh = tall(f);
    return { id: muxed ? f.format_id : `${f.format_id}+${best ? best.format_id : 'bestaudio'}`, kind: 'video', label: `${hh ? `${hh}p${f.fps && f.fps > 30 ? Math.round(f.fps) : ''}` : f.format_note ?? f.format_id}${hdr(f) ? ' HDR' : ''}`, ext: f.ext, height: hh || undefined, fps: f.fps, size: sz || undefined, vcodec: f.vcodec ?? undefined, acodec: (muxed ? f.acodec : best?.acodec) ?? undefined, note: f.format_note };
  });
  const audio: VideoChoice[] = audios.slice(0, 4).map((f) => ({ id: f.format_id, kind: 'audio', label: `${Math.round(abr(f))} kbps ${f.acodec && f.acodec !== 'none' ? f.acodec.split('.')[0] : ''}`.trim(), ext: f.ext, size: size(f) || undefined, acodec: f.acodec ?? undefined }));
  const infoId = typeof (j as { infoId?: unknown }).infoId === 'string' && /^[0-9a-f]{16}$/.test((j as { infoId: string }).infoId) ? (j as { infoId: string }).infoId : undefined;
  const written = j.subtitles ?? {}; const autos = Object.entries(j.automatic_captions ?? {}).filter(([k]) => !(k in written)); const marks = marksOf(j);
  const styled = Object.entries(written).filter(([, x]) => subKind(x).ass).map(([k]) => k); const spoken = autos.filter(([, x]) => !subKind(x).translated).map(([k]) => k);
  // (YouTube lists the spoken language twice, «en» and «en-orig»; every other one is translated from it.)
  const orig = spoken.filter((k) => /-orig$/.test(k)).map((k) => k.replace(/-orig$/, '')); const autoOrig = orig.length ? orig : spoken.length === autos.length && autos.length > 5 ? autos.map(([k]) => k).filter((k) => !!j.language && k.split('-')[0] === j.language.split('-')[0]) : spoken;
  return { kind: 'video', id: j.id ?? '', ...(infoId ? { infoId } : {}), title: j.title ?? '', thumbnail: j.thumbnail, duration: j.duration, site: j.extractor_key, url: j.webpage_url ?? j.original_url ?? '', uploader: j.uploader ?? j.channel, choices, audio, subtitles: Object.keys(j.subtitles ?? {}), autoSubs: autos.map(([k]) => k), live: !!j.is_live, chapters: (j.chapters ?? []).length, ...(marks.length ? { marks } : {}), ...(dayOf(j) ? { date: dayOf(j) } : {}), ...(j.channel ? { channel: j.channel } : {}), ...(/^https?:/i.test(j.channel_url ?? j.uploader_url ?? '') ? { channelUrl: j.channel_url ?? j.uploader_url } : {}), ...(j.live_status === 'is_upcoming' ? { soon: j.release_timestamp ? { at: j.release_timestamp * 1000 } : {} } : {}), ...(styled.length ? { styled } : {}), ...(autoOrig.length ? { autoOrig } : {}), ...(fmts.length ? { streams: fmts.map(slim) } : {}), ...(Array.isArray(j._format_sort_fields) ? { sortBy: j._format_sort_fields.map(String) } : {}) };
}
