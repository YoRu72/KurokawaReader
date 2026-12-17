// A person's page (from a title's cast, an episode's guests, or people found by name): their photo, what they do, when
// and where they were born, their biography (in the app's language when the database has it, else the English), what
// they are known for, then their films and series, newest first — each opens its title's page.
import { h } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import * as T from '../tv/tmdb';
import { tmdbPoster } from './tvTmdb';
import { rail } from '../ui/discover';

export interface PageArgs { body: HTMLElement; title: HTMLElement; q: string; live: () => boolean }
const DEPT: Record<string, string> = { Acting: 'tmActing', Directing: 'tmDirecting', Writing: 'tmWriting', Production: 'tmProduction', Creator: 'tmCreator' };
export const deptName = (d?: string): string => (d ? (DEPT[d] ? t(DEPT[d] as 'tmActing') : d) : '');
/** Their age, or the age they died at. */
export function ageOf(born?: string, died?: string, now = new Date()): number | null {
  const b = born ? new Date(born) : null; if (!b || isNaN(+b)) return null; const e = died ? new Date(died) : now; if (isNaN(+e)) return null;
  let a = e.getFullYear() - b.getFullYear(); if (e.getMonth() < b.getMonth() || (e.getMonth() === b.getMonth() && e.getDate() < b.getDate())) a--; return a;
}
export async function personPage(o: PageArgs): Promise<void> {
  const pid = Number(o.q); if (!pid) throw new Error(t('noResults'));
  if (!T.tmdbKey()) { o.body.replaceChildren(h('p', { class: 'empty small' }, t('tmNeedKey'))); return; }
  const p = await T.person(pid); if (!o.live()) return;
  o.title.textContent = p.name;
  const df = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'long', year: 'numeric' });
  const age = ageOf(p.born, p.died);
  const facts = [deptName(p.dept), p.born ? `${t('tmBorn')} ${df.format(new Date(p.born))}${!p.died && age !== null ? ` (${t('tmAge', { n: localDigits(age) })})` : ''}` : '', p.died ? `${t('tmDied')} ${df.format(new Date(p.died))}${age !== null ? ` (${t('tmAge', { n: localDigits(age) })})` : ''}` : '', p.place ?? ''].filter(Boolean);
  const head = h('section', { class: 'tm-person-head' },
    h('div', { class: 'tm-person-photo' }, p.photo ? h('img', { src: p.photo, alt: '' }) : h('b', { class: 'tm-initial' }, [...p.name][0] ?? '?')),
    h('div', { class: 'tm-person-text' }, h('h2', { dir: 'auto' }, p.name), ...facts.map((f) => h('p', { class: 'src', dir: 'auto' }, f))));
  const bio = p.bio ? h('section', { class: 'card anime-synopsis' }, h('h3', null, t('tmBiography')), h('p', { class: 'clamp', dir: 'auto', onclick: (ev: Event) => (ev.currentTarget as HTMLElement).classList.toggle('clamp') }, p.bio)) : null;
  const known = T.knownFor(p);
  const kr = rail(t('tmKnownFor'), 'star'); kr.el.classList.add('tm-known'); kr.fill(known.map((c) => tmdbPoster(c, c.role || c.job || c.year)));
  const { films, series } = T.filmography(p);
  const list = (label: string, cs: T.TmdbCard[]) => (cs.length ? h('section', { class: 'card tm-credits' }, h('h3', null, `${label} · ${localDigits(cs.length)}`),
    h('div', { class: 'anime-grid kc-grid tm-credit-grid' }, ...cs.slice(0, 60).map((c) => tmdbPoster(c, [c.year ? localDigits(c.year) : t('tmUpcoming'), c.role || c.job || ''].filter(Boolean).join(' · '))))) : null);
  o.body.replaceChildren(...[head, bio, known.length ? kr.el : null, list(t('tvFilmsPl'), films), list(t('tvSeriesPl'), series)].filter((x): x is HTMLElement => !!x));
}
