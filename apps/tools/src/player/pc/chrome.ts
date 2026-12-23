// A computer's bars around the picture (another player's transport), laid out from its slots (controls.ts pcLayout:
// top-left, top-right, the seek row's two ends, bottom-left, bottom-center, bottom-right): the fixed parts by id, the
// registry's tools in each slot's tools box. The top bar: back, the title in two lines (the show, its season and
// episode) with the picture's quality; the seek row: the times either side of the bar; the control row: three groups
// on a grid, its breakpoints by the bar's own width (mid < 1300, compact < 1000, tight < 600); the tools that do not
// fit left to the tools grid, the least needed first. Shades behind both bars; tooltips naming the keys. In every
// language the top bar and the whole control bar run left to right — only their words, menus and panels read right
// to left in Arabic. Styles: styles/playerpc.css, put in the page with the first player.
import { h, icon, iconButton } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs } from '../prefs';
import { pcLayout, controlsInSlot, type Control, type Controls, type PlayerSlot } from '../controls';
import { layoutKey } from '../pcSlots';
import { seekBar, timeLabels, drawCustomIn } from '../chrome/phone';
import { pcIcon } from './icons';
import { titleOrder, hdrLabel } from '../look';
import { customIcon, iconImg } from '../iconStore';
import { pcTips } from './tooltip';
import { pcSeek } from './seekBar';
import { pcVolume } from './volume';
import { seekStepButton } from './seekStep';
import { speedButton } from './speedMenu';
import type { Chrome, PlayerApi } from '../core';
import css from '../../styles/playerpc.css' with { type: 'text' };

/** The transport's ids: one group, left to right in every language. */
const TRANSPORT = new Set(['prev', 'seek-back', 'play-pause', 'seek-forward', 'next']);
/** The bar's tools left to the tools grid first when the row has no room, in this order (the rest from the end). */
export const FIT_ORDER = ['rotation', 'zoom', 'decoder', 'flipH', 'flipV', 'repeat', 'shuffle', 'aspect', 'cut', 'capture', 'frames', 'ab', 'speed', 'skip', 'shot', 'pip'];
/** The keys a bar tool's tooltip names, where the registry has none of its own. */
const TOOL_KEYS: Record<string, string> = { speed: 'speedUp', rotation: 'rotate', ab: 'abLoop', bookmark: 'bookmark', info: 'info', keys: 'help', zoom: 'zoomIn', frames: 'frameStrip', pip: 'pip', lock: 'lock', stats: 'stats', aspect: 'aspect' };
/** The breakpoints (px of the control bar's width). */
export const BREAK = { mid: 1300, compact: 1000, tight: 600 };
/** The picture's quality, as another player names it. */
export function qualityLabel(w: number, hgt: number): string | null {
  if (w <= 0 && hgt <= 0) return null;
  return hgt >= 2160 || w >= 3840 ? '4K' : hgt >= 1440 || w >= 2560 ? '1440p' : hgt >= 1080 || w >= 1920 ? '1080p' : hgt >= 720 || w >= 1280 ? '720p' : hgt >= 480 || w >= 854 ? '480p' : 'SD';
}

export function pcChrome(api: PlayerApi, ctl: Controls): Chrome {
  const { src, video, root } = api; const P = getPrefs();
  if (!document.getElementById('playerpc-css')) document.head.append(h('style', { id: 'playerpc-css' }, css as unknown as string));
  root.classList.add('pcx');
  const tips = pcTips(root, () => !!root.querySelector('.pcx-menu, .pcx-pop') || !!document.querySelector('body > .sheet'));
  const btn = (cls: string, label: () => string, run: () => void, keys?: string, ...kids: (Node | string)[]) => { const b = h('button', { type: 'button', class: `pcx-btn ${cls}`, 'aria-label': label(), onclick: run }, ...kids) as HTMLButtonElement; tips.tip(b, { label, keys: keys ? () => keys : undefined }); return b; };
  const tipIcon = (b: HTMLElement, label: string, keys?: string) => { tips.tip(b, { label: () => label, keys: keys ? () => keys : undefined }); return b; };

  // ---- the top bar: back; the title in two lines and the quality; the clock, the menus, More
  const m = src.task?.meta ?? src.meta;
  const showName = m?.title && m.episode ? m.title : src.name;
  const secondaryText = m?.episode ? (m.season ? t('pcxSeasonEp', { s: localDigits(m.season), e: localDigits(m.episode) }) : t('episodeN', { n: localDigits(m.episode) })) : '';
  const primary = h('span', { class: 'kt-title pcx-title', dir: 'auto' }); const secondary = h('span', { class: 'pcx-title2', dir: 'auto' });
  // (The show first — the default —, or the episode first: «Show series name first».)
  const paintTitle = () => { const [a, b] = titleOrder(showName, secondaryText, getPrefs().titleSeriesFirst !== false); primary.textContent = a; secondary.textContent = b; secondary.hidden = !b; };
  paintTitle();
  const chips = h('span', { class: 'pcx-quality' });
  const title = h('div', { class: 'pcx-titlebox' }, h('div', { class: 'pcx-title-row' }, primary, chips), secondary);
  // (The quality named once the picture's size has held 1.5 s; HDR, HDR10+ or Dolby Vision beside it — mpv's transfer,
  // else the stream's or the file's name.)
  const names = [src.name, m?.quality, m?.filename, src.localPath];
  let qTimer = 0; const paintQuality = () => { window.clearTimeout(qTimer); qTimer = window.setTimeout(async () => {
    const q = qualityLabel(video.videoWidth, video.videoHeight);
    const gamma = getPrefs().hdrBadge !== false && api.mpv ? await api.mpv.get('video-params/gamma').catch(() => null) : null;
    const hdr = getPrefs().hdrBadge !== false && q ? hdrLabel(gamma, ...names) : null;
    const want = [q, hdr].filter(Boolean).join('|'); if (chips.dataset.k === want) return; chips.dataset.k = want;
    chips.replaceChildren(...(q ? [h('span', { class: 'pcx-chip-q' }, q)] : []), ...(hdr ? [h('span', { class: 'pcx-chip-q pcx-chip-hdr' }, hdr)] : [])); }, 1500); };
  video.addEventListener('loadedmetadata', paintQuality); video.addEventListener('resize', paintQuality);
  const clock = h('span', { class: 'kt-clock', hidden: !P.showClock });
  const [timeNow, timeEnd] = timeLabels(api); tipIcon(timeEnd, t('showRemaining'));
  const bar = seekBar(); const seek = pcSeek(api, bar);

  // ---- the control row's fixed parts
  // (Your own pictures — iconStore.ts —: the play and pause, the episodes, back and full screen.)
  const own = (id: string, size: number, fallback: () => Node): Node => { const u = customIcon(id); return u ? iconImg(u, size) : fallback(); };
  const playIc = h('span', { class: 'pcx-play-ic' }, own('play-pause:paused', 36, () => pcIcon('playCircle', 36, 1.5)));
  const playBtn = btn('pcx-play kt-play', () => t(video.paused ? 'play' : 'pause'), () => api.toggle(), 'playPause', playIc);
  const paintPlay = (on: boolean) => { const ic = h('span', { class: 'pcx-play-ic' }, own(on ? 'play-pause:playing' : 'play-pause:paused', 36, () => pcIcon(on ? 'pauseCircle' : 'playCircle', 36, 1.5))); playBtn.replaceChildren(ic); playBtn.setAttribute('aria-label', t(on ? 'pause' : 'play')); };
  const epBtn = (dir: 'prev' | 'next', label: string, run: () => void) => btn(`pcx-ep ${dir}`, () => label, run, dir === 'prev' ? 'prev' : 'next', ...(dir === 'prev' ? [own('prev', 20, () => pcIcon('chevronsLeft', 20, 2.2)), h('span', { class: 'pcx-ep-label' }, label)] : [h('span', { class: 'pcx-ep-label' }, label), own('next', 20, () => pcIcon('chevronsRight', 20, 2.2))]));
  // (An episode with no list: the next one, from the card's rules — there even after its card was put away.)
  const nextEpBtn = epBtn('next', t('nextGroup'), () => api.nextEpisode()); nextEpBtn.hidden = true;
  // (No list: the play queue's item before the one playing — library/queue.ts —, shown when there is one.)
  const prevQBtn = epBtn('prev', t('queuePrev'), () => api.queuePrev()); prevQBtn.hidden = true;
  const list = !!src.playlist?.length;
  const customBox = h('span', { class: 'kt-custom pcx-custom' });
  const fsBtn = tipIcon(iconButton('fullscreen', t('fullscreen'), () => void api.fullscreen()), t('fullscreen'), 'fullscreen');
  const lockBtn = tipIcon(iconButton('lock', t('lockScreen'), () => api.lock(true)), t('lockScreen'), 'lock');
  const gridBtn = tipIcon(iconButton('grid', t('playerTools'), (e) => ctl.toolsSheet(e)), t('playerTools'));
  const sheetBtn = (ic: string, label: string, run: (e: MouseEvent) => void) => tipIcon(iconButton(ic, label, run), label);
  // (A right-click on the picture: More at the pointer, where a computer's player has it.)
  root.querySelector('.kt-stage')?.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!root.matches('.locked, .kt-mini')) api.sheet('more', e); });
  const parts: Record<string, HTMLElement | null> = {
    back: btn('pcx-back', () => t('back'), () => api.close(), 'close', own('back', 26, () => pcIcon('chevronLeft', 26, 2.2))), title, clock,
    'subs-menu': sheetBtn('subtitles', t('navSubs'), (e) => api.sheet('subs', e)), 'audio-menu': sheetBtn('music', t('audioTracks'), () => api.sheet('audio')),
    // (The episodes drawer — pc/episodes.ts —: a playlist, a torrent's other videos, or a known show's episodes.)
    batch: (src.playlist?.length ?? 0) > 1 || api.batchCount() > 1 || !!(m?.episode && (m.anilistId || m.imdbId)) || api.queued() ? tipIcon(iconButton('list', t('episodes'), () => api.sheet('episodes')), t('episodes'), 'episodes') : null, more: sheetBtn('more', t('more'), (e) => api.sheet('more', e)),
    'time-start': timeNow, 'time-end': timeEnd,
    lock: lockBtn, prev: list ? epBtn('prev', t('previous'), () => api.neighbour(-1)) : prevQBtn,
    'seek-back': seekStepButton(api, 'back', tips), 'play-pause': playBtn, 'seek-forward': seekStepButton(api, 'forward', tips),
    next: list ? epBtn('next', t('next'), () => api.neighbour(1)) : nextEpBtn, volume: pcVolume(api, tips),
    custom: customBox, 'tools-grid': gridBtn, fullscreen: fsBtn,
  };
  // (The menus' buttons: found by the menu they open — pc/popover.ts places it beside them.)
  // (Each part named by its layout id: the editor's and the tests' hook.)
  for (const [id, el] of Object.entries(parts)) if (el) el.dataset.part = id;
  parts.back!.dataset.icon = 'back';   // (as every other back button: the same hook for the player's way out)
  Object.assign(parts['audio-menu']!.dataset, { ctl: 'audio-menu' }); parts['audio-menu']!.setAttribute('aria-haspopup', 'dialog'); parts['audio-menu']!.setAttribute('aria-expanded', 'false');
  Object.assign(parts['subs-menu']!.dataset, { ctl: 'subs-menu' }); parts['subs-menu']!.setAttribute('aria-haspopup', 'dialog'); parts['subs-menu']!.setAttribute('aria-expanded', 'false');
  const speedBtn = speedButton(api, tips);
  /** A run of the registry's tools in a slot: drawn in one box (another player's tools group). */
  type ToolRun = { box: HTMLElement; ids: string[]; slot: PlayerSlot };
  let runs: ToolRun[] = [];
  /** A slot's parts in order: the fixed ones by id, each run of tools in its box, the transport in one group. */
  const slot = (s: PlayerSlot, places: ReturnType<typeof pcLayout>): HTMLElement[] => {
    const out: HTMLElement[] = []; let tr: HTMLElement | null = null; let run: ToolRun | null = null;
    for (const c of controlsInSlot(places, s)) {
      if (!(c.id in parts)) {   // (a registry tool: drawn in its run's box)
        tr = null; if (!run) { run = { box: h('span', { class: 'kt-tools' + (s.startsWith('top') ? ' kt-top-tools' : '') }), ids: [], slot: s }; runs.push(run); out.push(run.box); }
        run.ids.push(c.id); continue;
      }
      run = null; const el = parts[c.id];
      if (TRANSPORT.has(c.id)) { if (!tr) { tr = h('span', { class: 'kt-transport pcx-transport', dir: 'ltr' }); out.push(tr); } if (el) tr.append(el); continue; }
      tr = null; if (el) out.push(el);
    }
    return out;
  };
  const topL = h('div', { class: 'pcx-top-l' }), topR = h('div', { class: 'pcx-top-r' });
  const top = h('div', { class: 'kt-top', dir: 'ltr' }, topL, topR);
  const groups = [h('div', { class: 'pcx-g pcx-g-l' }), h('div', { class: 'pcx-g pcx-g-c' }), h('div', { class: 'pcx-g pcx-g-r' })];
  const seekRow = h('div', { class: 'kt-row pcx-seekrow', dir: 'ltr' });
  // (Laid out again only when the layout itself changed — the editor, the bar's prefs —, not on every redraw.)
  let layKey = '';
  const relayout = () => {
    const places = pcLayout(getPrefs()); const key = layoutKey(places); if (key === layKey) return; layKey = key; runs = [];
    topL.replaceChildren(...slot('top-left', places)); topR.replaceChildren(...slot('top-right', places));
    seekRow.replaceChildren(...slot('seek-leading', places), bar, ...slot('seek-trailing', places));
    groups[0].replaceChildren(...slot('bottom-left', places)); groups[1].replaceChildren(...slot('bottom-center', places)); groups[2].replaceChildren(...slot('bottom-right', places));
  };
  const row = h('div', { class: 'kt-row pcx-row' }, ...groups);
  const bottom = h('div', { class: 'kt-bottom', dir: 'ltr' }, seekRow, row); relayout();

  // ---- the tools placed, and left to the tools grid where the row has no room
  const tipTool = (b: HTMLElement, x: Control) => tips.tip(b, { label: () => x.label, keys: () => x.keyId ?? TOOL_KEYS[x.id] ?? null });
  // (No room: a group runs into the next — 8 px kept between them — or past the row's ends.)
  const overflows = () => { const rr = row.getBoundingClientRect(); const [l, c, r] = groups.map((g) => g.getBoundingClientRect()); const mid = c.width > 0;
    return l.left < rr.left - 0.5 || r.right > rr.right + 0.5 || (mid ? l.right + 8 > c.left || c.right + 8 > r.left : l.right + 8 > r.left); };
  const fit = () => {
    const tools = runs.filter((r) => r.slot.startsWith('bottom')).flatMap((r) => [...r.box.children] as HTMLElement[]); tools.forEach((b) => b.classList.remove('pcx-out'));
    if (!root.isConnected || !row.clientWidth) return;
    const idOf = (b: HTMLElement) => b.dataset.tool ?? b.dataset.ctl ?? '';
    const order = [...FIT_ORDER.flatMap((id) => tools.filter((b) => idOf(b) === id)), ...tools.filter((b) => !FIT_ORDER.includes(idOf(b))).reverse()];
    for (const b of order) { if (!overflows()) break; b.classList.add('pcx-out'); }
  };
  const drawTools = () => {
    const placed = (ids: string[]) => ids.map((id) => ctl.byId(id)).filter((x): x is Control => !!x).map((x) => { if (x.id === 'speed') return speedBtn; const b = ctl.button(x); b.dataset.ctl = x.id; tipTool(b, x); return b; });
    relayout(); for (const r of runs) r.box.replaceChildren(...placed(r.ids));
    fit();
  };
  // (The breakpoints, by the control bar's own width.)
  let lastW = -1;
  const measure = () => { const w = bottom.clientWidth; if (!w || w === lastW) return; lastW = w; root.classList.toggle('pcx-mid', w < BREAK.mid); root.classList.toggle('pcx-compact', w < BREAK.compact); root.classList.toggle('pcx-tight', w < BREAK.tight); fit(); };
  // (Measured a frame later: what it changes is not the observer's own loop.)
  let raf = 0; if (typeof ResizeObserver === 'function') new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); }).observe(bottom);
  return { top, bottom, title, clock, seek: bar, timeNow, timeEnd, playBtn, nextEpBtn, prevQBtn, paintPlay, pcSeek: seek, paintTitle, paintQuality,
    drawTools, drawCustom: () => drawCustomIn(customBox, api),
    // (The button draws what it will do: the corners out to enter, in to leave.)
    paintFull: (on) => { fsBtn.replaceChildren(on ? icon('fullscreenExit') : own('fullscreen', 24, () => icon('fullscreen'))); fsBtn.setAttribute('aria-label', t(on ? 'fullscreenExit' : 'fullscreen')); fsBtn.setAttribute('aria-pressed', String(on)); tipIcon(fsBtn, t(on ? 'fullscreenExit' : 'fullscreen'), 'fullscreen'); } };
}
