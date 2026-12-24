// The discovery queue: one title at a time — its picture, year, genres and summary — voted up («more like this») or
// down («not for me»), or skipped; each vote is remembered and teaches the taste the home rows are ordered by
// (tv/feed.ts). Titles come from what is trending this week, what is like the titles voted up, and the popular ones;
// what was voted on or seen never comes back. Swiped on a phone (right up, left down), the arrow keys on a computer.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import * as T from '../tv/tmdb';
import * as F from '../tv/feed';
import * as cm from '../tv/cinemeta';
import * as lib from '../tv/library';
import { openTmdb } from './tvTmdb';
import { tagChip, tvWords } from './tagTap';
import type { PageArgs } from './tvPerson';

/** The queue's titles: new ones only, the profile's taste first among them, each title once. */
export function queueOf(pools: T.TmdbCard[][], voted: Record<string, unknown>, a: F.Affinity): T.TmdbCard[] {
  const seen = new Set<string>(); const all: T.TmdbCard[] = [];
  for (const p of pools) for (const c of p) { const k = `${c.kind}:${c.id}`; if (seen.has(k) || voted[k] || !c.backdrop) continue; seen.add(k); all.push(c); }
  return F.rankByTaste(F.genresKept(all), a);
}
export async function queuePage(o: PageArgs): Promise<() => void> {
  if (!T.tmdbKey()) { o.body.replaceChildren(h('p', { class: 'empty small' }, t('tmNeedKey'))); return () => undefined; }
  const ups = Object.entries(F.votes()).filter(([, v]) => v === 'up').slice(-3).map(([k]) => { const [kind, id] = k.split(':'); return { kind: kind as T.TmdbKind, id: Number(id) }; });
  let why: unknown; const none = (e: unknown): T.TmdbCard[] => { why = e; return []; };
  const pools = await Promise.all([
    ...ups.map((u) => T.recommendations(u.kind, u.id).catch(none)),
    T.trending('all', 'week').catch(none), T.discover('movie', { sort_by: 'popularity.desc', 'vote_count.gte': '300' }).catch(none), T.discover('tv', { sort_by: 'popularity.desc', 'vote_count.gte': '150' }).catch(none),
  ]);
  // (Nothing came at all: why, not «you have seen it all».)
  if (why && pools.every((x) => !x.length)) throw why;
  if (!o.live()) return () => undefined;
  const list = queueOf(pools, F.votes(), F.buildAffinity(F.events())); let at = 0; let tally = 0;
  const stage = h('div', { class: 'tm-q-stage' }); const left = h('p', { class: 'src tm-q-left' });
  const meta = (c: T.TmdbCard): F.TasteMeta => ({ genres: c.genres, language: c.language, decade: F.decadeOf(c.year) });
  const cast = (v: 'up' | 'down' | null) => {
    const c = list[at]; if (!c) return; const key = `${c.kind}:${c.id}`;
    if (v) { F.vote(key, v, meta(c)); tally++; const back = at; offerUndo(v === 'up' ? t('tmVotedUp') : t('tmVotedDown'), () => { F.vote(key, null); tally--; at = back; draw(); }, () => { F.vote(key, v, meta(c)); }); }
    at++; draw();
  };
  const addToList = async (c: T.TmdbCard) => {
    const tt = await T.imdbOf(c.kind, c.id).catch(() => null); if (!tt) { toast(t('tmNoPage'), 'error'); return; }
    const m = await cm.meta(c.kind === 'movie' ? 'movie' : 'series', tt).catch(() => null); if (!m) { toast(t('tmNoPage'), 'error'); return; }
    if (!lib.inWatchlist(m.id)) lib.toggleWatchlist(m); toast(t('tvAddedWl')); F.vote(`${c.kind}:${c.id}`, 'up', meta(c)); at++; draw();
  };
  const draw = () => {
    if (!o.live()) return;
    const c = list[at];
    left.textContent = c ? t('tmQueueLeft', { n: localDigits(list.length - at), v: localDigits(tally) }) : '';
    if (!c) { stage.replaceChildren(h('div', { class: 'tm-q-done' }, icon('check'), h('p', null, t('tmQueueDone')))); return; }
    const genres = tvWords(c.genres.map((g) => F.GENRE_NAME[g]).filter(Boolean), c.kind === 'movie' ? 'movie' : 'series', false).map((w) => tagChip(w));
    const card = h('article', { class: 'tm-q-card', 'data-key': `${c.kind}:${c.id}` },
      h('div', { class: 'tm-q-pic' }, h('img', { src: c.backdrop!, alt: '' }), h('span', { class: 'tm-q-shade' })),
      h('div', { class: 'tm-q-text' },
        h('h2', { dir: 'auto' }, c.name),
        h('p', { class: 'anime-facts' }, [c.kind === 'movie' ? t('tvFilm') : t('tvSeries'), c.year ? localDigits(c.year) : '', c.vote ? `★ ${localDigits(c.vote.toFixed(1))}` : ''].filter(Boolean).join(' · ')),
        genres.length ? h('div', { class: 'chips' }, ...genres.slice(0, 4)) : null,
        c.overview ? h('p', { class: 'tm-q-desc', dir: 'auto' }, c.overview) : null,
        h('div', { class: 'tm-q-more' },
          h('button', { type: 'button', class: 'btn text small', onclick: () => void openTmdb(c) }, icon('info'), t('tmOpenPage')),
          h('button', { type: 'button', class: 'btn text small', onclick: () => void addToList(c) }, icon('bookmark'), t('tvAddWatchlist')))));
    // (A swipe: past a third of the card's width it votes — right up, left down, the same on both writing directions.)
    let x0 = 0; let dragging = false;
    card.addEventListener('pointerdown', (e) => { if ((e.target as Element).closest('button')) return; x0 = e.clientX; dragging = true; card.setPointerCapture?.(e.pointerId); });
    card.addEventListener('pointermove', (e) => { if (dragging) { const dx = e.clientX - x0; card.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`; card.dataset.lean = dx > 40 ? 'up' : dx < -40 ? 'down' : ''; } });
    const end = (e: PointerEvent) => { if (!dragging) return; dragging = false; const dx = e.clientX - x0; card.style.transform = ''; card.dataset.lean = ''; if (Math.abs(dx) > card.clientWidth / 3) cast(dx > 0 ? 'up' : 'down'); };
    card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
    stage.replaceChildren(card);
  };
  const btn = (cls: string, ic: string, label: string, v: 'up' | 'down' | null) => h('button', { type: 'button', class: `btn tm-q-btn ${cls}`, 'aria-label': label, onclick: () => cast(v) }, icon(ic), h('span', null, label));
  const keys = (e: KeyboardEvent) => { if (!o.body.isConnected || document.querySelector('.sheet')) return; if ((e.target as Element | null)?.closest?.('input, textarea')) return; if (e.key === 'ArrowUp') { e.preventDefault(); cast('up'); } else if (e.key === 'ArrowDown') { e.preventDefault(); cast('down'); } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') cast(null); };
  window.addEventListener('keydown', keys);
  o.body.replaceChildren(h('div', { class: 'tm-queue' }, h('p', { class: 'hint' }, t('tmQueueHint')), left, stage,
    h('div', { class: 'tm-q-actions' }, btn('down', 'thumbDown', t('tmNotForMe'), 'down'), btn('skip', 'skipFwd', t('tmSkip'), null), btn('up', 'thumbUp', t('tmMoreLikeThis'), 'up'))));
  draw();
  return () => window.removeEventListener('keydown', keys);
}
