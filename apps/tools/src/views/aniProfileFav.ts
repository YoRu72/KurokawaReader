// A profile's favourites (anime, characters, staff, studios — one's own put in order by dragging, by Alt+↑ / Alt+↓ on a
// focused tile, or from its menu, and taken out) and its statistics: totals, the score distribution, the formats, the
// release years and the genres — charts in plain CSS and SVG.
import { h, icon, openSheet, toast, fadeIn } from '../ui/dom';
import { titleMenu, animeItem } from '../ui/titleMenu';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { openExternal } from '../native';
import * as P from '../anime/alProfile';
import { keep } from '../anime/listCache';
import { cover, ava, bidi, num, type Ctx } from './aniProfileUi';
import { fmtFormat } from './anime';

type Kind = 'anime' | 'character' | 'staff' | 'studio';
const GROUPS: [Kind, keyof P.Favs, 'apAnime'][] = [['anime', 'anime', 'apAnime'], ['character', 'characters', 'apCharacters' as 'apAnime'], ['staff', 'staff', 'apStaff' as 'apAnime'], ['studio', 'studios', 'apStudios' as 'apAnime']];
const SITE: Record<Kind, string> = { anime: 'anime', character: 'character', staff: 'staff', studio: 'studio' };

export function favSection(c: Ctx, host: HTMLElement): void {
  const u = c.user; const own = c.me;
  const save = () => keep(P.userKey(own ? undefined : u.name), u);
  // (Every group shown, an empty one as a dashed note, as the approved pictures have it.)
  const groups = GROUPS;
  if (!GROUPS.some(([, k]) => u.favs[k].length)) { host.replaceChildren(h('p', { class: 'ap-empty' }, t('apNoFavourites'))); return; }
  const draw = () => host.replaceChildren(h('div', { class: 'apf' + (c.pc ? ' pc' : '') }, ...groups.map(([kind, key, title]) => group(kind, key, t(title)))));
  const group = (kind: Kind, key: keyof P.Favs, title: string): HTMLElement => {
    const items = u.favs[key];
    const grid = h('div', { class: `apf-grid apf-${kind}`, role: 'list', 'aria-label': title });
    const commit = () => { save(); void P.change({ k: 'order', kind, ids: items.map((x) => x.id) }).then((r) => toast(r.sent ? t('apOrderSaved') : t('apKeptForLater')), (e) => toast(String((e as Error)?.message ?? e), 'error')); };
    const move = (i: number, to: number) => { if (to < 0 || to >= items.length || to === i) return; const [x] = items.splice(i, 1); items.splice(to, 0, x); fill(); (grid.children[to]?.querySelector('button') as HTMLElement | null)?.focus(); commit(); };
    const remove = (i: number) => { const [x] = items.splice(i, 1); fill(); save(); void P.change({ k: 'fav', kind, id: x.id, on: false }).then((r) => { if (!r.sent) toast(t('apKeptForLater')); }, (e) => { items.splice(i, 0, x); fill(); toast(String((e as Error)?.message ?? e), 'error'); }); };
    const menu = (i: number, e: Event) => {
      const sh = openSheet(items[i].name, t('close'), { at: e, menu: true }); sh.el.classList.add('ap-panel');
      const row = (ic: string, l: string, f: () => void, off = false) => h('button', { type: 'button', class: 'ap-qm-row', disabled: off, onclick: () => { sh.close(); f(); } }, icon(ic), h('span', null, l));
      const rtl = document.documentElement.dir === 'rtl';
      sh.body.append(h('div', { class: 'ap-qm', role: 'menu' }, row(rtl ? 'chevronRight' : 'chevronLeft', t('apMoveEarlier'), () => move(i, i - 1), i === 0), row(rtl ? 'chevronLeft' : 'chevronRight', t('apMoveLater'), () => move(i, i + 1), i === items.length - 1), row('heart', t('apRemoveFav'), () => remove(i))));
    };
    const openIt = (x: P.Img) => (kind === 'anime' ? navigate(`/anime/${x.id}`) : kind === 'studio' ? navigate(`/anime/studio/${x.id}?name=${encodeURIComponent(x.name)}`) : void openExternal(`https://anilist.co/${SITE[kind]}/${x.id}`));
    const tile = (x: P.Img, i: number) => {
      const pic = kind === 'anime' ? cover(x) : kind === 'studio' ? studioPic(x) : ava({ name: x.name, avatar: x.image }, 'apf-round');
      // (Names in their own direction on the element that cuts them: a Latin name in an Arabic page loses its end, not its start.)
    // (A studio: its name over its picture, as the studio's own page has it — not a second name under it.)
      const b = h('button', { type: 'button', class: 'apf-tile', 'aria-label': x.role ? `${x.name}, ${x.role}` : x.name, onclick: () => openIt(x) }, pic, kind === 'studio' ? null : h('span', { class: 'apf-name', dir: 'auto' }, x.name), x.role ? h('small', { dir: 'auto' }, x.role) : null);
      if (own) {
        b.setAttribute('aria-roledescription', t('apDragReorder'));
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); menu(i, e); });
        // (Alt+↑ / Alt+↓ as every reorderable list of the app — Alt+← is the browser's Back.)
        b.addEventListener('keydown', (e) => { if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault(); move(i, i + (e.key === 'ArrowDown' ? 1 : -1)); });
        dragTile(b, grid, i, (to) => move(i, to), (e) => menu(i, e));
      } else if (kind === 'anime') titleMenu(b, animeItem({ id: x.id, title: x.name, cover: x.image }));
      return h('div', { role: 'listitem', class: 'apf-item' }, b);
    };
    const fill = () => grid.replaceChildren(...items.map(tile));
    fill();
    const none = !items.length;
    const empty = none ? h('div', { class: 'apf-none' }, icon('heart'), h('div', null, h('b', null, t(({ anime: 'apNoFavAnime', character: 'apNoFavChars', staff: 'apNoFavStaff', studio: 'apNoFavStudios' } as const)[kind])), own ? h('small', null, t('apNoFavHint')) : null)) : null;
    return h('section', { class: 'apf-group ap-block' }, h('div', { class: 'ap-block-h' }, h('h2', null, title), own && items.length > 1 ? h('span', { class: 'hint' }, t('apDragReorder')) : null), none ? empty : grid);
  };
  draw();
}
/** A studio's card: its best known show's picture under a shade, its name at the foot toward the end; no picture — the name on a plain surface. */
function studioPic(x: P.Img): HTMLElement {
  const card = h('span', { class: 'apf-stile' + (x.image ? ' has-pic' : ''), 'aria-hidden': 'true', style: x.color ? { '--cover-color': x.color } : undefined },
    x.image ? h('img', { class: 'fade', src: x.image, alt: '', loading: 'lazy', decoding: 'async', onload: fadeIn, onerror: (e: Event) => { (e.target as HTMLElement).remove(); card.classList.remove('has-pic'); } }) : null,
    h('span', { class: 'apf-sname', dir: 'auto' }, x.name));
  return card;
}
/** A tile dragged to another place: a mouse at once, a finger after a short hold (held and let go without moving: its menu). */
function dragTile(b: HTMLElement, grid: HTMLElement, i: number, to: (j: number) => void, menu: (e: Event) => void): void {
  let on = false, x0 = 0, y0 = 0, timer = 0, pid = -1, over = -1, moved = false;
  const others = () => [...grid.children] as HTMLElement[];
  const end = (e: PointerEvent) => {
    window.clearTimeout(timer); timer = 0; if (pid !== e.pointerId) return; pid = -1;
    if (!on) return; on = false; b.classList.remove('dragging'); b.style.transform = ''; for (const o of others()) o.classList.remove('drop-before', 'drop-after');
    if (moved && over >= 0 && over !== i) { e.preventDefault(); suppress(b); to(over); } else if (!moved && e.pointerType !== 'mouse') { suppress(b); menu(e); }
  };
  b.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; pid = e.pointerId; x0 = e.clientX; y0 = e.clientY; moved = false; over = -1;
    if (e.pointerType !== 'mouse') timer = window.setTimeout(() => { on = true; b.classList.add('dragging'); try { navigator.vibrate?.(12); b.setPointerCapture(pid); } catch { /* none */ } }, 380);
  });
  b.addEventListener('pointermove', (e) => {
    if (pid !== e.pointerId) return; const d = Math.hypot(e.clientX - x0, e.clientY - y0);
    if (!on) { if (e.pointerType === 'mouse' && d > 6) { on = true; b.classList.add('dragging'); try { b.setPointerCapture(pid); } catch { /* none */ } } else { if (d > 10) { window.clearTimeout(timer); timer = 0; } return; } }
    e.preventDefault(); moved = true; b.style.transform = `translate(${e.clientX - x0}px, ${e.clientY - y0}px)`;
    const el = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest('.apf-item')).find((x) => x && x.parentElement === grid && !x.contains(b)) as HTMLElement | undefined;
    for (const o of others()) o.classList.remove('drop-before', 'drop-after');
    if (el) { over = others().indexOf(el); el.classList.add(over < i ? 'drop-before' : 'drop-after'); }
  });
  b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
  b.addEventListener('touchmove', (e) => { if (on) e.preventDefault(); }, { passive: false });
}
const suppress = (b: HTMLElement) => b.addEventListener('click', (e) => { e.stopImmediatePropagation(); e.preventDefault(); }, { capture: true, once: true });

/* ---------------------------------------------------------------- statistics */
const dh = (min: number) => t('apDaysHours', { d: Math.floor(min / 1440), h: Math.floor((min % 1440) / 60) });
const pct = (n: number, all: number) => `${Math.round((n / (all || 1)) * 100)}%`;
export function statsSection(c: Ctx, host: HTMLElement): void {
  const s = c.user.stats; const f = P.myFormat();
  if (!s.count) { host.replaceChildren(h('p', { class: 'ap-empty' }, t('apNoStats'))); return; }
  const tile = (n: string, l: string) => h('div', { class: 'ap-fig' }, h('b', null, n), h('small', null, l));
  const totals = h('div', { class: 'aps-totals' }, tile(num(s.count), t('apTitles')), tile(num(s.episodes), t('apEpisodes')), tile(localDigits((s.minutes / 1440).toFixed(1)), t('apDaysWatched')), tile(P.mean100(s.mean, f), t('apMeanScore')), tile(localDigits((f === 'POINT_100' ? s.sd : s.sd / 10).toFixed(1)), t('apStdDev')));
  // (Scores on AniList's 10-100 scale, drawn as 1-10.)
  const sc = Array.from({ length: 10 }, (_, i) => s.scores.filter((x) => Math.ceil(x.score / 10) === i + 1).reduce((a, x) => a + x.count, 0)); const top = Math.max(1, ...sc);
  const dist = h('div', { class: 'aps-card' }, h('div', { class: 'ap-block-h' }, h('h2', null, t('apScoreDist')), h('span', { class: 'hint' }, P.mean100(s.mean, f))),
    h('div', { class: 'aps-bars', role: 'img', 'aria-label': sc.map((n, i) => `${i + 1}: ${n}`).join(', ') }, ...sc.map((n, i) => h('div', { class: 'aps-bar' }, h('i', { style: { height: `${Math.max(3, (n / top) * 100)}%` }, title: localDigits(n) }), h('small', null, localDigits(i + 1))))));
  const allF = s.formats.reduce((a, x) => a + x.count, 0);
  const formats = h('div', { class: 'aps-card' }, h('div', { class: 'ap-block-h' }, h('h2', null, t('apFormats'))),
    h('div', { class: 'ap-genres' }, h('div', { class: 'bar', role: 'img', 'aria-label': s.formats.map((x) => `${fmtFormat(x.format)} ${pct(x.count, allF)}`).join(', ') }, ...s.formats.map((x, i) => h('i', { class: `ap-c${i % 6}`, style: { flex: String(x.count) } }))),
      h('div', { class: 'ap-legend' }, ...s.formats.slice(0, 6).map((x, i) => h('span', null, h('i', { class: `ap-c${i % 6}` }), fmtFormat(x.format), h('b', null, localDigits(pct(x.count, allF))))))));
  const yrs = [...s.years].sort((a, b) => a.year - b.year).slice(-16); const ytop = Math.max(1, ...yrs.map((y) => y.count));
  const years = c.pc && yrs.length ? h('div', { class: 'aps-card' }, h('div', { class: 'ap-block-h' }, h('h2', null, t('apReleaseYears'))),
    svgBars(yrs.map((y) => y.count), ytop, yrs.map((y) => `'${String(y.year).slice(2)}`), yrs.map((y) => `${y.year}: ${y.count}`).join(', '))) : null;
  type GK = 'count' | 'mean' | 'minutes'; let gk: GK = 'count';
  const gHost = h('div', { class: 'aps-card' });
  const genres = () => {
    const rows = [...s.genres].sort((a, b) => b[gk] - a[gk]); const gmax = Math.max(1, ...s.genres.map((g) => g.count));
    const th = (k: GK, l: string) => h('th', { scope: 'col', 'aria-sort': gk === k ? 'descending' : 'none' }, h('button', { type: 'button', onclick: () => { gk = k; genres(); } }, l, gk === k ? icon('arrowDown') : null));
    gHost.replaceChildren(h('table', { class: 'apl-table aps-genres' }, h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'ti' }, t('apGenreCol')), th('count', t('apCount')), th('mean', t('apMean')), th('minutes', t('apTime')))),
      h('tbody', null, ...rows.map((g, i) => h('tr', null, h('td', { class: 'ti' }, h('span', { class: 'aps-g' }, h('i', { class: i < 6 ? `ap-c${i}` : 'ap-c5', style: { width: `${Math.max(12, (g.count / gmax) * 240)}px` } }), bidi(g.genre))), h('td', null, num(g.count)), h('td', null, P.mean100(g.mean, f)), h('td', null, dh(g.minutes)))))));
  };
  genres();
  host.replaceChildren(h('div', { class: 'aps' + (c.pc ? ' pc' : '') }, totals, h('div', { class: 'aps-charts' }, dist, formats, years), gHost));
}
/** Bars as one SVG (the release years). */
function svgBars(vals: number[], top: number, labels: string[], label: string): SVGElement {
  const W = 320, H = 120, bw = W / vals.length; const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H + 16}`); svg.setAttribute('class', 'aps-svg'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
  const rtl = document.documentElement.dir === 'rtl';
  vals.forEach((v, j) => {
    const i = rtl ? vals.length - 1 - j : j;
    const hh = Math.max(2, (v / top) * H); void i; const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', String(i * bw + bw * 0.18)); r.setAttribute('y', String(H - hh)); r.setAttribute('width', String(bw * 0.64)); r.setAttribute('height', String(hh)); r.setAttribute('rx', '2'); svg.append(r);
    if (j % 2 === 0) { const tx = document.createElementNS(ns, 'text'); tx.setAttribute('x', String(i * bw + bw / 2)); tx.setAttribute('y', String(H + 13)); tx.setAttribute('text-anchor', 'middle'); tx.textContent = labels[j]; svg.append(tx); }
  });
  return svg;
}
