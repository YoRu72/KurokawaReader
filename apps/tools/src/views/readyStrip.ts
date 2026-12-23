// (DL1-A) The strip at the top of a download's page: the video to watch now, by its clean name (the episode's number or
// the title, the raw file name small under it) with a chevron; for a download of several episodes, «N episodes ready»
// opens the rest. A tap goes where every other «Play» of a download goes — playTaskFile → openPlayer, which follows
// Settings → Player → «Watch videos with» (ask / the app's player / another app). Hidden when nothing is whole yet.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { Task } from '../engine/types';
import { readyVideos, mainReady, type ReadyVideo } from '../downloads/readyFiles';
import { localPathOf } from '../engine/localPath';
import { memoryOf } from '../player/prefs';

export const labelOf = (v: ReadyVideo): string => (v.episode !== undefined ? t('episodeN', { n: localDigits(v.episode) }) : v.title);
const watchedOf = (x: Task) => (v: ReadyVideo): boolean => { const lp = localPathOf(x, v.index); return !!((lp && memoryOf(lp)?.watched) || memoryOf(`stream:/${x.id}/${v.index}`)?.watched); };
export const playReady = (x: Task, index: number): void => void import('./player').then((m) => m.playTaskFile(x, index)).catch((e: unknown) => toast(String((e as Error).message ?? e), 'error'));

export interface ReadyStrip { el: HTMLElement; update(x: Task): void }
export function readyStrip(task: Task, play: (x: Task, index: number) => void = playReady): ReadyStrip {
  let x = task; let key = ''; let open = false;
  const el = h('section', { class: 'card dl-ready', hidden: true, 'aria-label': t('dlReadyTitle') });
  // (Several taps of one double-click open the player once.)
  let last = 0; const go = (i: number) => { const now = Date.now(); if (now - last < 800) return; last = now; play(x, i); };
  // (Its sign to play is a picture: whoever hears the page is told «Play» too.)
  // (The list open: the list alone — the top row hidden —, the one offered marked «Next» there.)
  const row = (v: ReadyVideo, cls: string, seen: boolean, next = false) => h('button', { type: 'button', class: cls + (seen ? ' seen' : ''), 'data-index': String(v.index), title: v.name, 'aria-label': `${t('play')} · ${labelOf(v)}${next ? ` · ${t('dlReadyNext')}` : ''}`, onclick: () => go(v.index) },
    h('span', { class: 'dl-ready-ic' }, icon(seen ? 'check' : 'play')),
    h('span', { class: 'grow dl-ready-text' }, h('span', { class: 'dl-ready-label', dir: 'auto' }, labelOf(v), next ? h('span', { class: 'dl-ready-next' }, t('dlReadyNext')) : null), h('small', { class: 'dl-ready-raw src', dir: 'auto' }, v.name)),
    h('span', { class: 'dl-ready-go' }, icon('chevronRight')));
  const draw = () => {
    const list = readyVideos(x); const seen = watchedOf(x); const main = mainReady(list, seen);
    const k = list.map((v) => `${v.index}:${seen(v) ? 1 : 0}`).join(',') + `|${main?.index ?? ''}`; if (k === key) return; key = k;
    el.hidden = !main; if (!main) { el.replaceChildren(); return; }
    const more = list.length > 1 ? h('details', { class: 'dl-ready-more', open, ontoggle: (e: Event) => { open = (e.target as HTMLDetailsElement).open; } },
      h('summary', null, h('span', { class: 'grow' }, t('dlReadyN', { n: localDigits(list.length) })), h('span', { class: 'dl-ready-go' }, icon('chevronDown'))),
      h('div', { class: 'dl-ready-list' }, ...list.map((v) => row(v, 'dl-ready-row' + (v.index === main.index ? ' on' : ''), seen(v), v.index === main.index)))) : null;
    el.replaceChildren(row(main, 'dl-ready-main', false), ...(more ? [more] : []));
  };
  draw();
  return { el, update(n) { x = n; draw(); } };
}
