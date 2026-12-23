// The video sheet once a page is read: what the video is, the few big choices with their sizes, and one line each for
// subtitles, cutting, the name and the rest — folded, each saying what it is set to. A list has its videos to tick from
// instead. It holds the choices and turns them into what the engine is given; the link, its checks and its failures are
// addVideo.ts's. (Its styles: videoStyles.ts.)
import { h, icon, toast } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { normaliseOptions, type ArgsContext, type VideoOptions } from '../downloads/videoArgs';
import { lengthOf, sectionOf, type Part } from '../downloads/videoCut';
import { guess } from '../video/bigPicks';
import { archiveMap, forget, remark, type Got } from '../video/archive';
import { videoKey } from '../video/archiveKey';
import { audioName, build, defaultOptions, ffmpegHere, gateFfmpeg, hasSavedChoice, saveDefaults } from '../video/choice';
import { deviceKnown } from '../video/device';
import { beginOf, canStart, whenWords, type From } from '../video/live';
import type { Task } from '../engine/types';
import type { Row } from '../video/listPick';
import type { PageInfo, PlaylistInfo, VideoInfo } from '../video/ytdlp';
import { offerUndo } from '../ui/undo';
import { dayWords, folds, kids, sw, videosPlus, type Fold, type VideoState } from './videoBits';
import { cutBody, cutWords, freshCut, partsOf, splitAll, sponsorBlock, takenOut } from './videoCutUi';
import { videoList } from './videoList';
import { followButton } from './followSheet';
import { styles } from './videoStyles';
import { nameBody, previewEl, previewOf } from './videoNamePick';
import { listPicks, matchPick, moreBody, packNote, picksOf, presetChips, qualityWords, restSubs, rows, runOf, subsWanted } from './videoPicker';
import { langsOf, subsApart, subsBody, subsWords, wanted } from './videoSubs';
import type { VideoPick } from './addVideo';

export { styles };

/** The site's name as it writes it itself. */
const siteWords = (x?: string): string | undefined => x?.replace(/^Youtube.*$/, 'YouTube');

export interface SheetHost {
  info: PageInfo; url: string; jar: string; changed: string | null;
  /** The list the video stands in, when its link has one: read when it is asked for. */
  hasList: boolean; readList(): Promise<PlaylistInfo>;
  /** Where the sheet's own switches go (Wi-Fi only, start paused, the address of the page). */
  slot: HTMLElement;
  /** A line under the video's name (what its viewers thought of it), when there is one. */
  extra?: HTMLElement;
  /** Told whenever the button's words or the size may have changed. */
  told(): void;
}
/** One to add; `meta`, `paused`: a stream on the air, or one that waits for its hour. */
export interface Picked { url: string; video: VideoPick; meta?: Task['meta']; paused?: boolean }
export interface VideoSheet {
  el: HTMLElement;
  picks(): Picked[]; gate(): Promise<boolean>;
  /** The button's words: «Download · 812 MB». */
  label(): string; none(): boolean; stop(): void;
}

export function videoSheet(host: SheetHost): VideoSheet {
  styles(); const settings = getSettings(); const el = h('div', { class: 'vp' });
  let open: string | null = null; let ask = settings.videoAsk !== false; let got: Got | null = null; let single: VideoState | null = null;
  // (The first time, before any choice was kept: the subtitles of the wanted languages, when the page has them written.)
  const optionsFor = (i: PageInfo): VideoOptions => {
    const o = defaultOptions(); o.playlist = 'one'; o.range = ''; if (i.kind !== 'video') return o; const l = langsOf(i); const all = [...l.written, ...l.spoken, ...l.machine]; const auto = (o2: VideoOptions) => { o2.subs.auto = o2.subs.langs.some((x) => !l.written.includes(x)); };
    if (!hasSavedChoice()) { const w = wanted({ ...l, spoken: [], machine: [] }); o.subs = { ...o.subs, on: w.length > 0, langs: w }; }
    else if (o.subs.on) { const kept = o.subs.langs.filter((x) => (l.written.includes(x) || o.subs.auto) && all.includes(x)); o.subs.langs = kept.length ? kept : wanted(o.subs.auto ? l : { ...l, spoken: [], machine: [] }); }
    if (!o.subs.langs.length) o.subs.on = false; auto(o); restSubs(o); return o;
  };
  const stateFor = (i: PageInfo): VideoState => {
    const s: VideoState = { info: i, o: optionsFor(i), ff: true, device: deviceKnown(), big: null, pick: null, cut: freshCut(), bilingual: false, list: null, parts: () => partsOf(s), change, redraw };
    if (i.kind === 'playlist') s.list = videoList(i, { url: host.url, jar: host.jar }, () => { change(); }); reckon(s); return s;
  };
  /** The choices worked out again after an option they depend on changed (the codec, HDR, the sound's format). */
  function reckon(s: VideoState): void { s.big = s.info.kind === 'video' && !s.info.soon ? picksOf(s.info, s.o, s.device) : listPicks(); s.pick = matchPick(s.big, s.o); }
  let s = stateFor(host.info); const subs0 = JSON.stringify(subsWanted(s.o));
  void ffmpegHere().then((v) => { if (v === s.ff) return; s.ff = v; redraw(); });
  if (host.info.kind === 'video') { const i = host.info; void archiveMap().then((m) => { got = m.get(keyOf(i)) ?? null; if (got) { redraw(); host.told(); } }, () => undefined); }

  /* ---- what the engine is given ---- */
  const run = () => runOf(s.o, s.pick);
  const contextOf = (i: VideoInfo | null, row: Row | null, part: Part | null): ArgsContext => ({
    ...(i ? { channel: i.channel ?? i.uploader, site: i.site, exact: run().exact, styled: i.styled } : {}), ...(row ? { playlistIndex: row.no, playlistTitle: s.list!.name(), item: row.item, channel: s.list!.channel(), site: row.site } : {}),
    extras: { bilingual: two(), ...(part ? { section: sectionOf(part), part: part.name, exactCut: s.cut.exact } : {}) } });
  const two = (): boolean => s.bilingual && s.o.subs.on && s.o.subs.langs.length >= 2 && s.o.mode === 'video';
  function pickOf(i: VideoInfo | null, row: Row | null, part: Part | null): VideoPick {
    const r = run(); const o = { ...r.o, playlist: 'one' as const, ...(!part && splitAll(s) ? { chapters: 'split' as const } : {}) }; const apart = subsApart(s) && !part; const ctx = contextOf(i, row, part);
    const subs = o.subs.on && o.subs.langs.length ? o.subs.langs : null; const b = build(apart ? { ...o, subs: { ...o.subs, on: false } } : o, s.ff, ctx); const size = s.pick?.size && i ? s.pick.size.bytes : undefined; const share = part && i?.duration ? lengthOf([part]) / i.duration : 1;
    return {
      ...(i ? { site: i.site, thumbnail: i.thumbnail, ...(i.infoId && !i.soon && !(i.live && from === 'start') ? { infoId: i.infoId } : {}) } : {}), title: part ? `${i?.title ?? ''} - ${part.name}` : i?.title ?? row?.title, ...(part ? {} : { vkey: i ? keyOf(i) : row!.key }),
      args: i?.live && from === 'start' ? [...b.args, '--live-from-start'] : b.args, audioFmt: audioName(o), expect: size ? Math.round(size * share) : undefined, audioOnly: o.mode === 'audio', container: o.mode === 'audio' ? undefined : o.container, label: qualityWords(o, i ? s.pick : null), chapters: o.chapters !== 'off', splitChapters: o.chapters === 'split' || undefined,
      playlistIndex: row?.no, playlistTitle: row ? s.list!.name() : undefined, section: part ? sectionOf(part) : undefined, bilingual: two() ? s.o.subs.langs.slice(0, 2).join(',') : undefined,
      ...(apart && subs ? { subsLater: [...subs], subsArgs: build({ ...o, subs: { ...o.subs, how: 'file' } }, s.ff, ctx).args } : { subs: subs?.join(',') }), cookies: settings.videoCookies || undefined,
    };
  }
  const keyOf = (i: VideoInfo): string => videoKey(i.url || host.url, i.id, i.site);
  /** What a stream on the air, or one that has not begun, is added with. */
  const metaOf = (i: VideoInfo): NonNullable<Task['meta']> | undefined => (i.live ? { live: from } : i.soon?.at && byItself ? { soon: beginOf(i.soon.at, i.duration) } : undefined);
  const picks = (): Picked[] => {
    if (s.list) return s.list.picked().map((r) => ({ url: r.url, video: pickOf(null, r, null), ...(r.live ? { meta: { live: 'now' as const } } : {}) }));
    const i = s.info as VideoInfo; const url = i.url || host.url; const ps = splitAll(s) ? [] : partsOf(s); return ps.length ? ps.map((p) => ({ url, video: pickOf(i, null, p) })) : [{ url, video: pickOf(i, null, null), ...(metaOf(i) ? { meta: metaOf(i) } : {}), ...(i.soon ? { paused: true } : {}) }];
  };
  /** What it all comes to in bytes: exact for a whole video, by its share for a part, by its length for a list. */
  const total = (): { bytes: number; about: boolean } | null => {
    if (s.list) { const sec = s.list.seconds(); return sec ? { bytes: guess(s.o, sec), about: true } : null; } const i = s.info as VideoInfo; const z = s.pick?.size; if (!z || i.live || i.soon) return null; const ps = splitAll(s) ? [] : partsOf(s); const all = i.duration ?? 0; const out = takenOut(s);
    if (!all || (!ps.length && !out)) return z; return { bytes: Math.round((z.bytes * (ps.length ? lengthOf(ps) : Math.max(0, all - out))) / all), about: true };
  };
  const label = (): string => {
    const z = total(); const size = z ? (z.about ? t('vcApprox', { size: formatBytes(z.bytes) }) : formatBytes(z.bytes)) : '';
    if (s.list) { const n = s.list.picked().length; return [n ? t('vpGoN', { n: videosPlus(n, s.list.unread()) }) : t('vpTickOne'), n && !s.list.unread() ? size : ''].filter(Boolean).join(' · '); }
    const n = splitAll(s) ? 0 : partsOf(s).length; return [n > 1 ? t('vpGoParts', { n: localDigits(n) }) : s.info.kind === 'video' && s.info.soon ? t(s.info.soon.at && byItself ? 'vlGoThen' : 'vlGoPaused') : got && !n ? t('vpAgain') : t('vpGo'), size].filter(Boolean).join(' · ');
  };

  /* ---- on the air, or not begun yet ---- */
  let from: From = 'now'; let byItself = true;
  const airBlock = (i: VideoInfo): HTMLElement | null => {
    if (i.soon) { const at = i.soon.at; return h('div', { class: 'vp-air' }, h('p', { class: 'vp-when' }, icon('clock'), h('span', null, h('b', null, at ? whenWords(at) : t('vlNoTime')), h('small', null, t(i.duration ? 'vlPremiere' : 'vlStream')))),
      at ? sw(t('vlItself'), byItself, (x) => { byItself = x; host.told(); }, t(i.duration ? 'vlItselfPremiere' : 'vlItselfLive'), 'soon') : null); }
    if (!i.live) return null; const pick = (f: From) => () => { from = f; redraw(); host.told(); };
    return h('div', { class: 'vp-air' }, canStart(i) ? h('div', { class: 'segmented', role: 'group', 'aria-label': t('videoLive') }, h('button', { type: 'button', 'aria-pressed': String(from === 'now'), 'data-k': 'air:now', onclick: pick('now') }, t('vlNow')), h('button', { type: 'button', 'aria-pressed': String(from === 'start'), 'data-k': 'air:start', onclick: pick('start') }, t('vlStart'))) : null,
      h('p', { class: 'vp-note' }, t(from === 'start' ? 'vlStartNote' : 'vlNowNote')));
  };

  /* ---- drawing ---- */
  const preview = h('div', { class: 'vp-preview-box' });
  const nameNow = (): string => { try { const i = s.info.kind === 'video' ? s.info : null; const r = s.list?.first() ?? null; if (s.list && !r) return ''; const p = !s.list && !splitAll(s) ? partsOf(s)[0] ?? null : null; return previewOf(s, build({ ...run().o, playlist: 'one', subs: { ...s.o.subs, on: false } }, true, contextOf(i, i ? null : r, p)).args); } catch { return ''; } };
  const showName = () => { const n = nameNow(); preview.replaceChildren(h('span', { class: 'label' }, t('vpSavedAs')), n ? previewEl(n) : h('span', null, '')); };
  const short = (): string => { const n = nameNow(); const dir = n.split('/').slice(0, -1).join(' / '); return dir ? `${dir} / ${n.split('/').pop()}` : n; };
  const parts = (): Fold[] => { const v = s.info.kind === 'video' ? s.info : null; const l = v && langsOf(v); const none = l && !l.written.length && !l.spoken.length && !l.machine.length; return [
    ...(s.list ? [{ key: 'quality', ic: s.o.mode === 'audio' ? 'music' : 'film', title: t('videoQuality'), value: () => qualityWords(s.o, s.pick), body: () => rows(s) }] : []),
    { key: 'subs', ic: 'subtitles', title: t('vcSubs'), value: () => (none ? t('vpSubNoneShort') : subsWords(s)), body: () => subsBody(s) },
    ...(v?.duration && !v.live && !v.soon ? [{ key: 'cut', ic: 'scissors', title: t('vpCut'), value: () => cutWords(s), body: () => cutBody(s) }] : []),
    { key: 'name', ic: 'folder', title: t('vpName'), value: short, body: () => { showName(); return nameBody(s, preview); } },
    { key: 'more', ic: 'settings', title: t('vpMoreOpts'), value: () => (s.o.mode === 'audio' ? t('vpMoreAudio') : t('vpMoreVideo')), body: () => moreBody(s, host.slot, s.list ? [sponsorBlock(s)] : []) },
  ]; };
  const switchTo = (whole: boolean) => async () => {
    if (!whole) { s.list?.stop(); s = single!; redraw(); host.told(); return; }
    const from = s; el.querySelector('.vp-which')?.setAttribute('aria-busy', 'true'); busy = true; redraw();
    try { const pl = await host.readList(); single = from; const o = from.o; s = stateFor(pl); s.o = normaliseOptions({ ...o }); reckon(s); } catch { failed = true; } busy = false; redraw(); host.told();
  };
  let busy = false; let failed = false;
  const which = (): HTMLElement | null => (!host.hasList ? null : h('div', { class: 'vp-which' }, h('div', { class: 'segmented', role: 'group', 'aria-label': t('vcPlaylist') }, h('button', { type: 'button', 'aria-pressed': String(!s.list), 'data-k': 'one', onclick: switchTo(false) }, t('vcPlOne')), h('button', { type: 'button', 'aria-pressed': String(!!s.list), 'data-k': 'all', disabled: busy, onclick: switchTo(true) }, busy ? h('span', { class: 'spinner tiny' }) : null, t('vcPlAll'))), failed ? h('p', { class: 'vp-note danger' }, t('vpListFailed')) : null));
  const follows = new Map<PageInfo, HTMLElement | null>(); const follower = (i: PageInfo): HTMLElement | null => { if (!follows.has(i)) follows.set(i, followButton(i, host.url)); return follows.get(i)!; };
  const headEl = (): HTMLElement => {
    const follow = follower(s.info); if (s.list) { const el = s.list.head(); if (follow) el.querySelector('.video-text')?.append(follow); return el; } const i = s.info as VideoInfo; const g = got;
    return h('div', { class: 'video-card' }, h('span', { class: 'vp-pic' }, icon('film'), i.thumbnail ? h('img', { src: i.thumbnail, alt: '', referrerpolicy: 'no-referrer', onerror: (e: Event) => { (e.target as HTMLElement).remove(); } }) : null, i.duration && !i.live ? h('small', { dir: 'ltr' }, localDigits(clockOf(i.duration))) : i.live ? h('small', { class: 'live' }, t('videoLive')) : null),
      h('div', { class: 'video-text' }, h('b', { dir: 'auto', title: i.title }, i.title), h('small', { class: 'src', dir: 'auto' }, [i.channel ?? i.uploader, dayWords(i.date), siteWords(i.site)].filter(Boolean).join('\u00a0· ')),
        g ? h('button', { type: 'button', class: 'vp-had', title: g.at ? t('vpGotOn', { d: dayWords(g.at) }) : t('vpUnmark'), 'aria-label': `${t('vpHad')}. ${t('vpUnmark')}`, onclick: () => { got = null; void forget([g.key]); redraw(); host.told(); offerUndo(t('vpUnmarked'), () => { got = g; void remark([g]); redraw(); host.told(); }); } }, icon('check'), h('span', null, g.at ? t('vpGotOn', { d: dayWords(g.at) }) : t('vpHad'))) : null, follow, host.extra));
  };
  const clockOf = (n: number): string => { const x = Math.round(n); const m = Math.floor(x / 60) % 60; const c = String(x % 60).padStart(2, '0'); return x >= 3600 ? `${Math.floor(x / 3600)}:${String(m).padStart(2, '0')}:${c}` : `${m}:${c}`; };
  /** The words that say what is set now: every fold's, the name, the button. */
  function change(): void {
    reckon(s); for (const f of parts()) { const x = el.querySelector(`[data-fold="${f.key}"] [data-value]`); if (x) x.textContent = f.value(); } if (open === 'name') showName();
    if (s.list) { const head = el.querySelector('.vp-listhead'); if (head) { const k = focusName(); head.replaceWith(s.list.head()); refocus(k); } } const w = el.querySelector('.video-using span'); if (w) w.textContent = usingWords(); host.told();
  }
  const focusName = (): string | undefined => { const a = document.activeElement as HTMLElement | null; return a && el.contains(a) ? a.dataset.k : undefined; };
  const refocus = (k: string | undefined): void => { if (k && focusName() !== k) el.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true }); };
  const usingWords = (): string => t('vcUsing', { what: qualityWords(s.o, s.pick) });
  function redraw(): void {
    const k = focusName(); const scroller = el.closest<HTMLElement>('.sheet-body'); const at = scroller?.scrollTop ?? 0; el.classList.toggle('is-list', !!s.list);
    const quick = !ask && !s.list; const main: (Node | null)[] = quick ? [h('div', { class: 'video-using' }, h('span', { dir: 'auto' }, usingWords()), h('button', { type: 'button', class: 'btn text small', onclick: () => { ask = true; redraw(); } }, t('vcChange')))]
      : [presetChips(s), ...(s.list ? [] : rows(s)), packNote(s), h('div', { class: 'vp-folds' }, ...folds(parts(), open, (x) => { open = x; redraw(); if (x) requestAnimationFrame(() => { const f = el.querySelector<HTMLElement>(`[data-fold="${x}"]`); if (f && scroller && f.getBoundingClientRect().bottom > scroller.getBoundingClientRect().bottom) f.scrollIntoView({ block: f.offsetHeight > scroller.clientHeight ? 'start' : 'nearest' }); }); }))];
    const side = h('div', { class: 'vp-side' }, ...kids([headEl(), which(), s.info.kind === 'video' && !s.list ? airBlock(s.info) : null, host.changed && !s.list ? h('p', { class: 'vp-note danger video-changed', dir: 'auto' }, icon('alert'), ' ', t('mediaChanged'), ': ', host.changed) : null, ...(s.list ? main : [])]));
    el.replaceChildren(side, ...(s.list ? [s.list.el] : [h('div', { class: 'vp-main' }, ...kids(main))])); if (scroller) scroller.scrollTop = at; refocus(k);
  }
  redraw();
  return {
    el, picks, label, none: () => !!s.list && !s.list.picked().length && !s.list.unread(), stop: () => { s.list?.stop(); },
    async gate() {
      // (Subtitles nobody touched here stay as they were kept: this video may simply have none.)
      if (settings.videoRememberPreset !== false) saveDefaults(hasSavedChoice() && JSON.stringify(subsWanted(s.o)) === subs0 ? { ...s.o, subs: defaultOptions().subs } : { ...s.o, subs: subsWanted(s.o) });
      if (s.list) {
        // (A list not read to its end turned out much longer: the real number is said, and added only when asked again.)
        const open = s.list.unread(); const was = s.list.picked().length; if (!(await s.list.complete())) return false; const n = s.list.picked().length;
        if (open && n > 200 && n > was) { host.told(); const z = total(); toast(t('vpManySure', { n: videosPlus(n, false), size: z ? formatBytes(z.bytes) : '?' }), 'info', 8000); return false; }
      }
      const first = picks()[0]; if (!first) return false; const i = s.info.kind === 'video' ? s.info : null; const need = build({ ...run().o, playlist: 'one' }, false, contextOf(i, i ? null : s.list!.first() ?? null, partsOf(s)[0] ?? null)).needs;
      const ok = await gateFfmpeg(need); s.ff = await ffmpegHere(); if (!ok) { toast(t('vcNeedsFfmpeg'), 'error', 6000); redraw(); host.told(); } return ok;
    },
  };
}
