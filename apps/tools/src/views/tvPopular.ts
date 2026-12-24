// The empty TV & Movies search: what is popular now, series and films side by side, one grid that goes on as it is
// scrolled — there is something to open before a word is typed.
import { h } from '../ui/dom';
import { t } from '../i18n';
import * as cm from '../tv/cinemeta';
import type { TvKind, TvMeta } from '../tv/cinemeta';
import { pagedGrid } from '../ui/pagedGrid';

export function tvPopular(o: { live: () => boolean; card: (m: TvMeta) => HTMLElement }): HTMLElement {
  const KINDS: TvKind[] = ['series', 'movie']; let at: Record<TvKind, { skip: number; more: boolean }>;
  const g = pagedGrid<TvMeta>({
    live: o.live, id: (m) => m.id, card: o.card, cls: 'anime-grid kc-grid', none: () => h('p', { class: 'empty small' }, t('noResults')),
    ask: async (first) => {
      if (first) at = { series: { skip: 0, more: true }, movie: { skip: 0, more: true } };
      const want = KINDS.filter((k) => at[k].more); if (!want.length) return { items: [], more: false };
      const got = await Promise.allSettled(want.map((k) => cm.catalog(k, 'top', undefined, at[k].skip)));
      // (One of the two failing waits for the next page; both: the page is asked again.)
      if (got.every((x) => x.status === 'rejected')) throw (got[0] as PromiseRejectedResult).reason;
      const lists = got.map((x, i) => { if (x.status === 'rejected') return []; const s = at[want[i]]; s.skip += x.value.got; s.more = x.value.more && x.value.got > 0; return x.value.metas; });
      const items: TvMeta[] = []; for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) for (const l of lists) if (l[i]) items.push(l[i]);
      return { items, more: KINDS.some((k) => at[k].more) };
    },
  });
  g.load();
  return h('section', { class: 'tv-popular', 'aria-label': t('sortPopular') }, h('h3', { class: 'tse-title' }, t('sortPopular')), g.el);
}
