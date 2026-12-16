// The playlist (another player's Playlist sheet): each file numbered, the one playing marked, what was watched ticked
// and how far into the others; a tap plays it. A search box from twelve files up.
import { h, icon } from '../../ui/dom';
import { foldIncludes } from '../../util/arNorm';
import { t, localDigits } from '../../i18n';
import { memoryOf } from '../prefs';
import { openMenu } from './host';
import type { PlayerSource } from '../source';

export function playlistMenu(src: PlayerSource, play: (it: PlayerSource) => void): void {
  const list = src.playlist ?? []; const m = openMenu(t('playlist'), { id: 'playlist', size: 'tall' });
  const box = h('div', { class: 'dest-list kt-playlist' }); let q = '';
  const draw = () => box.replaceChildren(...list.map((it, i) => ({ it, i })).filter(({ it }) => foldIncludes(it.name, q)).map(({ it, i }) => {
    const seen = memoryOf(it.localPath ?? it.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, 'stream:')); const cur = it.url === src.url;
    return h('button', { type: 'button', class: 'dest-row kt-plrow' + (cur ? ' on' : ''), 'aria-current': cur ? 'true' : null, onclick: () => { m.close(); if (!cur) play(it); } },
      h('span', { class: 'ep-num', dir: 'ltr' }, localDigits(i + 1)), h('span', { class: 'name grow', dir: 'auto' }, it.name),
      cur ? icon('play') : seen?.watched ? icon('check') : seen?.pos && seen.duration ? h('small', { class: 'src', dir: 'ltr' }, `${localDigits(Math.round((seen.pos / seen.duration) * 100))}%`) : null);
  }));
  if (list.length >= 12) m.body.append(h('input', { type: 'search', class: 'kt-pl-search', dir: 'auto', placeholder: t('search'), 'aria-label': t('search'), oninput: (e: Event) => { q = (e.target as HTMLInputElement).value; draw(); } }));
  draw(); m.body.append(box);
  requestAnimationFrame(() => box.querySelector('.on')?.scrollIntoView({ block: 'center' }));
}
