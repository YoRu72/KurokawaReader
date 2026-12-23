// One episode's own page (from its row's sheet on the series page): its pictures, name, date, length and rating, its
// summary — in the app's language with the reader's database key —, its guest stars and who directed and wrote it;
// watched from here, marked seen, and the episodes before and after it one tap away. Without a key: the catalogue's.
import { h, icon } from '../ui/dom';
import { t, localDigits, dateLocale, countMinutes } from '../i18n';
import { navigate } from '../router';
import * as cm from '../tv/cinemeta';
import * as lib from '../tv/library';
import * as T from '../tv/tmdb';
import { scaled } from '../tv/tvCache';
import { getSettings } from '../settings';
import { peopleRow } from './tvTmdb';
import { openShots, picturesCss, picturesRow, tmdbShots, posterShot, type Shot } from './showPictures';
import { sameBatch } from '../streams/batch';
import type { PageArgs } from './tvPerson';

export async function episodePage(o: PageArgs): Promise<void> {
  const [tt, sx, ex] = o.q.split(':'); const s = Number(sx); const e = Number(ex);
  if (!/^tt\d+$/.test(tt ?? '') || !Number.isFinite(s) || !Number.isFinite(e)) throw new Error(t('noResults'));
  const m = await cm.meta('series', tt); const v = (m.videos ?? []).find((x) => x.season === s && x.episode === e); if (!v) throw new Error(t('noResults'));
  let tmEp: T.TmdbEpisode | null = null;
  if (T.tmdbKey()) {
    // (The catalogue's own words are enough to open the page: the database's are waited for a moment, then put in when they come.)
    const more = (async () => { const id = m.tmdb ? { id: m.tmdb } : await T.findId(tt, true); return id ? T.episode(id.id, s, e) : null; })().catch(() => null); let late = false;
    tmEp = await Promise.race([more, new Promise<null>((r) => setTimeout(() => { late = true; r(null); }, scaled(1500)))]);
    if (late) void more.then((x) => { if (x && o.live()) void episodePage(o); });
  }
  if (!o.live()) return;
  const local = getSettings().tmdbLocalize !== false;
  const name = (local && tmEp?.name && !/^(episode|الحلقة)\s*\d+/i.test(tmEp.name) ? tmEp.name : '') || v.name || t('episodeN', { n: e });
  const text = (local && tmEp?.overview) || v.overview || tmEp?.overview || '';
  const code = `S${localDigits(s)} · E${localDigits(e)}`;
  o.title.textContent = `${m.name} · ${code}`;
  const df = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'long', year: 'numeric' });
  const when = v.released ?? tmEp?.air; const rating = tmEp?.vote ? tmEp.vote.toFixed(1) : v.rating;
  const facts = [when ? df.format(new Date(when)) : '', tmEp?.runtime ? countMinutes(tmEp.runtime) : '', rating && Number(rating) > 0 ? `★ ${localDigits(rating)}` : ''].filter(Boolean).join(' · ');
  const stills: Shot[] = (tmEp?.stills.length ? tmdbShots({ backdrops: tmEp.stills, posters: [] }, T.img) : [posterShot(v.thumbnail, 'wide')]).filter((x): x is Shot => !!x); const called = `${m.name} · ${code}`; picturesCss();
  const key = `${m.id}:${s}:${e}`; const seen = lib.isSeen(key);
  const list = (m.videos ?? []).filter((x) => x.season > 0 || s === 0); const at = list.findIndex((x) => x === v);
  const go = (x?: cm.TvEpisode) => x && navigate(`/tv?tab=episode&q=${encodeURIComponent(`${m.id}:${x.season}:${x.episode}`)}`, true);
  const aired = cm.aired(v); const same = aired && !!sameBatch(m.id, s, e);
  const hero = h('section', { class: 'tm-ep-hero' + (stills.length ? '' : ' none') }, stills.length ? h('button', { type: 'button', class: 'tm-ep-still', 'aria-label': t('tmGallery'), onclick: () => void openShots(stills, 0, called) }, h('img', { src: stills[0].url, alt: '' })) : h('b', { class: 'ep-num big' }, localDigits(e)));
  const head = h('section', { class: 'card tm-ep-head' },
    h('button', { type: 'button', class: 'btn text small tm-ep-series', onclick: () => navigate(`/tv/series/${m.id}?s=${s}`) }, icon('tv'), h('span', { dir: 'auto' }, m.name)),
    h('p', { class: 'tm-ep-code' }, code), h('h2', { dir: 'auto' }, name), facts ? h('p', { class: 'anime-facts' }, facts) : null,
    h('div', { class: 'row-actions wrap' },
      aired ? h('button', { type: 'button', class: 'btn primary', onclick: () => void watch(m.id, s, e) }, icon('play'), t(same ? 'watchSameBatch' : 'epWatchNow')) : h('span', { class: 'chip small' }, t('animeNotYet')),
      same ? h('button', { type: 'button', class: 'btn tonal tm-ep-other', onclick: () => void other(m.id, s, e) }, icon('list'), t('epChoose')) : null,
      aired ? h('button', { type: 'button', class: 'btn tonal tm-ep-seen', 'aria-pressed': String(seen), onclick: () => { lib.setSeen(key, !lib.isSeen(key)); void episodePage(o); } }, icon(seen ? 'check' : 'circle'), seen ? t('animeSeen') : t('animeMarkSeen')) : null),
    h('div', { class: 'tm-ep-nav' },
      h('button', { type: 'button', class: 'btn text small tm-ep-prev', disabled: at <= 0, onclick: () => go(list[at - 1]) }, icon('chevronLeft'), t('tmPrevEpisode')),
      h('button', { type: 'button', class: 'btn text small tm-ep-next', disabled: at < 0 || at >= list.length - 1, onclick: () => go(list[at + 1]) }, t('tmNextEpisode'), icon('chevronRight'))));
  const syn = text ? h('section', { class: 'card anime-synopsis' }, h('h3', null, t('animeSynopsis')), h('p', { dir: 'auto' }, text)) : null;
  const crew = tmEp?.crew.length ? h('section', { class: 'card tm-crew' }, ...[...new Set(tmEp.crew.map((c) => c.job))].map((job) => h('p', { class: 'src' }, h('b', null, `${job === 'Director' ? t('tvDirector') : t('tmWriters')}: `), ...tmEp!.crew.filter((c) => c.job === job).flatMap((c, i) => [i ? t('listSep') : '', h('button', { type: 'button', class: 'link-btn', onclick: () => navigate(`/tv?tab=person&q=${c.id}`) }, c.name)])))) : null;
  o.body.replaceChildren(...[hero, head, syn, peopleRow(t('tmGuests'), tmEp?.guests ?? [], 'tm-guests'), crew, picturesRow(() => called, t('tmStills'), 2)(stills)].filter((x): x is HTMLElement => !!x));
}
/** Another source than the batch in use: the episode's list. */
async function other(tt: string, s: number, e: number): Promise<void> { (await (await import('./tvTitle')).tvWatchTarget(tt, s, e)).list(); }
async function watch(tt: string, s: number, e: number): Promise<void> {
  const [V, A] = await Promise.all([import('./tvTitle'), import('../streams/autoplay')]);
  await A.watchAuto(await V.tvWatchTarget(tt, s, e));
}
