// A phone's stream switcher (the computer's is pc/streams.ts; the same host): a tall sheet over the player — upright
// from the bottom, on its side along the end edge — with every stream the user's sources give for what plays (or for
// another episode, from the episodes sheet), as they answer. At its head the count and refresh, then the kind (both,
// direct, peer to peer) and the qualities found, as chips with their counts. Each row (56 px at least): the source's
// letter, the stream's name, its source and two lines of its text, its badges (quality, size, seeds, cached); the one
// playing first, marked «Now playing». A tap plays it in place — this player gives way and the new one takes up where
// this one was. 80 rows, then «Load more». Empty, loading and no-match states said.
import { h, icon, toast } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { sizeBadge, type StreamItem } from '../../streams/parse';
import { cachedBadge } from '../../streams/cached';
import type { Session } from '../../streams/gather';
import type { WatchTarget } from '../../streams/autoplay';
import { openMenu } from '../menu/host';
import { applyFilters, isCurrent, NO_FILTERS, PAGE, QUALITY_LABEL, type Filters } from '../pc/streamFilter';
import { streamOfBatch } from '../../streams/batch';
import type { StreamsHost } from '../pc/streams';

let keptMode: Filters['mode'] = 'both';

export function openPhoneStreams(host: StreamsHost, o: { title?: string; stack?: boolean } = {}): { close(): void } {
  let f: Filters = { ...NO_FILTERS, mode: keptMode }; let shown = PAGE; let session: Session | null = null; let w: WatchTarget | null = null;
  let off: (() => void) | null = null; let known = false; let hasDebrid = false; let gone = false;
  const sh = openMenu(o.title ?? t('scStreams'), { id: 'streams', size: 'tall', stack: o.stack, onClose: () => { gone = true; off?.(); } });
  sh.el.classList.add('kt-pst-sheet');
  const count = h('span', { class: 'kt-pst-count', dir: 'auto', role: 'status' });
  const refresh = h('button', { type: 'button', class: 'icon-btn kt-pst-refresh', 'aria-label': t('pcxSwRefresh'), title: t('pcxSwRefresh'), onclick: () => void load(true) }, icon('refresh')) as HTMLButtonElement;
  const chips = h('div', { class: 'kt-pst-chips', role: 'group', 'aria-label': t('pcxSwFilters') });
  const list = h('div', { class: 'kt-pst-list', role: 'list' });
  sh.body.append(h('div', { class: 'kt-pst-head' }, count, refresh), chips, list);

  const cachedOf = (s: StreamItem) => !!s.url || !!cachedBadge(s);
  const srcName = (s: { sourceKind: string; sourceName: string }) => (s.sourceKind === 'builtin' ? t('streamBuiltin') : s.sourceName);
  const all = (): StreamItem[] => session?.items() ?? [];
  const loading = () => !!session?.loading;
  const set = (p: Partial<Filters>) => { f = { ...f, ...p }; if (p.mode) keptMode = p.mode; shown = PAGE; draw(); };
  const chip = (on: boolean, run: () => void, label: string, n?: number) => h('button', { type: 'button', class: 'kt-pst-chip', 'aria-pressed': String(on), onclick: run },
    h('span', { dir: 'auto' }, label), n !== undefined ? h('small', { dir: 'ltr' }, localDigits(n)) : null);
  function drawChips(v: ReturnType<typeof applyFilters>) {
    if (!all().length) { chips.replaceChildren(); return; }
    chips.replaceChildren(
      ...([['both', t('pcxSwBoth')], ['direct', t('pcxSwDirect')], ['p2p', t('pcxSwP2p')]] as const).map(([m, l]) => chip(v.filters.mode === m, () => set({ mode: m }), l)),
      ...(v.quality.length > 1 ? [h('i', { class: 'kt-pst-div', 'aria-hidden': 'true' }), chip(v.filters.quality === 'all', () => set({ quality: 'all' }), t('pcxSwAny')), ...v.quality.map((q) => chip(v.filters.quality === q.id, () => set({ quality: q.id }), QUALITY_LABEL[q.id], q.count))] : []));
  }
  const badges = (s: StreamItem): HTMLElement[] => {
    const out: HTMLElement[] = []; const b = (cls: string, text: string) => out.push(h('span', { class: `kt-pst-badge ${cls}`, dir: 'ltr' }, text));
    const c = cachedBadge(s); if (c) b('cached', c.short[0] ? `⚡ ${c.short.join('+')}` : '⚡');
    if (s.resolution) b('q', s.resolution >= 2160 ? '4K' : `${s.resolution}p`);
    const sz = sizeBadge(s.size); if (sz) b('dim', localDigits(sz));
    if (s.seeders) b('dim', `↑${localDigits(s.seeders)}`);
    return out;
  };
  function row(s: StreamItem, now: boolean): HTMLElement {
    const head = s.name?.replace(/\s+/g, ' ').trim() || srcName(s); const desc = (s.title || s.description || s.release.title || '').trim();
    const live = !now && (!!s.url || !!s.infoHash);
    return h('button', { type: 'button', role: 'listitem', class: 'kt-pst-row' + (now ? ' now' : ''), disabled: !live && !now, 'aria-current': now ? 'true' : null, 'data-key': s.key,
      onclick: () => { if (now) { sh.close(); return; } if (live) choose(s); } },
      h('span', { class: 'kt-pst-logo', 'aria-hidden': 'true' }, srcName(s).slice(0, 1).toUpperCase()),
      h('span', { class: 'kt-pst-main' }, h('b', { dir: 'auto' }, head), h('small', { class: 'kt-pst-from', dir: 'auto' }, srcName(s)), desc ? h('small', { class: 'kt-pst-desc', dir: 'auto' }, desc) : null,
        h('span', { class: 'kt-pst-badges' }, ...(now ? [h('span', { class: 'kt-pst-now', dir: 'auto' }, t('pcxSwNow'))] : badges(s)))));
  }
  function choose(s: StreamItem) { if (!w || !session) return; const x = w; const ss = session; gone = true; sh.close(); host.pick(x, s, ss); }
  const state = (text: string, act?: HTMLElement | null) => list.replaceChildren(h('div', { class: 'kt-pst-empty', role: 'status' }, h('p', { dir: 'auto' }, text), act ?? null));
  const wide = (label: string, run: () => void, ic?: string) => h('button', { type: 'button', class: 'btn tonal kt-pst-wide', onclick: run }, ic ? icon(ic) : null, label);
  function draw() {
    if (gone) return;
    const items = all(); const v = applyFilters(items, f, cachedOf, hasDebrid, w?.episode !== undefined ? streamOfBatch : undefined); f = v.filters;
    const nowItem = items.find((s) => isCurrent(s, host.current)) ?? null;
    const l = nowItem ? [nowItem, ...v.list.filter((s) => s !== nowItem)] : v.list;
    refresh.disabled = loading() || !w; refresh.classList.toggle('spin', loading());
    count.textContent = !known ? t('loading') : loading() && !items.length ? t('pcxSwRefreshing') : items.length ? t('pcxSwCount', { n: localDigits(l.length) }) : t('pcxSwNone');
    drawChips(v);
    if (!known) { state(t('pcxSwLooking')); return; }
    if (!w) { state(t('pcxSwNoTitle'), host.another ? wide(t('pcxSwChooseList'), () => { gone = true; sh.close(); host.another!(); }, 'list') : null); return; }
    if (!items.length) { if (loading()) state(t('pcxSwLooking')); else if (session?.empty === 'none') state(t('pcxSwNoSources')); else if (session?.empty === 'incompatible') state(t('pcxSwIncompatible')); else state(t('pcxSwEmpty'), wide(t('pcxSwRefresh'), () => void load(true), 'refresh')); return; }
    if (!l.length) { state(t('pcxSwNoMatch'), wide(t('pcxSwReset'), () => set({ ...NO_FILTERS }), 'undo')); return; }
    const top = sh.body.scrollTop;
    list.replaceChildren(...l.slice(0, shown).map((s) => row(s, s === nowItem)));
    if (l.length > shown) list.append(wide(`${t('pcxSwLoadMore')} · ${t('pcxSwHidden', { n: localDigits(l.length - shown) })}`, () => { shown += PAGE; draw(); }));
    sh.body.scrollTop = top;
  }
  async function load(fresh: boolean) {
    try {
      if (!known) { w = await host.target().catch(() => null); known = true; }
      if (gone) return; if (!w) { draw(); return; }
      const G = await import('../../streams/gather'); off?.(); session = await G.gather(w.target, { fresh }); if (gone) return;
      off = session.subscribe(() => draw());
    } catch (e) { toast(String((e as Error).message ?? e), 'error'); known = true; }
    draw();
  }
  void import('../../debrid').then((D) => D.debridServices()).then((l) => { hasDebrid = l.length > 0; if (!gone) draw(); }).catch(() => undefined);
  draw(); void load(false);
  return { close: () => sh.close() };
}
