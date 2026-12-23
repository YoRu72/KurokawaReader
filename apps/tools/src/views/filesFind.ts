// Files' search, one page for the phone and a computer (views/filesFindQuery.ts has the question): the words, and as
// chips where to look, the kind, the size, the date and the order. Answered by the file index at every letter — its total
// is the true one, the rows its best —; where there is no index (switched off, still being built for the first time, no
// access) the folders are walked instead, which it says. What is no longer there is let go as soon as it is looked at.
// What was asked is kept while the app runs, so Back from a folder finds the results as they were.
import { h, icon, iconButton, pickSheet, debounce } from '../ui/dom';
import { t, formatBytes, countItems, countFiles } from '../i18n';
import { askIndex, indexStatus, openIndex } from './filesIndex';
import { prefs, type Entry } from './files';
import { joinMeta, nameParts, placeName } from './filesNames';
import { FIND_DATES, FIND_KINDS, filtersOn, freshFind, indexAsk, keepSearch, marked, markWords, noQuestion, passes, sortFound, type Find } from './filesFindQuery';
import { KIND, act, sayBox, storageOf, storages, whereIs, about, nDigits, type Page, type PageHost } from './filesPages';
import type { ShareKind } from './filesShares';

interface State { f: Find; rows: Entry[]; total: number; sure: boolean; bytes: number; /** What answered: the index, or the folders walked. */ by: 'index' | 'walk' | ''; /** The index is there but still being built. */ building: boolean; /** A computer with no folder chosen to search yet. */ choose?: boolean; busy: boolean; failed: string }
const states = new Map<string, State>();
const PAST = 'kt.files.searches';
const past = (): string[] => { try { const v = JSON.parse(localStorage.getItem(PAST) ?? '[]') as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
const keepPast = (l: string[]) => { try { localStorage.setItem(PAST, JSON.stringify(l)); } catch { /* none */ } };
/** The rows asked for at each letter, then — once the typing rests — as many as the index gives at once. */
const FIRST = 300, MOST = 5000;
const KIND_WORD: Record<string, string> = { folder: 'fsKindFolder', image: 'filesKindImages', video: 'filesKindVideo', audio: 'filesKindMusic', doc: 'filesKindDocs', archive: 'filesKindArchives', apk: 'filesInstallers' };
const KIND_ICON = (k: string): string => (k === 'folder' ? 'folder' : KIND[k as ShareKind]?.[0] ?? 'file');
const SIZE_WORD: Record<string, string> = { any: 'fsSizeAny', small: 'fsSizeSmall', mid: 'fsSizeMid', large: 'fsSizeLarge', huge: 'fsSizeHuge' };
const DATE_WORD: Record<string, string> = { any: 'fsDateAny', today: 'fsDateToday', week: 'fsDateWeek', month: 'fsDateMonth', year: 'fsDateYear', older: 'fsDateOlder' };
const ORDER: [id: string, word: string, sort: Find['sort'], desc: boolean][] = [['best', 'fsSortRelevance', 'best', false], ['new', 'fpNewest', 'date', true], ['old', 'fpOldest', 'date', false], ['big', 'fpLargest', 'size', true], ['small', 'fpSmallest', 'size', false], ['name', 'sortName', 'name', false]];
const w = (k: string): string => t(k as 'fsSizeAny');

export function findPage(scope: string, stamp: string, host: PageHost): Page {
  const key = `${stamp}|${scope}`; const kept = states.get(key);
  const s: State = kept ?? { f: freshFind(scope), rows: [], total: 0, sure: true, bytes: 0, by: '', building: false, busy: false, failed: '' };
  states.delete(key); states.set(key, s); while (states.size > 6) states.delete(states.keys().next().value as string);
  // (A computer's index knows the folders chosen for it, not every drive: «everywhere» says so, and leads to that choice.)
  const wide = (): string => t(host.plug() ? 'fpEverywhere' : 'fsEverywhere'); const MORE = '\n';
  let seq = 0; let dead = false; let stop: (() => void) | null = null; let words = markWords(s.f.text);

  // ---- the field
  const input = h('input', { type: 'search', class: 'fx-q', placeholder: t('fpFindHint'), value: s.f.text, 'aria-label': t('search'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search' }) as HTMLInputElement;
  const clear = iconButton('close', t('fmClear'), () => { input.value = ''; typed(); input.focus(); }); clear.classList.add('fx-q-x');
  const bar = h('label', { class: 'fx-field' }, icon('search'), input, clear);
  const showClear = () => { clear.hidden = !input.value; };
  const typed = () => { s.f.text = input.value; words = markWords(s.f.text); showClear(); void ask(true); };
  input.addEventListener('input', debounce(typed, 70));
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); remember(); input.blur(); } });
  const remember = () => { if (s.f.text.trim() && s.rows.length) keepPast(keepSearch(past(), s.f.text)); };

  // ---- the chips
  const chips = h('div', { class: 'fx-chips', role: 'toolbar', 'aria-label': t('filters') });
  const chip = (id: string, label: string, on: boolean, ic: string | null, open: (ev: Event) => void) => h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'data-f': id, 'aria-haspopup': 'dialog', onclick: open }, ic ? icon(ic) : null, h('span', null, label), icon('chevronDown'));
  const set = (part: Partial<Find>) => { Object.assign(s.f, part); drawChips(); void ask(true); };
  const drawChips = () => {
    const f = s.f; const ord = ORDER.find(([, , so, d]) => so === f.sort && (so === 'best' || so === 'name' || d === f.desc)) ?? ORDER[0];
    const store = scope ? storageOf(scope, host.roots()) : undefined; const here = scope ? (store?.path === scope ? store.name : placeName(scope)) : '';
    chips.replaceChildren(
      ...(scope || host.everywhere ? [chip('where', f.under ? (f.under === store?.path ? store.name : placeName(scope)) : wide(), !!f.under, f.under ? 'folder' : 'storage', (ev) => pickSheet<string>(t('fpLookIn'), [...(scope ? [[scope, here, 'folder'] as [string, string, string]] : []), ...(scope && store && store.path !== scope ? [[store.path, store.name, 'storage'] as [string, string, string]] : []), ['', wide(), 'search'], ...(host.everywhere ? [[MORE, t('fsManage'), 'settings'] as [string, string, string]] : [])], f.under, (v) => { if (v === MORE) host.everywhere?.(); else set({ under: v }); }, t('close'), ev))] : []),
      chip('kind', f.kind === 'any' ? t('filesKind') : w(KIND_WORD[f.kind]), f.kind !== 'any', f.kind === 'any' ? null : KIND_ICON(f.kind), (ev) => pickSheet<string>(t('filesKind'), [['any', t('filesKindAll'), 'search'], ...FIND_KINDS.map((k): [string, string, string] => [k, w(KIND_WORD[k]), KIND_ICON(k)])], f.kind, (v) => set({ kind: v }), t('close'), ev)),
      chip('size', f.size === 'any' ? t('fsSize') : w(SIZE_WORD[f.size]), f.size !== 'any', null, (ev) => pickSheet<string>(t('fsSize'), Object.entries(SIZE_WORD).map(([k, x]): [string, string] => [k, w(x)]), f.size, (v) => set({ size: v }), t('close'), ev)),
      chip('date', f.date === 'any' ? t('fsDate') : w(DATE_WORD[f.date]), f.date !== 'any', null, (ev) => pickSheet<string>(t('fsDate'), [['any', t('fsDateAny')], ...FIND_DATES.map((k): [string, string] => [k, w(DATE_WORD[k])])], f.date, (v) => set({ date: v }), t('close'), ev)),
      chip('sort', w(ord[1]), f.sort !== 'best', 'sort', (ev) => pickSheet<string>(t('fsSort'), ORDER.map(([id, x]): [string, string] => [id, w(x)]), ord[0], (v) => { const o = ORDER.find(([id]) => id === v)!; set({ sort: o[2], desc: o[3] }); }, t('close'), ev)));
  };

  // ---- the line over the rows: how many there are in truth, and how they were found
  const line = h('p', { class: 'fx-line', role: 'status' });
  const drawLine = () => {
    const none = noQuestion(s.f); line.hidden = none || (!s.rows.length && !s.building);
    line.replaceChildren(...(none ? [] : [s.rows.length ? h('b', null, about(s.sure, countItems(s.total).replace(String(s.total), nDigits(s.total)))) : null, s.rows.length && s.bytes ? h('span', null, formatBytes(s.bytes)) : null, s.total > s.rows.length && s.rows.length >= MOST ? h('span', null, t('fpFirstOnly', { n: nDigits(s.rows.length) })) : null,
      s.busy && s.by === 'walk' ? h('span', { class: 'fx-busy' }, h('i', { class: 'spinner tiny' }), t('fpLooking')) : null, s.building ? h('span', null, t('fpBuilding')) : null].filter((x): x is HTMLElement => !!x)));
  };

  // ---- the answers
  /** A new question (`fresh`), or the same one asked again. Shows what it finds; true once it has all of it. */
  const ask = async (fresh: boolean): Promise<Entry[]> => {
    const my = ++seq; const old = () => dead || my !== seq; stop?.(); stop = null; s.failed = '';
    if (noQuestion(s.f)) { Object.assign(s, { rows: [], total: 0, bytes: 0, by: '', busy: false }); drawLine(); host.rows([], fresh); return []; }
    if (host.everywhere && !s.f.under) { const st = await openIndex(); if (old()) return s.rows; s.choose = st?.off === 'none'; if (s.choose) { Object.assign(s, { rows: [], total: 0, bytes: 0, by: '', busy: false, building: false }); drawLine(); host.rows([], fresh); return []; } } else s.choose = false;
    s.busy = true; const slow = window.setTimeout(() => { if (!old() && !s.rows.length) host.redraw(); }, 160);
    const put = (rows: Entry[], total: number, sure: boolean, by: State['by'], first: boolean) => { Object.assign(s, { rows, total, sure, by, bytes: rows.length >= total ? rows.reduce((a, e) => a + (e.dir ? 0 : Math.max(0, e.size)), 0) : 0 }); drawLine(); host.rows(rows, first); };
    try {
      type Answer = { total?: number; entries?: Entry[]; sure?: boolean; cancelled?: boolean };
      const q = (n: number) => askIndex<Answer>('search', indexAsk(s.f, prefs.hidden, n, Date.now()));
      const a = await q(fresh ? FIRST : Math.max(FIRST, Math.min(MOST, s.rows.length))); if (old()) return s.rows;
      // (Given up for a search of another part of the page: asked again, or this one would look for ever.)
      if (a?.cancelled) { window.setTimeout(() => { if (!old()) void ask(fresh); }, 150); return s.rows; }
      // (An index still on its first walk knows only part of the storage: its answer shown, with the word that says so.)
      s.building = a ? a.sure === false : false;
      if (a && !(a.sure === false && !a.total)) {
        s.busy = false; put(a.entries ?? [], a.total ?? 0, a.sure !== false, 'index', fresh); void drop(my);
        if ((a.total ?? 0) > s.rows.length && s.rows.length < MOST) window.setTimeout(() => { if (!old()) void q(MOST).then((b) => { if (!old() && b?.entries && !b.cancelled) { put(b.entries, b.total ?? s.total, b.sure !== false, 'index', false); } }); }, 450);
        if (a.sure === false) window.setTimeout(() => { if (!old()) void ask(false); }, 2500);
        return s.rows;
      }
      await walk(my, fresh); if (!old()) { s.busy = false; drawLine(); if (!s.rows.length) host.redraw(); }
    } catch (e) { if (!old()) { s.busy = false; s.failed = String((e as Error)?.message ?? e); host.rows([], true); } }
    finally { window.clearTimeout(slow); }
    return s.rows;
  };
  /** Without the index: the phone's own search by name where there are words, else every folder read and filtered here. */
  const walk = async (my: number, fresh: boolean): Promise<void> => {
    const old = () => dead || my !== seq; const f = { ...s.f }; const now = Date.now(); const roots = f.under ? [f.under] : storages(host.roots()).filter((r) => r.readable !== false).map((r) => r.path);
    let cut = false; stop = () => { cut = true; }; let got: Entry[] = []; let first = fresh; let shownAt = 0;
    const show = (end = false) => { if (old() || (!end && performance.now() - shownAt < 350)) return; shownAt = performance.now(); const rows = sortFound(f, got.slice()).slice(0, MOST); s.building = !!st && !st.off && st.busy === true; Object.assign(s, { rows, total: got.length, sure: end && !cut, by: 'walk', bytes: 0 }); drawLine(); host.rows(rows, first); first = false; };
    const st = await indexStatus(); if (old()) return; const pl = host.plug();
    if (f.text.trim() && pl) {
      for (const r of roots) { const a = await pl.filesSearch({ id: 'find', path: r, q: f.text.trim(), hidden: prefs.hidden, limit: MOST }); if (old()) return; if ((a.entries ?? []).length >= MOST) cut = true; got = got.concat((a.entries ?? []).filter((e) => passes(f, e, now))); show(); }
      show(true); return;
    }
    const ws = markWords(f.text); const has = (e: Entry) => !ws.length || ws.every((x) => marked(e.name, [x]).some(([, on]) => on)); const queue = [...roots];
    while (queue.length && !cut && !old() && got.length < 50_000) {
      const some = queue.splice(0, 4); const lists = await Promise.all(some.map((d) => host.list(d).catch(() => ({ exists: false, entries: [] as Entry[] })))); if (old()) return;
      for (const l of lists) for (const e of l.entries) { if (e.dir && !(e as { link?: boolean }).link) queue.push(e.path); if (has(e) && passes(f, e, now)) got.push(e); }
      show();
    }
    show(true);
  };
  /** What the first rows name that is gone (deleted since the index last looked): out of the list, the index told. */
  const drop = async (my: number): Promise<void> => {
    const look = s.rows.slice(0, 60); const gone: string[] = [];
    for (let i = 0; i < look.length; i += 12) { const r = await Promise.all(look.slice(i, i + 12).map((e) => host.stat(e.path))); if (dead || my !== seq) return; r.forEach((x, k) => { if (x && x.exists === false) gone.push(look[i + k].path); }); }
    if (!gone.length) return; s.rows = s.rows.filter((e) => !gone.includes(e.path)); s.total = Math.max(0, s.total - gone.length); drawLine(); host.rows(s.rows, false);
    void askIndex('changed', { paths: [...new Set(gone.map((p) => p.replace(/\/[^/]*$/, '')))] });
  };

  // ---- before anything is asked: what was looked for lately, and the kinds to look through
  const start = (): HTMLElement => {
    const l = past(); const kinds = h('div', { class: 'fx-kinds' }, ...FIND_KINDS.map((k) => h('button', { type: 'button', class: `fx-kind k-${k}`, onclick: () => set({ kind: k }) }, h('span', { class: 'fx-ic' }, icon(KIND_ICON(k))), h('span', null, w(KIND_WORD[k])))));
    const again = (q: string) => { input.value = q; typed(); };
    return h('div', { class: 'fx-start' },
      ...(l.length ? [h('div', { class: 'fx-h' }, h('h3', null, t('fpLately')), h('button', { type: 'button', class: 'btn text small', onclick: () => { keepPast([]); host.redraw(); } }, t('fpClearAll'))),
        h('div', { class: 'fx-past' }, ...l.map((q) => h('div', { class: 'fx-row' }, h('button', { type: 'button', class: 'fx-row-main', onclick: () => again(q) }, icon('history'), h('bdi', { dir: 'auto' }, q)), iconButton('close', `${t('delete')} \u2068${q}\u2069`, () => { keepPast(past().filter((x) => x !== q)); host.redraw(); }))))] : []),
      h('div', { class: 'fx-h' }, h('h3', null, t('fpByKind'))), kinds);
  };
  const empty = (): HTMLElement => {
    if (noQuestion(s.f)) return start();
    if (s.failed) return sayBox('alert', t('filesShowFailed'), s.failed, act('refresh', t('tryAgain'), () => void ask(true)));
    if (s.choose) return sayBox('folderPlus', t('fsChooseTitle'), t('fsChooseHint'), act('plus', t('fsChooseBtn'), () => host.everywhere?.(), 'primary'));
    if (s.busy) return h('div', { class: 'fx-say', role: 'status' }, h('div', { class: 'spinner small' }), h('b', null, t('fpLooking')));
    const narrow = !!s.f.under, filt = filtersOn(s.f) > 0; const q = s.f.text.trim();
    return sayBox('search', q ? t('fsNoResults', { q: `\u2068${q}\u2069` }) : t('filesNothingMatches'), '', narrow ? act('storage', host.plug() ? t('fpLookEverywhere') : wide(), () => set({ under: '' })) : null, filt ? act('close', t('fpNoFilters'), () => set({ kind: 'any', size: 'any', date: 'any' })) : null);
  };
  /** The name, its matched letters marked — still cut in its middle when it is too long. */
  const name = (e: Entry): HTMLElement => {
    const np = nameParts(e.name, e.dir); const cut = np.head.length; const parts = marked(e.name, words); const head: Node[] = [], tail: Node[] = []; let at = 0;
    const piece = (x: string, on: boolean): Node => (on ? h('mark', null, x) : document.createTextNode(x));
    for (const [x, on] of parts) { const a = Math.max(0, Math.min(x.length, cut - at)); if (a) head.push(piece(x.slice(0, a), on)); if (a < x.length) tail.push(piece(x.slice(a), on)); at += x.length; }
    return h('bdi', { class: 'files-name mid', dir: np.dir, title: e.name }, h('span', { class: 'mid-head' }, ...head), h('span', { class: 'mid-tail' }, ...tail));
  };
  drawChips(); showClear(); drawLine();
  const el = h('div', { class: 'fx-find' }, chips, line);
  if (!kept) requestAnimationFrame(() => { if (!dead) input.focus(); });
  // (A result opened — or the page left —: the words were worth keeping.)
  const onOpen = (ev: Event) => { if ((ev.target as Element).closest?.('.files-row')) remember(); }; host.root.addEventListener('click', onOpen, true);
  return {
    el, bar, list: true, load: () => ask(false), name, empty,
    meta: (e) => joinMeta([whereIs(e.path, host.roots()), e.dir ? ((e as Entry & { files?: number }).files !== undefined ? countFiles((e as Entry & { files?: number }).files!) : '') : formatBytes(e.size)]),
    dispose: () => { dead = true; seq++; stop?.(); host.root.removeEventListener('click', onOpen, true); },
  };
}
