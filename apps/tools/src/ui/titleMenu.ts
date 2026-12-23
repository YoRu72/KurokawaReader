// The title menu (views/libraryUi.ts cardMenu — details, watch, add to the library, status…) on anything that stands
// for a title: right-click on a computer, press and hold on a phone. The rows and small cards that are not the big
// cards of views/libraryUi.ts withMenu (which adds the hover preview too) take it from here; its code is fetched with
// the first use.
import { onLongPress } from './dom';
import type { ColItem } from '../library/collections';

export type TitleItem = Omit<ColItem, 'added'>;
/** `item`: the title, or how it is found out (a card that knows another service's id only); null: no menu. */
export function titleMenu<T extends HTMLElement>(el: T, item: TitleItem | null | (() => Promise<TitleItem | null>)): T {
  if (!item) return el;
  onLongPress(el, (e) => { void (typeof item === 'function' ? item().catch(() => null) : Promise.resolve(item)).then((x) => { if (x) void import('../views/libraryUi').then((m) => m.cardMenu(x, e)); }); });
  el.setAttribute('aria-haspopup', 'menu'); return el;
}
export const animeItem = (x: { id: number; title: string; cover?: string | null; year?: number | null }): TitleItem => ({ kind: 'anime', id: String(x.id), name: x.title, ...(x.cover ? { poster: x.cover } : {}), ...(x.year ? { year: String(x.year) } : {}) });
/** The title an address of the app opens (null: not a title's page). */
export function itemOfHref(href: string, name: string, poster?: string | null): TitleItem | null {
  const a = /^#?\/anime\/(\d+)/.exec(href); if (a) return animeItem({ id: Number(a[1]), title: name, cover: poster });
  const v = /^#?\/tv\/(movie|series)\/([^/?#]+)/.exec(href); return v ? { kind: 'tv', id: decodeURIComponent(v[2]), type: v[1] as 'movie' | 'series', name, ...(poster ? { poster } : {}) } : null;
}
