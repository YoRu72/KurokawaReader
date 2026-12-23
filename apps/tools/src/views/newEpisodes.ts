// The home's «New episodes» row (TV and Anime): a card an episode that came out since its series was last watched (the
// last 45 days: library/cwMore.ts), its count beside the heading, «Dismiss» on each card and «Dismiss all» in the
// heading, each with Undo. Hidden while it has no card.
import { h, icon } from '../ui/dom';
import { titleMenu, itemOfHref } from '../ui/titleMenu';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { rail, continueCard } from '../ui/discover';
import { offerUndo } from '../ui/undo';
import { dismissed, dismissEps, undismissEps, type NewEp } from '../library/cwMore';

export interface NewEpsRow { el: HTMLElement; show: (items: NewEp[]) => void }
const lineOf = (x: NewEp, anime: boolean): string => (anime ? t('episodeN', { n: x.episode }) : `S${localDigits(x.season)} E${localDigits(x.episode)}${x.title ? ` · ${x.title}` : ''}`);

export function newEpisodesRow(anime = false): NewEpsRow {
  const r = rail(t('neTitle'), 'bell', { kind: 'cont', count: 3 }); r.el.hidden = true; r.el.classList.add('ne-rail'); r.el.dataset.row = 'newEps';
  const head = r.el.querySelector('.dc-head')!;
  const count = h('span', { class: 'ne-count', 'aria-hidden': 'true' });
  head.querySelector('.dc-title')?.before(count);
  let all: NewEp[] = [];
  const draw = () => {
    const off = dismissed(); const list = all.filter((x) => !off.has(x.key));
    count.textContent = localDigits(list.length); r.el.setAttribute('aria-label', `${t('neTitle')} (${localDigits(list.length)})`);
    if (!list.length) { r.el.hidden = true; return; }
    r.fill(list.map((x) => titleMenu(h('div', { class: 'ne-card', 'data-key': x.key },
      continueCard({ key: x.key, image: x.still ?? x.poster, title: x.name, line: lineOf(x, anime), onClick: () => navigate(x.href) }),
      h('button', { type: 'button', class: 'ne-x', 'aria-label': t('neDismissOne', { name: `⁨${x.name}⁩` }), title: t('neDismiss'), onclick: () => gone([x.key]) }, icon('close'))), itemOfHref(x.href, x.name, x.poster))));
  };
  const gone = (keys: string[]) => { dismissEps(keys); draw(); offerUndo(keys.length > 1 ? t('neDismissedN', { n: localDigits(keys.length) }) : t('neDismissedOne'), () => { undismissEps(keys); draw(); }); };
  head.append(h('button', { type: 'button', class: 'btn text small ne-all', 'aria-label': t('neDismissAll'), onclick: () => { const off = dismissed(); gone(all.filter((x) => !off.has(x.key)).map((x) => x.key)); } }, h('span', null, t('neDismissAll')), icon('close')));
  return { el: r.el, show: (items) => { all = [...items].sort((a, b) => b.released - a.released).slice(0, 30); draw(); } };
}
