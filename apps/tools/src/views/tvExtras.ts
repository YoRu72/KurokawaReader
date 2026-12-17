// The title page's small extras, drawn: the neutral rating chip, the content advisory line, «Where to watch», the
// «Notify me about new episodes» switch, the season rating grid sheet and the random-episode button. Nothing here
// names a site; the data comes from the title's own record (src/tv/extras.ts).
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { alertOf, setAlert, askNotify, canNotify } from '../tv/alerts';
import { airedKeys, type GridData } from '../tv/extras';
import type { TvMeta } from '../tv/cinemeta';
import { aired } from '../tv/cinemeta';

/** «Rating 7.4»: one neutral chip. */
export const ratingChip = (value: string): HTMLElement => h('span', { class: 'chip small p14-rating', role: 'img', 'aria-label': t('ratingChip', { n: localDigits(value) }) }, t('ratingChip', { n: localDigits(value) }));
export const advisoryLine = (text: string): HTMLElement => h('p', { class: 'src p14-advisory', dir: 'auto' }, t('advisoryLine', { text: `⁨${text}⁩` }));
export const whereLine = (names: string[]): HTMLElement => h('p', { class: 'src p14-where', dir: 'auto' }, icon('apps'), t('whereToWatch', { names: names.map((n) => `⁨${n}⁩`).join(t('listSep')) }));

/** The alert switch of a title: on, it keeps the episodes known now (so only later ones are told) and asks the system
 *  for notifications once, when the first alert is turned on; under it, while on, what it tells (alertsManager.ts). */
export function alertSwitch(m: { id: string; name: string; kind: 'tv' | 'anime'; keys: () => string[]; poster?: string }, changed?: () => void): HTMLElement {
  const kinds = h('div', { class: 'alert-kinds-slot' });
  const drawKinds = () => { if (!alertOf(m.id)) { kinds.replaceChildren(); return; } void import('./alertsManager').then((x) => kinds.replaceChildren(x.alertKindRows(m.id))); };
  const input = h('input', { type: 'checkbox', role: 'switch', checked: !!alertOf(m.id), onchange: async () => {
    const on = (input as HTMLInputElement).checked;
    if (on) { setAlert({ id: m.id, kind: m.kind, name: m.name, known: m.keys(), ...(m.poster ? { poster: m.poster } : {}), open: location.hash }, true); if (!(await canNotify())) { if (!(await askNotify())) toast(t('alertDenied'), 'info', 5000); } void import('../tv/alerts').then((a) => a.startAlerts()); }
    else setAlert({ id: m.id, kind: m.kind, name: m.name }, false);
    drawKinds(); changed?.();
  } });
  drawKinds();
  return h('div', { class: 'p14-alert-box' }, h('label', { class: 'row switch-row p14-alert' }, h('span', null, t('alertSwitch'), h('small', { class: 'src' }, t('alertSwitchHint'))), input), kinds);
}
export const keysOfMeta = (m: TvMeta): string[] => airedKeys(m.videos, (v) => aired(v)).map((x) => x.key);

/** The season rating grid: a column for each season, a row for each episode number, each cell its rating on a tonal
 *  scale of the app's teal. Cells are read by a screen reader as «S2 E5: 8.1». */
export function ratingGridSheet(name: string, g: GridData): void {
  const sh = openSheet(`${name} · ${t('ratingGridTitle')}`, t('close')); sh.el.classList.add('p14-grid-sheet', 'p12-solid');
  const head = h('div', { class: 'p14-grid-row p14-grid-head', role: 'row' }, h('span', { class: 'p14-grid-ep', role: 'columnheader' }), ...g.columns.map((c) => h('span', { class: 'p14-grid-col', role: 'columnheader' }, `S${localDigits(c.season)}`)));
  const rows = g.rows.map((ep) => h('div', { class: 'p14-grid-row', role: 'row' }, h('span', { class: 'p14-grid-ep', role: 'rowheader' }, localDigits(ep)),
    ...g.columns.map((c) => { const cell = c.cells.get(ep); return cell ? h('span', { class: `p14-cell s${cell.step}`, role: 'cell', 'aria-label': `S${localDigits(c.season)} E${localDigits(ep)}: ${localDigits(cell.value.toFixed(1))}` }, localDigits(cell.value.toFixed(1))) : h('span', { class: 'p14-cell none', role: 'cell', 'aria-hidden': 'true' }); })));
  sh.body.append(h('p', { class: 'hint' }, t('ratingGridHint')), h('div', { class: 'p14-grid', role: 'table', style: { '--cols': String(g.columns.length) } }, head, ...rows));
}
