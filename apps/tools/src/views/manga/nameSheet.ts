// All spellings of one name, each with the reason why it is one of them; «Not the same» for one that is somebody else's,
// and «Same as another name» for one that nobody could know belongs here. What the reader says is above every other proof
// (nameBook.ts), and can be taken back: at once, and whenever this sheet is opened again.
import css from '../../styles/manga-names.css' with { type: 'text' };
import { t } from '../../i18n';
import { debounce, h, icon, openSheet } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { scriptOf, spelled } from '../../manga/nameAlias';
import { apartByHand, apartFrom, findNames, maybeSame, nameByKey, nameOf, onBook, openBook, sameByHand, undoByHand, why, type BookName, type NameSort } from '../../manga/nameBook';
import { fits, namesFound, type NameHit } from '../../manga/nameFind';
import { adultOn } from '../../manga/policy';
import type { NameKind } from '../../manga/query';
import { initials } from './personHead';
import { iso, num } from './ui';

export function nameStyles(): void { if (!document.getElementById('mnm-css')) document.head.append(h('style', { id: 'mnm-css' }, css as string)); }
export const nWorks = (n: number): string => (n === 1 ? t('mnmWork1') : t('mlWorkN', { n: num(n) })), nSources = (n: number): string => (n === 1 ? t('mnmSource1') : t('mnmSourceN', { n: num(n) }));
export const KIND_OF: Record<NameSort, NameKind | null> = { person: 'people', circle: 'people', group: 'groups', magazine: 'magazines', publisher: 'magazines', parody: null, character: null };
export const face = (name: string): HTMLElement => h('span', { class: 'mnm-face', 'aria-hidden': 'true' }, initials(name));
/** What stands beside a name: its other spellings, those in another script first — they say the most. */
export function besides([name, ...rest]: readonly string[]): string[] { const own = scriptOf(name); return [...rest.filter((x) => scriptOf(x) !== own), ...rest.filter((x) => scriptOf(x) === own)]; }
/** Which way a name is written: one too long for its line is cut at its end, whatever the app's direction. */
export const dirOf = (s: string): 'rtl' | 'ltr' => (/^\P{L}*[\u0590-\u08ff\ufb1d-\ufefc]/u.test(s) ? 'rtl' : 'ltr');
/** A name's text finds it, unless two bear it: then its key does. */
const ref = (n: BookName): string => (nameOf(n.sort, n.name)?.key === n.key ? n.name : n.key);
/** Who is meant: a catalogue's person by their key, as two may bear one name; else the name itself. */
const meant = (sort: NameSort, name: string, key?: string): BookName | null => { const n = key && /^(?:al|md):/.test(key) ? nameByKey(key) : null; return n?.sort === sort ? n : nameOf(sort, name); };

const sorted = (s: string): string => s.toLowerCase().split(/[\s,]+/).filter(Boolean).sort().join(' ');
/** Why it is taken for the same, in a few words. (`by`: what finds the name shown, when that is not its text.) */
export function reason(sort: NameSort, shown: string, other: string, by = shown): string {
  if (shown === other) return t('mnmShown'); const w = why(by, other, sort); switch (w?.by) {
    case 'spelling': return t(sorted(shown) === sorted(other) ? 'mnmOrder' : 'mnmWriting'); case 'catalogue': return w.detail ? t('mnmOn', { name: w.detail }) : t('mnmAlias'); case 'together': return w.detail ? t('mnmWithAt', { name: iso(w.detail) }) : t('mnmWith');
    // (How many are not said while some of them may be works that are not shown.)
    case 'works': return w.detail && adultOn() ? t('mnmCommonN', { n: num(Number(w.detail)) }) : t('mnmCommon'); case 'you': return t('mnmYou'); default: return '';
  }
}

export function spellingSheet(sort: NameSort, name: string, key?: string): void {
  nameStyles(); let shown = name, by = name, had = ''; const off = onBook(() => draw()); const s = openSheet(t('mnmSpellings'), t('close'), { onClose: () => off() }); s.el.classList.add('mnm-sheet');
  const box = h('div', { class: 'mnm-box' }, h('div', { class: 'mnm-wait' }, h('span', { class: 'spinner', role: 'status', 'aria-label': t('loading') }))); s.body.append(box);
  s.actions.append(h('button', { type: 'button', class: 'btn tonal mnm-same', onclick: () => sameSheet(sort, shown, key) }, icon('plus'), h('span', null, t('mnmSame'))));
  const row = (ic: string, text: string, sub: string, act: HTMLElement | null, cls = ''): HTMLElement => h('div', { class: `mnm-s ${cls}`, role: 'listitem' }, icon(ic), h('span', { class: 'mnm-t' }, h('b', { dir: 'auto' }, text), sub ? h('small', null, sub) : null), act);
  const act = (label: string, run: () => void, of: string, cls = 'text'): HTMLElement => h('button', { type: 'button', class: `btn ${cls} mnm-act`, 'aria-label': `${label}: ${of}`, onclick: () => { run(); draw(); (box.querySelector<HTMLElement>('.mnm-act') ?? s.el.querySelector<HTMLElement>('.mnm-same'))?.focus({ preventScroll: true }); } }, label);
  const draw = (): void => {
    if (!s.el.isConnected || !open) return; const n = meant(sort, shown, key); if (n) { shown = n.name; by = ref(n); } const all = n?.spellings ?? [shown], out = n ? apartFrom(n.key) : [], maybe = n ? maybeSame(n.key) : [];
    const rows = all.map((x) => ({ x, why: reason(sort, shown, x, by) })), now = JSON.stringify([rows, out, maybe.map((m) => [m.key, m.name, m.works])]); if (now === had) return; had = now;
    box.replaceChildren(h('div', { role: 'list', 'aria-label': t('mnmSpellings') },
      ...rows.map(({ x, why: w }) => row('check', x, w, x === shown ? null : act(t('mlNotSame'), () => apartByHand(by, x, sort), x))),
      ...out.map((x) => row('minus', x, t('mnmApart'), act(t('undo'), () => undoByHand(by, x, sort), x), 'off'))), ...(all.length + out.length > 1 || maybe.length ? [] : [h('p', { class: 'mnm-note' }, t('mnmOnly'))]),
      ...(maybe.length ? [h('h4', null, t('mnmMaybe')), h('div', { role: 'list', 'aria-label': t('mnmMaybe') }, ...maybe.map((m) => row('user', m.name, [reason(sort, shown, ref(m), by), m.works ? nWorks(m.works) : ''].filter(Boolean).join(' · '), act(t('mlJoin'), () => join(sort, by, ref(m), shown, m.name), m.name, 'tonal'))))] : []));
  };
  let open = false; void openBook().then(() => { open = true; draw(); });
}

/** Says that two are one name, with a way back. */
function join(sort: NameSort, name: string, other: string, shown: string, label: string): void { sameByHand(name, other, sort); offerUndo(t('mnmJoined', { a: iso(shown), b: iso(label) }), () => undoByHand(name, other, sort)); }

/** «Same as another name»: which one, found in the book as it is typed, then in the catalogues; or as it is typed. */
export function sameSheet(sort: NameSort, name: string, key?: string): void {
  nameStyles(); let ask: AbortController | null = null, more: NameHit[] = [], had = ''; const off = onBook(() => draw()); const s = openSheet(t('mnmSame'), t('close'), { stack: true, onClose: () => { ask?.abort(); off(); } }); s.el.classList.add('mnm-sheet', 'mnm-pick');
  const x = h('button', { type: 'button', class: 'mnm-x', 'aria-label': t('clearField'), title: t('clearField'), hidden: true, onclick: () => { input.value = ''; typed(); input.focus(); } }, icon('close'));
  const input = h('input', { type: 'search', placeholder: t('mnmFind'), 'aria-label': t('mnmFind'), dir: 'auto', enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', oninput: () => typed(), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); list.querySelector<HTMLElement>('button')?.click(); } } }) as HTMLInputElement;
  const list = h('div', { class: 'mnm-hits' }), field = h('div', { class: 'mnm-find' }, icon('search'), input, x); s.body.append(h('p', { class: 'mnm-of' }, h('bdi', null, name)), field, list); if (document.documentElement.classList.contains('pc')) requestAnimationFrame(() => input.focus());
  const pick = (other: string, label: string): void => { s.close(); const me = meant(sort, name, key); join(sort, me ? ref(me) : name, other, me?.name ?? name, label); };
  const row = (label: string, sub: string, n: string, run: () => void, plus = false): HTMLElement => h('button', { type: 'button', class: 'mnm-s', onclick: run }, plus ? icon('plus') : face(label), h('span', { class: 'mnm-t' }, h('b', { dir: 'auto' }, plus ? t('mfUseName', { name: label }) : label), sub ? h('small', { dir: 'auto' }, sub) : null), n ? h('small', { class: 'mnm-c' }, n) : null);
  const draw = (): void => {
    if (!s.el.isConnected) return; const q = input.value.trim(), adult = adultOn(), me = meant(sort, name, key), own = new Set([name, ...(me?.spellings ?? [])].map((n) => spelled(n)?.key)), hits = (q ? findNames(q, { sort, adult, limit: 40 }) : me ? maybeSame(me.key) : []).filter((n) => n.key !== me?.key);
    const have = new Set([...own, ...hits.flatMap((n) => n.spellings).map((n) => spelled(n)?.key)]), extra = q ? more.filter((m) => m.key && !m.works && !m.sources && !have.has(spelled(m.name)?.key)) : []; const whole = !q || !spelled(q) || have.has(spelled(q)?.key) || extra.some((m) => fits(q, m.name) === 0);
    const now = JSON.stringify([q, hits.map((n) => [n.key, n.name, n.works]), extra, whole]); if (now === had) return; had = now;
    list.replaceChildren(...(!q && hits.length ? [h('h4', null, t('mnmMaybe'))] : []), ...hits.map((n) => row(n.name, besides(n.spellings).slice(0, 2).join(' · '), n.works ? nWorks(n.works) : '', () => pick(ref(n), n.name))), ...extra.map((m) => row(m.name, m.other ?? '', '', () => pick(m.name, m.name))), ...(whole ? [] : [row(q, '', '', () => pick(q, q), true)]));
  };
  const look = debounce((q: string) => { const kind = KIND_OF[sort]; if (!kind || !q) return; const c = (ask = new AbortController()); field.classList.add('busy'); void namesFound(kind, q, (l) => { if (!c.signal.aborted) { more = l; draw(); } }, { signal: c.signal, adult: adultOn() }).then(() => { if (!c.signal.aborted) field.classList.remove('busy'); }); }, 300);
  const typed = (): void => { ask?.abort(); field.classList.remove('busy'); more = []; x.hidden = !input.value; draw(); look(input.value.trim()); };
  draw(); void openBook().then(draw);
}
