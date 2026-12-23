// A tag, a genre, a format or a type, wherever a title shows it: a tap opens the works that have it; held (a right-click
// on a computer) it offers to show them, to add it to the filter now on, and to leave it out for good. The same in Manga
// (views/manga/tagRoad.ts, loaded when one is used), Anime and TV & Films. For another view: `tagChip` makes the chip,
// `onTag` gives the hold to one that is there already, `tagRow` is the row of them in a card's menu.
import { closeSheets, h, icon, onLongPress, openSheet } from '../ui/dom';
import { localDigits, t } from '../i18n';
import { offerUndo } from '../ui/undo';
import { navigate } from '../router';
import { genreName } from '../anime/genres';
import { tvGenre, tvGenreName } from '../tv/genres';
import { isOut, setOut, type OutKind } from '../library/tagsOut';

/** `name`: what its catalogue calls it; `id`: Manga's own id of it (manga/tags.ts), when it has one. */
export interface TagWord { s: 'manga' | 'anime' | 'tv'; name: string; id?: string; /** Anime: one of AniList's tags, not a genre. */ tag?: boolean; /** TV: what the title is. */ type?: 'movie' | 'series' }
/** What can be done with one. */
export interface Road {
  label: string;
  /** Null: it is never searched for. */
  open: (() => void) | null;
  /** Null: no filter is on. `what`: what is in it. */
  add: { what: string[]; go: () => void } | null;
  /** Null: it cannot be left out for good. `set` gives back how to undo it. */
  out: { on: boolean; set: (on: boolean) => () => void } | null;
}

export const labelOf = (w: TagWord): string => (w.s === 'anime' ? (w.tag ? w.name : genreName(w.name)) : w.s === 'tv' ? tvGenreName(tvGenre(w.name)) : w.name);
/** To a place: also when it is the one on screen, whose filter has just changed. (A list kept behind a title was drawn
 *  with the filter as it was.) */
const isHere = (path: string): boolean => (location.hash.replace(/^#/, '') || '/') === path;
export function tagGo(path: string, changed = false): void {
  closeSheets(); const here = isHere(path);
  if (changed) window.dispatchEvent(new Event('kt:forget')); if (here && changed) window.dispatchEvent(new Event('kt:remount')); else navigate(path);
}
const left = (kind: OutKind, name: string): Road['out'] => ({
  on: isOut(kind, name),
  set: (on) => { const put = (v: boolean) => { setOut(kind, name, v); window.dispatchEvent(new Event('kt:forget')); if (/^#?\/(anime|tv)(\?|$)/.test(location.hash)) window.dispatchEvent(new Event('kt:remount')); }; put(on); return () => put(!on); },
});

async function animeRoad(w: TagWord): Promise<Road> {
  if (YOUNG.test(w.name)) return { label: labelOf(w), open: null, add: null, out: null };
  const A = await import('./anime'); const f = A.searchFilters(); const key = w.tag ? 'tags' : 'genres'; const have = f[key] ?? [];
  const n = A.filterCount(f), what = [...(f.q ? [`⁨${f.q}⁩`] : []), ...(f.genres ?? []).map(genreName), ...(f.tags ?? [])]; const more = n + (f.q ? 1 : 0) - what.length;
  return {
    label: labelOf(w), open: () => { const to = `/anime?tab=search&${w.tag ? 'tag' : 'genre'}=${encodeURIComponent(w.name)}`; A.searchAnew(); tagGo(to, isHere(to)); },
    add: (n || f.q) && !have.includes(w.name) ? { what: more > 0 ? [...what, t('animeFiltersOn', { n: localDigits(more) })] : what, go: () => { A.presetSearch({ ...f, [key]: [...have, w.name], ...(w.tag ? { notTags: (f.notTags ?? []).filter((x) => x !== w.name) } : {}) }); tagGo('/anime?tab=search', true); } } : null,
    out: left(w.tag ? 'tags' : 'anime', w.name),
  };
}

/** Browse's choice (views/tv.ts). `also`: genres the shown titles must have beside the one the catalogue is asked for. */
export interface TvBrowse { type: 'movie' | 'series'; cat: 'top' | 'year' | 'imdbRating'; genre: string; min?: number; also?: string[] }
async function tvRoad(w: TagWord): Promise<Road> {
  const { GENRES } = await import('../tv/cinemeta'); const g = tvGenre(w.name); let p: TvBrowse = { type: 'series', cat: 'top', genre: '' };
  try { p = { ...p, ...(JSON.parse(localStorage.getItem('kt.tv.discover') ?? '{}') as Partial<TvBrowse>) }; } catch { /* as at first */ }
  const to = (x: TvBrowse) => { try { localStorage.setItem('kt.tv.discover', JSON.stringify(x)); localStorage.setItem('kt.tv.tab', 'browse'); } catch { /* full */ } tagGo('/tv?tab=browse', true); };
  // (A genre the catalogue has for films or for series alone, or not at all: then the popular ones that have it.)
  const other = { movie: 'series', series: 'movie' } as const, type = w.type ?? p.type; const kind = GENRES[type].includes(g) || !GENRES[other[type]].includes(g) ? type : other[type]; const asks = (k: 'movie' | 'series') => GENRES[k].includes(g);
  const what = [...(p.cat === 'top' ? [] : [t(p.cat === 'year' ? 'sortNewest' : 'sortScore')]), ...(p.genre ? [p.cat === 'year' ? localDigits(p.genre) : tvGenreName(p.genre)] : []), ...(p.also ?? []).map(tvGenreName), ...(p.min ? [`★ ${localDigits(p.min)}+`] : [])];
  return {
    label: labelOf(w), open: () => to({ type: kind, cat: 'top', genre: asks(kind) ? g : '', ...(asks(kind) ? {} : { also: [g] }) }),
    add: what.length && p.genre !== g && !p.also?.includes(g) ? { what, go: () => to(!p.genre && asks(p.type) ? { ...p, genre: g } : { ...p, also: [...(p.also ?? []), g] }) } : null,
    out: left('tv', g),
  };
}
const roadOf = (w: TagWord): Promise<Road> => (w.s === 'anime' ? animeRoad(w) : w.s === 'tv' ? tvRoad(w) : import('./manga/tagRoad').then((m) => m.mangaRoad(w)));

export const tagOpen = (w: TagWord): void => void roadOf(w).then((r) => r.open?.());
export async function tagMenu(w: TagWord, at?: Event): Promise<void> {
  // (The place of the press, read now: an event forgets its target once it is over.)
  const p = at as Partial<MouseEvent> | undefined, box = (at?.currentTarget as Element | null)?.getBoundingClientRect?.(); const spot = p?.clientX || p?.clientY ? { x: p.clientX!, y: p.clientY! } : box ? { x: box.left, y: box.bottom } : undefined;
  const r = await roadOf(w); if (!r.open && !r.out) return;
  const s = openSheet(r.label, t('close'), spot && document.documentElement.classList.contains('pc') ? { at: spot } : {}); s.el.classList.add('lib-menu', 'p12-solid', 'tag-menu');
  const row = (ic: string, label: string, run: () => void, note = '') => h('button', { type: 'button', class: 'dest-row', onclick: () => { s.close(); run(); } }, icon(ic), h('span', { class: 'grow' }, h('span', null, label), note ? h('small', { class: 'src', dir: 'auto' }, note) : null));
  const out = r.out; const name = `⁨${r.label}⁩`;
  s.body.append(h('div', { class: 'dest-list' }, ...[
    r.open ? row('search', t('tgShow'), r.open) : null,
    r.add ? row('filter', t('tgAdd'), r.add.go, r.add.what.join(t('listSep'))) : null,
    out ? row(out.on ? 'eye' : 'eyeOff', t(out.on ? 'tgBack' : 'tgOut'), () => { const undo = out.set(!out.on); offerUndo(t(out.on ? 'tgBackDone' : 'tgOutDone', { name }), undo); }) : null,
  ].filter((x): x is HTMLButtonElement => !!x)));
}
/** The hold given to a chip that is there already. */
export function onTag<E extends HTMLElement>(el: E, w: TagWord): E { onLongPress(el, (e) => void tagMenu(w, e)); el.setAttribute('aria-haspopup', 'menu'); return el; }
export const tagChip = (w: TagWord, cls = 'chip small', ...kids: (Node | string)[]): HTMLElement =>
  onTag(h('button', { type: 'button', class: cls, onclick: () => tagOpen(w) }, ...(kids.length ? kids : [h('span', { dir: 'auto' }, labelOf(w))])), w);
/** A title's own words as a row over the rows of its card's menu; its height is kept while they are looked up. */
export function tagRow(words: Promise<TagWord[]> | TagWord[]): HTMLElement {
  const box = h('div', { class: 'tag-row' }); const fill = (l: TagWord[]) => { if (l.length) box.replaceChildren(...l.slice(0, 8).map((w) => tagChip(w))); else box.remove(); };
  if (Array.isArray(words)) fill(words); else void words.then(fill, () => box.remove()); return box;
}
/** Those words for a card of Anime or TV & Films. */
export async function wordsOfTitle(x: { kind: 'anime' | 'tv'; id: string; type?: 'movie' | 'series' }): Promise<TagWord[]> {
  const { getSettings } = await import('../settings'); const adult = getSettings().animeAdult;
  if (x.kind === 'anime') { const id = Number(x.id); if (!(id > 0)) return []; const a = await (await import('../anilist')).media(id); return animeWords(a.genres, adult); }
  const type = x.type ?? 'series'; if (!/^tt\d+$/.test(x.id)) return []; return tvWords((await (await import('../tv/cinemeta')).meta(type, x.id)).genres, type, adult);
}
/** AniList's tags that name children: never a chip, as in Manga (a chip starts a search). */
export const YOUNG = /^(loli|shota)/i;
const FOR_ADULTS = /^(hentai|adult|adults only|erotica|erotic|porn.*)$/i;
export const animeWords = (genres: readonly string[], adult: boolean): TagWord[] => genres.filter((g) => adult || !FOR_ADULTS.test(g)).map((name) => ({ s: 'anime', name }));
export const tvWords = (genres: readonly string[], type: 'movie' | 'series', adult: boolean): TagWord[] => [...new Map(genres.filter((g) => g.trim() && (adult || !FOR_ADULTS.test(g.trim()))).map((g) => [tvGenre(g), { s: 'tv' as const, name: tvGenre(g), type }])).values()];
