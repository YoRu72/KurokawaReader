// A phone's episodes (the computer's drawer is pc/episodes.ts; the same host): a tall sheet over the player with the
// show's name and what plays now, the stream switcher's button, a row of seasons (a known show with more than one;
// a long AniList show's blocks of 100), and the rows — a still with the episode's number and a tick once watched,
// the name in two lines, a line of facts, Play (Restart for the one playing, «Now playing») and this episode's
// streams. The one playing scrolled into the middle. Loading, empty and failed states said (the failure with Try again).
import { h, icon } from '../../ui/dom';
import { t } from '../../i18n';
import { openMenu } from '../menu/host';
import type { EpRow, EpisodesHost } from '../pc/episodes';

export function openPhoneEpisodes(host: EpisodesHost): { close(): void } {
  let gone = false; let season = host.seasons?.current ?? '';
  const sh = openMenu(host.show || t('episodes'), { id: 'episodes', size: 'tall', onClose: () => { gone = true; } });
  sh.el.classList.add('kt-pep-sheet');
  const list = h('div', { class: 'kt-pep-list', role: 'list' });
  const seasons = host.seasons && host.seasons.list.length > 1 ? h('div', { class: 'kt-pep-seasons kt-pst-chips', role: 'tablist', 'aria-label': t('epSeasons') }) : null;
  const drawSeasons = () => seasons?.replaceChildren(...host.seasons!.list.map((x) => h('button', { type: 'button', role: 'tab', class: 'kt-pst-chip', 'aria-selected': String(x.id === season), 'aria-pressed': String(x.id === season), 'data-season': x.id, onclick: () => { if (x.id === season) return; season = x.id; drawSeasons(); load(); } }, h('span', { dir: 'auto' }, x.label))));
  drawSeasons();
  sh.body.append(h('div', { class: 'kt-pep-head' }, h('p', { class: 'kt-pep-now', dir: 'auto' }, host.now ? t('pcxEpNow', { label: host.now }) : ''),
    host.streams ? h('button', { type: 'button', class: 'btn tonal kt-pep-sw', onclick: () => { gone = true; sh.close(); host.streams!(); } }, icon('swap'), t('scStreams')) : null), seasons ?? '', list);
  const state = (text: string, act?: HTMLElement | null) => list.replaceChildren(h('div', { class: 'kt-pst-empty', role: 'status' }, h('p', { dir: 'auto' }, text), act ?? null));
  const row = (r: EpRow) => {
    const pic = h('span', { class: 'kt-pep-pic' + (r.thumb ? '' : ' none'), 'aria-hidden': 'true' });
    if (r.thumb) { const img = h('img', { src: r.thumb, alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement; img.addEventListener('error', () => { img.remove(); pic.classList.add('none'); }); pic.append(img); }
    pic.append(h('span', { class: 'kt-pep-label', dir: 'auto' }, r.label));
    if (r.watched && !r.current) pic.append(h('span', { class: 'kt-pep-seen', title: t('pcxEpWatched') }, icon('check')));
    const go = () => { gone = true; sh.close(); if (r.current) host.restart(); else r.play(); };
    const can = r.current || !r.upcoming;
    return h('div', { class: 'kt-pep-row' + (r.current ? ' cur' : '') + (can ? '' : ' upcoming'), role: 'listitem', 'data-current': r.current ? '' : null, 'data-key': r.key },
      h('button', { type: 'button', class: 'kt-pep-main', disabled: !can, 'aria-label': `${r.label} · ${r.title} · ${t(r.current ? 'pcxEpRestart' : 'play')}`, onclick: go }, pic,
        h('span', { class: 'kt-pep-info' }, h('b', { dir: 'auto' }, r.title), r.current ? h('span', { class: 'kt-pst-now', dir: 'auto' }, t('pcxSwNow')) : null, r.facts ? h('small', { dir: 'auto' }, r.facts) : null),
        h('span', { class: 'kt-pep-play', 'aria-hidden': 'true' }, icon(r.current ? 'undo' : 'play'))),
      r.streams && !r.upcoming && !r.current ? h('button', { type: 'button', class: 'icon-btn kt-pep-streams', 'aria-label': t('epStreamsFor', { label: r.label }), title: t('scStreams'), onclick: () => { gone = true; sh.close(); r.streams!(); } }, icon('swap')) : null);
  };
  const load = () => {
    state(t('pcxEpLoading')); const asked = season;
    (host.seasons ? host.seasons.rows(season) : host.rows()).then((rows) => {
      if (gone || asked !== season) return;
      if (!rows.length) { state(t('pcxEpEmpty')); return; }
      list.replaceChildren(...rows.map(row));
      const c = list.querySelector<HTMLElement>('[data-current]'); if (c) requestAnimationFrame(() => c.scrollIntoView({ block: 'center' }));
    }).catch(() => { if (!gone && asked === season) state(t('pcxEpError'), h('button', { type: 'button', class: 'btn tonal kt-pst-wide', onclick: load }, icon('refresh'), t('retry'))); });
  };
  load();
  return { close: () => sh.close() };
}
