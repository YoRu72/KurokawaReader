// Browsing films and series by the service that streams them, the studio, the channel, the country or the year
// (tv/browseBy.ts, asked with the reader's own database key): the page to choose one — the services of the reader's
// region with their logos, the known studios and channels, the countries, the years —, the page of one of them (films or
// series, the order, a genre, page after page), the title page's «Production» card whose names lead there, and
// Discover's row of services.
import { h, icon, pickButton } from '../ui/dom';
import { t, localDigits, getLang } from '../i18n';
import { navigate } from '../router';
import * as T from '../tv/tmdb';
import * as B from '../tv/browseBy';
import { tmdbPoster } from './tvTmdb';
import { rail } from '../ui/discover';
import { vgrid, whenNearEnd } from '../ui/vgrid';
import { skeletonGrid } from '../ui/cards';
import { netReason } from '../ui/netReason';
import { oneLine } from '../ui/phoneHeader';
import type { PageArgs } from './tvPerson';

export const countryName = (code: string): string => { try { return new Intl.DisplayNames([getLang()], { type: 'region' }).of(code) ?? code; } catch { return code; } };
const KIND = (k: B.ByKind): string => ({ service: t('byServices'), studio: t('byStudios'), network: t('byNetworks'), country: t('byCountries'), year: t('byYears') })[k];
const KIND_ICON: Record<B.ByKind, string> = { service: 'playCircle', studio: 'film', network: 'tv', country: 'globe', year: 'calendar' };
const go = (kind: B.ByKind, id: string | number = '') => () => navigate(B.byHref(kind, id));

/** A maker's tile: its logo on a light plate (they are drawn for one), its name under it; the name alone without one. */
function brandTile(kind: B.ByKind, m: { id: number; name: string; logo?: string }, square = false): HTMLElement {
  const word = () => h('b', { class: 'by-word', dir: 'auto' }, m.name); const pic = h('span', { class: 'by-logo' + (m.logo ? '' : ' none') }, m.logo ? h('img', { src: m.logo, alt: '', loading: 'lazy', decoding: 'async', onerror: () => { pic.classList.add('none'); pic.replaceChildren(word()); } }) : word());
  return h('button', { type: 'button', class: 'by-tile' + (square ? ' app' : ''), 'data-by': `${kind}:${m.id}`, 'aria-label': m.name, title: m.name, onclick: go(kind, m.id) }, pic, h('span', { class: 'by-name', dir: 'auto', 'aria-hidden': 'true' }, m.name));
}
const again = (e: unknown, run: () => void): HTMLElement => h('div', { class: 'empty small by-err' }, h('p', { dir: 'auto' }, netReason(e)), h('button', { type: 'button', class: 'btn tonal', onclick: run }, icon('refresh'), t('tryAgain')));
const noKey = (): HTMLElement => h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('key')), h('p', null, t('tmNeedKey')), h('button', { type: 'button', class: 'btn primary', onclick: () => navigate('/settings/tv') }, icon('settings'), t('settings')));

export async function byPage(o: PageArgs): Promise<(() => void) | void> {
  const by = B.parseBy(o.q); o.title.textContent = by.id ? '' : t('byTitle');
  if (!T.tmdbKey()) { o.title.textContent = t('byTitle'); o.body.replaceChildren(noKey()); return; }
  if (by.id) return onePage(o, by); choosePage(o, by.kind);
}

// ---- choosing one
function choosePage(o: PageArgs, first: B.ByKind): void {
  let kind = first; const region = T.tmdbRegion(); const chips = h('div', { class: 'chip-row by-kinds', role: 'tablist' }); const out = h('div', { class: 'by-out' }); let my = 0;
  const draw = () => {
    const mine = ++my; chips.replaceChildren(...B.BY_KINDS.map((k) => h('button', { type: 'button', role: 'tab', class: 'chip' + (k === kind ? ' on' : ''), 'aria-selected': String(k === kind), onclick: () => { kind = k; history.replaceState(history.state, '', `#${B.byHref(k)}`); draw(); } }, icon(KIND_ICON[k]), KIND(k))));
    const grid = (els: HTMLElement[], cls = '') => h('div', { class: `by-grid ${cls}` }, ...els);
    if (kind === 'studio') out.replaceChildren(grid(B.STUDIOS.map((s) => brandTile('studio', { ...s, logo: T.img(s.logo, 'w154') }))));
    else if (kind === 'network') out.replaceChildren(grid(B.NETWORKS.map((s) => brandTile('network', { ...s, logo: T.img(s.logo, 'w154') }))));
    else if (kind === 'country') out.replaceChildren(grid(B.countriesFor(region).map((c) => h('button', { type: 'button', class: 'by-plain', 'data-by': `country:${c}`, onclick: go('country', c) }, h('span', { class: 'by-code', 'aria-hidden': 'true' }, c), h('span', { class: 'by-name', dir: 'auto' }, countryName(c)))), 'plain'));
    else if (kind === 'year') { const ys = B.yearsFrom(); const tens = [...new Set(ys.map((y) => Math.floor(y / 10) * 10))]; out.replaceChildren(...tens.map((d) => h('section', { class: 'by-decade' }, h('h3', { class: 'lib-h' }, localDigits(`${d}–${d + 9}`)), h('div', { class: 'chip-row wrap' }, ...ys.filter((y) => y >= d && y < d + 10).map((y) => h('button', { type: 'button', class: 'chip', 'data-by': `year:${y}`, onclick: go('year', y) }, localDigits(y))))))); }
    else {
      out.replaceChildren(grid(Array.from({ length: 12 }, () => h('span', { class: 'by-tile app' }, h('span', { class: 'by-logo kc-skel' }))), 'apps'));
      void T.services(region).then((xs) => { if (mine !== my || !o.live()) return; out.replaceChildren(regionLine(region), xs.length ? grid(xs.slice(0, 60).map((s) => brandTile('service', s, true)), 'apps') : h('p', { class: 'empty small' }, t('tmNoProviders', { region }))); }, (e) => { if (mine === my && o.live()) out.replaceChildren(again(e, draw)); });
    }
  };
  o.body.classList.add('by-page'); o.body.replaceChildren(chips, out); draw();
}
const regionLine = (region: string): HTMLElement => h('p', { class: 'src by-region' }, icon('globe'), t('byRegion', { country: countryName(region) }));

// ---- one of them
const PREF = 'kt.tv.by'; type Pref = { of: 'movie' | 'tv'; sort: B.BySort };
async function nameOf(by: B.By): Promise<{ name: string; logo?: string }> {
  if (by.kind === 'country') return { name: countryName(by.id) }; if (by.kind === 'year') return { name: localDigits(by.id) };
  if (by.kind === 'service') { const s = (await T.services(T.tmdbRegion())).find((x) => String(x.id) === by.id); return s ?? { name: KIND('service') }; }
  const known = (by.kind === 'studio' ? B.STUDIOS : B.NETWORKS).find((x) => String(x.id) === by.id); return known?.logo ? { name: known.name, logo: T.img(known.logo, 'w154') } : T.maker(by.kind === 'studio' ? 'company' : 'network', Number(by.id));
}
function onePage(o: PageArgs, by: B.By): () => void {
  let pref: Pref = { of: 'movie', sort: 'popular' }; try { pref = { ...pref, ...(JSON.parse(localStorage.getItem(PREF) ?? '{}') as Partial<Pref>) }; } catch { /* first time */ }
  const kinds = B.kindsOf(by.kind); let of = kinds.includes(pref.of) ? pref.of : kinds[0]; let genre = 0; const region = T.tmdbRegion(); let my = 0, page = 0, pages = 1; let all: T.TmdbCard[] = [];
  const bar = h('div', { class: 'by-bar' }); const out = h('div'); const more = h('button', { type: 'button', class: 'btn tonal small anime-more', hidden: true, onclick: () => void next() }, t('loadMore')) as HTMLButtonElement; const near = whenNearEnd(more, () => void next());
  const save = () => { try { localStorage.setItem(PREF, JSON.stringify({ ...pref, sort: pref.sort, of })); } catch { /* full */ } };
  const logo = h('div', { class: 'by-top', hidden: true }); let g: ReturnType<typeof vgrid<T.TmdbCard>> | null = null;
  const drawBar = () => {
    const c = (on: boolean, l: string, fn: () => void) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { fn(); save(); drawBar(); void load(); } }, l);
    bar.replaceChildren(oneLine(h('div', { class: 'chip-row wrap' }, ...(kinds.length > 1 ? [c(of === 'movie', t('tvFilmsPl'), () => { of = 'movie'; genre = 0; }), c(of === 'tv', t('tvSeriesPl'), () => { of = 'tv'; genre = 0; }), h('span', { class: 'chip-sep' })] : []),
      c(pref.sort === 'popular', t('sortPopular'), () => { pref.sort = 'popular'; }), c(pref.sort === 'rated', t('sortScore'), () => { pref.sort = 'rated'; }), c(pref.sort === 'new', t('sortNewest'), () => { pref.sort = 'new'; }))),
    pickButton<string>(t('dcGenres'), [['0', t('byAnyGenre')], ...B.BY_GENRES[of].map(([n, id]): [string, string] => [String(id), genreName(n)])], String(genre), (v) => { genre = Number(v); drawBar(); void load(); }, t('close')));
  };
  // (An answer still on its way for the choice before is not waited for.)
  const load = async () => { my++; page = 0; pages = 1; all = []; g = null; more.hidden = true; more.disabled = false; out.replaceChildren(skeletonGrid()); await next(); };
  const next = async (): Promise<void> => {
    if (page >= pages || more.disabled) return; const mine = my; more.disabled = true;
    try {
      const r = await T.discoverPage(of, B.byParams(by, of, { sort: pref.sort, region, genre }), page + 1); if (mine !== my || !o.live()) return; page++; pages = r.pages;
      const have = new Set(all.map((x) => x.id)); all = [...all, ...r.cards.filter((x) => !have.has(x.id))];
      if (!all.length) out.replaceChildren(h('div', { class: 'empty small' }, h('p', null, t('byNone')))); else if (g) g.vg?.set(all); else { g = vgrid(all, { cls: 'anime-grid kc-grid tm-credit-grid', card: (c) => tmdbPoster(c) }); out.replaceChildren(g); }
      more.hidden = page >= pages; more.disabled = false; if (!more.hidden) near.again();
    } catch (e) { if (mine !== my || !o.live()) return; if (all.length) { more.disabled = false; more.hidden = false; out.querySelector('.by-err')?.remove(); out.append(again(e, () => { out.querySelector('.by-err')?.remove(); void next(); })); more.hidden = true; } else out.replaceChildren(again(e, () => void load())); }
    finally { if (mine === my) more.disabled = false; }
  };
  o.body.classList.add('by-page'); o.body.replaceChildren(h('div', { class: 'by-of' }, logo, ...(by.kind === 'service' ? [regionLine(region)] : [])), bar, out, more); drawBar(); void load();
  void nameOf(by).then((n) => { if (!o.live()) return; o.title.textContent = n.name; if (n.logo) { logo.hidden = false; logo.className = 'by-top' + (by.kind === 'service' ? ' app' : ''); logo.replaceChildren(h('span', { class: 'by-logo' }, h('img', { src: n.logo, alt: '', onerror: () => { logo.hidden = true; } }))); } }).catch(() => { if (o.live()) o.title.textContent = KIND(by.kind); });
  return () => { my++; };
}
function genreName(g: string): string { const k = `tvGenre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'tvFilm'); return v && v !== k ? v : g; }

// ---- the title page
/** «Production»: the channel, the studios, the countries and the year, each name a door to its page. */
export function madeBy(tm: T.TmdbTitle): HTMLElement | null {
  const line = (label: string, xs: HTMLElement[]): HTMLElement | null => (xs.length ? h('div', { class: 'by-made' }, h('span', { class: 'src' }, label), h('div', { class: 'chip-row wrap' }, ...xs)) : null);
  const door = (kind: B.ByKind, id: string | number, name: string) => h('button', { type: 'button', class: 'chip small', dir: 'auto', 'data-by': `${kind}:${id}`, onclick: go(kind, id) }, name);
  const lines = [line(t('byNetwork'), tm.networks.map((x) => door('network', x.id, x.name))), line(t('byStudio'), tm.studios.map((x) => door('studio', x.id, x.name))), line(t('byCountry'), tm.countries.map((c) => door('country', c, countryName(c)))), line(t('byYear'), tm.year ? [door('year', tm.year, localDigits(tm.year))] : [])].filter((x): x is HTMLElement => !!x);
  // (The year alone is no card: the title's head says it already.)
  return lines.length > (tm.year ? 1 : 0) ? h('section', { class: 'card by-card' }, h('h3', null, t('byMade')), ...lines) : null;
}

// ---- Discover
/** The services of the reader's region in a row, then the doors to the other ways to browse. */
export function servicesRow(live: () => boolean): HTMLElement {
  const r = rail(t('byServices'), 'playCircle', { kind: 'square', seeAll: go('service'), count: 6 }); r.el.classList.add('by-rail'); r.row.classList.remove('dc-k-square');
  const doors = (['studio', 'network', 'country', 'year'] as const).map((k) => h('button', { type: 'button', class: 'by-tile app door', 'data-by': k, onclick: go(k) }, h('span', { class: 'by-logo' }, icon(KIND_ICON[k])), h('span', { class: 'by-name' }, KIND(k))));
  void T.services(T.tmdbRegion()).then((xs) => { if (live()) r.fill([...xs.slice(0, 12).map((s) => brandTile('service', s, true)), ...doors]); }, () => { if (live()) r.fill(doors); });
  return r.el;
}
/** The Browse tab's doors here (no key needed to see them: the page says what it needs). */
export function byChips(): HTMLElement { return oneLine(h('div', { class: 'chip-row by-doors', role: 'group', 'aria-label': t('byTitle') }, ...B.BY_KINDS.map((k) => h('button', { type: 'button', class: 'chip small', onclick: go(k) }, icon(KIND_ICON[k]), KIND(k))))); }
