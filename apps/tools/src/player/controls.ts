// The player's control registry: every tool of the player once (id, icon, label, what it does, its state), drawn on a
// bar, in the grid of every tool, or placed in the layout sheet. Its actions go through the PlayerApi (core.ts).
// Placement: a phone keeps the bottom bar / top tools / portrait tools prefs; a computer's slots (another player's
// chrome slots — top-left, top-right, seek-leading, seek-trailing, bottom-left, bottom-center, bottom-right) come
// from the same prefs, in today's order.
import { h, icon, iconButton, onLongPress } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getPrefs, updatePrefs, DEFAULT_PREFS, type PlayerPrefs } from './prefs';
import { nativePlatformIs } from './engine';
import { fmtTime } from './source';
import * as KT from './keyTable';
import { nextRepeat, repeatKey, type PlayerApi } from './core';
import { openMenu } from './menu/host';
import { menuCards } from '../views/menuCards';
import { groupTools } from './toolGroups';
import { skipPrefs } from './skipPrefs';
import { customIcon, iconImg } from './iconStore';
import { barIds, nextCycleSpeed } from './layout';
export { barIds } from './layout';

/** A bar's chip (a word, not an icon): its text follows what it sets. */
export interface Chip { text(): string; title?: string; aria?: boolean; run?(): void; pressed?(): boolean }
export interface Control {
  id: string; icon: string; label: string; run(): void; text?: string; on?(): boolean; show?(): boolean;
  /** The key action whose keys a computer's tooltip names. */
  keyId?: string;
  /** Held or right-clicked, wherever drawn / only on a bar. */
  hold?(): void; barHold?(): void;
  /** Drawn on a bar as a chip. */
  chip?: Chip;
  /** (C9) A double tap (when `doubleOn` says so): the tap then waits a moment to tell the two apart. */
  double?(): void; doubleOn?(): boolean;
}
/** A click handler that tells a tap from a double tap (REX Player's combinedClickable), only while `on()` holds. */
export function tapOrDouble(tap: () => void, dbl: () => void, on: () => boolean = () => true): () => void {
  let tm = 0;
  return () => { if (!on()) { tap(); return; } if (tm) { window.clearTimeout(tm); tm = 0; dbl(); return; } tm = window.setTimeout(() => { tm = 0; tap(); }, 280); };
}

/** Every tool, in the grid's order (another player's legend). */
const SKIP_KINDS = ['intro', 'recap', 'outro', 'preview'] as const;
const isPc = (): boolean => document.documentElement.classList.contains('pc');
export function toolControls(api: PlayerApi): Control[] {
  const { video } = api;
  /** A tool's button on the bars (not left to the tools grid), for its panel to sit by. */
  const anchor = (id: string): HTMLElement | null => [...api.root.querySelectorAll<HTMLElement>(`.kt-top [data-ctl="${id}"], .kt-bottom [data-ctl="${id}"], .kt-top [data-tool="${id}"], .kt-bottom [data-tool="${id}"]`)].find((b) => !b.classList.contains('pcx-out')) ?? null;
  const flipOne = (axis: 'h' | 'v') => { api.flip(axis); api.redraw(); };
  const pref = (k: 'shuffle' | 'backgroundPlay' | 'ambient') => { updatePrefs({ [k]: !getPrefs()[k] }); };
  return [
    // (C7/C9, REX's BOOKMARKS_CHAPTERS: a double tap the next chapter, a hold a bookmark here.)
    { id: 'chapters', icon: 'chapters', label: t('toolChaptersBookmarks'), run: () => api.sheet(api.chapters().length ? 'chapters' : 'bookmarks'), double: () => api.nextChapter(), hold: () => api.addBookmark() },
    // (C6: on a phone's bar a tap steps through the chosen speeds, a hold opens the sheet; the number shown, lit, only
    // when it is not 1×. A computer's bar keeps its own speed button, pc/chrome.ts.)
    { id: 'speed', icon: 'gauge', label: t('playbackSpeed'), run: () => api.sheet('speed'), on: () => Math.abs(api.speed() - 1) > 0.001, barHold: () => api.sheet('speed'),
      chip: { text: () => (Math.abs(api.speed() - 1) > 0.001 ? `${localDigits(api.speed())}×` : ''), run: () => { if (document.documentElement.classList.contains('pc')) { api.sheet('speed'); return; } api.setSpeed(nextCycleSpeed(getPrefs().speedCycle ?? [1], api.speed())); api.flash(`${localDigits(api.speed())}×`); api.redraw(); } } },
    // (C19: the decoder in use on the chip — HW, HW+, SW — from mpv's hwdec-current; the icon until it is known.)
    { id: 'decoder', icon: 'chip', label: t('toolDecoder'), run: () => api.sheet('decoder'), chip: { text: () => api.decoder() } },
    { id: 'rotation', icon: 'screenRotate', label: t('toolScreenRotation'), run: () => api.cycleOrientation() },
    // (Frame navigation and A/B held, or right-clicked: the chooser of what a tap opens.)
    { id: 'frames', icon: 'frameAb', label: t('toolFramesAb'), run: () => api.fabTap(), on: () => api.framePad() === 'frames' || api.abStripOn(), hold: () => api.sheet('fab') },
    { id: 'zoom', icon: 'zoomIn', label: t('toolZoom'), run: () => api.sheet('zoom'), hold: () => api.resetZoom() },
    { id: 'pip', icon: 'mini', label: t('pip'), run: () => void api.pip(), show: () => api.canPip() },
    // (A computer: the shapes in a panel by the button — every one, the fine zoom —; a phone: the next one.)
    { id: 'aspect', icon: 'aspect', label: t('toolAspect'), run: () => { if (isPc()) void import('./quick').then((q) => q.aspectMenu(api, anchor('aspect'))); else api.cycleAspect(); }, hold: () => api.sheet('aspect'), chip: { text: () => api.aspectName() } },
    { id: 'lock', icon: 'lock', label: t('lockScreen'), run: () => api.lock(true) },
    { id: 'audio', icon: 'music', label: t('audioTracks'), run: () => api.sheet('audio'), hold: () => api.sheet('audioDelay') },
    { id: 'subs', icon: 'subtitles', label: t('navSubs'), run: () => api.sheet('subs'), hold: () => api.sheet('subDelay') },
    { id: 'chapter', icon: 'bookmark', label: t('toolCurrentChapter'), run: () => { const ch = api.chapters(); const c = ch.find((x) => video.currentTime >= x.start && video.currentTime < x.end); if (c) api.flash(c.title || fmtTime(c.start), true); if (ch.length) api.sheet('chapters'); else api.flash(t('noChapters')); }, double: () => api.nextChapter(), doubleOn: () => !!getPrefs().chapterDoubleTap },
    { id: 'repeat', icon: 'repeat', label: t('repeatMode'), run: () => { const m = nextRepeat(api.repeat()); api.setRepeat(m); api.flash(t(repeatKey(m))); api.redraw(); }, on: () => api.repeat() !== 'off' },
    { id: 'shuffle', icon: 'shuffle', label: t('toolShuffle'), run: () => { pref('shuffle'); api.flash(getPrefs().shuffle ? t('shuffleOn') : t('shuffleOff')); api.redraw(); }, on: () => getPrefs().shuffle },
    { id: 'flipH', icon: 'flipH', label: t('toolFlipH'), run: () => flipOne('h'), on: () => api.flipped('h') },
    { id: 'flipV', icon: 'flipV', label: t('toolFlipV'), run: () => flipOne('v'), on: () => api.flipped('v') },
    // (The bar's A/B chip: A, B, clear — the strip opened with the marks; held, the clip's sheet.)
    { id: 'ab', icon: '', text: 'AB', label: t('toolAbLoop'), run: () => api.abPress(), on: () => { const m = api.abMarks(); return m.a !== null && m.b !== null; }, barHold: () => api.sheet('cut'),
      chip: { text: () => 'A/B', title: t('abStrip'), aria: true, pressed: () => api.abStripOn(),
        run: () => { api.abPress(); const m = api.abMarks(); if (m.a === null && m.b === null) { if (!api.markerOn()) api.toggleAbStrip(false); } else if (!api.abStripOn()) api.toggleAbStrip(true); } } },
    // (Intros, recaps, credits, previews skipped by themselves — a switch each —; lit while any is.)
    { id: 'autoskip', icon: 'fastForward', label: t('toolAutoSkip'), run: () => void import('./quick').then((q) => q.autoSkipMenu(api, anchor('autoskip'), () => api.redraw())), on: () => SKIP_KINDS.some((k) => skipPrefs().mode[k] === 'auto') },
    // («Skip silences» — silence.ts —: a tap turns it on or off, a hold opens its choices.)
    { id: 'silence', icon: 'audioWave', label: t('skipSilence'), run: () => api.silence(), on: () => getPrefs().skipSilence, hold: () => api.sheet('audio') },
    // (Windows, a computer's mpv: HDR to SDR, RTX Video HDR, RTX Super Resolution.)
    { id: 'rtx', icon: 'brightness', label: t('toolRtx'), run: () => void import('./quick').then((q) => q.rtxMenu(api, anchor('rtx'), () => api.reload())), show: () => { const os = (window.kurokawaTools as unknown as { os?: string } | undefined)?.os ?? ''; return !!api.mpv && nativePlatformIs('desktop') && (os === 'windows' || os === 'win32'); } },
    { id: 'skip', icon: 'skipFwd', label: t('toolCustomSkip'), run: () => api.seekBy(getPrefs().skipAmount), barHold: () => api.sheet('skipLen'), hold: () => api.sheet('skipLen'), chip: { text: () => `+${localDigits(getPrefs().skipAmount)}`, title: t('skipAhead') } },
    { id: 'background', icon: 'headphones', label: t('backgroundPlay'), run: () => { pref('backgroundPlay'); api.flash(getPrefs().backgroundPlay ? t('backgroundOn') : t('backgroundOff')); api.redraw(); }, on: () => getPrefs().backgroundPlay, hold: () => api.backgroundNow(),
      // (C26, REX Player's: held, on in the mini bar.)
      barHold: () => api.mini() },
    // (C26) The video on in a mini bar while the app is browsed — on a computer the picture itself, in the corner.
    { id: 'mini', icon: 'miniPlayer', label: t('mpMini'), run: () => api.mini(), show: () => api.canMini() },
    { id: 'ambient', icon: 'ambience', label: t('ambientMode'), run: () => { pref('ambient'); api.ambientTick(); api.redraw(); }, on: () => getPrefs().ambient, show: () => !api.mpv },   // (Drawn from the page's own video: mpv's picture is not in the page.)
    { id: 'sleep', icon: 'timer', label: t('sleepTimer'), run: () => api.sheet('sleep'), on: () => api.sleepOn() },
    { id: 'quality', icon: 'hq', label: t('toolQuality'), run: () => api.sheet('quality') },
    { id: 'cut', icon: 'scissors', label: t('toolCut'), run: () => api.sheet('cut'), keyId: 'clipMark' },
    // (One press: the last seconds made into a clip — with or without the subtitle on, asked.)
    { id: 'cliplast', icon: 'history', label: t('scClipLast'), run: () => api.clipLast(), keyId: 'clipLast' },
    // (The camera held: the frame saved at once, with the pad's remembered choices.)
    { id: 'shot', icon: 'camera', label: t('screenshot'), keyId: 'savePicture', barHold: () => void api.saveFrame(),
      run: () => { if (getPrefs().shotOpens === 'strip') { api.toggleFramePad(false); api.toggleFrameStrip(); } else api.toggleFramePad(api.framePad() !== 'shot', 'shot'); },
      on: () => api.framePad() === 'shot' || api.frameStripOn() },
    { id: 'capture', icon: 'grid', label: t('capTool'), run: () => api.sheet('capture'), keyId: 'captureScenes' },
    // (D14: an online video — a stream's link, not a download's — kept on the disk; its menu is player/dlNow.ts.)
    { id: 'download', icon: 'download', label: t('plDownload'), run: () => void import('./dlNow').then((m) => m.dlNowMenu(api.src)), show: () => !!(api.src as { origin?: { url?: string } }).origin?.url && !api.src.task && !api.src.localPath },
    { id: 'bookmark', icon: 'bookmarkAdd', label: t('addBookmark'), run: () => api.addBookmark() },
    { id: 'jump', icon: 'clock', label: t('jumpToTime'), run: () => api.sheet('jump') },
    { id: 'info', icon: 'info', label: t('mediaInfo'), run: () => api.sheet('info') },
    { id: 'stats', icon: 'chart', label: t('statsOverlay'), run: () => api.toggleStats(), on: () => api.statsOn() },
    { id: 'copyTime', icon: 'copy', label: t('copyTime'), run: () => { const at = fmtTime(video.currentTime); void navigator.clipboard?.writeText(`${api.src.name} — ${at}`).then(() => api.flash(t('copiedTime', { t: at }))); } },
    // (The episodes and the stream switcher, on a phone too: a computer's drawer and card, a phone's sheets.)
    { id: 'episodes', icon: 'list', label: t('episodes'), run: () => api.sheet('episodes'), show: () => { const m = api.src.task?.meta ?? api.src.meta; return (api.src.playlist?.length ?? 0) > 1 || api.batchCount() > 1 || !!(m?.episode && (m.anilistId || m.imdbId)); } },
    { id: 'streams', icon: 'swap', label: t('scStreams'), run: () => api.sheet('streams'), show: () => { const m = api.src.task?.meta ?? api.src.meta; return !!(m?.anilistId || m?.imdbId) || !!api.src.another; } },
    { id: 'keys', icon: 'keyboard', label: t('shortcutsTitle'), run: () => api.sheet('shortcuts'), show: () => nativePlatformIs('desktop') || nativePlatformIs('web') || nativePlatformIs('android') },
  ];
}

/** Your own button's word (another player's custom buttons): its title, else what it does. */
export const customLabel = (b: PlayerPrefs['customButtons'][number]): string => (b.title?.trim() ? b.title.trim() : b.act === 'seek' ? `${(b.v ?? 0) > 0 ? '+' : '−'}${localDigits(Math.abs(b.v ?? 0))}s` : b.act === 'speed' ? `${localDigits(b.v ?? 1)}×` : b.act === 'jump' ? `→${fmtTime(b.v ?? 0)}` : b.act === 'ab' ? 'A/B' : b.act === 'shot' ? '📷' : b.act === 'sub' ? 'CC' : b.act === 'audio' ? '♪' : b.act === 'mpv' ? 'mpv' : '⇥CC');

type BarPrefs = Pick<PlayerPrefs, 'bar' | 'portraitTools' | 'abSeparate'>;

// ---- a computer's slots (another player's player-chrome.ts: slots, placements, controlsInSlot)
import { sanitizeSlots, type PlayerSlot, type PcPlace } from './pcSlots';
export type { PlayerSlot, PcPlace } from './pcSlots';
/** The fixed parts around the tools: back and title; the top tools, the menus, the clock, More; the times; lock, the
 *  transport (the episodes either side, the seek steps around play) and the volume; your own buttons, the tools grid
 *  and full screen. The tools between them come from the bar's prefs; the centre group is free for the layout's own. */
export function pcLayout(p: BarPrefs & Pick<PlayerPrefs, 'topTools'> & Partial<Pick<PlayerPrefs, 'pcSlots'>>): PcPlace[] {
  // (Laid out in the over-video editor: that layout, made whole.)
  return p.pcSlots?.length ? sanitizeSlots(p.pcSlots, classicLayout(p)) : classicLayout(p);
}
/** The app's own layout, from the bar's prefs (the «Classic» shell). */
export function classicLayout(p: BarPrefs & Pick<PlayerPrefs, 'topTools'>): PcPlace[] {
  const at = (slot: PlayerSlot, ids: string[], from = 0, step = 10) => ids.map((id, i) => ({ id, slot, order: from + i * step }));
  const fixed = [
    ...at('top-left', ['back', 'title']), ...at('top-right', ['subs-menu', 'audio-menu', 'batch', 'clock', 'more'], 50),
    ...at('seek-leading', ['time-start']), ...at('seek-trailing', ['time-end']),
    ...at('bottom-left', ['lock', 'prev', 'seek-back', 'play-pause', 'seek-forward', 'next', 'volume']),
    ...at('bottom-right', ['custom']), ...at('bottom-right', ['tools-grid', 'fullscreen'], 900),
  ];
  // (Each id in one slot: a fixed part keeps its own place; a tool saved in the top tools and on the bar, or twice, the first.)
  const seen = new Set(fixed.map((c) => c.id)); const tools = (ids: string[]) => ids.filter((id) => !seen.has(id) && !!seen.add(id));
  return [...fixed, ...at('top-right', tools(p.topTools ?? []), 10, 1), ...at('bottom-right', tools(barIds(p, false)), 10, 1)];
}
export function controlsInSlot(places: PcPlace[], slot: PlayerSlot): PcPlace[] {
  return places.filter((c) => c.slot === slot && !c.hidden).slice().sort((a, b) => a.order - b.order);
}

export interface Controls {
  all: Control[]; here(): Control[]; byId(id: string): Control | undefined;
  /** A control's button: an icon on a bar (a chip where it has one, unless `iconOnly`: then the icon, its state in the
   *  label), icon and label in the grid. */
  button(x: Control, withLabel?: boolean, iconOnly?: boolean): HTMLElement;
  /** A chip's text and state drawn again. */
  paint(id: string): void;
  toolsSheet(at?: Event): void; layoutSheet(): void;
}

export function makeControls(api: PlayerApi): Controls {
  const all = toolControls(api);
  const here = () => all.filter((x) => !x.show || x.show());
  const byId = (id: string) => here().find((x) => x.id === id);
  // (A chip is one element for the player's life: its text follows what it sets.)
  const chips = new Map<string, HTMLElement>(); const iconChips = new Map<string, HTMLElement>();
  const paint = (id: string) => {
    const x = all.find((c) => c.id === id); const ib = iconChips.get(id);
    if (x?.chip && ib) { const v = `${x.label}: ${x.chip.text()}`; ib.title = v; ib.setAttribute('aria-label', v); }
    const b = chips.get(id); if (!x?.chip || !b) return;
    // (A chip with nothing to say — the speed at 1×, the decoder not known yet — shows its tool's icon.)
    const txt = x.chip.text(); if (txt) b.textContent = txt; else b.replaceChildren(icon(x.icon)); b.classList.toggle('kt-chip-icon', !txt);
    if (!txt) b.setAttribute('aria-label', x.label); else if (!x.chip.aria) b.removeAttribute('aria-label');
    if (x.on) b.classList.toggle('on', x.on()); if (x.chip.pressed) b.setAttribute('aria-pressed', String(x.chip.pressed()));
  };
  const chipOf = (x: Control, c: Chip): HTMLElement => {
    let b = chips.get(x.id);
    if (!b) {
      b = h('button', { type: 'button', class: 'kt-chip', 'data-tool': x.id, title: c.title ?? null, 'aria-label': c.aria ? c.title ?? null : null, onclick: () => (c.run ?? x.run)() });
      const hold = x.barHold ?? x.hold; if (hold) onLongPress(b, () => hold()); chips.set(x.id, b);
    }
    paint(x.id); return b;
  };
  const button = (x: Control, withLabel = false, iconOnly = false): HTMLElement => {
    if (!withLabel && x.chip && !iconOnly) return chipOf(x, x.chip);
    // (PL1: a computer's tooltip names the key in force — the camera's and the scissors'.)
    const kh = x.keyId && nativePlatformIs('desktop') ? KT.keyHint(x.keyId) : '';
    const b = h('button', { type: 'button', class: (withLabel ? 'kt-tool' : 'icon-btn') + (x.on?.() ? ' on' : ''), 'data-tool': x.id, title: kh ? `${x.label} (${kh})` : x.label, 'aria-label': x.label, 'aria-pressed': x.on ? String(!!x.on()) : null, onclick: x.double ? tapOrDouble(() => x.run(), () => x.double!(), x.doubleOn) : () => x.run() }, customIcon(x.id) ? iconImg(customIcon(x.id)!) : x.text ? h('b', { class: 'kt-tool-text' }, x.text) : icon(x.icon), withLabel ? h('span', null, x.label) : null);
    if (x.hold) onLongPress(b, () => x.hold!()); else if (x.barHold && !withLabel) onLongPress(b, () => x.barHold!());
    // (A chip drawn as its icon — the phone's aspect — names what it is set to in its label; one per player, as a chip.)
    if (iconOnly && x.chip && !withLabel) { iconChips.set(x.id, b); paint(x.id); }
    return b;
  };
  /** Every tool, as tiles under the heading each belongs to (toolGroups.ts), those that are on lit; and the bar's layout,
   *  chosen there. At its button on a computer. */
  function toolsSheet(at?: Event) {
    const sh = openMenu(t('playerTools'), { id: 'tools', size: 'tall', at }); sh.el.classList.add('kt-tools-menu'); const M = menuCards(sh);
    const names = { playback: t('mgPlayback'), picture: t('videoSection'), sound: t('mgSound'), marks: t('mgMarks'), file: t('mgFile') };
    for (const [g, xs] of groupTools(here())) M.card(names[g], g).put(h('div', { class: 'kt-tool-grid' }, ...xs.map((x) => { const b = button(x, true); b.addEventListener('click', () => sh.close()); return b; })));
    M.card().row('layout', t('playerLayout'), () => { if (isPc()) layoutSheet(); else api.editLayout(); }, { cls: 'kt-tools-layout' });
  }
  /** The player's buttons where the reader wants them: each tool on the bottom bar, the top bar or neither, in the
   *  order chosen (the grid of every tool stays a tap away). */
  function layoutSheet() {
    // (A computer: the bars themselves, laid out over the video — pc/layoutEditor.ts.)
    if (api.root?.classList.contains('pcx')) { void import('./pc/layoutEditor').then((m) => m.openLayoutEditor(api, self)); return; }
    const sh = openMenu(t('playerLayout')); const list = h('div', { class: 'dest-list kt-layout' });
    type Place = 'bar' | 'topTools';
    const lists = () => ({ bar: [...getPrefs().bar], topTools: [...(getPrefs().topTools ?? [])] });
    const placeOf = (id: string): Place | null => { const l = lists(); return l.bar.includes(id) ? 'bar' : l.topTools.includes(id) ? 'topTools' : null; };
    const save = (l: { bar: string[]; topTools: string[] }) => { updatePrefs({ bar: l.bar, topTools: l.topTools }); draw(); api.redraw(); };
    const draw = () => { const l = lists(); const hs = here(); const by = (ids: string[]) => ids.map((id) => hs.find((x) => x.id === id)).filter((x): x is Control => !!x);
      const shown = [...by(l.bar), ...by(l.topTools), ...hs.filter((x) => !l.bar.includes(x.id) && !l.topTools.includes(x.id))];
      list.replaceChildren(...shown.map((x) => { const pl = placeOf(x.id); const arr = pl ? l[pl] : []; const i = arr.indexOf(x.id);
        const move = (d: number) => { const j = i + d; if (!pl || j < 0 || j >= arr.length) return; const n = [...arr]; [n[i], n[j]] = [n[j], n[i]]; save({ ...l, [pl]: n }); };
        const setPlace = (to: Place | null) => { const n = { bar: l.bar.filter((y) => y !== x.id), topTools: l.topTools.filter((y) => y !== x.id) }; if (to) n[to].push(x.id); save(n); };
        const seg = (to: Place, label: string) => h('button', { type: 'button', class: 'chip small' + (pl === to ? ' on' : ''), 'aria-pressed': String(pl === to), onclick: () => setPlace(pl === to ? null : to) }, label);
        return h('div', { class: 'dest-row' + (pl ? ' on' : '') },
          x.text ? h('b', { class: 'kt-tool-text' }, x.text) : icon(x.icon), h('span', { class: 'grow', dir: 'auto' }, x.label),
          h('span', { class: 'kt-place' }, seg('bar', t('layoutBottom')), seg('topTools', t('layoutTop'))),
          pl ? iconButton('arrowUp', t('moveUp'), () => move(-1)) : null, pl ? iconButton('arrowDown', t('moveDown'), () => move(1)) : null); })); };
    draw(); sh.body.prepend(h('p', { class: 'hint' }, t('playerLayoutHint2'))); sh.body.append(list);
    sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { const p0 = getPrefs(); const was = { bar: [...p0.bar], topTools: [...(p0.topTools ?? [])] }; const dflt = () => { updatePrefs({ bar: [...DEFAULT_PREFS.bar], topTools: [...(DEFAULT_PREFS.topTools ?? [])] }); draw(); api.redraw(); }; dflt(); offerUndo(t('layoutReset'), () => { updatePrefs({ bar: [...was.bar], topTools: [...was.topTools] }); draw(); api.redraw(); }, dflt, { scope: 'player' }); } }, t('reset')));
  }
  const self: Controls = { all, here, byId, button, paint, toolsSheet, layoutSheet };
  return self;
}
