// «Where was I»: a series opened two weeks or more after its last episode shows a short card above its episodes — the
// pictures and the last lines of the episode it was left at (library/recap.ts). Put away with its X; not shown when
// nothing of it is known, nor when there is nothing left to watch.
import { h, icon, iconButton } from '../ui/dom';
import { t } from '../i18n';
import { history } from '../player/prefs';
import { epLabel } from './epLabel';
import { agoText } from './epList';
import { recapDue, recapShow, recapOf, keepRecap, type Recap } from '../library/recap';
import css from '../styles/recap.css' with { type: 'text' };

/** The card's place on the page (empty until known). `more`: whether episodes are left; `none`: there will be no card. */
export function recapSlot(of: { anilistId?: number; imdbId?: string }, o: { more: (r: Recap) => boolean; none: () => void }): HTMLElement {
  const el = h('div', { class: 'rcp-slot', hidden: true }); const show = recapShow(of); if (!show || !recapDue(history(), show)) return el;
  // (While it is waited for, the page does not scroll by itself to the next episode, past the card: epList.ts.)
  el.classList.add('due'); const no = () => { el.classList.remove('due'); el.replaceChildren(); el.hidden = true; };
  void recapOf(show).then((r) => { if (!r || r.off || !o.more(r)) { no(); o.none(); return; } if (!document.getElementById('rcp-css')) document.head.append(h('style', { id: 'rcp-css' }, css as string)); el.replaceChildren(card(r, no)); el.hidden = false; });
  return el;
}
function card(r: Recap, gone: () => void): HTMLElement {
  const again = h('button', { type: 'button', class: 'btn text small rcp-play', hidden: true }, icon('play'), t('rcpPlay'));
  void import('../local/onDevice').then(async (D) => { const e = (await D.onDevice({ quick: true })).find((x) => x.show === r.show && x.episode === r.episode && (x.kind === 'anime' || x.season === r.season) || x.path === r.path); if (!e) return; again.hidden = false; again.onclick = () => void D.playDev(e, Math.max(0, r.t - 180)); }).catch(() => undefined);
  return h('section', { class: 'card rcp-card', 'aria-label': t('rcpTitle') },
    h('div', { class: 'rcp-head' }, h('div', { class: 'grow' }, h('h3', null, t('rcpTitle')), h('small', null, [epLabel({ kind: r.show.startsWith('tv:') ? 'tv' : 'anime', season: r.season, episode: r.episode }), agoText(r.at)].filter(Boolean).join(' · '))),
      iconButton('close', t('dismiss'), () => { void keepRecap({ ...r, off: true }); gone(); })),
    r.pics.length ? h('div', { class: 'rcp-pics', style: { '--n': String(r.pics.length) } }, ...r.pics.map((u) => h('img', { src: u, alt: '' }))) : null,
    r.lines.length ? h('div', { class: 'rcp-lines' }, ...r.lines.map((x) => h('p', { dir: 'auto' }, x))) : null, again);
}
