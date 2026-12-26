import type { Work } from '../../manga/types';
import { h } from '../../ui/dom';

export function tagsTop(w: Work): HTMLElement {
  const box = h('div', { class: 'tag-row' }); void Promise.all([import('../tagTap'), import('./tagRoad')]).then(([m, r]) => { const l = r.mangaWords(w); if (l.length) box.replaceWith(m.tagRow(l)); else box.remove(); }, () => box.remove()); return box;
}
