// The film lists (tv/lists.ts) on screen: a row of tiles on the TV & Movies home, and a list as a sheet of posters in
// its own order — its rank or its award's year beside each —, how many of it the profile has seen, a field to find a
// title in it, sixty at a time. A poster opens the title's page.
import { h, icon, openSheet } from '../ui/dom';
import { titleMenu } from '../ui/titleMenu';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { tile, hueOf } from '../ui/discover';
import * as L from '../tv/lists';
import { isSeen } from '../tv/library';

export const listTiles = (): HTMLElement[] => L.LISTS.map((l) => tile({ key: `list:${l.id}`, label: t(l.name), sub: t('flTitles', { n: localDigits(l.count) }), color: hueOf(l.id), onClick: () => listSheet(l.id) }));

export function listSheet(id: string): void {
  const l = L.LISTS.find((x) => x.id === id); if (!l) return;
  const sh = openSheet(t(l.name), t('close')); sh.el.classList.add('fl-sheet', 'p12-solid');
  const head = h('p', { class: 'src fl-count' }); const find = h('input', { type: 'search', class: 'fl-find', placeholder: t('flFilter'), 'aria-label': t('flFilter') }) as HTMLInputElement;
  const grid = h('div', { class: 'fl-grid' }); const more = h('button', { type: 'button', class: 'btn tonal fl-more', hidden: true }, t('flMore')) as HTMLButtonElement;
  sh.body.append(head, find, grid, more, h('div', { class: 'center' }, h('div', { class: 'spinner' })));
  let all: L.ListItem[] = []; let shown = 0; const PAGE = 60;
  const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{Diacritic}/gu, '');
  const pool = () => { const q = norm(find.value.trim()); return q ? all.filter((x) => norm(x[1]).includes(q)) : all; };
  const card = (x: L.ListItem, n: number) => titleMenu(h('button', { type: 'button', class: 'fl-card' + (isSeen(x[0]) ? ' seen' : ''), dataset: { id: x[0] }, onclick: () => { sh.close(); navigate(`/tv/${x[4] === 's' ? 'series' : 'movie'}/${x[0]}`); } },
    h('span', { class: 'fl-pic' }, h('img', { src: L.posterOf(x[0]), alt: '', loading: 'lazy', decoding: 'async', onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(icon(x[4] === 's' ? 'tv' : 'film')); } }),
      h('span', { class: 'fl-rank' }, l.award && x[3] ? localDigits(x[3], 'prose') : localDigits(n)), isSeen(x[0]) ? h('span', { class: 'fl-seen' }, icon('check')) : null),
    h('span', { class: 'fl-name', dir: 'auto' }, x[1]), h('small', { class: 'src' }, x[2] ? localDigits(x[2], 'prose') : '')), { kind: 'tv', id: x[0], type: x[4] === 's' ? 'series' : 'movie', name: x[1], poster: L.posterOf(x[0]), ...(x[2] ? { year: String(x[2]) } : {}) });
  const page = (reset = false) => {
    const p = pool(); if (reset) { grid.replaceChildren(); shown = 0; }
    const next = p.slice(shown, shown + PAGE); grid.append(...next.map((x) => card(x, all.indexOf(x) + 1))); shown += next.length; more.hidden = shown >= p.length;
  };
  find.addEventListener('input', () => page(true)); more.addEventListener('click', () => page());
  void L.listItems(id).then((items) => {
    all = items; sh.body.querySelector('.center')?.remove();
    const seen = items.filter((x) => isSeen(x[0])).length;
    head.textContent = [t('flTitles', { n: localDigits(items.length) }), seen ? t('flSeen', { n: localDigits(seen), of: localDigits(items.length) }) : ''].filter(Boolean).join(' · ');
    page(true);
  });
}
