// Settings, one page at a time (views/settings.ts): a side rail of categories — the search on top, the profile in use,
// then bands that open to their pages —, each settings card one page of its band (the Player's sub-groups each a page:
// player/<sub>). On a computer the rail stays beside the page, a band with one page a plain button. On a phone the rail
// is the first page — the bands, each going into a list of its pages (one with a single page straight into it) —, and a
// page is shown on its own. A search lists its finds in the rail — pages, then settings. And the controls' few moving
// parts: the segmented choice's sliding mark, a slider's fill and value, the side menu's width. Loaded with settings.ts.
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { Strings } from '../i18n/en';
import { activeProfile, profiles } from '../library/profiles';
import { avatar } from './profilesUi';
import { fold } from '../util/arNorm';
import { fuzzyScore } from '../util/fuzzy';

/** The bands, in order: their label, their glyph, their cards. An add-on's own page (src-<id>) goes with the add-ons;
 *  a card in no band goes to System, so every card is reachable once. */
export const CATEGORIES: { id: string; label: keyof Strings; glyph: string; cards: string[] }[] = [
  { id: 'setup', label: 'setBandSetup', glyph: 'user', cards: ['general', 'library', 'sync', 'anilist'] },
  { id: 'playback', label: 'setBandPlayback', glyph: 'play', cards: ['player', 'playerprefs', 'streaming', 'episodes'] },
  { id: 'languages', label: 'setBandLanguages', glyph: 'languages', cards: ['sublangs'] },
  { id: 'addons', label: 'setBandAddons', glyph: 'puzzle', cards: ['addons', 'anime', 'animeinfo', 'manga', 'tv', 'video', 'archives', 'models'] },
  { id: 'downloads', label: 'setBandDownloads', glyph: 'download', cards: ['downloads', 'connection', 'browser', 'aria2', 'antivirus'] },
  { id: 'appearance', label: 'setBandAppearance', glyph: 'palette', cards: ['appearance', 'sounds'] },
  { id: 'devices', label: 'setBandDevices', glyph: 'keyboard', cards: ['shortcuts', 'controllers', 'screen', 'battery', 'lan'] },
  { id: 'system', label: 'setBandSystem', glyph: 'sliders', cards: ['window', 'storage', 'privacy', 'advanced'] },
  { id: 'updates', label: 'setBandUpdates', glyph: 'arrowUpCircle', cards: ['notifications', 'updates', 'backup', 'apps'] },
  { id: 'help', label: 'setBandHelp', glyph: 'help', cards: ['about'] },
];
/** A phone's first page: the bands under small captions, each with a line of what is inside. */
const PHONE_GROUPS: [keyof Strings, string[]][] = [['setCapYou', ['setup']], ['setCapPlay', ['playback', 'languages']], ['setCapSources', ['addons', 'downloads']], ['setCapLook', ['appearance', 'devices']], ['setCapSystem', ['system', 'updates', 'help']]];
const SUMMARY: Record<string, keyof Strings> = { setup: 'setSumSetup', playback: 'setSumPlayback', languages: 'setSumLanguages', addons: 'setSumAddons', downloads: 'setSumDownloads', appearance: 'setSumAppearance', devices: 'setSumDevices', system: 'setSumSystem', updates: 'setSumUpdates', help: 'setSumHelp' };
export const bandOf = (id: string): string => { const card = id.split('/')[0]; return card.startsWith('src-') ? 'addons' : CATEGORIES.find((c) => c.cards.includes(card))?.id ?? 'system'; };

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
/** A setting a search found: its name, where it lives (page › group), its page, and the jump to it. */
export interface RailHit { label: string; where: string; sec: string; go(): void }
export interface Rail { el: HTMLElement; draw(pages: RailPage[]): void; mark(current: string): void; found(q: string, hits: RailHit[]): void; first(): (() => void) | null;
  /** A phone: the band gone into ('' the list of bands). */ band(id: string): void;
  /** A band's pages, in the rail's order. */ pagesOf(band: string): RailPage[] }
/** A band's name. */
export const bandName = (id: string): string => { const c = CATEGORIES.find((x) => x.id === id); return c ? t(c.label) : t('settings'); };
const MAX_HITS = 24;

/** The rail: the search box (the view's own, moved here), the profile in use with «Manage profiles», the bands.
 *  `phone()`: the rail is a page of its own; `goBand` goes into a band of several pages. */
export function settingsRail(search: HTMLInputElement, pick: (id: string) => void, phone: () => boolean, goBand: (id: string) => void): Rail {
  const opened = new Set<string>(); let inBand = '';
  const nav = h('div', { class: 'kset-rail-nav' });
  const tools = h('div', { class: 'kset-rail-tools' }, h('label', { class: 'kset-search' }, icon('search'), search));
  const me = h('button', { type: 'button', class: 'kset-rail-me', onclick: () => pick('library') });
  const results = h('div', { class: 'kset-rail-nav kset-rail-results', role: 'list', hidden: true });
  const el = h('nav', { class: 'kset-rail', 'aria-label': t('settings') }, tools, me, nav, results);
  let pages: RailPage[] = []; let cur = ''; let firstHit: (() => void) | null = null;
  const drawMe = (has: boolean) => {
    const p = activeProfile(); if (!p || !has) { me.hidden = true; return; }
    me.hidden = false;
    const name = p.name || t('profileN', { n: localDigits(profiles().indexOf(p) + 1 || 1) });
    me.replaceChildren(avatar(p, 'kset-rail-me-avatar'), h('span', { class: 'kset-rail-me-text' }, h('span', { class: 'kset-rail-me-name', dir: 'auto' }, name),
      h('span', { class: 'kset-rail-me-link' }, t('profileManage'))));
  };
  // (A phone's rows end in a chevron, the reading direction's way.)
  const go = () => phone() ? h('span', { class: 'kset-go', 'aria-hidden': 'true' }, icon('chevronRight')) : null;
  const row = (pg: RailPage) => h('button', { type: 'button', class: 'kset-rail-row', 'data-sec': pg.id, onclick: () => pick(pg.id) },
    h('span', { class: 'kset-rail-label', dir: 'auto' }, pg.label), pg.dot ? h('i', { class: 'new-dot', 'aria-hidden': 'true' }) : null, go());
  // (A band's pages in the table's order; an add-on's own pages after.)
  const pagesOf = (b: string): RailPage[] => { const c = CATEGORIES.find((x) => x.id === b); const at = (id: string) => (c?.cards.indexOf(id.split('/')[0]) ?? -1) + 1 || 999; return pages.filter((p) => bandOf(p.id) === b).sort((x, y) => at(x.id) - at(y.id)); };
  const render = () => {
    el.classList.toggle('kset-rail-phone', phone()); el.toggleAttribute('data-in-band', phone() && !!inBand);
    if (phone() && inBand) { nav.replaceChildren(h('div', { class: 'kset-category-pages', role: 'group', 'aria-label': bandName(inBand) }, ...pagesOf(inBand).map(row))); return; }
    const bands = CATEGORIES.filter((c) => pagesOf(c.id).length).map((c) => {
      const list = pagesOf(c.id);
      const ico = h('span', { class: 'kset-category-icon', 'aria-hidden': 'true' }, glyph(c.glyph));
      const name = h('span', { class: 'kset-category-name' }, t(c.label));
      // (A phone: each band a row — its glyph, its name over its pages' names —, into its list, or its one page.)
      if (phone()) return h('div', { class: 'kset-rail-band', 'data-band': c.id }, h('button', { type: 'button', class: 'kset-rail-category is-flat', 'data-sec': list.length === 1 ? list[0].id : undefined, 'data-go-band': c.id, onclick: () => (list.length === 1 ? pick(list[0].id) : goBand(c.id)) },
        ico, h('span', { class: 'kset-rail-stack kset-category-name' }, h('span', { class: 'kset-rail-label' }, t(c.label)), h('span', { class: 'kset-rail-where', dir: 'auto' }, SUMMARY[c.id] ? t(SUMMARY[c.id]) : list.map((p) => p.label).join(t('listSep')))),
        list.some((p) => p.dot) ? h('i', { class: 'new-dot', 'aria-hidden': 'true' }) : null, go()));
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
    });
    if (!phone()) { nav.replaceChildren(...bands); return; }
    // (A phone: the bands as cards under their group's caption; a band in no group goes last, on its own.)
    const left = new Set(bands); const of = (id: string) => bands.find((b) => b.dataset.band === id);
    nav.replaceChildren(...PHONE_GROUPS.flatMap(([cap, ids]) => { const got = ids.map(of).filter((b): b is HTMLDivElement => !!b); got.forEach((b) => left.delete(b));
      return got.length ? [h('h2', { class: 'kset-phone-cap' }, t(cap)), h('div', { class: 'kset-phone-group' }, ...got)] : []; }), ...left);
  };
  const mark = (current: string) => {
    cur = current;
    // (The page's band opens itself, as it is shown — a computer's rail.)
    const b = bandOf(current); if (current && !phone() && !opened.has(b)) { opened.add(b); render(); }
    for (const x of Array.from(nav.querySelectorAll<HTMLElement>('[data-sec]'))) { const on = x.dataset.sec === cur; x.classList.toggle('is-on', on); if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); }
    for (const x of Array.from(nav.querySelectorAll<HTMLElement>('.kset-rail-band'))) x.classList.toggle('has-on', x.dataset.band === b);
  };
  // (A search: the bands make way for what it found — the pages whose name holds it, then the settings, at most 24.)
  const found = (q: string, hits: RailHit[]) => {
    nav.hidden = !!q; results.hidden = !q; firstHit = null;
    if (!q) { results.replaceChildren(); return; }
    const band = (id: string) => CATEGORIES.find((c) => c.id === bandOf(id));
    // (Ranked as the settings are — util/fuzzy.ts —: a page named so first, one found by its band's name after.)
    // (A band's summary line — «Player, streaming, …» under its name — counts as the band's name.)
    const bandWords = (id: string) => { const b = band(id); return fold(`${t(b?.label ?? 'settings')} ${b && SUMMARY[b.id] ? t(SUMMARY[b.id]) : ''}`); };
    const pg = pages.map((p) => ({ p, s: Math.max(fold(p.label).includes(q) ? Math.max(1, fuzzyScore(q, fold(p.label))) : -1, bandWords(p.id).includes(q) ? 0 : -1) }))
      .filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).map((x) => x.p);
    const kid = (label: string, where: string, sec: string, go: () => void) => h('button', { type: 'button', role: 'listitem', class: 'kset-rail-kid' + (sec === cur ? ' is-on' : ''), onclick: go },
      h('span', { class: 'kset-category-icon', 'aria-hidden': 'true' }, glyph(band(sec)?.glyph ?? 'sliders')),
      h('span', { class: 'kset-rail-stack' }, h('span', { class: 'kset-rail-label', dir: 'auto' }, label), h('span', { class: 'kset-rail-where', dir: 'auto' }, where)));
    // (One row shown once: the same setting met twice — the subtitle font's switch in two of the page's groups — listed at its
    // first place. Within one card only: two pages' settings of one name are two settings.)
    const seen = new Set<string>(); const shown = hits.filter((x) => { const k = `${x.sec.split('/')[0]}|${fold(x.label)}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, MAX_HITS);
    firstHit = pg.length ? () => pick(pg[0].id) : shown[0]?.go ?? null;
    results.replaceChildren(
      ...(pg.length || shown.length ? [] : [h('p', { class: 'kset-rail-empty' }, t('setSearchEmpty'))]),
      ...(pg.length ? [h('h2', { class: 'kset-rail-band-title' }, t('setSearchPages')), ...pg.map((p) => kid(p.label, t(band(p.id)?.label ?? 'settings'), p.id, () => pick(p.id)))] : []),
      ...(shown.length ? [h('h2', { class: 'kset-rail-band-title' + (pg.length ? ' is-spaced' : '') }, t('settings')), ...shown.map((x) => kid(x.label, x.where, x.sec, x.go))] : []));
  };
  return { el, draw: (p) => { pages = p; drawMe(p.some((x) => x.id === 'library')); render(); mark(cur); }, mark, found, first: () => firstHit,
    band: (id) => { if (id === inBand) return; inBand = id; render(); mark(cur); }, pagesOf };
}

/** The segmented choices of the page with a mark that slides to the one chosen (its own size, so a choice on a second
 *  line is reached too), and the arrow keys to move the choice (the reading direction's). Kept per choice across a
 *  redraw, so the mark slides from the old choice to the new one. */
const segWas = new Map<string, number>();
/** The thumbs' watchers: those of a group a redraw took away let go at the next. (The groups held weakly: a page left is
 *  not kept, with all its cards, until settings are opened again.) */
let segWatch: WeakRef<HTMLElement>[] = [];
const segOff = new WeakMap<HTMLElement, () => void>();
export function segThumbs(root: HTMLElement): void {
  segWatch = segWatch.filter((w) => { const seg = w.deref(); if (!seg) return false; return seg.isConnected || (segOff.get(seg)?.(), false); });
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  Array.from(root.querySelectorAll<HTMLElement>('.card .segmented')).forEach((seg, n) => {
    if (seg.classList.contains('kset-seg')) return;
    const btns = Array.from(seg.querySelectorAll<HTMLButtonElement>(':scope > button')); if (btns.length < 2) return;
    const thumb = h('span', { class: 'kset-seg-thumb', 'aria-hidden': 'true' });
    seg.classList.add('kset-seg'); seg.prepend(thumb);
    const key = `${seg.closest('.card')?.id ?? ''}:${n}`;
    const on = () => btns.findIndex((b) => b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' || b.classList.contains('on'));
    const place = (b: HTMLElement) => Object.assign(thumb.style, { left: `${b.offsetLeft}px`, top: `${b.offsetTop}px`, width: `${b.offsetWidth}px`, height: `${b.offsetHeight}px`, opacity: '1' });
    const go = () => {
      const i = on(); if (i < 0 || !btns[i].offsetWidth) { if (i < 0) thumb.style.opacity = '0'; return; }
      const was = segWas.get(key); segWas.set(key, i); const to = btns[i]; place(to);
      const from = was !== undefined && was !== i ? btns[was] : null; if (!from || reduced()) return;
      if (from.offsetTop === to.offsetTop) {
        const edge = Math.min(from.offsetLeft, to.offsetLeft); const far = Math.max(from.offsetLeft + from.offsetWidth, to.offsetLeft + to.offsetWidth);
        thumb.animate([{ left: `${from.offsetLeft}px`, width: `${from.offsetWidth}px` }, { left: `${edge}px`, width: `${far - edge}px`, offset: 0.5 }, { left: `${to.offsetLeft}px`, width: `${to.offsetWidth}px` }], { duration: 420, easing: 'ease-in-out' });
      } else thumb.animate([{ left: `${from.offsetLeft}px`, top: `${from.offsetTop}px`, width: `${from.offsetWidth}px` }, { left: `${to.offsetLeft}px`, top: `${to.offsetTop}px`, width: `${to.offsetWidth}px` }], { duration: 320, easing: 'ease-in-out' });
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(go) : null; ro?.observe(seg);
    const mo = new MutationObserver(go); mo.observe(seg, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked', 'class'] });
    segWatch.push(new WeakRef(seg)); segOff.set(seg, () => { ro?.disconnect(); mo.disconnect(); });
    // (A radio group of its own already moves with the arrows.)
    if (seg.getAttribute('role') !== 'radiogroup') seg.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const from = btns.indexOf(e.target as HTMLButtonElement); if (from < 0) return;
      const next = btns[from + ((e.key === 'ArrowRight') !== (getComputedStyle(seg).direction === 'rtl') ? 1 : -1)]; if (!next) return;
      e.preventDefault(); const at = btns.indexOf(next); next.click();
      requestAnimationFrame(() => (next.isConnected ? next : root.querySelectorAll<HTMLElement>('.card .segmented')[n]?.querySelectorAll<HTMLElement>(':scope > button')[at])?.focus());
    });
  });
}

/** A row's slider: its fill up to the value, and the value at its end (a share in per cent, else the number). */
export function sliders(root: HTMLElement): void {
  for (const r of Array.from(root.querySelectorAll<HTMLInputElement>('.card .row > input[type=range]'))) {
    if (r.classList.contains('kset-slider')) continue;
    const out = h('output', { class: 'kset-slider-value' });
    const put = () => {
      const lo = Number(r.min) || 0; const hi = r.max === '' ? 100 : Number(r.max); const v = Number(r.value);
      r.style.setProperty('--fill', `${hi > lo ? ((v - lo) / (hi - lo)) * 100 : 0}%`);
      out.textContent = lo >= 0 && hi <= 1 ? `${localDigits(Math.round(v * 100))}%` : localDigits(v);
    };
    r.classList.add('kset-slider'); r.addEventListener('input', put); put();
    r.after(h('div', { class: 'kset-slider-box' })); const box = r.nextElementSibling as HTMLElement; box.append(r, out);
  }
}

/** Settings → Appearance (a computer, the menu as a panel): the side menu slim (icons) or wide (icons and names) — the
 *  same choice as the menu's own fold button, kept in its key and shown at once. */
const RAIL_KEY = 'kt.rail.mini';
export function railWidthRow(): HTMLElement {
  let cur: 'slim' | 'wide' = 'slim'; try { cur = localStorage.getItem(RAIL_KEY) === '0' ? 'wide' : 'slim'; } catch { /* private */ }
  const opts: ['slim' | 'wide', keyof Strings][] = [['slim', 'railSlim'], ['wide', 'railWide']];
  const set = (v: 'slim' | 'wide') => {
    cur = v; try { localStorage.setItem(RAIL_KEY, v === 'wide' ? '0' : '1'); } catch { /* private */ }
    window.dispatchEvent(new Event('kt-rail'));
    for (const b of Array.from(seg.querySelectorAll<HTMLElement>('[data-rail-width]'))) { const on = b.dataset.railWidth === v; b.setAttribute('aria-checked', String(on)); b.setAttribute('aria-pressed', String(on)); b.tabIndex = on ? 0 : -1; }
  };
  const seg: HTMLElement = h('div', { class: 'segmented rail-width-seg', role: 'radiogroup', 'aria-label': t('railWidth') }, ...opts.map(([v, k]) => h('button', { type: 'button', role: 'radio', 'data-rail-width': v, 'aria-checked': String(cur === v), 'aria-pressed': String(cur === v), tabindex: cur === v ? '0' : '-1', onclick: () => set(v) }, t(k))));
  seg.addEventListener('keydown', (e: KeyboardEvent) => { if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return; e.preventDefault(); const v = cur === 'slim' ? 'wide' : 'slim'; set(v); seg.querySelector<HTMLElement>(`[data-rail-width="${v}"]`)?.focus(); });
  return h('div', { class: 'row rail-width-row' }, h('span', null, t('railWidth'), h('small', { class: 'src' }, t('railWidthHint'))), seg);
}

/** Replays the page's arrival (its sections rising in, one after another) when another page is shown. */
export function cascade(card: HTMLElement | null | undefined): void {
  if (!card) return; card.classList.remove('kset-cascade'); void card.offsetWidth; card.classList.add('kset-cascade');
}
