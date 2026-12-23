// A computer's stream switcher (another player's): W opens it over the picture — a dark glass backdrop, a card
// 880 px wide at most and 82 % of the height — with every stream the user's own sources (add-ons, plugins, the
// built-in torrents: streams/gather.ts) give for what plays now, as they answer; the one playing first, marked «Now
// playing». Its header: refresh (asks every source again), the count, Filters (the kind, the quality, the format, one
// source, cached only; their count on the button; Reset) and close. Each row: the source's letter, the stream's name,
// its text in two lines (Show more), its badges (quality, size, seeds, cached), the link copied by its own button; a
// press (or Enter) plays it in place — this player gives way, the new one takes up where this one was. 80 rows, then
// «Load more». Empty, loading and no-match states said; Escape closes the filters first, then the switcher. Words read
// right to left in Arabic.
import { h, toast } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { sizeBadge, type StreamItem } from '../../streams/parse';
import { cachedBadge } from '../../streams/cached';
import type { Session } from '../../streams/gather';
import type { WatchTarget } from '../../streams/autoplay';
import * as KT from '../keyTable';
import { pcIcon } from './icons';
import { pushLayer } from '../../ui/backstack';
import { closePop } from './popover';
import { applyFilters, isCurrent, NO_FILTERS, PAGE, QUALITY_LABEL, type Filters } from './streamFilter';
import { streamOfBatch } from '../../streams/batch';
import type { PlayerApi } from '../core';

export interface StreamsHost {
  /** The film or episode as the sources are asked for it; null when what plays is no known title. */
  target(): Promise<WatchTarget | null>;
  /** What plays now: its torrent and file, its address. */ current: { hash?: string; fileIdx?: number; url?: string };
  /** A stream chosen: this player gives way to it. */ pick(w: WatchTarget, s: StreamItem, session: Session): void;
  /** The page's own list of streams (no known title). */ another?: () => void;
}
// (The kind of stream is kept for the app's run, as another player keeps it; the rest starts afresh each time.)
let keptMode: Filters['mode'] = 'both';
let cur: { close(): void; root: HTMLElement } | null = null;
export const streamsOpen = (): boolean => !!cur;

/** Opens the switcher, or closes it when open. */
export function openStreams(api: PlayerApi, host: StreamsHost): void {
  if (cur?.root === api.root && api.root.isConnected) { cur.close(); return; }
  cur?.close(); closePop();
  const was = document.activeElement as HTMLElement | null;
  let f: Filters = { ...NO_FILTERS, mode: keptMode }; let shown = PAGE; let session: Session | null = null; let w: WatchTarget | null = null;
  let off: (() => void) | null = null; let known = false; let hasDebrid = false; let menuOpen = false; let gone = false;
  const dir = document.documentElement.dir || 'ltr';
  const count = h('span', { class: 'pcx-sw-count', dir: 'auto' });
  const refresh = h('button', { type: 'button', class: 'pcx-sw-sq', 'aria-label': t('pcxSwRefresh'), title: t('pcxSwRefresh'), onclick: () => void load(true) }, pcIcon('refresh', 15, 2.2)) as HTMLButtonElement;
  const fBadge = h('span', { class: 'pcx-sw-fbadge', hidden: true });
  const fBtn = h('button', { type: 'button', class: 'pcx-sw-fbtn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => setMenu(!menuOpen) }, pcIcon('sliders', 13, 2.2), h('span', null, t('pcxSwFilters')), fBadge, h('span', { class: 'pcx-sw-chev' }, pcIcon('chevronDown', 12, 2.4))) as HTMLButtonElement;
  const menu = h('div', { class: 'pcx-sw-menu', role: 'dialog', 'aria-label': t('pcxSwFilters'), hidden: true });
  const fWrap = h('div', { class: 'pcx-sw-fwrap' }, fBtn, menu);
  const closeBtn = h('button', { type: 'button', class: 'pcx-sw-sq', 'aria-label': t('close'), onclick: () => close() }, pcIcon('x', 16, 2.2));
  const body = h('div', { class: 'pcx-sw-body' });
  const card = h('div', { class: 'pcx-sw', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('scStreams'), dir },
    h('header', { class: 'pcx-sw-head' }, h('div', { class: 'pcx-sw-hl' }, refresh, count), h('div', { class: 'pcx-sw-hr' }, fWrap, closeBtn)),
    body,
    h('footer', { class: 'pcx-sw-foot' }, h('span', { class: 'pcx-sw-tip' }, pcIcon('pointerClick', 13, 2.2), h('span', { dir: 'auto' }, t('pcxSwFoot'))), h('span', { class: 'pcx-sw-tip' }, h('kbd', { class: 'pcx-kbd', dir: 'ltr' }, 'Esc'), h('span', { dir: 'auto' }, t('pcxSwEsc')))));
  const back = h('div', { class: 'pcx-sw-back', onclick: (e: Event) => { if (e.target === back) close(); } }, card);

  const cachedOf = (s: StreamItem) => !!s.url || !!cachedBadge(s);
  const srcName = (s: { sourceKind: string; sourceName: string }) => (s.sourceKind === 'builtin' ? t('streamBuiltin') : s.sourceName);
  const all = (): StreamItem[] => session?.items() ?? [];
  const loading = () => !!session?.loading;

  function setMenu(on: boolean) { menuOpen = on; menu.hidden = !on; fBtn.setAttribute('aria-expanded', String(on)); fBtn.classList.toggle('open', on); if (on) drawMenu(); }
  const set = (p: Partial<Filters>) => { f = { ...f, ...p }; if (p.mode) keptMode = p.mode; shown = PAGE; draw(); if (menuOpen) drawMenu(); };
  const chip = (on: boolean, run: () => void, ...kids: (Node | string)[]) => h('button', { type: 'button', class: 'pcx-sw-chip', 'aria-pressed': String(on), onclick: run }, ...kids);
  const num = (n: number) => h('span', { class: 'pcx-sw-n', dir: 'ltr' }, localDigits(n));
  const section = (label: string, ...kids: Node[]) => h('div', { class: 'pcx-sw-sec' }, h('div', { class: 'pcx-sw-sec-l', dir: 'auto' }, label), ...kids);
  function drawMenu() {
    const v = applyFilters(all(), f, cachedOf, hasDebrid, w?.episode !== undefined ? streamOfBatch : undefined); const items = all();
    const kids: Node[] = [
      section(t('pcxSwSources'), h('div', { class: 'pcx-sw-chips grow' }, ...([['both', t('pcxSwBoth')], ['direct', t('pcxSwDirect')], ['p2p', t('pcxSwP2p')]] as const).map(([m, l]) => chip(v.filters.mode === m, () => set({ mode: m }), l)))),
    ];
    if (v.quality.length) kids.push(section(t('pcxSwQuality'), h('div', { class: 'pcx-sw-chips' }, chip(v.filters.quality === 'all', () => set({ quality: 'all' }), t('pcxSwAny')), ...v.quality.map((o) => chip(v.filters.quality === o.id, () => set({ quality: o.id }), h('span', { dir: 'ltr' }, QUALITY_LABEL[o.id]), num(o.count))))));
    if (v.format.length) kids.push(section(t('pcxSwFormat'), h('div', { class: 'pcx-sw-chips' }, chip(v.filters.format === 'all', () => set({ format: 'all' }), t('pcxSwAny')), ...v.format.map((o) => chip(v.filters.format === o.id, () => set({ format: o.id }), h('span', { dir: 'ltr' }, o.id), num(o.count))))));
    if (v.source.length > 1) {
      const row = (on: boolean, run: () => void, name: string, n: number) => h('button', { type: 'button', class: 'pcx-sw-src' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: run }, h('span', { class: 'pcx-sw-logo sm', 'aria-hidden': 'true' }, name.slice(0, 1).toUpperCase()), h('span', { class: 'pcx-sw-src-n', dir: 'auto' }, name), num(n));
      kids.push(section(t('pcxSwSource'), h('div', { class: 'pcx-sw-srcs' }, row(v.filters.source === 'all', () => set({ source: 'all' }), t('pcxSwAllSources'), items.length),
        ...v.source.map((o) => { const s = items.find((x) => x.sourceId === o.id)!; return row(v.filters.source === o.id, () => set({ source: o.id }), srcName(s), o.count); }))));
    }
    if (hasDebrid && v.uncached > 0) {
      const on = v.filters.cachedOnly;
      kids.push(h('div', { class: 'pcx-sw-toggles' }, h('button', { type: 'button', role: 'switch', 'aria-checked': String(on), class: 'pcx-sw-toggle', onclick: () => set({ cachedOnly: !on }) },
        h('span', { class: 'pcx-sw-toggle-t' }, h('span', { dir: 'auto' }, t('pcxSwCachedOnly')), h('small', { dir: 'auto' }, t('pcxSwUncachedHidden', { n: localDigits(v.uncached) }))), h('span', { class: 'pcx-switch' }, h('i')))));
    }
    if (v.active) kids.push(h('button', { type: 'button', class: 'pcx-sw-reset', onclick: () => set({ ...NO_FILTERS }) }, pcIcon('rotateCcw', 12, 2.4), h('span', null, t('pcxSwReset'))));
    menu.replaceChildren(...kids);
  }
  const badges = (s: StreamItem): HTMLElement[] => {
    const out: HTMLElement[] = []; const b = (cls: string, text: string, title?: string) => out.push(h('span', { class: `pcx-sw-badge ${cls}`, dir: 'ltr', title: title ?? null }, text));
    const c = cachedBadge(s); if (c) b('cached', c.short[0] ? `⚡ ${c.short.join('+')}` : '⚡', t('pcxSwCached'));
    if (s.resolution) b('q', s.resolution >= 2160 ? '4K' : `${s.resolution}p`);
    const sz = sizeBadge(s.size); if (sz) b('dim', localDigits(sz));
    if (s.codec) b('dim', s.codec === 'hevc' ? 'HEVC' : s.codec === 'av1' ? 'AV1' : 'H.264');
    if (s.seeders) b('dim', `↑${localDigits(s.seeders)}`);
    return out;
  };
  const linkOf = (s: StreamItem) => s.url ?? (s.infoHash ? s.release.link : '') ?? '';
  function row(s: StreamItem, now: boolean): HTMLElement {
    const head = (s.name?.replace(/\s+/g, ' ').trim() || srcName(s)); const desc = (s.title || s.description || s.release.title || '').trim();
    const d = desc ? h('p', { class: 'pcx-sw-desc', dir: 'auto' }, desc) : null;
    const more = h('button', { type: 'button', class: 'pcx-sw-more', hidden: true, 'aria-expanded': 'false', onclick: (e: Event) => { e.stopPropagation(); const open = !d!.classList.contains('open'); d!.classList.toggle('open', open); more.setAttribute('aria-expanded', String(open)); more.firstChild!.textContent = t(open ? 'pcxSwShowLess' : 'pcxSwShowMore'); } }, h('span', null, t('pcxSwShowMore')), pcIcon('chevronDown', 12, 2.4));
    const link = linkOf(s);
    const end = h('div', { class: 'pcx-sw-end' },
      ...(now ? [h('span', { class: 'pcx-sw-now' }, h('span', { class: 'pcx-eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { dir: 'auto' }, t('pcxSwNow')))] : badges(s)),
      link ? h('button', { type: 'button', class: 'pcx-sw-copy', 'aria-label': t('copyLink'), title: t('copyLink'), onclick: (e: Event) => { e.stopPropagation(); void navigator.clipboard?.writeText(link).then(() => toast(t('copied'))).catch(() => undefined); } }, pcIcon('link', 13, 2.2)) : null);
    const live = !now && (!!s.url || !!s.infoHash);
    const el = h('li', { class: 'pcx-sw-row' + (now ? ' now' : ''), role: 'button', tabindex: live ? '0' : '-1', 'aria-disabled': live ? null : 'true', 'data-key': s.key,
      onclick: () => { if (live) choose(s); }, onkeydown: (e: KeyboardEvent) => { if (live && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(s); } } },
      h('span', { class: 'pcx-sw-logo', 'aria-hidden': 'true' }, srcName(s).slice(0, 1).toUpperCase()),
      h('div', { class: 'pcx-sw-main' }, h('p', { class: 'pcx-sw-name', dir: 'auto' }, head), h('small', { class: 'pcx-sw-from', dir: 'auto' }, srcName(s)), d, d ? more : null), end);
    return el;
  }
  function choose(s: StreamItem) { if (!w || !session) return; const x = w; const ss = session; close(false); host.pick(x, s, ss); }
  const empty = (text: string, act?: HTMLElement | null) => h('div', { class: 'pcx-sw-empty' }, h('p', { dir: 'auto' }, text), act ?? null);
  const refreshBtn = () => h('button', { type: 'button', class: 'pcx-sw-wide', onclick: () => void load(true) }, pcIcon('refresh', 14, 2.2), h('span', null, t('pcxSwRefresh')));
  function draw() {
    if (gone) return;
    const items = all(); const v = applyFilters(items, f, cachedOf, hasDebrid, w?.episode !== undefined ? streamOfBatch : undefined); f = v.filters;
    const nowItem = items.find((s) => isCurrent(s, host.current)) ?? null;
    const list = nowItem ? [nowItem, ...v.list.filter((s) => s !== nowItem)] : v.list;
    refresh.disabled = loading() || !w; refresh.classList.toggle('spin', loading());
    count.textContent = !known ? t('loading') : loading() && !items.length ? t('pcxSwRefreshing') : items.length ? t('pcxSwCount', { n: localDigits(list.length) }) : t('pcxSwNone');
    fBadge.hidden = !v.active; fBadge.textContent = localDigits(v.active); fBtn.classList.toggle('on', !!v.active); fBtn.hidden = !items.length;
    if (!known) { body.replaceChildren(empty(t('pcxSwLooking'))); return; }
    if (!w) { body.replaceChildren(empty(t('pcxSwNoTitle'), host.another ? h('button', { type: 'button', class: 'pcx-sw-wide', onclick: () => { close(); host.another!(); } }, h('span', null, t('pcxSwChooseList'))) : null)); return; }
    if (!items.length) {
      body.replaceChildren(loading() ? empty(t('pcxSwLooking')) : session?.empty === 'none' ? empty(t('pcxSwNoSources')) : session?.empty === 'incompatible' ? empty(t('pcxSwIncompatible')) : empty(t('pcxSwEmpty'), refreshBtn()));
      return;
    }
    if (!list.length) { body.replaceChildren(empty(t('pcxSwNoMatch'), h('button', { type: 'button', class: 'pcx-sw-wide', onclick: () => set({ ...NO_FILTERS }) }, pcIcon('rotateCcw', 13, 2.4), h('span', null, t('pcxSwReset'))))); return; }
    const top = body.querySelector('ul')?.scrollTop ?? 0;
    const ul = h('ul', { class: 'pcx-sw-list', role: 'list' }, ...list.slice(0, shown).map((s) => row(s, s === nowItem)));
    if (list.length > shown) ul.append(h('li', { class: 'pcx-sw-loadmore' }, h('button', { type: 'button', class: 'pcx-sw-wide', onclick: () => { shown += PAGE; draw(); } }, h('span', null, t('pcxSwLoadMore')), h('small', { dir: 'auto' }, t('pcxSwHidden', { n: localDigits(list.length - shown) })))));
    body.replaceChildren(ul); ul.scrollTop = top;
    // (Show more: only where the text runs past its two lines.)
    requestAnimationFrame(() => ul.querySelectorAll<HTMLElement>('.pcx-sw-desc').forEach((p) => { const m = p.parentElement?.querySelector<HTMLElement>('.pcx-sw-more'); if (m) m.hidden = p.scrollHeight <= p.clientHeight + 1; }));
  }
  async function load(fresh: boolean) {
    try {
      if (!known) { w = await host.target().catch(() => null); known = true; }
      if (gone) return; if (!w) { draw(); return; }
      const G = await import('../../streams/gather'); off?.(); session = await G.gather(w.target, { fresh }); if (gone) return;
      off = session.subscribe(() => { draw(); if (menuOpen) drawMenu(); });
    } catch (e) { toast(String((e as Error).message ?? e), 'error'); known = true; }
    draw();
  }
  void import('../../debrid').then((D) => D.debridServices()).then((l) => { hasDebrid = l.length > 0; if (!gone) draw(); }).catch(() => undefined);

  // (Escape: the filters first, then the switcher — caught before the player's own keys. W again closes it.)
  const onKey = (e: KeyboardEvent) => {
    if (!api.root.isConnected) { close(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (menuOpen) { setMenu(false); fBtn.focus(); } else close(); return; }
    if ((e.target as HTMLElement).closest?.('input, textarea')) return;
    if (KT.actionFor(KT.comboOf(e), KT.loadKeys()) === 'streams') { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  };
  const onDown = (e: PointerEvent) => { if (menuOpen && !fWrap.contains(e.target as Node)) setMenu(false); };
  window.addEventListener('keydown', onKey, true); window.addEventListener('pointerdown', onDown, true);
  function close(refocus = true) {
    if (gone) return; gone = true; cur = null; off?.(); unLayer(); back.remove();
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true);
    api.holdChrome(false, 'panel'); if (refocus && was?.isConnected) was.focus();
  }
  const unLayer = pushLayer({ kind: 'menu', name: 'player streams', back: () => { if (menuOpen) { setMenu(false); fBtn.focus(); } else close(); return true; }, on: () => back.isConnected });
  cur = { close: () => close(), root: api.root };
  api.root.append(back); api.holdChrome(true, 'panel'); draw(); closeBtn.focus();
  void load(false);
}
