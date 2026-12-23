// The extensions a manga search is asked of, chosen one by one: thousands, so they are found by name or by language, and
// only as many rows as were scrolled to are in the page. Each tap is told at once.
import { langName } from './chosen';
import { h, icon, iconButton, openSheet } from '../../ui/dom';
import { t } from '../../i18n';
import type { EngineSource } from '../../manga/engine';
import { readingLangs } from '../../manga/prefs';
import { plain } from '../../manga/tags';

const PAGE = 60;
export function pickSources(all: readonly EngineSource[], chosen: readonly string[], change: (ids: string[]) => void): void {
  const on = new Set(chosen); const first = new Set(chosen); const mine = readingLangs().map((l) => l.split('-')[0]); const lang = (s: EngineSource) => (s.lang === 'all' ? t('mfAnyLang') : langName(s.lang));
  const place = (s: EngineSource) => (first.has(s.id) ? -1 : ((i) => (i < 0 ? (s.lang === 'all' ? mine.length : 99) : i))(mine.indexOf(s.lang.split('-')[0])));
  const list = all.filter((s) => s.supported).map((s) => ({ s, at: place(s), hay: `${plain(s.name)} ${plain(lang(s))} ${s.lang}` })).sort((a, b) => a.at - b.at || a.s.name.localeCompare(b.s.name));
  let seen: IntersectionObserver | null = null; const sh = openSheet(t('mfExt'), t('close'), { stack: true, onClose: () => seen?.disconnect() }); sh.el.classList.add('mf-sheet');
  const input = h('input', { type: 'text', placeholder: t('mfExtFind'), 'aria-label': t('mfExtFind'), enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false', dir: 'auto' }) as HTMLInputElement;
  const x = iconButton('close', t('tagFieldClear'), () => { input.value = ''; draw(); input.focus(); }); const rows = h('div', { class: 'mf-srcs', role: 'group', 'aria-label': t('mfExt') }); const end = h('div', { class: 'mf-end' }); const none = h('p', { class: 'mf-hint' }, t('mfExtNone'));
  const rowOf = (s: EngineSource) => { const b = h('button', { type: 'button', class: 'mf-src', 'data-id': s.id, onclick: () => { if (on.has(s.id)) on.delete(s.id); else on.add(s.id); paint(); change([...on]); } }, h('span', { class: 'grow' }, h('span', { class: 'mf-n', dir: 'auto' }, s.name), h('small', null, lang(s))), h('span', { class: 'mf-tick' }, icon('check'))); const paint = () => b.setAttribute('aria-pressed', String(on.has(s.id))); paint(); return b; };
  let hits = list; let shown = 0; // (Page after page until they reach below what is in sight: on a tall screen one is not enough.)
  const more = () => { while (shown < hits.length) { rows.append(...hits.slice(shown, shown + PAGE).map((y) => rowOf(y.s))); shown += PAGE; if (end.getBoundingClientRect().top > sh.body.getBoundingClientRect().bottom + 600) return; } };
  const draw = () => { const words = plain(input.value).split(' ').filter(Boolean); x.hidden = !input.value; hits = words.length ? list.filter((y) => words.every((w) => y.hay.includes(w))) : list; shown = 0; rows.replaceChildren(); none.hidden = !!hits.length; more(); sh.body.scrollTop = 0; };
  input.addEventListener('input', draw); seen = new IntersectionObserver((e) => { if (e.some((y) => y.isIntersecting)) more(); }, { root: sh.body, rootMargin: '600px' }); seen.observe(end);
  sh.body.append(h('div', { class: 'mf-field' }, icon('search'), input, x), rows, none, end); draw();
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => sh.close() }, t('done')));
}
