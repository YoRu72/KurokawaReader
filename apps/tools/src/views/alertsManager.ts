// The list of release alerts (TV & Movies → Schedule's bell, Settings → Notifications): each title with its picture,
// what it tells (new episodes, a new season), a tap to open its page and a button to remove it; the bell carries the
// number of alerts and, apart, how many told something since the list was last opened (cleared by opening it). Above them
// stands what the app told lately (notify/book.ts), so that a notice swiped away or never allowed is found here.
// Also the two switches of what one alert tells, under the title page's alert switch. Loaded only when one is shown.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { labelOf } from '../notify/words';
import { looked, onTold, press, textFor, told as toldNow, type Kind, type Rec } from '../notify/notify';
import { noticeStyle } from './notifyCard';
import { near } from './checksCard';
import { alerts, alertOf, removeAlert, setAlertKinds, seenAlerts, unseenAlerts, onAlerts, type AlertRec } from '../tv/alerts';

const summary = (a: AlertRec): string => [a.episodes !== false ? t('alertKindEpisodes') : '', a.seasons !== false ? t('alertKindSeasons') : '', a.ready ? t('rdyShort') : ''].filter(Boolean).join(' · ');
const openOf = (a: AlertRec): string => a.open?.replace(/^#/, '') || (a.kind === 'anime' ? `/anime/${a.id}` : `/tv/series/${encodeURIComponent(a.id)}`);

const GLYPH: Partial<Record<Kind, string>> = { chapters: 'book', episodes: 'tv', done: 'check', failed: 'alert', site: 'globe', lists: 'list', app: 'apps' };
const LATELY = 7 * 864e5;
/** One thing told: its page behind a tap, and for a week the buttons its notice had, until one is pressed. */
function toldRow(r: Rec, isNew: boolean, close: () => void): HTMLElement {
  const acts = r.did || Date.now() - r.at > LATELY ? [] : (r.n.acts ?? []).filter((a) => a.id !== 'later');
  return h('li', { class: `nt-item${isNew ? ' told' : ''}`, 'data-id': r.id },
    h('button', { type: 'button', class: 'alert-open', onclick: () => { close(); void press(r.id, 'open'); } },
      r.n.pic ? h('img', { src: r.n.pic, alt: '', loading: 'lazy', class: 'alert-poster', onerror: (e: Event) => (e.target as HTMLElement).replaceWith(h('span', { class: 'alert-poster none' }, icon(GLYPH[r.n.kind] ?? 'bell'))) }) : h('span', { class: 'alert-poster none' }, icon(GLYPH[r.n.kind] ?? 'bell')),
      h('span', { class: 'grow' }, h('span', { class: 'alert-name-row' }, h('span', { class: 'alert-name', dir: 'auto' }, r.n.title), isNew ? h('span', { class: 'alert-new' }, t('alertToldNew')) : null), h('small', { class: 'src nt-text' }, textFor(r)), h('small', { class: 'nt-when' }, near(r.at)))),
    acts.length ? h('div', { class: 'nt-acts' }, ...acts.map((a) => h('button', { type: 'button', class: 'btn text small', 'data-act': a.id, onclick: () => { close(); void press(r.id, a.id); } }, labelOf(a.id)))) : null);
}

/** The list, in a sheet; opening it clears the badge. */
export function alertsSheet(): void {
  const sh = openSheet(t('alertsTitle'), t('close')); sh.el.classList.add('alerts-sheet');
  noticeStyle(); const told = new Set(unseenAlerts()); seenAlerts(); const recent = toldNow().slice(0, 30), news = new Set(recent.filter((r) => r.st === 'shown').map((r) => r.id)); void looked();
  const head = (k: 'ntRecent' | 'alertsTitle'): HTMLElement => h('h4', { class: 'nt-head' }, t(k)); const lately = recent.length ? [head('ntRecent'), h('ul', { class: 'alerts-list nt-list', role: 'list' }, ...recent.map((r) => toldRow(r, news.has(r.id), () => sh.close())))] : [];
  const draw = (): void => {
    const all = alerts().slice().reverse();
    if (!all.length) { sh.body.replaceChildren(...(lately.length ? lately : [h('p', { class: 'empty small alerts-empty' }, icon('bell'), t('alertsEmpty'))])); return; }
    sh.body.replaceChildren(...lately, ...(lately.length ? [head('alertsTitle')] : []), h('ul', { class: 'alerts-list', role: 'list' }, ...all.map((a) => h('li', { class: 'alert-item' + (told.has(a.id) ? ' told' : ''), 'data-id': a.id },
      h('button', { type: 'button', class: 'alert-open', onclick: () => { sh.close(); navigate(openOf(a)); } },
        a.poster ? h('img', { src: a.poster, alt: '', loading: 'lazy', class: 'alert-poster' }) : h('span', { class: 'alert-poster none' }, icon('bell')),
        h('span', { class: 'grow' }, h('span', { class: 'alert-name-row' }, h('span', { class: 'alert-name', dir: 'auto' }, a.name), told.has(a.id) ? h('span', { class: 'alert-new' }, t('alertToldNew')) : null), h('small', { class: 'src' }, summary(a)))),
      iconButton('close', t('alertRemove'), () => { removeAlert(a.id); toast(t('alertRemoved'), 'info', 2500); draw(); })))));
  };
  draw();
}

/** The bell: «Alerts · 3» with a badge of the unseen ones; redrawn while on screen. */
export function alertsBell(): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'chip small alerts-bell', onclick: () => alertsSheet() }) as HTMLButtonElement;
  const draw = (): void => {
    const n = alerts().length; const u = unseenAlerts().length + toldNow().filter((r) => r.st === 'shown' && r.n.kind !== 'episodes').length;
    b.replaceChildren(icon('bell'), n ? `${t('alertsTitle')} · ${localDigits(n)}` : t('alertsTitle'), ...(u ? [h('span', { class: 'alerts-badge', 'aria-hidden': 'true' }, localDigits(u))] : []));
    b.setAttribute('aria-label', (n ? `${t('alertsTitle')} · ${localDigits(n)}` : t('alertsTitle')) + (u ? `, ${t('alertsUnseen', { n: localDigits(u) })}` : ''));
  };
  draw(); const again = (): void => { if (!b.isConnected) { off(); offTold(); return; } draw(); }; const off = onAlerts(again), offTold = onTold(again);
  return b;
}

/** What one alert tells: two switches; the last one on cannot be turned off (the alert's own switch does that). */
export function alertKindRows(id: string): HTMLElement {
  const box = h('div', { class: 'alert-kinds' });
  // («Only when subtitles are out: Arabic» — tv/readyAlerts.ts; off and said why while no subtitle source is installed.)
  const ready = h('div', { class: 'alert-ready' });
  void Promise.all([import('../tv/readyAlerts').then((m) => m.readyLang()), import('../subs/search').then((m) => m.subtitleSources()).catch(() => []), import('./tvFeed')]).then(([lang, srcs, F]) => {
    const a = alertOf(id); if (!a) return;
    ready.append(h('label', { class: 'row switch-row' }, h('span', null, t('rdySwitch', { lang: F.langName(lang) }), srcs.length ? null : h('small', { class: 'src' }, t('rdyNoSources'))),
      h('input', { type: 'checkbox', role: 'switch', checked: !!a.ready, disabled: !srcs.length && !a.ready, onchange: (e: Event) => setAlertKinds(id, { ready: (e.target as HTMLInputElement).checked }) })));
  }).catch(() => undefined);
  const draw = (): void => {
    const a = alertOf(id); if (!a) { box.replaceChildren(); return; }
    const ep = a.episodes !== false; const se = a.seasons !== false;
    const sw = (label: string, on: boolean, key: 'episodes' | 'seasons', last: boolean) => h('label', { class: 'row switch-row' }, h('span', null, label),
      h('input', { type: 'checkbox', role: 'switch', checked: on, disabled: on && last, onchange: (e: Event) => { setAlertKinds(id, { [key]: (e.target as HTMLInputElement).checked }); draw(); } }));
    box.replaceChildren(sw(t('alertKindEpisodesLong'), ep, 'episodes', !se), sw(t('alertKindSeasonsLong'), se, 'seasons', !ep), ready);
  };
  draw(); return box;
}
