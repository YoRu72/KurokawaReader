// A work's own words over its card's menu, wherever the card stands: a tap opens the works that have the word, held it is
// added to the filter or left out for good (views/tagTap.ts, tagRoad.ts: read when the first menu opens).
import type { Work } from '../../manga/types';
import { h } from '../../ui/dom';

/** Its height is kept while the two files are read. */
export function tagsTop(w: Work): HTMLElement {
  const box = h('div', { class: 'tag-row' }); void Promise.all([import('../tagTap'), import('./tagRoad')]).then(([m, r]) => { const l = r.mangaWords(w); if (l.length) box.replaceWith(m.tagRow(l)); else box.remove(); }, () => box.remove()); return box;
}
