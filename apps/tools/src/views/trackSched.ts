// TV & Movies → Schedule, from the tracking services: the profile's own coming episodes — Trakt's calendar of the shows
// it watches or keeps on its list, Simkl's open calendar matched to what it watches or plans to watch there — merged
// into the week (marked as yours); and «Premieres»: the most anticipated new series and films on Trakt (needs only the
// client id) and the first episodes of new shows on Simkl's calendar, by date. Loaded only when a service's
// application values are here.
import { h, icon } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import { netReason } from '../ui/netReason';
import * as X from '../sync/extra';
import { openItem } from './trackRails';

/** The profile's coming episodes on Trakt and Simkl from `from` to `to` (ms), each with its time. */
export async function tracked(from: number, to: number): Promise<X.TItem[]> {
  const days = Math.max(1, Math.ceil((to - from) / 86400_000));
  const [tr, sk] = await Promise.all([
    X.traktIn() ? X.myShowsCalendar(new Date(from).toISOString().slice(0, 10), days).catch(() => []) : Promise.resolve([]),
    X.simklIn() ? Promise.all([X.simklCalendar(), X.simklAll()]).then(([cal, mine]) => X.mineOf(cal, mine, from, to)).catch(() => []) : Promise.resolve([]),
  ]);
  return [...tr, ...sk].filter((x) => { const at = Date.parse(x.at ?? ''); return at >= from && at <= to; });
}

/** Premieres in the next `days` days: Trakt's anticipated series and films, and Simkl's season premieres. */
let kept: { at: number; p: Promise<X.TItem[]> } | null = null;
export function premieres(days = 90): Promise<X.TItem[]> {
  if (!kept || Date.now() - kept.at > 30 * 60_000) { const p = premieresNow(days); kept = { at: Date.now(), p }; p.catch(() => { kept = null; }); }
  return kept.p;
}
async function premieresNow(days: number): Promise<X.TItem[]> {
  const now = new Date(); now.setHours(0, 0, 0, 0); const from = now.getTime(); const to = from + days * 86400_000;
  const tasks: Promise<X.TItem[]>[] = [];
  if (X.traktReady()) tasks.push(X.anticipated('series').catch(() => []), X.anticipated('movie').catch(() => []));
  if (X.simklReady()) tasks.push(X.simklCalendar().then((l) => l.filter((x) => x.episode === 1)).catch(() => []), X.simklFilmReleases().catch(() => []));
  const seen = new Set<string>(); const out: X.TItem[] = [];
  for (const x of (await Promise.all(tasks)).flat()) {
    const at = Date.parse(x.at ?? ''); if (!(at >= from && at <= to)) continue;
    const k = `${x.imdb ?? x.mal ?? x.simkl ?? x.name}:${x.season ?? 0}`; if (seen.has(k)) continue; seen.add(k); out.push(x);
  }
  return out.sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!));
}

/** The premieres list, day by day (drawn into `list`). */
export async function premieresView(list: HTMLElement, live: () => boolean): Promise<void> {
  try {
    const items = await premieres(); if (!live()) return;
    if (!items.length) { list.replaceChildren(h('p', { class: 'empty small' }, t('schedPremNone'))); return; }
    const df = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long', day: 'numeric', month: 'long' });
    const days = new Map<string, X.TItem[]>(); for (const x of items) { const k = df.format(new Date(x.at!)); (days.get(k) ?? days.set(k, []).get(k)!).push(x); }
    list.replaceChildren(...[...days].map(([d, xs]) => h('section', { class: 'sched-day' }, h('h3', null, d), ...xs.map((x) => h('button', { type: 'button', class: 'sched-row prem-row', onclick: () => openItem(x) },
      h('span', { class: 'sched-time prem-kind' }, icon(x.anime ? 'playCircle' : x.type === 'movie' ? 'film' : 'tv')),
      x.poster ? h('img', { src: x.poster, alt: '', loading: 'lazy' }) : h('span', { class: 'sched-noimg' }),
      h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, x.name),
        h('small', { class: 'src', dir: 'auto' }, [x.type === 'movie' ? t('schedPremFilm') : x.season && x.season > 1 ? t('tvSeasonN', { n: localDigits(x.season) }) : t('schedPremSeries'), x.year ? localDigits(x.year) : ''].filter(Boolean).join(' · '))))))));
  } catch (e) { if (live()) list.replaceChildren(h('p', { class: 'empty small', dir: 'auto' }, netReason(e))); }
}
