// The home's rows, around the cards: the ‹ › arrows that turn a row by what is on screen (the computer), the keys that
// walk the cards (arrows across a row and between rows, Enter opens), the index on the right edge (one mark per row,
// the row in view marked, a click or a drag goes there), the «Search or paste link» field at the top, and the first
// row of big tiles — the user's catalogues and some genres — drawn in the app's own style (an icon and a name on a
// tinted surface).
import { h, icon, perFrame } from './dom';
import { t } from '../i18n';
import { navigate } from '../router';
import { isRepoLink } from '../manga/repoLink';

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('reduce-motion'); } catch { return false; } };
const isRtl = (el: Element) => getComputedStyle(el).direction === 'rtl';
const cardsOf = (row: Element) => [...row.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.matches('.kc:not(.kc-skel), .dc-more'));

/** Turns a row by one screen: forward, the first card cut off at the far edge comes to the near edge; back, as much. */
export function pageRow(row: HTMLElement, dir: number): void {
  const rtl = isRtl(row); const r = row.getBoundingClientRect(); const cs = getComputedStyle(row);
  const padS = parseFloat(cs.paddingInlineStart) || 0; const padE = parseFloat(cs.paddingInlineEnd) || 0;
  // (In the row's own direction: 0 at its start edge.)
  const from = (x: DOMRect) => (rtl ? { s: r.right - x.right, e: r.right - x.left } : { s: x.left - r.left, e: x.right - r.left });
  const viewS = padS, viewE = r.width - padE; const span = viewE - viewS;
  let by = dir * span;
  if (dir > 0) { const cut = cardsOf(row).map((c) => from(c.getBoundingClientRect())).find((b) => b.e > viewE + 1); if (cut) by = Math.max(1, Math.min(span, cut.s - viewS)); }
  row.scrollBy({ left: (rtl ? -1 : 1) * by, behavior: reduced() ? 'auto' : 'smooth' });
}
/** The arrows greyed at the row's ends (read on scroll, at most once a frame; nothing measured but the scroll). */
export function wireArrows(row: HTMLElement, prev: HTMLButtonElement | null, next: HTMLButtonElement | null): void {
  if (!prev || !next) return; let f = 0;
  const paint = () => { f = 0; const x = Math.abs(row.scrollLeft); const max = row.scrollWidth - row.clientWidth; prev.disabled = x < 2; next.disabled = x > max - 2; };
  const soon = () => { if (!f) f = requestAnimationFrame(paint); };
  row.addEventListener('scroll', () => { watchRow(row); soon(); }, { passive: true });
  arrowPaint.set(row, soon); watchRow(row);
}
// (One ResizeObserver for every row's arrows, for the life of the app: a row that leaves the page is let go — so the
// observer keeps no page alive — and taken up again when its page comes back (a page kept aside for a tab), at the next
// change of page or its next scroll. The rows are held weakly.)
const arrowPaint = new WeakMap<Element, () => void>(); const arrowOn = new WeakSet<Element>(); let arrowRows: WeakRef<HTMLElement>[] = [];
let arrowRo: ResizeObserver | null = null;
function watchRow(row: HTMLElement, tries = 30): void {
  if (arrowOn.has(row)) return;
  if (!arrowRo) {
    arrowRo = new ResizeObserver((es) => { for (const e of es) { if (!e.target.isConnected) { arrowRo!.unobserve(e.target); arrowOn.delete(e.target); continue; } arrowPaint.get(e.target)?.(); } });
    window.addEventListener('hashchange', () => window.setTimeout(sweepRows, 0));
  }
  if (!row.isConnected) { if (!arrowRows.some((r) => r.deref() === row)) arrowRows.push(new WeakRef(row)); if (tries > 0) requestAnimationFrame(() => watchRow(row, tries - 1)); return; }
  arrowOn.add(row); arrowRo.observe(row);
  if (!arrowRows.some((r) => r.deref() === row)) arrowRows.push(new WeakRef(row));
}
function sweepRows(): void {
  arrowRows = arrowRows.filter((r) => !!r.deref());
  for (const r of arrowRows) { const row = r.deref()!; if (row.isConnected) watchRow(row); else if (arrowOn.has(row)) { arrowRo?.unobserve(row); arrowOn.delete(row); } }
}

/** The keys of a page of rows: ← → walk a row (mirrored right-to-left), ↑ ↓ go to the card nearest above or below in the
 *  next row that has cards, Home / End the row's ends; Enter opens (the cards are buttons). */
export function rowKeys(page: HTMLElement): void {
  if (page.dataset.rowKeys) return; page.dataset.rowKeys = '1';
  page.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const card = (e.target as Element | null)?.closest?.<HTMLElement>('.kc-row > .kc, .kc-row > .dc-more'); if (!card) return;
    const row = card.parentElement as HTMLElement; const cards = cardsOf(row); const i = cards.indexOf(card); if (i < 0) return;
    const rtl = isRtl(row); let to: HTMLElement | undefined;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') to = cards[i + ((e.key === 'ArrowRight') !== rtl ? 1 : -1)];
    else if (e.key === 'Home') to = cards[0];
    else if (e.key === 'End') to = cards[cards.length - 1];
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = [...page.querySelectorAll<HTMLElement>('.kc-row')].filter((r) => !r.closest('[hidden]') && cardsOf(r).length);
      const k = rows.indexOf(row); const other = rows[k + (e.key === 'ArrowDown' ? 1 : -1)];
      if (other) { const b = card.getBoundingClientRect(); const mid = b.left + b.width / 2; let best = Infinity; for (const c of cardsOf(other)) { const cb = c.getBoundingClientRect(); const d = Math.abs(cb.left + cb.width / 2 - mid); if (d < best) { best = d; to = c; } } }
    } else return;
    e.preventDefault(); if (!to) return;
    to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  });
}

/** The scrolling box a page sits in (the view's body). */
export function scrollRootOf(el: HTMLElement): HTMLElement { let r: HTMLElement | null = el; while (r && !/(auto|scroll)/.test(getComputedStyle(r).overflowY)) r = r.parentElement; return r ?? document.scrollingElement as HTMLElement ?? document.documentElement; }

/** The index on the right edge of a page of rows (the computer only; none under 4 rows): a mark per row, the row in
 *  view marked; a click, a drag or the keys go to a row. The rows' places are measured only when the page changes size,
 *  so scrolling reads nothing but the scroll. Answers the stop. */
export function scrubber(page: HTMLElement): () => void {
  if (!document.documentElement.classList.contains('pc')) return () => undefined;
  const el = h('div', { class: 'dc-scrub', role: 'slider', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': t('homeRowsIndex'), hidden: true });
  const ticks = h('div', { class: 'dc-scrub-ticks', 'aria-hidden': 'true' }); el.append(ticks); page.append(el);
  let rails: HTMLElement[] = []; let tops: number[] = []; let cur = -1; let frame = 0; let dirty = true; let root: HTMLElement | null = null; let dragging = false;
  const measure = () => {
    root ??= scrollRootOf(page);
    rails = [...page.querySelectorAll<HTMLElement>('.dc-rail')].filter((r) => !r.closest('[hidden]') && r.offsetParent !== null);
    const rt = root.getBoundingClientRect().top - root.scrollTop; tops = rails.map((r) => r.getBoundingClientRect().top - rt);
    if (ticks.children.length !== rails.length) { ticks.replaceChildren(...rails.map(() => h('i'))); cur = -1; }
    el.hidden = rails.length < 4; el.setAttribute('aria-valuemin', '1'); el.setAttribute('aria-valuemax', String(rails.length)); el.dataset.n = String(rails.length);
    dirty = false;
  };
  const mark = (i: number) => {
    if (i === cur || i < 0) return; cur = i; [...ticks.children].forEach((x, k) => x.classList.toggle('on', k === i));
    el.setAttribute('aria-valuenow', String(i + 1)); el.setAttribute('aria-valuetext', rails[i]?.getAttribute('aria-label') ?? ''); el.dataset.at = String(i);
  };
  const follow = () => {
    frame = 0; if (dirty) measure(); if (!root || !tops.length || dragging) return;
    const y = root.scrollTop; const end = y + root.clientHeight >= root.scrollHeight - 2;
    let i = 0; for (let k = 0; k < tops.length; k++) if (tops[k] <= y + root.clientHeight * 0.3) i = k;
    mark(end ? tops.length - 1 : i);
  };
  const soon = () => { if (!frame) frame = requestAnimationFrame(follow); };
  const jump = (i: number, smooth: boolean) => { if (dirty) measure(); i = Math.max(0, Math.min(rails.length - 1, i)); if (!root || !rails[i]) return; mark(i); root.scrollTo({ top: Math.max(0, tops[i] - 12), behavior: smooth && !reduced() ? 'smooth' : 'auto' }); };
  const at = (y: number) => { const b = ticks.getBoundingClientRect(); return Math.floor(((y - b.top) / Math.max(1, b.height)) * rails.length); };
  el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); dragging = true; el.setPointerCapture(e.pointerId); el.classList.add('drag'); jump(at(e.clientY), false); });
  const drag = perFrame((y: number) => { if (dragging) jump(at(y), false); });
  el.addEventListener('pointermove', (e) => { if (dragging) drag(e.clientY); });
  const end = () => { drag.flush(); dragging = false; el.classList.remove('drag'); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => { const k = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1 }[e.key]; if (k !== undefined) { e.preventDefault(); jump(cur + k, true); } else if (e.key === 'Home') { e.preventDefault(); jump(0, true); } else if (e.key === 'End') { e.preventDefault(); jump(rails.length - 1, true); } });
  const ro = new ResizeObserver(() => { dirty = true; soon(); }); ro.observe(page);
  const mo = new MutationObserver(() => { dirty = true; soon(); }); mo.observe(page, { attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true });
  let scroller: HTMLElement | null = null;
  requestAnimationFrame(() => { root = scrollRootOf(page); scroller = root; root.addEventListener('scroll', soon, { passive: true }); soon(); });
  return () => { ro.disconnect(); mo.disconnect(); scroller?.removeEventListener('scroll', soon); el.remove(); };
}

/** What a line typed or pasted on a home leads to: an add-on's link → the sheet that installs it; a magnet, a torrent
 *  or another file link → «Add a download»; a tt link or id → the TV search (which opens its page); an AniList
 *  link → that anime; anything else → the section's search. */
export function homeGo(section: 'tv' | 'anime', raw: string): void {
  const s = raw.trim(); if (!s) return; if (linkGo(section, s)) return;
  navigate(`/${section}?tab=search&q=${encodeURIComponent(s)}`);
}
/** Only the link part: sends an add-on link, a magnet, a torrent or file link, a tt link or id and an AniList link
 *  where each belongs; answers whether it was one (a search box on a phone calls it before it searches). */
export function linkGo(section: 'tv' | 'anime', raw: string): boolean {
  const s = raw.trim(); if (!s) return false; const q = encodeURIComponent(s);
  if (/^(kurokawatools:\/\/addon\b|stremio:\/\/)/i.test(s) || (/^https:\/\//i.test(s) && /\/manifest\.json(\?|#|$)/i.test(s))) { void import('../views/addonLink').then((m) => m.addonLinkSheet(s)); return true; }
  if (isRepoLink(s)) { void import('../views/manga/addRepo').then((m) => m.addRepoSheet(s)); return true; }
  if (/^magnet:\?/i.test(s) || /^https?:\/\/\S+\.torrent(\?\S*)?$/i.test(s)) { navigate(`/add?u=${q}`); return true; }
  if (/imdb\.com\/title\/tt\d+|^tt\d{5,}$/i.test(s)) { navigate(`/tv?tab=search&q=${q}`); return true; }
  const al = /anilist\.co\/anime\/(\d+)/i.exec(s); if (al) { navigate(`/anime/${al[1]}`); return true; }
  if (/^(https?|ftp):\/\/\S+$/i.test(s)) { navigate(`/add?u=${q}`); return true; }
  void section; return false;
}
/** What the toolbar's field does, set by whichever tab is drawn (a tab that is not the results view leaves them out: Enter then goes to the results). */
export interface SearchHooks { submit?: (value: string) => void; input?: () => void; change?: () => void; esc?: () => void }
/** The «Search or paste link» field of a home's toolbar row on a computer: one field for the home and for the results view. */
export function toolbarSearch(section: 'tv' | 'anime'): { el: HTMLFormElement; input: HTMLInputElement; hooks: SearchHooks } {
  const hooks: SearchHooks = {};
  const input = h('input', { type: 'search', class: 'dc-search-input', placeholder: t('homeSearchHint'), 'aria-label': t('homeSearchHint'), dir: 'auto', enterkeyhint: 'search', autocomplete: 'off' }) as HTMLInputElement;
  input.addEventListener('input', () => hooks.input?.());
  input.addEventListener('change', () => hooks.change?.());
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && hooks.esc) { e.preventDefault(); hooks.esc(); } });
  const el = h('form', { class: 'dc-search kt-join', role: 'search', onsubmit: (e: Event) => { e.preventDefault();
    // (Nothing typed: the field takes the focus — the go button is never a dead press.)
    if (!input.value.trim()) { input.focus(); return; }
    if (hooks.submit) hooks.submit(input.value); else homeGo(section, input.value); } },
    h('span', { class: 'dc-search-ic', 'aria-hidden': 'true' }, icon('search')), input,
    h('button', { type: 'submit', class: 'icon-btn dc-search-go', 'aria-label': t('search'), title: t('search') }, icon('arrowRight'))) as HTMLFormElement;
  return { el, input, hooks };
}

/** One of the first row's big tiles: an icon and a name on a surface tinted by the name (never a warm yellow or orange). */
export interface CatTile { label: string; icon: string; sub?: string; onClick: () => void; /** the home row it goes to (its name follows a rename) */ row?: string }
export function hueNum(s: string): number { let n = 0; for (const ch of s) n = (n * 31 + ch.charCodeAt(0)) >>> 0; return 165 + (n % 170); /* teal, blue, violet, magenta: never a red-brown, orange or yellow */ }
export function catTile(x: CatTile): HTMLElement {
  return h('button', { type: 'button', class: 'dc-cat kc kc-square kc-pic', 'data-for': x.row, style: { '--dc-hue': String(hueNum(x.label)) }, onclick: x.onClick },
    h('span', { class: 'dc-cat-ic', 'aria-hidden': 'true' }, icon(x.icon)), h('span', { class: 'dc-cat-text' }, h('b', { dir: 'auto' }, x.label), x.sub ? h('small', { dir: 'auto' }, x.sub) : null));
}
/** Scrolls the page to one of its rows. */
export function goToRow(rail: HTMLElement): void { const root = scrollRootOf(rail); const top = rail.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop; root.scrollTo({ top: Math.max(0, top - 12), behavior: reduced() ? 'auto' : 'smooth' }); }
