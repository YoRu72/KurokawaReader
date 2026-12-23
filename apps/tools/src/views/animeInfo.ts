// What a show's page and its episodes say beyond the catalogue, from the show's one kept record (anime/info): its title
// in the app's language under its name, the episodes' titles in that language, an episode's mark, date and summary in its
// sheet, and its specials. Nothing here waits for a service or takes a place while one is missing.
import css from '../styles/anime-info.css' with { type: 'text' };
import { h, icon } from '../ui/dom';
import { t, getLang, localDigits, dateLocale } from '../i18n';
import { epTitle, epSummary, localAbout, localTitle, infoOn, type EpPart, type Hint, type Info } from '../anime/info/index';
import type { Anime, EpisodeArt } from '../anilist';
import { maskOf, maskRow, maskText } from './epList';
import { tmdbShots, type Shot } from './showPictures';

export { infoOf, onInfo, infoOn } from '../anime/info/index';
export type { Info } from '../anime/info/index';
export function infoCss(): void { if (!document.getElementById('anime-info-css')) document.head.append(h('style', { id: 'anime-info-css' }, css as string)); }

/** The language the page's extra words are wanted in: the app's, or English when «titles in the app's language» is off. */
const lang = (): string => (infoOn('local') ? getLang() : 'en');
// (The Arabic titles kept with the app: loaded once, for an Arabic reader only.)
let table: typeof import('../anime/info/titles') | null = null;
/** Told when the Arabic titles are here (at once, or never: nothing to wait for). */
export function withTitles(then: () => void): void { if (table || lang() !== 'ar') return; void import('../anime/info/titles').then((m) => { table = m; then(); }).catch(() => undefined); }

/** How long an answer about this show holds: running or over, and the newest episode out. */
export const hintOf = (a: Anime): Hint => ({ kind: a.format === 'MOVIE' ? 'movie' : a.format === 'TV' || a.format === 'TV_SHORT' || a.format === 'ONA' ? 'tv' : undefined, year: a.seasonYear ?? a.startDate?.year ?? undefined, airing: a.status === 'RELEASING' || a.status === 'NOT_YET_RELEASED', aired: a.nextAiring ? a.nextAiring.episode - 1 : a.status === 'FINISHED' ? a.episodes ?? undefined : undefined });

/** The film database's pictures of the show, with the reader's own key: by the id its record gives. (That id does not say
 *  whether it is a film's or a series', and the two are counted apart: only an animated title is taken, a film's when the
 *  year agrees, a series' when it had begun by the show's year.) */
export async function databaseShots(a: Anime, i: Info): Promise<Shot[]> {
  const kind = a.format === 'MOVIE' ? 'movie' : a.format === 'TV' || a.format === 'TV_SHORT' || a.format === 'ONA' ? 'tv' : null; if (!kind || !i.ids.tmdb) return [];
  const T = await import('../tv/tmdb'); if (!T.tmdbKey()) return []; const tm = await T.title(kind, i.ids.tmdb);
  const off = a.seasonYear && tm.year ? Number(tm.year) - a.seasonYear : 0;
  return !tm.genreIds.includes(16) || off > 1 || (kind === 'movie' && off < -1) ? [] : tmdbShots(tm, T.img);
}

/** The show's title in the app's language, under its name (for reading only: it is searched and saved by its name). */
export function titleLine(a: Anime, i: Info | null, shown: string): HTMLElement | null {
  const v = localTitle(i?.titles ?? {}, lang(), a.synonyms, [shown, a.titleNative], lang() === 'ar' ? table?.arabicTitle(a.id) : undefined); return v ? h('p', { class: 'title-local', dir: 'auto' }, v) : null;
}
/** The show's summary: in the app's language when somebody wrote one, else the catalogue's own. */
export const aboutOf = (a: Anime, i: Info | null): string | undefined => localAbout(i, lang()) ?? a.description;
/** An episode's picture: its own, the streaming site's, another's. */
export const picOf = (ar: EpisodeArt | undefined, stream: string | undefined): string | undefined => ar?.image || stream || ar?.image2 || undefined;
/** An episode's title: the app's language, English, the streaming site's, romanised — the first there is. */
export const nameOf = (ar: EpisodeArt | undefined, stream: string | undefined): string => epTitle(ar?.t, lang(), stream?.replace(/^Episode\s*\d+\s*[-–:]?\s*/i, '')) ?? ar?.title ?? '';
/** Every title it has, for the list's search. */
export const namesOf = (ar: EpisodeArt | undefined, stream: string | undefined): string => [...new Set([...Object.values(ar?.t ?? {}), ar?.title ?? '', stream ?? ''])].join('\n');

const day = (s: string | undefined): string => { const d = s ? new Date(`${s.slice(0, 10)}T12:00:00`) : null; return d && !isNaN(Number(d)) ? new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short', year: 'numeric' }).format(d) : ''; };
const mins = (n: number | undefined): string => (n ? t('minShort', { n: localDigits(n) }) : '');
/** An episode's mark, date, length and summary for its sheet; the mark and the words kept back while spoilers are hidden. */
export function episodeAbout(ar: EpisodeArt | undefined, seen: boolean, nextUp: boolean, shown = false): HTMLElement | null {
  if (!ar) return null; const m = maskOf(seen, nextUp); const facts = [day(ar.airdate), mins(ar.runtime)].filter(Boolean);
  const rate = ar.rate && (shown || !(m.title || m.desc)) ? h('span', { class: 'ep-rate' }, icon('star'), t('epRating', { n: localDigits(ar.rate.toFixed(1)) })) : null;
  const said = epSummary({ o: ar.o, ov: ar.overview }, lang()); if (!rate && !facts.length && !said) return null;
  const text = said ? h('p', { class: 'ep-about-text clamp', dir: 'auto' }, said) : null;
  if (text) { const hide = m.desc && !shown; maskText(text, hide); text.addEventListener('click', () => { if (!text.classList.contains('spoil-text')) text.classList.toggle('clamp'); }); }
  return h('div', { class: 'ep-about' }, rate || facts.length ? h('p', { class: 'ep-about-facts' }, rate, ...facts.map((x) => h('span', null, h('bdi', null, x)))) : null, text);
}

/** The show's specials: what they are, closed until opened, and drawn only then. (Nothing here offers to fetch one: a
 *  torrent search by a special's number finds the wrong file more often than not.) */
export function specialsBox(i: Info | null, open: { on: boolean }): HTMLElement | null {
  const xs = i?.specials ?? []; if (!xs.length) return null; const mask = maskOf(false, false);
  const row = ([n, e]: [number, EpPart]): HTMLElement => {
    const name = epTitle(e.t, lang()); const pic = h('span', { class: 'ep-pic' + (e.img ? '' : ' none') }, h('b', { class: 'ep-pic-n' }, localDigits(n, 'prose')));
    if (e.img) pic.prepend(h('img', { src: e.img, alt: '', loading: 'lazy', decoding: 'async', onerror: (ev: Event) => { (ev.target as HTMLElement).remove(); pic.classList.add('none'); } }));
    const el = h('div', { class: 'ep-special', dataset: { special: String(n) } }, pic, h('span', { class: 'grow' }, h('span', { class: 'ep-name', dir: 'auto' }, name ?? t('episodeN', { n })), h('small', { class: 'src' }, [day(e.air), mins(e.rt)].filter(Boolean).join(' · '))));
    maskRow(el, mask); return el;
  };
  const list = h('div'); const box = h('details', { class: 'ep-extras ep-specials', open: open.on }, h('summary', null, t('epSpecialsN', { n: localDigits(xs.length, 'prose') })), list) as HTMLDetailsElement;
  const fill = () => { if (!list.childElementCount) list.append(...xs.map(row)); }; if (open.on) fill();
  box.addEventListener('toggle', () => { open.on = box.open; if (box.open) fill(); }); return box;
}
