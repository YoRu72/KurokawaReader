// The profile's Simkl lists, one sheet: its numbers (films, series and anime watched or being watched, episodes
// watched), the lists by status — Watching, Plan to watch, Completed, On hold, Dropped — each with its count, a filter
// by kind (series, films, anime), the titles as posters; anime grouped by franchise (a story's seasons and parts under
// one card, its count beside it). A tap opens the title here. Loaded only from Settings → Sync and the Simkl rows.
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { netReason } from '../ui/netReason';
import * as X from '../sync/extra';
import { statusName } from './trackTitle';
import { itemCard } from './trackRails';

type Kind = 'all' | 'series' | 'movie' | 'anime';
const PREF = 'kt.simkl.lists';

export function simklListsSheet(): void {
  const sh = openSheet(t('skLists'), t('close')); sh.el.classList.add('sk-lists-sheet');
  let pref: { s?: X.SimklStatus; k?: Kind } = {}; try { pref = JSON.parse(localStorage.getItem(PREF) ?? '{}') as typeof pref; } catch { /* none */ }
  let status: X.SimklStatus = X.STATUSES.includes(pref.s as X.SimklStatus) ? pref.s! : 'watching'; let kind: Kind = pref.k ?? 'all';
  const stats = h('p', { class: 'sk-stats', role: 'status' }); const statusRow = h('div', { class: 'chip-row wrap sk-status-row' }); const kindRow = h('div', { class: 'chip-row sk-kind-row' });
  const grid = h('div', { class: 'sk-grid' }, h('div', { class: 'spinner' }));
  sh.body.append(stats, statusRow, kindRow, grid);
  let items: X.TItem[] = [];
  const save = () => { try { localStorage.setItem(PREF, JSON.stringify({ s: status, k: kind })); } catch { /* full */ } };
  const chip = (on: boolean, label: string, fn: () => void, data: Record<string, string>) => h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), dataset: data, onclick: () => { fn(); save(); draw(); } }, label);
  const ofKind = (x: X.TItem, k: Kind) => k === 'all' || (k === 'anime' ? !!x.anime : !x.anime && x.type === k);
  const draw = () => {
    const st = X.statsOf(items);
    stats.textContent = t('skStats', { f: localDigits(st.films), s: localDigits(st.series), a: localDigits(st.anime), e: localDigits(st.episodes) });
    statusRow.replaceChildren(...X.STATUSES.map((s) => chip(s === status, `${statusName(s)} · ${localDigits(items.filter((x) => x.status === s && ofKind(x, kind)).length)}`, () => { status = s; }, { status: s })));
    kindRow.replaceChildren(...(['all', 'series', 'movie', 'anime'] as Kind[]).map((k) => chip(k === kind, t(({ all: 'tvAll', series: 'skSeries', movie: 'skFilms', anime: 'skAnime' } as const)[k]), () => { kind = k; }, { kind: k })));
    const shown = items.filter((x) => x.status === status && ofKind(x, kind)).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
    const plain = shown.filter((x) => !x.anime); const groups = X.byFranchise(shown.filter((x) => x.anime));
    const progress = (x: X.TItem) => (x.watched ? (x.total ? `${localDigits(x.watched)} / ${localDigits(x.total)}` : localDigits(x.watched)) : x.year ? localDigits(x.year) : '');
    const cards = [
      ...plain.map((x) => itemCard(x, progress(x))),
      ...groups.map((g) => { const first = g.items.find((x) => x.anilist || x.imdb) ?? g.items[0]; return itemCard({ ...first, name: g.items.length > 1 ? g.name : first.name }, g.items.length > 1 ? t('skParts', { n: localDigits(g.items.length) }) : progress(first)); }),
    ];
    grid.replaceChildren(...(cards.length ? cards : [h('p', { class: 'empty small sk-empty' }, icon('list'), t('skEmpty'))]));
  };
  void X.simklAll().then((l) => { items = l; draw(); }, (e) => grid.replaceChildren(h('p', { class: 'empty small' }, netReason(e))));
}
