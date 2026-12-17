// (S9) «Dual subtitles», as Harbor's settings section (dual-subtitle-section.tsx): the second language (Off, or one of
// the languages), and while one is set, where its line shows — with a small preview — and its size against the main
// line. The same rows in Settings → Player → Subtitles and in the phone's Subtitles menu; each change is live (the
// player listens for «kt-subsprefs»).
import { h, pickButton } from '../ui/dom';
import { t, getLang } from '../i18n';
import { subPrefs, setSubPrefs, clampSecondScale, type SecondPrefs } from './subPrefs';
import { LANG_ORDER, langLabel } from './langPrefs';
import { valueSlider, fmt } from '../ui/valueSlider';

/** The languages a second subtitle may be in, «Off» first. */
export function secondLangOptions(): [string, string][] {
  return [['', t('dualOff')], ...LANG_ORDER.map((c) => { const n = langLabel(c, getLang()); return [c, n.own && n.own !== n.name ? `${n.name} · ${n.own}` : n.name] as [string, string]; })];
}
export function setSecond(p: Partial<SecondPrefs>): void { setSubPrefs({ second: { ...subPrefs().second, ...p } }); window.dispatchEvent(new Event('kt-subsprefs')); }

/** The preview's second line at its own place (0–150 over the preview's height). */
const ownTop = (pos: number): string => `${Math.round(8 + Math.min(1, Math.max(0, pos) / 100) * 66)}px`;
export function dualRows(): HTMLElement {
  const box = h('div', { class: 'kt-dual', 'data-row': 'dual' });
  const draw = () => {
    const s = subPrefs().second; const on = !!s.lang.trim();
    const second = h('span', { class: 'kt-dual-2nd', style: { fontSize: `${Math.max(11, Math.round(16.5 * s.scale))}px` } }, t('dualPreviewSecond'));
    const preview = h('div', { class: 'kt-dual-preview', 'data-place': s.place, 'aria-hidden': 'true' },
      s.place !== 'above' ? h('span', { class: 'kt-dual-top', style: s.place === 'pos' ? { top: ownTop(s.pos ?? 10) } : {} }, second) : null,
      h('span', { class: 'kt-dual-bottom' }, s.place === 'above' ? second : null, h('span', { class: 'kt-dual-main' }, t('dualPreviewMain'))));
    const place = h('div', { class: 'chips kt-dual-place', role: 'group', 'aria-label': t('dualWhere') }, ...([['top', t('dualTop')], ['above', t('dualAbove')], ['pos', t('dualOwn')]] as const).map(([v, label]) =>
      h('button', { type: 'button', class: 'chip' + (s.place === v ? ' on' : ''), 'aria-pressed': String(s.place === v), 'data-place': v, onclick: () => { setSecond({ place: v, pos: v === 'pos' ? (s.pos ?? 10) : null }); draw(); } }, label)));
    const size = valueSlider({ label: t('dualSize'), min: 40, max: 140, step: 5, value: Math.round(s.scale * 100), def: 85, format: fmt.pct, cls: 'kt-vs-dualsize', onInput: (v) => { setSecond({ scale: clampSecondScale(v / 100) }); second.style.fontSize = `${Math.max(11, Math.round(16.5 * clampSecondScale(v / 100)))}px`; } });
    // (REX: a place of its own, 0 at the top to 150, mpv's secondary-sub-pos.)
    const own = s.place === 'pos' ? valueSlider({ label: t('subPosSecond'), min: 0, max: 150, step: 1, value: s.pos ?? 10, def: 10, format: fmt.pct, typed: true, cls: 'kt-vs-dualpos', onInput: (v) => { setSecond({ pos: v }); const top = preview.querySelector<HTMLElement>('.kt-dual-top'); if (top) top.style.top = ownTop(v); } }) : null;
    box.replaceChildren(
      h('h4', { class: 'kt-dual-head' }, t('dualTitle')), h('p', { class: 'hint' }, t('dualHint')),
      h('div', { class: 'row kt-dual-lang' }, h('span', null, t('dualLang'), h('small', { class: 'src' }, t('dualLangHint'))), pickButton(t('dualLang'), secondLangOptions(), s.lang, (v) => { setSecond({ lang: v }); draw(); }, t('close'))),
      ...(on ? [h('div', { class: 'kt-dual-more' }, h('div', { class: 'row kt-dual-where' }, h('span', null, t('dualWhere'), h('small', { class: 'src' }, t('dualWhereHint'))), place), ...(own ? [own.el] : []), preview, size.el)] : []));
  };
  draw(); return box;
}
