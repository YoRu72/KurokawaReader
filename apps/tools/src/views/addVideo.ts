// The Add sheet's smart part: a link that is a page rather than a file is shown to yt-dlp (the Video add-on), and
// what it finds — the title and picture, the qualities, the audio, the subtitles, a playlist's videos — appears in
// the same sheet to pick from. A page yt-dlp cannot read is downloaded as an ordinary link; a video site's page
// without the add-on offers to add it there and then.
import { h, icon, closeSheets } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { nativePlatform as getPlatform, ktPlugin } from '../native';
import { noteChanges } from '../video/snapshots';
import { defaultOptions } from '../video/choice';
import { videoDevice } from '../video/device';
import type { AddOptions } from '../engine/types';
import { isDirectFile, scriptNamed, probeSaysFile, markDirect } from '../downloads/direct';
import { VIDEO_ADDON, isVideoHost, looksLikeFile, pageInfo, forgetPageInfo, FIRST_ITEMS, videoEnabled, videoSupported, videoShell, healOnce, type PageInfo, type PlaylistInfo } from '../video/ytdlp';
import { videoError, healable } from '../video/errors';
import { protectedSite } from '../video/sites';
import type { Picked, VideoSheet } from './videoSheet';

export type VideoPick = NonNullable<AddOptions['video']>;
export interface VideoPanel {
  el: HTMLElement;
  /** Looks at one link (or clears the panel for anything else). */
  check(url: string | null): void;
  /** What to add for the link checked: one video, a playlist's videos, or null (an ordinary download) — non-null
   *  once yt-dlp has read the page, so the sheet can drop an ordinary file's parts. */
  picks(): Picked[] | null;
  /** Whether a check is still running (the Download button waits for it, a setup and the read after it included). */
  busy(): Promise<void>;
  /** The sign-in (a cookie jar) the page is read with; a change reads it again. */
  setJar(id: string): void;
  /** A video site's link the panel could not read (yt-dlp missing or refusing it): not to be saved as a page. */
  /** A service whose videos are copy-protected: nothing to get there. */ shut(): boolean;
  unread(): boolean;
  /** Just before adding: the choice kept as the default, a long list's rest read, and ffmpeg offered when the choice needs it (false: add nothing). */
  gate(): Promise<boolean>;
  /** The button's words for what is chosen («Download · 812 MB»), and whether nothing is; null while no page is read. */
  label(): string | null; none(): boolean;
  /** A place inside «More» for the sheet's own switches. */
  slot: HTMLElement;
}

/** What the default says in short (for the links added without a look: a hotkey, a follow, a course): audio or video, and how it is named. */
export function preferredFormat(): Pick<VideoPick, 'format' | 'audioOnly' | 'label'> {
  const o = defaultOptions();
  return { format: undefined, audioOnly: o.mode === 'audio', label: o.mode === 'audio' ? t('videoAudioOnly') : o.least ? t('vpLeast') : o.height ? `${localDigits(o.height)}p` : t('videoBest') };
}
/** A link worth asking yt-dlp about: a web page (a video site's, or any page not naming a file). */
export const pageLike = (url: string): boolean => /^https?:\/\//i.test(url) && !isDirectFile(url) && (isVideoHost(url) || (/\.(m3u8|mpd)(\?|$)/i.test(url) && !nativeHls(url)) || !looksLikeFile(url));
/** An HLS playlist the app fetches itself (pieces joined here), unless yt-dlp was chosen for streams. */
export const nativeHls = (url: string): boolean => getPlatform() === 'android' && !!ktPlugin() && getSettings().hlsNative !== false && /\.m3u8(\?|#|$)/i.test(url);

type Ryd = { likes: number; dislikes: number };
const RYD = new Map<string, Promise<Ryd | null>>();
const rydOf = (id: string): Promise<Ryd | null> => { let p = RYD.get(id); if (!p) { p = import('../http').then(({ request }) => request(`https://returnyoutubedislikeapi.com/votes?videoId=${encodeURIComponent(id)}`, { timeoutMs: 6000 })).then((r) => { if (r.status !== 200) { if (r.status !== 404) RYD.delete(id); return null; } const j = JSON.parse(r.body) as { likes?: number; dislikes?: number }; return j.likes === undefined ? null : { likes: j.likes, dislikes: j.dislikes ?? 0 }; }).catch(() => { RYD.delete(id); return null; }); RYD.set(id, p); if (RYD.size > 200) RYD.delete(RYD.keys().next().value!); } return p; };
/** Whether sign-ins (cookie jars) can be kept here: the Android app's. */
const hasCookieJars = (): boolean => !!(window as unknown as { Capacitor?: { isNativePlatform?(): boolean } }).Capacitor?.isNativePlatform?.();
export function videoPanel(onChange: () => void): VideoPanel {
  const el = h('div', { class: 'video-panel', hidden: true });
  const slot = h('div', { class: 'vp-slot' }); let sheet: VideoSheet | null = null;
  let url: string | null = null; let info: PageInfo | null = null; let token = 0; let running: Promise<void> = Promise.resolve(); const s = getSettings();
  // (An open dislikes API: likes and dislikes of a video from a video site, when the setting asks. Asked once per video and kept, and only after the choices are on screen: never in their way.)
  const rydOfPage = (i: PageInfo): HTMLElement | undefined => {
    if (i.kind !== 'video' || s.videoRyd === false || !/youtube/i.test(i.site ?? '') || !i.id) return undefined; const line = h('p', { class: 'src video-ryd', dir: 'ltr', hidden: true });
    setTimeout(() => void rydOf(i.id).then((v) => { if (!v) return; line.hidden = false; line.replaceChildren(icon('thumbUp'), h('span', null, localDigits(v.likes)), h('span', { class: 'sep' }, '·'), icon('thumbDown'), h('span', null, localDigits(v.dislikes))); }), 0); return line;
  };
  /** The page is read: its choices drawn (they load with the first page, not with the sheet). */
  const show = async (got: PageInfo, u: string, my: number): Promise<void> => {
    const changed = got.kind === 'video' ? noteChanges(got) : null; const { videoSheet } = await import('./videoSheet'); if (my !== token) return; info = got; sheet?.stop();
    sheet = videoSheet({ info: got, url: u, jar, changed, slot, extra: rydOfPage(got), hasList: got.kind === 'video' && /[?&]list=/.test(u) && /[?&]v=|youtu\.be\//.test(u), told: onChange,
      readList: async () => { const l = await pageInfo(u, true, { ...(jar ? { cookieJar: jar } : {}), first: FIRST_ITEMS }); if (l.kind !== 'playlist') throw new Error('no list'); return l as PlaylistInfo; } });
    el.hidden = false; el.replaceChildren(...(healedNote ? [h('p', { class: 'src small video-healed' }, icon('refresh'), ' ', t('vHealed', { v: healedNote }))] : []), sheet.el);
  };
  let autoTried = false; const asked = new Set<string>();
  const offerAddon = () => {
    el.hidden = false;
    el.replaceChildren(h('div', { class: 'video-card offer' }, h('span', { class: 'video-thumb none' }, icon('film')), h('div', { class: 'video-text' }, h('span', null, t('videoYtdlpMissingLong'))),
      h('button', { type: 'button', class: 'btn tonal small', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; const { needAddon } = await import('../addons/need'); if (await needAddon(VIDEO_ADDON, t('addonWhyVideo'), { start: true })) { const u = url; url = null; check(u); } else b.disabled = false; } }, t('videoAddIt')),
      h('button', { type: 'button', class: 'btn text small', onclick: () => { closeSheets(); void import('../router').then((r) => r.navigate('/settings/addons')); } }, t('videoOpenAddons'))));
  };
  let jar = ''; let shut: string | null = null;
  const check = (u: string | null) => {
    if (u === url) return; url = u; if (!u || !pageLike(u)) { look?.abort(); look = null; } info = null; shut = null; sheet?.stop(); sheet = null; const my = ++token; const dev = videoDevice();
    if (!u || !pageLike(u)) { el.hidden = true; el.replaceChildren(); onChange(); return; }
    // (A service whose videos are copy-protected: said at once, nothing is asked for it.)
    shut = protectedSite(u); if (shut) { running = Promise.resolve(); void import('./videoSheet').then((m) => m.styles()); failed(u, { kind: 'drm', key: 'vwShut', action: null, raw: '' }); onChange(); return; }
    // (A script's name — file.php — on a site yt-dlp knows: the link is asked first; a file it gives is a plain download, never yt-dlp's.)
    if (scriptNamed(u) && isVideoHost(u) && !asked.has(u)) {
      asked.add(u); el.hidden = false; el.replaceChildren(waiting());
      running = import('../downloads/probe').then((m) => m.probeUrl(u)).then((p) => { if (probeSaysFile(p)) { markDirect(u); window.dispatchEvent(new CustomEvent('kt:direct', { detail: u })); } }, () => undefined).then(() => { if (my !== token) return; url = null; check(u); });
      return;
    }
    // (A video site's link with the video add-on off: it is set up at once — yt-dlp fetched — and the link read, once a
    // session; turned down, the offer stays. What was asked for is a video, never the site's page.)
    if (!videoEnabled()) {
      if (!videoSupported() || !isVideoHost(u)) { el.hidden = true; el.replaceChildren(); onChange(); return; }
      if (autoTried) { offerAddon(); onChange(); return; }
      autoTried = true; el.hidden = false; el.replaceChildren(h('div', { class: 'center small' }, h('div', { class: 'spinner small' }), ` ${t('videoSettingUp')}`)); onChange();
      running = import('../addons/need').then((m) => m.needAddon(VIDEO_ADDON, t('addonWhyVideo'), { start: true })).then((ok) => { if (my !== token) return; if (ok) { url = null; check(u); } else offerAddon(); }, () => { if (my === token) offerAddon(); });
      return;
    }
    el.hidden = false; el.replaceChildren(waiting());
    const playlist = listLike(u);
    look?.abort(); const ac = new AbortController(); look = ac; void import('./videoSheet').then((m) => m.styles());
    // (Any page may turn out to be a list — a channel, an album, a post with several videos: the first of them only, the rest after. What this device plays is known by then.)
    running = pageInfo(u, playlist, { ...(jar ? { cookieJar: jar } : {}), signal: ac.signal, first: FIRST_ITEMS }).then(async (got) => { await dev; return got; }).then(async (got) => { if (my !== token) return; await show(got, u, my); if (my === token) onChange(); }, async (e: unknown) => {
      if (my !== token) return;
      // Not a page yt-dlp reads: an ordinary download, said quietly only when a video site was expected — in plain words
      // with what can be done (src/video/errors.ts, one table for every platform), yt-dlp's own line under «Details».
      if (!isVideoHost(u)) { el.hidden = true; el.replaceChildren(); onChange(); return; }
      const shell = videoShell(); const err = videoError(e, shell);
      // (Not begun yet: asked once more for its name and its hour — yt-dlp gives them only when told not to mind the missing streams.)
      if (err.kind === 'notLive') { const got = await pageInfo(u, false, { ...(jar ? { cookieJar: jar } : {}), signal: ac.signal, upcoming: true }).catch(() => null); if (my !== token) return; if (got?.kind === 'video' && got.soon) { await show(got, u, my); if (my === token) onChange(); return; } }
      // (Self-healing, once a session: the way an old yt-dlp fails → a newer one fetched, the link read again, one line said.)
      if (healable(err.kind) && !healedNote && shell !== 'web') {
        el.replaceChildren(h('div', { class: 'center small' }, h('div', { class: 'spinner small' }), ` ${t('vHealing')}`));
        const v = await healOnce().catch(() => null); if (my !== token) return;
        if (v) { healedNote = v; forgetPageInfo(u); url = null; check(u); return; }
      }
      failed(u, err); onChange();
    });
  };
  const listLike = (u: string): boolean => /[?&]list=|\/playlist\b|\/sets\/|\/album\//i.test(u) && !/[?&]v=/.test(u);
  /** What the sheet will look like, while the page is read. */
  const waiting = (): HTMLElement => h('div', { class: `vp-reading${url && isVideoHost(url) ? ' sure' : ''}`, role: 'status', 'aria-label': t('videoChecking') }, h('div', { class: 'video-card' }, h('span', { class: 'video-thumb none' }, h('span', { class: 'spinner small' })), h('div', { class: 'video-text' }, h('b', null, t('videoChecking')), h('span', { class: 'vp-bone' }), h('span', { class: 'vp-bone short' }))));
  let look: AbortController | null = null; let healedNote = '';
  /** The failure said: the plain message, its action — Sign in, Try again (now or later), Get deno, Update yt-dlp —, the raw line folded. */
  const failed = (u: string, err: ReturnType<typeof videoError>) => {
    const again = () => { forgetPageInfo(u); url = null; check(u); };
    const act = (): HTMLElement | null => {
      if (err.action === 'signIn') {
        if (hasCookieJars()) return h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../downloads/cookies').then((m) => m.signInFor(u, again)) }, icon('globe'), t('videoUseSignIn'));
        if (videoShell() === 'tauri' || videoShell() === 'electron') return h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../video/signin').then((m) => m.pcSignIn(u, again)) }, icon('key'), t('vSignIn'));
        return null;
      }
      if (err.action === 'getDeno') return h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../ui/jsruntime').then((m) => m.offerDeno(true)) }, icon('download'), t('vGetDeno'));
      if (err.action === 'update') return h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'update-ytdlp', onclick: (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; void import('../video/updateAsk').then((m) => m.updateAndSay(true)).then(again, () => { b.disabled = false; }); } }, icon('refresh'), t('videoUpdate'));
      if (err.action === 'retry' || err.action === 'retryLater') return h('button', { type: 'button', class: 'btn tonal small', onclick: again }, icon('refresh'), t('vTryAgain'));
      return null;
    };
    el.hidden = false;
    el.replaceChildren(h('div', { class: `video-failed kind-${err.kind}` },
      h('p', { class: 'video-err-msg', dir: 'auto' }, icon(err.action === 'signIn' ? 'lock' : 'alert'), ' ', t(err.key as 'vwShut', { name: shut ?? '' })),
      h('div', { class: 'video-err-actions' }, err.kind === 'drm' ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('./videoWorks').then((m) => m.worksWith()) }, icon('info'), t('vwTitle')) : null, act(), err.action === 'signIn' && err.kind === 'botCheck' && (videoShell() === 'tauri' || videoShell() === 'electron') ? h('button', { type: 'button', class: 'btn text small', onclick: () => void import('../browser').then((m) => m.openBrowser(u)) }, icon('globe'), t('vOpenInBrowser')) : null),
      err.raw ? h('details', { class: 'video-why' }, h('summary', null, t('vDetails')), h('p', { class: 'src small', dir: 'ltr' }, err.raw)) : null,
      // (A video site's page is never saved as a file: the Download button waits for a read page — the sheet says why.)
      err.kind === 'drm' ? null : h('p', { class: 'src small video-page-off' }, icon('info'), ' ', t('vPageNotSaved'))));
  };
  return {
    el, check, setJar: (id: string) => { if (id === jar) return; jar = id; if (url) { const u = url; url = null; check(u); } }, busy: async () => { let r: Promise<void>; do { r = running; await r.catch(() => undefined); } while (r !== running); },
    unread: () => !!url && (isVideoHost(url) || !!shut) && !info,
    shut: () => !!url && !!shut,
    gate: async () => (sheet && url ? sheet.gate() : true), picks: () => (sheet && url ? sheet.picks() : null), label: () => sheet?.label() ?? null, none: () => sheet?.none() ?? false, slot,
  };
}
