// How manga chapters are downloaded, from the downloads menu and from the section's settings: how many at once and over
// which network, and what is downloaded and deleted by itself (manga/jobHabits.ts).
import { h, icon, openSheet, pickSheet } from '../ui/dom';
import { t, getLang, localDigits } from '../i18n';
import { nativePlatform } from '../native';
import { categories } from '../manga/library';
import { AFTER, AHEAD_BY, habits, type Habits } from '../manga/jobHabits';
import { AT_ONCE, jobPrefs, setJobPrefs } from '../manga/jobs';
import { stagesCss } from './stagesCss';

const text = (label: string, hint?: string): HTMLElement => h('span', { class: 'grow' }, h('span', null, label), hint ? h('small', null, hint) : null);
const sw = (id: string, label: string, hint: string | undefined, on: boolean, set: (v: boolean) => void): HTMLElement => h('label', { class: 'row switch-row' }, text(label, hint), h('input', { type: 'checkbox', role: 'switch', checked: on, 'data-set': id, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
/** What is chosen now, read beside its name; a tap opens the choices. */
const pick = (id: string, label: string, hint: string, by: readonly number[], say: (n: number) => string, now: number, set: (n: number) => void): HTMLElement =>
  h('button', { type: 'button', class: 'row-btn', 'data-set': id, 'aria-haspopup': 'dialog', onclick: (e: Event) => pickSheet(label, by.map((n) => [String(n), say(n)] as [string, string]), String(now), (v) => set(Number(v)), t('close'), e) }, text(label, hint), h('span', { class: 'stg-now' + (now ? ' on' : '') }, say(now)), icon('chevronDown'));
const after = (n: number): string => (n === 0 ? t('stgNever') : n === 1 ? t('stgAtLeave') : n === 2 ? t('stgKeep1') : n === 3 ? t('stgKeep2') : t('stgKeepN', { n: localDigits(n - 1) }));
const ahead = (n: number): string => (n ? t('stgNextN', { n: localDigits(n) }) : t('stgNever'));

/** The categories this holds for, each with its switch. */
function catsSheet(title: string, get: () => string[], set: (out: string[]) => void, done: () => void, at: Event): void {
  const sh = openSheet(title, t('close'), { stack: true, onClose: done, at }); sh.el.classList.add('stg-options');
  for (const c of [...categories(), { id: '', name: t('mlNoCat') }]) sh.body.append(h('label', { class: 'row switch-row' }, h('span', { class: 'grow' }, h('bdi', null, c.name)), h('input', { type: 'checkbox', role: 'switch', checked: !get().includes(c.id), 'data-cat': c.id, onchange: (e: Event) => { const l = get().filter((x) => x !== c.id); set((e.target as HTMLInputElement).checked ? l : [...l, c.id]); } })));
}

/** One line for the settings: what is on. */
export function downloadsLine(): string {
  const p = jobPrefs(), h0 = habits.get(); return [t('stgAtOnceN', { n: localDigits(p.atOnce) }), ...(p.wifiOnly && nativePlatform() !== 'desktop' ? [t('wifiOnly')] : []), ...(h0.fresh ? [t('stgFresh')] : []), ...(h0.after || h0.marked ? [t('stgDelRead')] : [])].join(' · ');
}
export function openDownloadOptions(at?: Event, onClose?: () => void): void {
  stagesCss(); const sh = openSheet(t('stgOptions'), t('close'), { ...(at ? { at } : {}), ...(onClose ? { onClose } : {}) }); sh.el.classList.add('stg-options'); const box = h('div', { class: 'stg-set' }); sh.body.append(box);
  let more = habits.get().marked || !!habits.get().keepOf.length;   // (What is on is in sight.)
  const put = (x: Partial<Habits>): void => { habits.edit((o) => ({ ...o, ...x })); draw(); };
  const cats = (id: string, title: string, out: 'freshOut' | 'keepOf'): HTMLElement | null => {
    const all = categories(); if (!all.length) return null; const off = habits.get()[out], names = all.filter((c) => !off.includes(c.id)).map((c) => c.name).concat(off.includes('') ? [] : [t('mlNoCat')]);
    const line = names.length > all.length ? t('stgAllCats') : names.length ? `${names.slice(0, 3).map((x) => `\u2068${x}\u2069`).join(getLang() === 'ar' ? '، ' : ', ')}${names.length > 3 ? ` +${localDigits(names.length - 3)}` : ''}` : t('stgNoCats');
    return h('button', { type: 'button', class: 'row-btn', 'data-set': id, 'aria-haspopup': 'dialog', onclick: (e: Event) => catsSheet(title, () => habits.get()[out], (v) => { habits.edit((o) => ({ ...o, [out]: v })); }, draw, e) }, text(t('mlCats'), line), icon('chevronRight'));
  };
  function draw(): void {
    const p = jobPrefs(), o = habits.get(), was = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-set]')?.dataset.set;
    const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': t('stgAtOnce') }, ...AT_ONCE.map((n) => h('button', { type: 'button', role: 'radio', 'data-set': `once${n}`, 'aria-pressed': String(p.atOnce === n), 'aria-checked': String(p.atOnce === n), onclick: () => { void setJobPrefs({ atOnce: n }); draw(); } }, localDigits(n))));
    box.replaceChildren(...[
      h('div', { class: 'stg-field' }, h('span', null, t('stgAtOnce')), seg),
      nativePlatform() === 'desktop' ? null : sw('wifi', t('wifiOnly'), t('stgWifiHint'), p.wifiOnly, (v) => { void setJobPrefs({ wifiOnly: v }); }),
      h('h4', { class: 'stg-h' }, t('stgBySelf')),
      sw('fresh', t('stgFresh'), t('stgFreshHint'), o.fresh, (v) => put({ fresh: v })), o.fresh ? cats('freshCats', t('stgFresh'), 'freshOut') : null,
      pick('ahead', t('stgAhead'), t('stgAheadHint'), AHEAD_BY, ahead, o.ahead, (n) => put({ ahead: n as Habits['ahead'] })),
      h('h4', { class: 'stg-h' }, t('stgGoSelf')),
      pick('after', t('stgDelRead'), t('stgDelReadHint'), AFTER, after, o.after, (n) => put({ after: n as Habits['after'] })),
      h('details', { class: 'stg-more', open: more, ontoggle: (e: Event) => { more = (e.target as HTMLDetailsElement).open; } }, h('summary', null, t('more'), icon('chevronDown')),
        sw('marked', t('stgDelMarked'), t('stgDelMarkedHint'), o.marked, (v) => put({ marked: v })), o.after || o.marked ? cats('keepOf', t('stgGoSelf'), 'keepOf') : null),
      h('p', { class: 'hint stg-where' }, icon('folder'), h('span', null, t('stgWhere'))),
    ].filter((x): x is HTMLElement => !!x));
    if (was) box.querySelector<HTMLElement>(`button[data-set="${was}"], input[data-set="${was}"]`)?.focus({ preventScroll: true });
  }
  draw();
}
