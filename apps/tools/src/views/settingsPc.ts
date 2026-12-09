// Settings on a computer: a side rail of categories (the search on top, the profile in use, then bands that open to
// their pages), each settings card one page of its band. A band with one page is a plain button. Loaded with
// settings.ts (its lazy chunk); a phone keeps the folding cards.
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { Strings } from '../i18n/en';
import { activeProfile, profiles } from '../library/profiles';
import { avatar } from './profilesUi';

/** The bands, in order: their label, their glyph, their cards. An add-on's own page (src-<id>) goes with the add-ons;
 *  a card in no band goes to System, so every card is reachable once. */
export const CATEGORIES: { id: string; label: keyof Strings; glyph: string; cards: string[] }[] = [
  { id: 'setup', label: 'setBandSetup', glyph: 'user', cards: ['general', 'library', 'sync', 'anilist'] },
  { id: 'playback', label: 'setBandPlayback', glyph: 'play', cards: ['player', 'playerprefs', 'streaming', 'episodes'] },
  { id: 'languages', label: 'setBandLanguages', glyph: 'languages', cards: ['sublangs'] },
  { id: 'addons', label: 'setBandAddons', glyph: 'puzzle', cards: ['addons', 'anime', 'tv', 'video', 'archives', 'models'] },
  { id: 'downloads', label: 'setBandDownloads', glyph: 'download', cards: ['downloads', 'connection', 'aria2', 'antivirus'] },
  { id: 'appearance', label: 'setBandAppearance', glyph: 'palette', cards: ['appearance', 'sounds', 'notifications'] },
  { id: 'devices', label: 'setBandDevices', glyph: 'keyboard', cards: ['shortcuts', 'screen', 'battery'] },
  { id: 'system', label: 'setBandSystem', glyph: 'sliders', cards: ['storage', 'privacy', 'advanced'] },
  { id: 'updates', label: 'setBandUpdates', glyph: 'arrowUpCircle', cards: ['updates', 'backup', 'apps'] },
  { id: 'help', label: 'setBandHelp', glyph: 'help', cards: ['about'] },
];
const bandOf = (id: string): string => (id.startsWith('src-') ? 'addons' : CATEGORIES.find((c) => c.cards.includes(id))?.id ?? 'system');

// (The glyphs the app's own set has not got.)
const GLYPHS: Record<string, string> = {
  languages: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16a6 6 0 0 0 6-6c0-4.9-4.5-8.6-10-8.6Z"/>',
  sliders: '<path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4"/>',
  arrowUpCircle: '<circle cx="12" cy="12" r="10"/><path d="m16 12-4-4-4 4M12 16V8"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
};
const glyph = (name: string): SVGElement => { const svg = icon(name); if (GLYPHS[name]) svg.innerHTML = GLYPHS[name]; return svg; };

export interface RailPage { id: string; label: string; dot: boolean }
export interface Rail { el: HTMLElement; draw(pages: RailPage[]): void; mark(current: string, searching: boolean): void }

/** The rail: the search box (the view's own, moved here), the profile in use with «Manage profiles», the bands. */
export function settingsRail(search: HTMLInputElement, pick: (id: string) => void): Rail {
  const opened = new Set<string>();
  const nav = h('div', { class: 'kset-rail-nav' });
  const tools = h('div', { class: 'kset-rail-tools' }, h('label', { class: 'kset-search' }, icon('search'), search));
  const me = h('button', { type: 'button', class: 'kset-rail-me', onclick: () => pick('library') });
  const el = h('nav', { class: 'kset-rail', 'aria-label': t('settings') }, tools, me, nav);
  let pages: RailPage[] = []; let cur = ''; let searching = false;
  const drawMe = (has: boolean) => {
    const p = activeProfile(); if (!p || !has) { me.hidden = true; return; }
    me.hidden = false;
    const name = p.name || t('profileN', { n: localDigits(profiles().indexOf(p) + 1 || 1) });
    me.replaceChildren(avatar(p, 'kset-rail-me-avatar'), h('span', { class: 'kset-rail-me-text' }, h('span', { class: 'kset-rail-me-name', dir: 'auto' }, name),
      h('span', { class: 'kset-rail-me-link' }, t('profileManage'))));
  };
  const row = (pg: RailPage) => h('button', { type: 'button', class: 'kset-rail-row', 'data-sec': pg.id, onclick: () => pick(pg.id) },
    h('span', { class: 'kset-rail-label', dir: 'auto' }, pg.label), pg.dot ? h('i', { class: 'new-dot', 'aria-hidden': 'true' }) : null);
  const render = () => {
    const by = new Map<string, RailPage[]>();
    for (const pg of pages) { const b = bandOf(pg.id); (by.get(b) ?? by.set(b, []).get(b)!).push(pg); }
    nav.replaceChildren(...CATEGORIES.filter((c) => by.get(c.id)?.length).map((c) => {
      const list = by.get(c.id)!;
      // (A band's pages in the table's order; an add-on's own pages after.)
      list.sort((a, b) => (c.cards.indexOf(a.id) + 1 || 999) - (c.cards.indexOf(b.id) + 1 || 999));
      const ico = h('span', { class: 'kset-category-icon', 'aria-hidden': 'true' }, glyph(c.glyph));
      const name = h('span', { class: 'kset-category-name' }, t(c.label));
      if (list.length === 1) return h('div', { class: 'kset-rail-band', 'data-band': c.id }, h('button', { type: 'button', class: 'kset-rail-category is-flat', 'data-sec': list[0].id, onclick: () => pick(list[0].id) }, ico, name, list[0].dot ? h('i', { class: 'new-dot', 'aria-hidden': 'true' }) : null));
      const open = opened.has(c.id);
      const btn = h('button', { type: 'button', class: 'kset-rail-category', id: `kset-band-btn-${c.id}`, 'aria-expanded': String(open), 'aria-controls': `kset-band-${c.id}` }, ico, name,
        list.some((p) => p.dot) ? h('i', { class: 'new-dot', 'aria-hidden': 'true' }) : null, h('span', { class: 'kset-category-caret', 'aria-hidden': 'true' }));
      const box = h('div', { class: 'kset-category-pages', id: `kset-band-${c.id}`, role: 'group', 'aria-labelledby': `kset-band-btn-${c.id}`, hidden: !open }, ...list.map(row));
      const band = h('div', { class: 'kset-rail-band', 'data-band': c.id, 'data-open': open ? '' : undefined }, btn, box);
      btn.onclick = () => {
        const on = !opened.has(c.id); if (on) opened.add(c.id); else opened.delete(c.id);
        btn.setAttribute('aria-expanded', String(on)); box.hidden = !on; band.toggleAttribute('data-open', on);
        box.classList.remove('kset-expand'); if (on) { void box.offsetWidth; box.classList.add('kset-expand'); }
      };
      return band;
    }));
  };
  const mark = (current: string, q: boolean) => {
    cur = current; searching = q;
    // (The page's band opens itself, as it is shown.)
    const b = bandOf(current); if (!q && current && !opened.has(b)) { opened.add(b); render(); }
    for (const x of Array.from(el.querySelectorAll<HTMLElement>('[data-sec]'))) { const on = !searching && x.dataset.sec === cur; x.classList.toggle('is-on', on); if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); }
    for (const x of Array.from(el.querySelectorAll<HTMLElement>('.kset-rail-band'))) x.classList.toggle('has-on', !searching && x.dataset.band === b);
  };
  return { el, draw: (p) => { pages = p; drawMe(p.some((x) => x.id === 'library')); render(); mark(cur, searching); }, mark };
}

/** Replays the page's arrival (its sections rising in, one after another) when another page is shown. */
export function cascade(card: HTMLElement | null | undefined): void {
  if (!card) return; card.classList.remove('kset-cascade'); void card.offsetWidth; card.classList.add('kset-cascade');
}
