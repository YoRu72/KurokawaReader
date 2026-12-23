// The sheets of the manga library: its categories (made, named, put in order, taken away, and where new works go), the
// categories of one or many works, a note, how often a work is looked at, what a check asks for and when, what the last
// one found, and what to download of many works.
import { t } from '../../i18n';
import type { Strings } from '../../i18n/en';
import { clear, h, icon, iconButton, openSheet, pickButton, pickSheet, toast } from '../../ui/dom';
import { reorderList } from '../../ui/reorder';
import { offerUndo } from '../../ui/undo';
import type { EngineSource } from '../../manga/engine';
import type { LibraryChange } from '../../manga/keep';
import { NOTE_MAX, setNote, setOwnInterval } from '../../manga/known';
import { addCategory, categories, libraryPort, orderCategories, removeCategory, renameCategory, setCategories } from '../../manga/library';
import { mayShow, rowsShown } from '../../manga/policy';
import { recategorised, sharedCategories, shelfPrefs, type Three } from '../../manga/shelf';
import type { LibraryEntry, Work } from '../../manga/types';
import { mangaUpdates } from '../../manga/updateRun';
import { EVERY, updatePrefs, updatesLog, type LogRow, type UpdatePrefs, type Why } from '../../manga/updates';
import { askText, button, counted, cover, everyDays, everyHours, face, iso, menu, nChapters, num, nWorks, segmented, stateBlock, switchRow, titleOf, triChip } from './libraryUi';
import { passSite } from './sitePage';

type Key = keyof Strings;

/* ---------- categories ---------- */
/** (The same name twice helps nobody.) */
const taken = (name: string, but?: string): boolean => categories().some((c) => c.id !== but && c.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
export function newCategory(done?: (id: string) => void): void { askText(t('mlCatNew'), t('mlCatName'), '', t('mlAdd'), (v) => { if (taken(v)) return t('mlCatTaken'); const c = addCategory(v); if (c) done?.(c.id); return null; }); }
function rename(id: string, name: string, done?: () => void): void { askText(t('mlCatRename'), t('mlCatName'), name, t('save'), (v) => { if (taken(v, id)) return t('mlCatTaken'); renameCategory(id, v); done?.(); return null; }); }
/** Its works stay in the library; taken back, they are in it again. */
function drop(id: string, done?: () => void): void {
  const c = categories().find((x) => x.id === id); if (!c) return; const asked = updatePrefs.get().cats, rid = (l: readonly string[]): string[] => l.filter((x) => x !== id), chosen = asked.in.includes(id) || asked.out.includes(id); const back = removeCategory(id);
  // (A check asked for this category alone would find nothing to check any more.)
  if (chosen) updatePrefs.edit((p) => ({ ...p, cats: { in: rid(p.cats.in), out: rid(p.cats.out) } })); done?.();
  offerUndo(t('mlCatGone', { c: iso(c.name) }), () => { back(); if (chosen) updatePrefs.edit((p) => ({ ...p, cats: { in: asked.in.includes(id) ? [...rid(p.cats.in), id] : p.cats.in, out: asked.out.includes(id) ? [...rid(p.cats.out), id] : p.cats.out } })); done?.(); });
}
export function editCategories(): void {
  const sh = openSheet(t('mlCats'), t('close')); sh.el.classList.add('ml-sheet'); const none = h('p', { class: 'ml-dim' }, t('mlCatsNone')), into = h('div', { class: 'row ml-into' });
  const list = reorderList({ listClass: 'ml-cats', rowClass: 'ml-cat', moveLabel: (l) => t('mlCatMove', { c: iso(l) }), move: (key, to) => { const ids = categories().map((c) => c.id); ids.splice(to, 0, ...ids.splice(ids.indexOf(key), 1)); orderCategories(ids); draw(); } });
  const draw = (): void => {
    const cats = categories(), all = libraryPort.all(), p = shelfPrefs.get(); none.hidden = cats.length > 0;
    list.set(cats.map((c) => ({ key: c.id, label: c.name, body: [h('button', { type: 'button', class: 'grow ml-catn', title: t('mlCatRename'), onclick: () => rename(c.id, c.name, draw) }, h('span', { dir: 'auto' }, c.name), h('small', null, num(all.filter((e) => e.category.includes(c.id)).length)))], tail: [iconButton('trash', t('mlCatDrop', { c: iso(c.name) }), () => drop(c.id, draw))] })));
    clear(into); into.hidden = !cats.length; if (cats.length) into.append(h('span', { class: 'grow' }, t('mlInto')), pickButton<string>(t('mlInto'), [['ask', t('mlIntoAsk')], ['', t('mlNoCat')], ...cats.map((c): [string, string] => [c.id, c.name])], cats.some((c) => c.id === p.into) || p.into === '' ? p.into : 'ask', (v) => { shelfPrefs.edit((q) => ({ ...q, into: v })); }, t('close')));
  };
  sh.body.append(none, list.el, into); sh.actions.append(button(t('mlCatNew'), () => newCategory(() => draw()), { kind: 'primary', icon: 'plus', id: 'new' })); draw();
}
export function categoryMenu(o: { id: string; name: string; n: number; at: Event; check: () => void; read: () => void; sort: () => void; pick: () => void }): void {
  const real = !!o.id; menu(o.name, [o.n ? { id: 'check', icon: 'refresh', label: t('mlCheckCat'), run: o.check } : null, o.n ? { id: 'pick', icon: 'checks', label: t('mlPickAll'), run: o.pick } : null, o.n ? { id: 'read', icon: 'check', label: t('mlReadAll'), run: o.read } : null, { id: 'sort', icon: 'sort', label: t('mlSort'), run: o.sort }, real ? { id: 'name', icon: 'pencil', label: t('mlCatRename'), run: () => rename(o.id, o.name) } : null, { id: 'edit', icon: 'folder', label: t('mlCatsEdit'), run: () => editCategories() }, real ? { id: 'drop', icon: 'trash', label: t('mlCatDel'), danger: true, run: () => drop(o.id) } : null], o.at);
}
/** What is done, and to what. */
const ofWorks = (what: string, entries: readonly LibraryEntry[]): string => `${what} · ${entries.length === 1 ? iso(titleOf(entries[0].work)) : nWorks(entries.length)}`;
/** The categories of one work, or of many: in, out, or as each of them is. */
export function chooseCategories(entries: readonly LibraryEntry[], done: (change: LibraryChange[]) => void): void {
  if (!categories().length) { newCategory(() => chooseCategories(entries, done)); return; }
  const was = sharedCategories(categories(), entries), want: Three = {}; const sh = openSheet(ofWorks(t('mlCats'), entries), t('close')); sh.el.classList.add('ml-sheet'); const list = h('div', { class: 'ml-rows' });
  const state = (id: string): 1 | -1 | 0 => (want[id] === 1 ? 1 : want[id] === -1 ? 0 : was[id] ?? 0);
  const draw = (): void => { list.replaceChildren(...categories().map((c) => { const s = state(c.id); return h('button', { type: 'button', class: `ml-mi ml-pickcat${s === 1 ? ' on' : s === -1 ? ' some' : ''}`, role: 'checkbox', 'data-id': c.id, 'aria-checked': s === 1 ? 'true' : s === -1 ? 'mixed' : 'false', onclick: () => { if (s === 1) want[c.id] = -1; else want[c.id] = 1; draw(); list.querySelector<HTMLElement>(`[data-id="${CSS.escape(c.id)}"]`)?.focus(); } }, h('span', { class: 'grow', dir: 'auto' }, c.name), h('i', { class: 'ml-mark', 'aria-hidden': 'true' }, s ? icon(s === 1 ? 'check' : 'minus') : null)); })); };
  sh.body.append(list, button(t('mlCatNew'), () => newCategory((id) => { want[id] = 1; draw(); }), { kind: 'text', icon: 'plus', id: 'new' })); sh.actions.append(button(t('cancel'), () => sh.close(), { kind: 'text' }), button(t('save'), () => { sh.close(); if (Object.keys(want).length) done(recategorised(entries, want)); }, { kind: 'primary', id: 'ok' })); draw();
}
/** For a work just added: asked only when the reader said so. */
export function askCategories(w: Work, done?: () => void): void { const e = libraryPort.get(w.key); if (e && categories().length) chooseCategories([e], (c) => { setCategories([w], c[0].category ?? []); done?.(); }); }

/* ---------- one work ---------- */
export function editNote(key: string, title: string, text: string, done: () => void): void {
  const box = h('textarea', { class: 'ml-note', rows: '7', maxlength: String(NOTE_MAX), dir: 'auto', 'aria-label': t('noteText') }, text), sh = openSheet(title, t('close'), { stack: true }); sh.el.classList.add('ml-sheet'); sh.body.append(box);
  const save = (v: string): void => { sh.close(); void setNote(key, v).then(done, () => toast(t('mlFull'), 'error', 5000)); }; sh.actions.append(text ? button(t('remove'), () => save(''), { kind: 'text' }) : button(t('cancel'), () => sh.close(), { kind: 'text' }), button(t('save'), () => save(box.value), { kind: 'primary', id: 'ok' })); requestAnimationFrame(() => box.focus());
}
export function intervalSheet(key: string, now: number | undefined, done: () => void): void { const days = [1, 2, 3, 5, 7, 14, 28]; if (now && !days.includes(now)) days.push(now); pickSheet<string>(t('mlEvery'), [['0', t('mlEveryAuto')], ...days.sort((a, b) => a - b).map((d): [string, string] => [String(d), everyDays(d)])], String(now ?? 0), (v) => { void setOwnInterval(key, Number(v) || null).then(done); }, t('close')); }

/* ---------- what is checked, and when ---------- */
/** (Asked for when he turns it on, never before.) */
const allowed = async (): Promise<void> => { await (await import('../../notify/notify')).wantAccess().catch(() => false); };
export function updateSettings(): void {
  const sh = openSheet(t('mlUpdSet'), t('close')); sh.el.classList.add('ml-sheet'); const body = h('div', { class: 'ml-set' }); sh.body.append(body); const edit = (patch: Partial<UpdatePrefs>): void => { updatePrefs.edit((p) => ({ ...p, ...patch })); };
  const when = h('small', null, t('mlUpdOpen')); void import('../checksCard').then((m) => m.whenSaid()).then((x) => { when.textContent = x; }).catch(() => undefined);
  const draw = (): void => {
    const p = updatePrefs.get(), cats = [...categories(), { id: '', name: t('mlNoCat') }]; const sw = (k: 'wifi' | 'unmetered' | 'charging' | 'battery' | 'unread' | 'finished' | 'unstarted' | 'early' | 'facts' | 'notify', label: Key, note?: Key): HTMLElement => switchRow(t(label), p[k], (on) => { edit({ [k]: on }); if (k === 'notify' && on) void allowed(); }, note ? t(note) : undefined, k); const sec = (title: Key, ...kids: HTMLElement[]): HTMLElement => h('section', { class: 'ml-sec' }, h('h4', null, t(title)), ...kids);
    const turned = (id: string, out: boolean): void => { const has = (l: readonly string[]): boolean => l.includes(id), rid = (l: readonly string[]): string[] => l.filter((x) => x !== id), c = updatePrefs.get().cats; edit({ cats: out ? { in: rid(c.in), out: has(c.out) ? rid(c.out) : [...c.out, id] } : has(c.in) ? { in: rid(c.in), out: [...c.out, id] } : has(c.out) ? { in: c.in, out: rid(c.out) } : { in: [...c.in, id], out: c.out } }); draw(); };
    body.replaceChildren(h('div', { class: 'row' }, h('span', { class: 'grow' }, t('mlUpdEvery'), p.every ? when : null), pickButton<string>(t('mlUpdEvery'), EVERY.map((n): [string, string] => [String(n), everyWord(n)]), String(p.every), (v) => { edit({ every: Number(v) as UpdatePrefs['every'] }); draw(); }, t('close'))),
      ...(p.every ? [sw('wifi', 'wifiOnly'), sw('unmetered', 'mlUnmetered'), sw('charging', 'mlCharging'), sw('battery', 'mlBattery'), sw('notify', 'mlNotify')] : []), ...(categories().length ? [sec('mlUpdCats', h('div', { class: 'mf-row' }, ...cats.map((c) => triChip(`cat:${c.id || 'none'}`, c.name, p.cats.in.includes(c.id) ? 1 : p.cats.out.includes(c.id) ? -1 : undefined, { tap: () => turned(c.id, false), out: () => turned(c.id, true) }))))] : []),
      sec('mlSkip', sw('finished', 'mlSkip_finished'), sw('early', 'mlSkip_early', 'mlSkipEarlyNote'), sw('unread', 'mlSkip_unread'), sw('unstarted', 'mlSkip_unstarted')), sec('mlAlso', sw('facts', 'mlFacts')));
  }; draw();
}
const everyWord = (h1: number): string => (!h1 ? t('mlEveryHand') : h1 <= 24 ? everyHours(h1) : h1 === 168 ? t('mlWeek1') : everyDays(h1 / 24));

/* ---------- what the last check found ---------- */
export const reasonOf = (why: string): string => t((['needs-page', 'untrusted', 'unsupported', 'own-solver', 'network', 'limited', 'locked', 'gone', 'crashed', 'no-engine', 'timeout', 'resting', 'empty'].includes(why) ? `mlW_${why.replace('-', '_')}` : 'mlW_source_error') as Key);
export interface Results { source: (id: string) => EngineSource | undefined; entry: (key: string) => LibraryEntry | undefined; open: (w: Work) => void; again: (sourceId?: string) => void }
export function resultsSheet(o: Results): void {
  const u = mangaUpdates(), s = u.state; if (!s) return; const sh = openSheet(t('mlLastCheck'), t('close')); sh.el.classList.add('ml-sheet', 'ml-results'); const body = h('div'); type Tab = 'new' | 'bad' | 'left';
  const row = (w: Work, title: string, sub: string, run?: () => void): HTMLElement => h('button', { type: 'button', class: 'ml-mi ml-res', onclick: () => { if (run) { sh.close(); run(); } } }, cover({ key: w.key, work: w, title }), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, title), h('small', { dir: 'auto' }, sub)));
  const here = (w: Work | undefined): w is Work => !!w && mayShow({ ...w, mine: true }, 'library'); const bad = s.troubles.map((x) => ({ ...x, works: x.works.filter((k) => here(o.entry(k)?.work)) })).filter((x) => x.works.length); const left = s.skipped.filter((x) => here(o.entry(x.key)?.work)); let tab: Tab = s.chapters ? 'new' : bad.length ? 'bad' : 'left';
  const more = <T>(list: readonly T[], make: (x: T) => HTMLElement, step = 40): HTMLElement => { const el = h('div', { class: 'ml-rows' }); let n = 0; const next = (): void => { el.querySelector('.ml-morebtn')?.remove(); el.append(...list.slice(n, n + step).map(make)); n += step; if (n < list.length) el.append(h('button', { type: 'button', class: 'btn text ml-morebtn', onclick: next }, t('mlMoreOf', { n: num(list.length - n) }))); }; next(); return el; };
  const found = async (): Promise<{ w: Work; l: LogRow[] }[]> => { const log = rowsShown(await updatesLog().catch((): LogRow[] => []), (r) => o.entry(r.w)?.work ?? r.c, (r) => r.t); const by = new Map<string, LogRow[]>(); for (const r of log) if (r.f >= s.at) { const l = by.get(r.w); if (l) l.push(r); else by.set(r.w, [r]); } return [...by].map(([k, l]) => ({ w: o.entry(k)?.work ?? l[0].c, l })).filter((x): x is { w: Work; l: LogRow[] } => here(x.w)); };
  const draw = async (): Promise<void> => {
    const at = tab; if (at === 'new') {
      const list = await found(); if (tab !== at) return;
      body.replaceChildren(list.length ? more(list, (x) => { const ns = [...new Set(x.l.map((r) => r.n).filter((n): n is number => n !== undefined))].sort((a, b) => a - b); return row(x.w, titleOf(x.w), `${nChapters(x.l.length)}${ns.length ? ` · ${ns.slice(0, 6).map((n) => num(n)).join(t('mlComma'))}${ns.length > 6 ? '…' : ''}` : ''}`, () => o.open(x.w)); }) : stateBlock('check', t('mlNothingNew'), null));
    } else if (at === 'bad') body.replaceChildren(bad.length ? h('div', { class: 'ml-rows' }, ...bad.map((x) => { const src = o.source(x.sourceId), name = src?.name ?? t('mlSrcGone'), page = x.why === 'needs-page' && (x.url ?? src?.home); return h('div', { class: 'ml-bad' }, face(name, src?.icon), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, name), h('small', null, `${reasonOf(x.why as Why)} · ${nWorks(x.works.length)}`)), page ? button(t('mlOpenSite'), () => { void passSite({ id: x.sourceId, name, home: page }).then((shown) => { if (shown) { sh.close(); o.again(x.sourceId); } }); }, { small: true, id: 'site' }) : button(t('retry'), () => { sh.close(); o.again(x.sourceId); }, { small: true, id: 'again' })); })) : stateBlock('check', t('mlNoBad'), null));
    else { const by = new Map<string, string[]>(); for (const x of left) { const l = by.get(x.why); if (l) l.push(x.key); else by.set(x.why, [x.key]); } body.replaceChildren(by.size ? h('div', null, ...[...by].sort((a, b) => b[1].length - a[1].length).map(([why, keys]) => { const box = h('details', { class: 'ml-left' }, h('summary', null, h('span', { class: 'grow' }, t(`mlSkip_${why}` as Key)), h('small', null, num(keys.length)), icon('chevronDown'))); box.addEventListener('toggle', () => { if (box.open && box.childElementCount === 1) box.append(more(keys, (k) => { const w = o.entry(k)!.work; return row(w, titleOf(w), w.authors[0] ?? '', () => o.open(w)); }, 20)); }); return box; })) : stateBlock('check', t('mlNoLeft'), null)); }
  };
  // (Counted from what may be shown now, not from what the check found then.)
  void found().then((l) => { const n = l.reduce((x, y) => x + y.l.length, 0); if (!n && tab === 'new') tab = bad.length ? 'bad' : left.length ? 'left' : 'new'; sh.body.append(segmented<Tab>(t('mlLastCheck'), [{ id: 'new', label: `${t('mlResNew')} ${num(n)}` }, { id: 'bad', label: `${t('mlResBad')} ${num(bad.length)}` }, { id: 'left', label: `${t('mlResLeft')} ${num(left.length)}` }], tab, (x) => { tab = x; void draw(); }), body); void draw(); });
}

/* ---------- downloads of many ---------- */
export function downloadSheet(entries: readonly LibraryEntry[], done: () => void): void {
  menu(ofWorks(t('mlDownloadShort'), entries), ([[1, 'mlNext1'], [5, 'mlNextN'], [10, 'mlNextN'], [0, 'mlNextAll']] as [number, Key][]).map(([n, label]) => ({ id: `n${n}`, icon: 'download', label: t(label, { n: num(n) }), run: () => void go(n) })));
  const go = async (n: number): Promise<void> => {
    done(); const stop = new AbortController(); const say = h('span', { class: 'grow', role: 'status' }, t('mlQueueing')); const bar = h('div', { class: 'ml-strip ml-float' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), say, button(t('mlStop'), () => stop.abort(), { kind: 'text', small: true })); document.body.append(bar);
    try { const { queueMany } = await import('../../manga/addMany'); const r = await queueMany(entries, n, { signal: stop.signal, title: (e) => titleOf(e.work), on: (a, b) => { if (b > 1) say.textContent = t('mlQueueingN', { a: num(a), b: num(b) }); } }); toast(r.chapters ? counted(r.chapters, 'mlQueued1', 'mlQueuedN') : r.failed.length ? counted(r.failed.length, 'mlQueueFail1', 'mlQueueFailN') : t('mlQueueNone'), r.failed.length && !r.chapters ? 'error' : 'info', 4000); }
    catch (e) { toast(reasonOf((e as { kind?: string }).kind ?? 'source-error'), 'error', 5000); } finally { bar.remove(); }
  };
}
