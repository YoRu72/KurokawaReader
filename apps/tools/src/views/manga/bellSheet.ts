// The bell of one manga: what he is told of its new chapters (manga/bell.ts). A few rows, one of them chosen, under the
// bell of its page and in its menus; the button there says which.
import { t } from '../../i18n';
import { bellOf, setBell, type Bell } from '../../manga/bell';
import type { WorkInfo } from '../../manga/known';
import { libraryEntry } from '../../manga/library';
import { readingLangs } from '../../manga/prefs';
import type { Lang, Work } from '../../manga/types';
import { gone, notePrefs, setNotePrefs, wantAccess } from '../../notify/notify';
import { updatePrefs } from '../../manga/updates';
import { h, icon, openSheet } from '../../ui/dom';
import { noticeStyle } from '../noticeStyle';
import { isPc, langHere } from './workUi';

/** The language a manga of the library is told in by itself. */
const langOf = (w: Work, i: WorkInfo): Lang => libraryEntry(w)?.lang ?? i.lang ?? readingLangs()[0] ?? 'en';
const many = (): boolean => readingLangs().length > 1;
/** (With one language to read there is one choice less: «all» and «its own» are the same.) */
const shown = (i: WorkInfo): Bell => { const b = bellOf(i); return b === 'all' && !many() ? 'lang' : b; };
/** One word for its button: «On», «All», «Official», «Off» (the name of a language there read as a choice of language). */
export function bellName(i: WorkInfo): string { const b = shown(i); return t(b === 'none' ? 'mbNone' : b === 'official' ? 'mbOfficial' : b === 'all' ? 'mbAll' : 'mbOn'); }
/** … and in whole words: «Only in Arabic». */
export function bellSaid(w: Work, i: WorkInfo): string { const b = shown(i); return b === 'none' ? t('mbNoneLong') : b === 'official' ? t('mbOfficialLong') : b === 'all' ? t('mbAllLong') : many() ? t('mbLangIn', { lang: langHere(langOf(w, i)) }) : t('mbLangOne'); }
export const bellOn = (i: WorkInfo): boolean => bellOf(i) !== 'none';

export function bellSheet(w: Work, title: string, i: WorkInfo, done: (i: WorkInfo) => void, at?: Event): void {
  // (On a computer from the button's near edge, over the page, not back over the menu at the side.)
  const b = at && at.type !== 'contextmenu' ? (at.currentTarget as HTMLElement | null)?.getBoundingClientRect() : undefined, spot = b ? { x: document.documentElement.dir === 'rtl' ? b.right : b.left, y: b.bottom + 6 } : at;
  noticeStyle(); const sh = openSheet(t('mbTitle'), t('close'), { ...(isPc() && spot ? { at: spot } : {}), stack: !!document.querySelector('.sheet') }); sh.el.classList.add('mw-sheet', 'mb-sheet', 'p12-solid'); sh.el.querySelector('.sheet-head h3')?.append(h('small', { dir: 'auto' }, title));
  const names = readingLangs().map(langHere), now = shown(i); const rows: [Bell, string, string, string | null][] = [
    ...(many() ? [['lang', 'bell', t('mbLangIn', { lang: langHere(langOf(w, i)) }), t('mbLangNote')], ['all', 'globe', t('mbAllLong'), names.join(' · ')]] as [Bell, string, string, string][] : [['lang', 'bell', t('mbLangOne'), null]] as [Bell, string, string, null][]),
    ['official', 'shield', t('mbOfficialLong'), t('mbOfficialNote')], ['none', 'bellOff', t('mbNoneLong'), t('mbNoneNote')]];
  const pick = (b: Bell): void => {
    sh.close(); if (b === now) return; void setBell(w.key, b).then(done); if (b === 'none') void gone('chapters', w.key); else if (allOn()) void wantAccess();
  };
  const off = h('div', { class: 'mb-off', hidden: allOn() }, h('span', { class: 'grow' }, t('mbOff')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { updatePrefs.edit((p) => ({ ...p, notify: true })); setNotePrefs({ off: notePrefs().off.filter((k) => k !== 'chapters') }); off.hidden = true; void wantAccess(); } }, t('mbTurnOn')));
  sh.body.append(h('div', { class: 'mb-rows', role: 'radiogroup', 'aria-label': t('mbTitle') }, ...rows.map(([b, ic, label, sub]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(b === now), class: `dest-row mb-row${b === now ? ' on' : ''}`, 'data-bell': b, onclick: () => pick(b) },
    icon(ic), h('span', { class: 'grow mw-two' }, h('span', null, label), sub ? h('small', null, sub) : null), h('span', { class: 'mb-dot', 'aria-hidden': 'true' })))), off);
}
const allOn = (): boolean => updatePrefs.get().notify && !notePrefs().off.includes('chapters');
/** Its line in a menu: what is chosen stands at its end. */
export const bellItem = (w: Work, title: string, i: WorkInfo, done: (i: WorkInfo) => void): { icon: string; label: string; note: string; run: () => void } => ({ icon: bellOn(i) ? 'bell' : 'bellOff', label: t('mbItem'), note: bellSaid(w, i), run: () => bellSheet(w, title, i, done) });
