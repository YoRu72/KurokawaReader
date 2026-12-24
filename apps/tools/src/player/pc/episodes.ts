// A computer's episodes drawer (another player's episode panel): Shift+E (or the episodes button) slides it in from
// the end side, 440 px at most, over a 35 % shade, in 300 ms. Its head: «Up next», the show's name, the stream switcher
// and a 44 px close; under it what plays now. Its rows — the playlist's files, a torrent's other videos, or this episode
// and the next one —: a picture (the still, else an hourglass) with the episode's number on it and a tick once
// watched, the name in two lines, a line of facts, and Play (Restart for the one playing, marked «Now playing»). The
// one playing is scrolled to the middle. Loading, empty and failed states said (the failure with Try again). Escape,
// the shade, the close button or Shift+E again close it; the focus goes back where it was.
import { h } from '../../ui/dom';
import { t } from '../../i18n';
import * as KT from '../keyTable';
import { pcIcon } from './icons';
import { pushLayer } from '../../ui/backstack';
import { closePop } from './popover';
import type { PlayerApi } from '../core';

export interface EpRow {
  key: string;
  /** On the picture: «S1 · E02», «Episode 2», «3». */ label: string;
  title: string; facts?: string; thumb?: string; current: boolean; watched?: boolean;
  /** Not aired yet: listed, Play off. */ upcoming?: boolean;
  play(): void;
  /** This episode's streams (the switcher, for this episode). */ streams?: () => void;
}
export interface EpisodesHost {
  /** The show's (or the folder's) name. */ show: string;
  /** What plays now, for «Now playing: …». */ now: string;
  rows(): Promise<EpRow[]>;
  restart(): void;
  /** The stream switcher, where what plays is a known title. */ streams?: () => void;
  /** A folder's queue or a playlist: its queue sheet (order, take out — menu/playlist.ts). */ queue?: () => void;
  /** A known show's seasons (seasons.ts): a picker over the list, each season's rows asked for when picked. */
  seasons?: { list: { id: string; label: string }[]; current: string; rows(id: string): Promise<EpRow[]> };
}
const SLIDE_MS = 300;
let cur: { close(): void; root: HTMLElement } | null = null;
export const episodesOpen = (): boolean => !!cur;

/** Opens the drawer, or closes it when open. */
export function openEpisodes(api: PlayerApi, host: EpisodesHost): void {
  if (cur?.root === api.root && api.root.isConnected) { cur.close(); return; }
  cur?.close(); closePop();
  const was = document.activeElement as HTMLElement | null; const dir = document.documentElement.dir || 'ltr'; let gone = false;
  const list = h('div', { class: 'pcx-epd-list' });
  let season = host.seasons?.current ?? '';
  const seasonBar = host.seasons && host.seasons.list.length > 1 ? h('div', { class: 'pcx-epd-seasons', role: 'tablist', 'aria-label': t('epSeasons') }) : null;
  const drawSeasons = () => seasonBar?.replaceChildren(...host.seasons!.list.map((x) => h('button', { type: 'button', role: 'tab', class: 'pcx-epd-season', 'aria-selected': String(x.id === season), 'data-season': x.id, onclick: () => { if (x.id === season) return; season = x.id; drawSeasons(); load(); } }, h('span', { dir: 'auto' }, x.label))));
  drawSeasons();
  const closeBtn = h('button', { type: 'button', class: 'pcx-epd-x', 'aria-label': t('close'), onclick: () => close() }, pcIcon('x', 18, 2.2));
  const streams = host.streams ? h('button', { type: 'button', class: 'pcx-epd-sw', onclick: () => { close(false); host.streams!(); } }, pcIcon('layers', 15, 2.2), h('span', { dir: 'auto' }, t('scStreams')), h('kbd', { class: 'pcx-kbd', dir: 'ltr' }, KT.keyHint('streams'))) : null;
  const queue = host.queue ? h('button', { type: 'button', class: 'pcx-epd-sw pcx-epd-queue', onclick: () => { close(false); host.queue!(); } }, pcIcon('listMusic', 15, 2.2), h('span', { dir: 'auto' }, t('plEditQueue'))) : null;
  const aside = h('aside', { class: 'pcx-epd', role: 'dialog', 'aria-label': t('episodes'), dir },
    h('header', { class: 'pcx-epd-head' }, h('div', { class: 'pcx-epd-hl' }, h('p', { class: 'pcx-epd-eye', dir: 'auto' }, t('pcxEpUpNext')), h('h2', { class: 'pcx-epd-show', dir: 'auto' }, host.show)), h('div', { class: 'pcx-epd-hr' }, closeBtn)),
    h('div', { class: 'pcx-epd-sub' }, h('p', { class: 'pcx-epd-now', dir: 'auto' }, host.now ? t('pcxEpNow', { label: host.now }) : ''), queue, streams),
    seasonBar, list);
  const scrim = h('button', { type: 'button', class: 'pcx-epd-scrim', 'aria-label': t('pcxEpDismiss'), tabindex: '-1', onclick: () => close() });
  const wrap = h('div', { class: 'pcx-epd-wrap' }, scrim, aside);
  const state = (text: string, act?: HTMLElement | null, spin = false) => list.replaceChildren(h('div', { class: 'pcx-epd-state', role: 'status' }, spin ? h('span', { class: 'pcx-epd-spin' }, pcIcon('loader', 22, 2.2)) : null, h('p', { dir: 'auto' }, text), act ?? null));
  const row = (r: EpRow) => {
    const pic = h('div', { class: 'pcx-epd-pic' + (r.thumb ? '' : ' none') });
    if (r.thumb) { const img = h('img', { src: r.thumb, alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement; img.addEventListener('error', () => { img.remove(); pic.classList.add('none'); pic.prepend(pcIcon('hourglass', 18, 1.8)); }); pic.append(img); } else pic.append(pcIcon('hourglass', 18, 1.8));
    pic.append(h('i', { class: 'pcx-epd-shade' }), h('span', { class: 'pcx-epd-label', dir: 'auto' }, r.label));
    if (r.watched && !r.current) pic.append(h('span', { class: 'pcx-epd-seen', title: t('pcxEpWatched'), 'aria-label': t('pcxEpWatched'), role: 'img' }, pcIcon('check', 12, 3)));
    const play = h('button', { type: 'button', class: 'pcx-epd-play', disabled: !!r.upcoming && !r.current, onclick: () => { close(false); if (r.current) host.restart(); else r.play(); } }, r.current ? pcIcon('rotateCcw', 15, 2.6) : pcIcon('play', 16, 0), h('span', null, t(r.current ? 'pcxEpRestart' : 'play')));
    const sw = r.streams && !r.upcoming ? h('button', { type: 'button', class: 'pcx-epd-streams', 'aria-label': t('epStreamsFor', { label: r.label }), title: t('scStreams'), onclick: () => { close(false); r.streams!(); } }, pcIcon('layers', 15, 2.2)) : null;
    return h('div', { class: 'pcx-epd-row' + (r.current ? ' cur' : ''), 'data-current': r.current ? '' : null, 'data-key': r.key },
      pic, h('div', { class: 'pcx-epd-info' },
        h('div', { class: 'pcx-epd-info-t' }, h('div', { class: 'pcx-epd-tl' }, h('p', { class: 'pcx-epd-title', dir: 'auto' }, r.title), r.current ? h('span', { class: 'pcx-epd-pill', dir: 'auto' }, t('pcxSwNow')) : null),
          r.facts ? h('p', { class: 'pcx-epd-facts', dir: 'auto' }, r.facts) : null),
        h('div', { class: 'pcx-epd-acts' }, play, sw)));
  };
  const load = () => {
    state(t('pcxEpLoading'), null, true);
    const asked = season; (host.seasons ? host.seasons.rows(season) : host.rows()).then((rows) => {
      if (gone || asked !== season) return;
      if (!rows.length) { state(t('pcxEpEmpty')); return; }
      list.replaceChildren(...rows.map(row));
      // (The one playing in the middle of the list.)
      const c = list.querySelector<HTMLElement>('[data-current]'); if (c) list.scrollTop += c.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - c.offsetHeight) / 2;
    }).catch(() => { if (!gone && asked === season) state(t('pcxEpError'), h('button', { type: 'button', class: 'pcx-epd-retry', onclick: load }, pcIcon('refresh', 14, 2.2), h('span', null, t('retry')))); });
  };
  const onKey = (e: KeyboardEvent) => {
    if (!api.root.isConnected) { close(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (KT.actionFor(KT.comboOf(e), KT.loadKeys()) === 'episodes') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  };
  window.addEventListener('keydown', onKey, true);
  function close(refocus = true) {
    if (gone) return; gone = true; if (cur?.root === api.root) cur = null; unLayer(); window.removeEventListener('keydown', onKey, true);
    api.holdChrome(false, 'panel'); wrap.classList.remove('open'); wrap.setAttribute('aria-hidden', 'true');
    const fast = matchMedia('(prefers-reduced-motion: reduce)').matches || api.root.classList.contains('reduce-motion');
    window.setTimeout(() => wrap.remove(), fast ? 0 : SLIDE_MS);
    if (refocus && was?.isConnected) was.focus();
  }
  const unLayer = pushLayer({ kind: 'menu', name: 'player episodes', back: () => { close(); return true; }, on: () => !gone && wrap.isConnected });
  cur = { close: () => close(), root: api.root };
  api.root.append(wrap); api.holdChrome(true, 'panel');
  requestAnimationFrame(() => { if (!gone) wrap.classList.add('open'); });
  closeBtn.focus(); load();
}
