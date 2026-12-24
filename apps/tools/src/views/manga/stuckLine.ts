// The line at the end of a list whose further page did not come (the search, somebody's page): whose it was, and «Try
// again», which asks for that very page and leaves the list as it stands. A site that wants to see its reader first gets
// the button that shows its page instead; passed, the page is asked for by itself (manga/passes.ts). It stands there only
// where nothing more comes by itself, so nobody meets it in the middle of a list that still goes on.
import { getLang, t } from '../../i18n';
import { h, icon } from '../../ui/dom';
import type { EngineErrorKind, EngineSource } from '../../manga/engine';
import { siteKeys } from '../../manga/siteCheck';
import { openSite, passSite } from './sitePage';
import { iso, num } from './ui';
import { waitingSheet } from './waitingSheet';

export interface Stuck { source: Pick<EngineSource, 'id' | 'name' | 'home'>; why: EngineErrorKind; url?: string }
export interface StuckLine { el: HTMLElement; /** `end`: nothing more comes by itself. `busy`: something is being asked. */ set(stuck: readonly Stuck[], end: boolean, busy: boolean): void }
export function stuckLine(o: { retry(ids: string[]): void; sources(): readonly EngineSource[] }): StuckLine {
  const text = h('span', { class: 'mgs-stuck-text', dir: 'auto' }), acts = h('span', { class: 'mgs-stuck-acts' }), el = h('div', { class: 'mgs-stuck', role: 'status', hidden: true }, text, acts); let again = false, drawn = '';
  const button = (label: string, ic: string, run: () => void, cls = 'tonal'): HTMLElement => h('button', { type: 'button', class: `btn ${cls} small`, onclick: run }, icon(ic), h('span', null, label));
  const names = (l: readonly Stuck[]): string => l.slice(0, 2).map((x) => iso(x.source.name)).join(t('listSep')) + (l.length > 2 ? ` +${num(l.length - 2)}` : '');
  return { el, set(stuck, end, busy) {
    // (Tapped: it stays where it is until the answer is there, so that nothing jumps under the finger.)
    again &&= busy; const l = end ? stuck : []; el.hidden = !again && !l.length; const key = again ? 'again' : `${getLang()}${l.map((x) => `|${x.source.id} ${x.why} ${x.url ?? ''}`).join('')}`; if (key === drawn) return; drawn = key;
    if (again) { text.textContent = t('loading'); acts.replaceChildren(h('span', { class: 'spinner tiny' })); return; } if (!l.length) { text.textContent = ''; acts.replaceChildren(); return; }
    const wait = l.filter((x) => x.why === 'needs-page'), rest = l.filter((x) => x.why !== 'needs-page'), shut = rest.length === 1 && rest[0].why === 'locked' ? rest[0] : null; const site = siteKeys();
    text.textContent = l.length === 1 && wait.length ? t('mwCheck', { site: iso(wait[0].source.name) }) : t('mgsStuck', { names: names(l) });
    const retry = (): void => { again = true; o.retry(rest.map((x) => x.source.id)); }; acts.replaceChildren(...[
      rest.length ? button(t('retry'), 'refresh', retry) : null, shut ? button(t('mangaSiteOpen'), 'globe', () => void openSite(shut.source, shut.url)) : null,
      wait.length === 1 ? button(t('mangaSiteOpen'), 'hand', () => void passSite(wait[0].source, wait[0].url)) : wait.length ? button(t('mgsWaiting', { n: num(new Set(wait.map((x) => site(x.url ?? x.source.home))).size) }), 'hand', () => waitingSheet(o.sources)) : null,
    ].filter((x): x is HTMLElement => !!x));
  } };
}
