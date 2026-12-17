// Anime awards on screen: the card on a show's page (each award it won, by award, its «of the year» marked), and an
// award's winners (a sheet: the years as chips, each category's winner that year; a winner opens the search for it).
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import * as AW from '../anime/awards';
import type { Anime } from '../anilist';

/** The show's wins, by its titles (and the year it began). */
export const winsFor = (a: Anime): AW.AwardWin[] => AW.winsOf([a.titleEnglish, a.titleRomaji, a.title, ...(a.synonyms ?? [])], a.seasonYear ?? a.startDate?.year ?? undefined);

export function awardsCard(a: Anime): HTMLElement | null {
  const groups = AW.bySource(winsFor(a)); if (!groups.length) return null;
  const n = groups.reduce((s, g) => s + g.wins.length, 0);
  return h('section', { class: 'card anime-awards' }, h('div', { class: 'card-head' }, h('h3', null, t('awardsTitle')), h('small', { class: 'src' }, t('awardsWins', { n: localDigits(n) }))),
    ...groups.map((g) => h('div', { class: 'award-group', dataset: { source: g.source } },
      h('h4', null, AW.SOURCES[g.source].name),
      h('div', { class: 'chip-row wrap' }, ...g.wins.slice(0, 8).map((w) => h('button', { type: 'button', class: 'chip small award-chip' + (w.top ? ' top' : ''), title: w.title, onclick: () => awardSheet(w.source, w.year) }, w.top ? icon('star') : null, `${localDigits(w.year, 'prose')} · ${w.categoryName}`)),
        g.wins.length > 8 ? h('button', { type: 'button', class: 'chip small', onclick: () => awardSheet(g.source) }, t('awardsMoreN', { n: localDigits(g.wins.length - 8) })) : null))));
}

/** One award's winners: its years as chips (the newest first), each category's winner that year. */
export function awardSheet(source: AW.AwardSource, year?: number): void {
  const sh = openSheet(AW.SOURCES[source].name, t('close')); sh.el.classList.add('award-sheet', 'p12-solid');
  let src = source; let y = year;
  const draw = () => {
    const d = AW.awardOf(src); if (!y || !d.years.includes(y)) y = d.years[0];
    sh.el.querySelector('.sheet-head h3')!.textContent = AW.SOURCES[src].name;
    const rows = d.categories.map((c) => ({ c, w: c.winners.find((x) => x.year === y) })).filter((x) => x.w);
    sh.body.replaceChildren(
      h('div', { class: 'chip-row wrap award-sources' }, ...AW.allSources().map((s) => h('button', { type: 'button', class: 'chip small' + (s === src ? ' on' : ''), 'aria-pressed': String(s === src), onclick: () => { src = s; y = undefined; draw(); } }, AW.SOURCES[s].short))),
      h('div', { class: 'chip-row award-years' }, ...d.years.map((yy) => h('button', { type: 'button', class: 'chip small' + (yy === y ? ' on' : ''), 'aria-pressed': String(yy === y), onclick: () => { y = yy; draw(); } }, localDigits(yy, 'prose')))),
      h('div', { class: 'award-list' }, ...rows.map(({ c, w }) => h('button', { type: 'button', class: 'award-row' + (c.top ? ' top' : ''), onclick: () => { sh.close(); navigate(`/anime?tab=search&q=${encodeURIComponent(w!.title)}`); } },
        h('span', { class: 'award-ic' }, icon(c.top ? 'star' : 'tag')), h('span', { class: 'grow' }, h('small', { class: 'src' }, c.name), h('span', { class: 'award-title', dir: 'auto' }, w!.title)), icon('search')))));
    sh.body.querySelector('.award-years .chip.on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  draw();
}
