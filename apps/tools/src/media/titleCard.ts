// A catalogue title's page: «On my server» — the film's copies on the user's own media servers (Plex, a media
// server), or for a show the episode to go on with there and every episode the servers have, each played straight
// from the server where it was left. Only when a copy is there; the servers' libraries are the copies kept by
// src/media/index.ts, read again in the background when older than half a day (the card then drawn again).
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import * as I from './index';

type Title = { id: string; type: string; name: string; poster?: string; tmdb?: number | string };
const clock = (ms: number) => { const s = Math.round(ms / 1000); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return localDigits(hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`); };
const where = (c: I.Copy) => (I.inProgress(c.item) ? t('srvLeftAt', { at: clock(c.item.pos!) }) : c.item.played ? t('animeSeen') : '');
const se = (c: I.Copy) => `S${localDigits(c.item.season ?? 0)}E${localDigits(c.item.episode ?? 0)}`;

/** The card, or null when no server has this title. `redraw`: called when a fresh read of the servers changed it. */
export async function serverCard(m: Title, redraw: () => void, fresh = false): Promise<HTMLElement | null> {
  if (!fresh) void I.refreshStale().then((any) => { if (any) redraw(); });
  const want = { imdb: /^tt\d+$/.test(m.id) ? m.id : undefined, tmdb: Number(m.tmdb) || undefined, kind: m.type === 'movie' ? 'movie' as const : 'series' as const };
  if (!want.imdb && !want.tmdb) return null;
  const copies = await I.copiesOf(want); if (!copies.length) return null;
  const play = (c: I.Copy) => void I.playCopy(c, { title: m.name, imdbId: want.imdb, cover: m.poster });
  const names = [...new Set(copies.map((c) => c.srv.name))];
  const card = h('section', { class: 'card srv-card' }, h('div', { class: 'card-head' }, h('h3', null, icon('tv'), t('srvOnMine'))));
  if (want.kind === 'movie') {
    card.append(...copies.map((c) => h('div', { class: 'srv-row' }, h('span', { class: 'grow' }, h('b', { dir: 'auto' }, c.srv.name), h('small', { class: 'src', dir: 'auto' }, [c.srv.type === 'plex' ? 'Plex' : t('serverMedia'), where(c)].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'btn primary srv-play', onclick: () => play(c) }, icon('play'), I.inProgress(c.item) ? t('srvResume') : t('srvPlay')))));
    return card;
  }
  const eps = [...I.episodesMap(copies).values()].sort((a, b) => (a.item.season! - b.item.season!) || (a.item.episode! - b.item.episode!));
  const next = I.nextOnServer(eps);
  card.append(h('p', { class: 'src', dir: 'auto' }, t('srvEpisodesOn', { n: localDigits(eps.length), servers: names.join(' · ') })),
    h('div', { class: 'row-actions wrap' },
      next ? h('button', { type: 'button', class: 'btn primary srv-play', onclick: () => play(next) }, icon('play'), `${I.inProgress(next.item) ? t('srvResume') : t('srvPlay')} · ${se(next)}`) : null,
      h('button', { type: 'button', class: 'btn tonal srv-choose', onclick: () => chooseSheet(m, eps, play) }, icon('list'), t('srvChoose'))));
  return card;
}

function chooseSheet(m: Title, eps: I.Copy[], play: (c: I.Copy) => void): void {
  const sh = openSheet(`${m.name} · ${t('srvOnMine')}`, t('close'));
  const seasons = [...new Set(eps.map((c) => c.item.season!))];
  sh.body.append(...seasons.flatMap((s) => [h('h4', { class: 'lib-h' }, s === 0 ? t('tvSpecials') : t('tvSeasonN', { n: localDigits(s) })),
    ...eps.filter((c) => c.item.season === s).map((c) => h('button', { type: 'button', class: 'video-row srv-ep' + (c.item.played ? ' seen' : ''), onclick: () => { sh.close(); play(c); } },
      h('span', { class: 'grow' }, h('b', { dir: 'auto' }, `${localDigits(c.item.episode!)}. ${c.item.title}`), h('small', { class: 'src', dir: 'auto' }, [c.srv.name, where(c)].filter(Boolean).join(' · '))), icon('play')))]));
}

/** «Continue watching»: what was left half-way on a server, each card played from where it was left. */
export async function continueCards(): Promise<HTMLElement[]> {
  const half = await I.halfWatched(); const out: HTMLElement[] = [];
  for (const c of half) {
    const show = c.item.kind === 'episode' ? await I.showOf(c) : undefined; const title = show?.title ?? c.item.title;
    const img = I.imageUrl(c, show ?? c.item);
    out.push(h('button', { type: 'button', class: 'cont-card srv-cont', onclick: () => void I.playCopy(c, { title, imdbId: c.item.imdb }) },
      img ? h('img', { src: img, alt: '', loading: 'lazy' }) : h('span', { class: 'sched-noimg' }),
      h('span', { class: 'grow' }, h('span', { class: 'anime-title', dir: 'auto' }, title), h('small', { class: 'src', dir: 'auto' }, [c.item.kind === 'episode' ? se(c) : '', c.srv.name, t('srvLeftAt', { at: clock(c.item.pos!) })].filter(Boolean).join(' · '))), icon('play')));
  }
  return out;
}
