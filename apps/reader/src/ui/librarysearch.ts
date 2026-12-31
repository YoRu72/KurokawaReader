// Search across the library: a word or phrase in many books at once. Which books (all, a folder, tags, kinds,
// or hand-picked), how to match (exact phrase, all words on the page, any word; whole words; letters exactly
// or as the in-book search does — harakat and letter variants aside), and the results grouped by book, each
// opening the book at its place.
import { h, icon, openSheet, type IconName } from './dom';
import { t, localDigits, getLang, arCount, countPages, formatLabel, listSep } from '../i18n';
import { navigate } from '../router';
import type { Book, Folder } from '../db';
import { coverUrl } from '../library';
import { searchFormOf, wordsAround } from '../formats/types';
import { namesSearchForm } from '../booktitles';
import { tagLabel, tagIcon } from './tags';
import { tooShort, waysOf } from '../textmatch';
import { searchable, unitsOf, searchOrder, searchUnits, scanned, setJump, setReturn, type Mode, type Options, type BookResult, type Return } from '../booksearch';

type Scope = { kind: 'all' } | { kind: 'folder'; id: string } | { kind: 'picked'; ids: Set<string>; leaveOut: boolean };
const KEY = 'kr.libsearch';
type Saved = { mode: Mode; wholeWord: boolean; exact: boolean; formats: string[]; noFormats: string[]; tags: string[]; noTags: string[]; recent: string[] };
const DEF: Saved = { mode: 'phrase', wholeWord: false, exact: false, formats: [], noFormats: [], tags: [], noTags: [], recent: [] };
const TOUCH = matchMedia('(pointer: coarse)').matches;
const load = (): Saved => { try { return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>) }; } catch { return { ...DEF }; } };
const save = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } };

const FORMAT_LABEL: Record<string, string> = { pdf: 'PDF', epub: 'EPUB', docx: 'Word', odt: 'ODT', fb2: 'FB2', txt: 'TXT', md: 'Markdown', html: 'HTML', mobi: 'Kindle', xlsx: 'Excel', csv: 'CSV', pptx: 'PowerPoint' };

/** "12 results in 3 books" — in Arabic with each noun counted as the grammar has it, the books after «في» genitive:
 *  «نتيجةٌ واحدة في كتابٍ واحد»، «١٠ نتائج في كتابين»، «١٢ نتيجةً في ٣ كتب». */
function foundText(found: number, books: number): string {
  if (getLang() !== 'ar') return t('foundInBooks', { n: localDigits(found), books: localDigits(books) });
  const res = arCount(found, { one: 'نتيجة واحدة', two: 'نتيجتان', few: 'نتائج', many: 'نتيجة', hundred: 'نتيجة' });
  const bk = arCount(books, { one: 'كتاب واحد', two: 'كتابين', few: 'كتب', many: 'كتابًا', hundred: 'كتاب' });
  return `${res} في ${bk}`;
}
function skippedText(n: number): string {
  if (getLang() !== 'ar') return t('skippedBooks', { n: localDigits(n) });
  return `لم يُبحث في ${arCount(n, { one: 'كتاب واحد', two: 'كتابين', few: 'كتب', many: 'كتابًا', hundred: 'كتاب' })}`;
}

/** The search as it was when its sheet was closed: opened again soon after, it is there still. */
let last: (Return & { folder: string | null; when: number; whole: boolean }) | null = null;
const LAST_MS = 10 * 60_000;

/** `words`: to be searched for at once (typed in the library's field, picked in a book). */
export function librarySearchSheet(books: Book[], folders: Folder[], activeFolder?: string | null, back?: Return, words = ''): void {
  const again = !back && !words && last && last.folder === (activeFolder ?? null) && Date.now() - last.when < LAST_MS ? last : null;
  back ??= again ?? undefined; last = null;
  const sh = openSheet(t('searchBooks'), t('close'), { onClose: () => {
    token.cancelled = true;
    if (asked) last = { ...asReturn(asked), folder: activeFolder ?? null, when: Date.now(), whole };
  } });
  sh.body.style.fontFamily = 'var(--font-ui)';
  sh.el.classList.add('libsearch-sheet');
  const st = load();
  const pool = books.filter(searchable);
  let scope: Scope = back ? (back.scope.kind === 'picked' ? { kind: 'picked', ids: new Set(back.scope.ids), leaveOut: back.scope.leaveOut } : back.scope) : activeFolder ? { kind: 'folder', id: activeFolder } : { kind: 'all' };
  // How many hits each book's list shows (kept for coming back from a result).
  const shownOf = new Map<string, number>(Object.entries(back?.shown ?? {}));
  // Kinds and tags: each left alone, kept to (only these), or left out — a tap goes through the three.
  const formats = new Map<string, 'in' | 'out'>([...st.formats.map((f): [string, 'in'] => [f, 'in']), ...st.noFormats.map((f): [string, 'out'] => [f, 'out'])].filter(([f]) => pool.some((b) => b.format === f)));
  const tags = new Map<string, 'in' | 'out'>([...st.tags.map((x): [string, 'in'] => [x, 'in']), ...st.noTags.map((x): [string, 'out'] => [x, 'out'])]);
  const cycle = (m: Map<string, 'in' | 'out'>, k: string) => { const v = m.get(k); if (!v) m.set(k, 'in'); else if (v === 'in') m.set(k, 'out'); else m.delete(k); };
  const persist = () => { st.formats = [...formats].filter(([, v]) => v === 'in').map(([k]) => k); st.noFormats = [...formats].filter(([, v]) => v === 'out').map(([k]) => k); st.tags = [...tags].filter(([, v]) => v === 'in').map(([k]) => k); st.noTags = [...tags].filter(([, v]) => v === 'out').map(([k]) => k); save(st); };
  const triChip = (state: 'in' | 'out' | undefined, label: HTMLElement, fn: () => void, ic?: IconName) => h('button', { type: 'button', class: 'chip small tri' + (state === 'in' ? ' on' : state === 'out' ? ' out' : ''), title: state === 'in' ? t('filterOnly') : state === 'out' ? t('filterExclude') : t('filterAny'), 'aria-pressed': state === 'in' ? 'true' : state === 'out' ? 'mixed' : 'false', onclick: fn }, state === 'in' ? icon('check') : state === 'out' ? icon('minus') : ic ? icon(ic) : null, label);
  let token = { cancelled: false };
  // The words last searched for, whether every book was looked through for them, the books that had them in their order.
  let asked = '', whole = false, scrolled = 0; const order: string[] = [];
  const asReturn = (q: string): Return => ({ q, scope: scope.kind === 'picked' ? { kind: 'picked', ids: [...scope.ids], leaveOut: scope.leaveOut } : scope, scroll: sh.el.isConnected ? sh.body.scrollTop : scrolled, shown: Object.fromEntries(shownOf), order: [...order], from: back?.from });

  // Query
  const input = h('input', { type: 'search', class: 'ls-input', placeholder: t('searchBooksPlaceholder'), 'aria-label': t('searchBooks'), dir: 'auto', enterkeyhint: 'search' }) as HTMLInputElement;
  const go = h('button', { type: 'button', class: 'btn primary ls-go', onclick: () => void run() }, icon('search'), h('span', null, t('search')));
  const stop = h('button', { type: 'button', class: 'btn tonal ls-go', hidden: true, onclick: () => { token.cancelled = true; } }, icon('stop'), h('span', null, t('cancel')));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void run(); } });
  const recent = h('div', { class: 'chip-row wrap ls-recent' });
  const drawRecent = () => recent.replaceChildren(...st.recent.slice(0, 8).map((q) => h('button', { type: 'button', class: 'chip small', dir: 'auto', onclick: () => { input.value = q; void run(); } }, icon('clock'), h('span', null, q))));
  drawRecent();
  // (Over the results they would leave room for two: put away with a search, there again when the field is gone back to.)
  const recentAgain = () => { if (st.recent.length) recent.hidden = false; };
  input.addEventListener('focus', recentAgain); input.addEventListener('input', () => { if (!input.value) recentAgain(); });

  // How to match
  const seg = h('div', { class: 'segmented ls-mode', role: 'radiogroup', 'aria-label': t('searchMatch') });
  const drawSeg = () => seg.replaceChildren(...([['phrase', t('matchPhrase')], ['all', t('matchAll')], ['any', t('matchAny')]] as [Mode, string][]).map(([m, l]) => h('button', { type: 'button', role: 'radio', 'aria-pressed': String(st.mode === m), 'aria-checked': String(st.mode === m), onclick: () => { st.mode = m; save(st); drawSeg(); } }, l)));
  drawSeg();
  const toggle = (label: string, key: 'wholeWord' | 'exact') => {
    const mark = icon('check');
    const b = h('button', { type: 'button', class: 'chip small' + (st[key] ? ' on' : ''), 'aria-pressed': String(st[key]), onclick: () => { st[key] = !st[key]; save(st); sync(); } }, mark, h('span', null, label));
    const sync = () => { b.classList.toggle('on', st[key]); b.setAttribute('aria-pressed', String(st[key])); (mark as unknown as HTMLElement).style.display = st[key] ? '' : 'none'; };
    sync();
    return b;
  };

  // Which books
  const scopeRow = h('div', { class: 'chip-row wrap' });
  const drawScope = () => {
    const chip = (on: boolean, label: string, fn: () => void, ic?: IconName) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: fn }, ic ? icon(ic) : null, h('span', { dir: 'auto' }, label));
    scopeRow.replaceChildren(
      chip(scope.kind === 'all', t('allBooksN', { n: localDigits(pool.length) }), () => { scope = { kind: 'all' }; drawScope(); }, 'books'),
      ...folders.filter((f) => pool.some((b) => b.folderId === f.id)).map((f) => chip(scope.kind === 'folder' && scope.id === f.id, f.name, () => { scope = { kind: 'folder', id: f.id }; drawScope(); }, 'folder')),
      chip(scope.kind === 'picked', scope.kind === 'picked' ? t(scope.leaveOut ? 'leftOutBooksN' : 'chosenBooksN', { n: localDigits(scope.ids.size) }) : t('chooseBooks'), () => pickBooks(), 'grid'));
  };
  const fmtRow = h('div', { class: 'chip-row wrap' });
  const drawFormats = () => {
    const present = [...new Set(pool.map((b) => b.format))];
    fmtRow.replaceChildren(...present.map((f) => triChip(formats.get(f), h('span', { dir: 'auto' }, `${FORMAT_LABEL[f] ?? formatLabel(f)} · ${localDigits(pool.filter((b) => b.format === f).length)}`), () => { cycle(formats, f); persist(); drawFormats(); })));
  };
  const allTags = [...new Set(pool.flatMap((b) => b.tags ?? []))].sort();
  const tagRow = h('div', { class: 'chip-row wrap' });
  const drawTags = () => tagRow.replaceChildren(...allTags.map((tg) => triChip(tags.get(tg), h('span', { dir: 'auto' }, tagLabel(tg)), () => { cycle(tags, tg); persist(); drawTags(); }, tagIcon(tg))));
  drawScope(); drawFormats(); drawTags();

  const pickBooks = () => {
    const chosen = new Set(scope.kind === 'picked' ? scope.ids : []);
    let leaveOut = scope.kind === 'picked' && scope.leaveOut;
    const p = openSheet(t('chooseBooks'), t('close'), { stack: true }); p.body.style.fontFamily = 'var(--font-ui)';
    const how = h('div', { class: 'segmented' });
    const drawHow = () => how.replaceChildren(...([[false, t('searchOnlyThese')], [true, t('leaveTheseOut')]] as [boolean, string][]).map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(leaveOut === v), onclick: () => { leaveOut = v; drawHow(); } }, l)));
    drawHow();
    const filter = h('input', { type: 'search', placeholder: t('searchPlaceholder'), dir: 'auto' }) as HTMLInputElement;
    const list = h('div', { class: 'dest-list' });
    const draw = () => {
      const qw = searchFormOf(filter.value.trim()).split(/\s+/).filter(Boolean);
      list.replaceChildren(...pool.filter((b) => { if (!qw.length) return true; const k = namesSearchForm(b); return qw.every((w) => k.includes(w)); }).map((b) => h('label', { class: 'dest-row' },
        h('input', { type: 'checkbox', checked: chosen.has(b.id), onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) chosen.add(b.id); else chosen.delete(b.id); } }),
        h('span', { class: 'name' }, h('bdi', null, b.title), h('small', null, ` · ${FORMAT_LABEL[b.format] ?? formatLabel(b.format)}`)))));
    };
    filter.addEventListener('input', draw); draw();
    p.body.append(how, filter, list);
    p.actions.append(h('button', { class: 'btn small', type: 'button', onclick: () => { chosen.clear(); draw(); } }, t('clearSelection')),
      h('button', { class: 'btn small primary', type: 'button', onclick: () => { p.close(); scope = chosen.size ? { kind: 'picked', ids: chosen, leaveOut } : { kind: 'all' }; drawScope(); } }, icon('check'), t('done')));
  };

  // (What is chosen in them, said on their closed head too: a filter forgotten hides books.)
  const inForce = h('small', { class: 'ls-inforce', dir: 'auto' });
  const drawInForce = () => {
    const three = (m: Map<string, 'in' | 'out'>, name: (k: string) => string) => [...m].map(([k, v]) => (v === 'out' ? `\u2212\u00a0${name(k)}` : name(k)));
    inForce.textContent = [st.mode !== 'phrase' ? t(st.mode === 'all' ? 'matchAll' : 'matchAny') : '', st.wholeWord ? t('wholeWords') : '', st.exact ? t('matchMarks') : '',
      scope.kind === 'folder' ? folders.find((f) => scope.kind === 'folder' && f.id === scope.id)?.name ?? '' : scope.kind === 'picked' ? t(scope.leaveOut ? 'leftOutBooksN' : 'chosenBooksN', { n: localDigits(scope.ids.size) }) : '',
      ...three(formats, (f) => FORMAT_LABEL[f] ?? formatLabel(f)), ...three(tags, tagLabel)].filter(Boolean).join(listSep());
  };
  const filters = h('details', { class: 'fold ls-filters' },
    h('summary', null, icon('sort'), h('span', null, t('searchFilters')), inForce),
    h('div', { class: 'ls-field' }, h('span', { class: 'label' }, t('searchMatch')), seg, h('div', { class: 'chip-row wrap' }, toggle(t('wholeWords'), 'wholeWord'), toggle(t('matchMarks'), 'exact'))),
    h('div', { class: 'ls-field' }, h('span', { class: 'label' }, t('searchIn')), scopeRow),
    h('div', { class: 'ls-field' }, h('span', { class: 'label' }, t('filterFormats')), fmtRow, h('span', { class: 'hint' }, t('filterTriHint'))),
    ...(allTags.length ? [h('div', { class: 'ls-field' }, h('span', { class: 'label' }, t('tags')), tagRow)] : []));
  if (st.wholeWord || st.exact || st.mode !== 'phrase' || formats.size || tags.size) filters.open = true;
  drawInForce(); filters.addEventListener('toggle', drawInForce);

  const status = h('div', { class: 'src ls-status' });
  const bar = h('div', { class: 'progress-bar', hidden: true }, h('span'));
  const results = h('div', { class: 'ls-results' });
  sh.body.append(h('div', { class: 'ls-bar' }, input, go, stop, bar), recent, filters, status, results);
  // Back from a result: the same search again (the books' text is kept, so it is quick), and the list scrolled to where it
  // was as soon as it reaches so far — unless it has been scrolled meanwhile.
  let wanted = back?.scroll ?? 0;
  const scrollBack = (end = false) => { const b = sh.body; if (wanted && (end || b.scrollHeight - b.clientHeight >= wanted)) { const y = wanted; wanted = 0; b.scrollTop = y; } };
  for (const ev of ['wheel', 'touchmove', 'scroll'] as const) sh.body.addEventListener(ev, () => { wanted = 0; scrolled = sh.body.scrollTop; }, { passive: true });
  input.value = back?.q ?? words;
  // (Closed before it had gone through every book: its words only — reading the rest was not asked for again.)
  if (input.value && (!again || again.whole)) void run();
  if (!input.value || (!TOUCH && (again || words))) setTimeout(() => { const put = recent.hidden; input.focus(); recent.hidden = put; }, 60);
  // (Words that were there already: the first thing typed takes their place.)
  if (input.value) input.addEventListener('focus', () => input.select(), { once: true });

  function targets(): Book[] {
    let list = pool;
    if (scope.kind === 'folder') { const id = scope.id; list = list.filter((b) => b.folderId === id); }
    if (scope.kind === 'picked') { const ids = scope.ids, out = scope.leaveOut; list = list.filter((b) => ids.has(b.id) !== out); }
    const fin = [...formats].filter(([, v]) => v === 'in').map(([k]) => k), fout = [...formats].filter(([, v]) => v === 'out').map(([k]) => k);
    if (fin.length) list = list.filter((b) => fin.includes(b.format));
    if (fout.length) list = list.filter((b) => !fout.includes(b.format));
    const tin = [...tags].filter(([, v]) => v === 'in').map(([k]) => k), tout = [...tags].filter(([, v]) => v === 'out').map(([k]) => k);
    if (tin.length) list = list.filter((b) => (b.tags ?? []).some((tg) => tin.includes(tg)));
    if (tout.length) list = list.filter((b) => !(b.tags ?? []).some((tg) => tout.includes(tg)));
    return list;
  }

  async function run() {
    const q = input.value.trim();
    token.cancelled = true; token = { cancelled: false }; const my = token;
    // (What an earlier search found is not left standing under words it was not found by.)
    if (tooShort(q)) { asked = ''; status.textContent = t('searchTooShort'); results.replaceChildren(); return; }
    if (TOUCH) input.blur();   // (The phone's keyboard lay over the results.)
    st.recent = [q, ...st.recent.filter((x) => x !== q)].slice(0, 12); save(st); drawRecent(); recent.hidden = true; filters.open = false; drawInForce();
    asked = q; whole = false; order.length = 0;
    const opts: Options = { mode: st.mode, wholeWord: st.wholeWord, exact: st.exact };
    results.replaceChildren(); go.hidden = true; if (!back || q !== back.q) { shownOf.clear(); wanted = 0; } stop.hidden = false; bar.hidden = false;
    const list = await searchOrder(targets(), q); if (my !== token) return;
    // (Come back to: the books in the order they had then — the one just read is the last opened now, and would be first.)
    if (back?.order && q === back.q) { const at = new Map(back.order.map((id, i) => [id, i])); list.sort((a, b) => (at.get(a.id) ?? Infinity) - (at.get(b.id) ?? Infinity) || 0); }
    const fill = bar.firstElementChild as HTMLElement;
    let found = 0, away = 0; const skipped = new Map<string, string>(), scans = new Map<string, string>(); let breath = performance.now();
    // (Every book is looked through one way before the next way is tried: «ماء» as written, and loosely only when no book
    // has it so.)
    for (const way of waysOf(q, opts.exact)) {
      away = 0;
      for (let i = 0; i < list.length && !my.cancelled; i++) {
        // (The page gets a frame now and then even through a run of books with nothing in them.)
        if (performance.now() - breath > 40) { await new Promise((res) => setTimeout(res, 0)); breath = performance.now(); if (my.cancelled) break; }
        const b = list[i]; if (skipped.has(b.id)) continue;
        status.textContent = t('searchingBook', { n: localDigits(i + 1), total: localDigits(list.length), title: b.title });
        fill.style.width = `${(i / list.length) * 100}%`;
        const units = await unitsOf(b, { live: () => !my.cancelled, onPage: (n, total) => { if (!my.cancelled) { status.textContent = t('readingBookPages', { title: b.title, n: localDigits(n), total: localDigits(total) }); fill.style.width = `${((i + n / total) / list.length) * 100}%`; } } });
        if (my.cancelled) break;
        if (typeof units === 'string') { skipped.set(b.id, units === 'protected' ? t('protectedBook', { title: b.title }) : b.title); continue; }
        for (const u of units) away += u.away ?? 0;
        const r = searchUnits(units, q, opts, way);
        if (!r.total) { if (scanned(b, units)) scans.set(b.id, t('scannedBook', { title: b.title })); continue; }
        scans.delete(b.id);
        found += r.total; order.push(b.id);
        results.append(group({ book: b, hits: r.hits, total: r.total }, q, opts)); scrollBack();
        await new Promise((res) => setTimeout(res, 0));
      }
      if (found || my.cancelled) break;
    }
    // (Another search has taken this one's place, or the sheet was closed: what it says now is not this one's to change.)
    if (my !== token || !sh.el.isConnected) return;
    whole = !my.cancelled; scrollBack(true);
    fill.style.width = '100%'; go.hidden = false; stop.hidden = true; setTimeout(() => { if (my === token) bar.hidden = true; }, 400);
    scans.forEach((why, id) => skipped.set(id, why));
    // («No results» only of books that were searched: a scan has no text to say it of.)
    const none = !found && !(skipped.size && skipped.size === list.length);
    status.replaceChildren([my.cancelled ? t('cancelled') : '', found ? foundText(found, order.length) : none ? t('noResults') : '', away ? t('searchPagesLeft', { n: countPages(away) }) : ''].filter(Boolean).join(' · '));
    // (Which ones and why: there to be read — a tooltip is nothing on a phone.)
    if (skipped.size) status.append(h('details', { class: 'fold ls-skipped', open: !found }, h('summary', null, skippedText(skipped.size)), h('ul', null, ...[...skipped.values()].map((x) => h('li', { dir: 'auto' }, x)))));
    if (none && !my.cancelled && opts.mode === 'phrase' && /\S\s+\S/.test(q)) results.append(h('button', { type: 'button', class: 'btn tonal ls-all', onclick: () => { st.mode = 'all'; save(st); drawSeg(); void run(); } }, icon('search'), h('span', null, t('matchAll'))));
  }

  /** One book's results: its cover, title and count, then its hits (more on request). */
  function group(r: BookResult, q: string, o: Options): HTMLElement {
    const cover = coverUrl(r.book);
    const list = h('ol', { class: 'ls-hits' });
    const SHOW = 8; let shown = 0; const want = shownOf.get(r.book.id) ?? SHOW;
    const more = h('button', { type: 'button', class: 'btn small tonal ls-more' });
    const drawMore = () => {
      for (const hit of r.hits.slice(shown, shown + (shown ? 40 : SHOW))) {
        // (On a phone a row has three lines at most, the word found in the first two: less of what comes before it.)
        const before = innerWidth < 600 ? wordsAround(hit.before, '', 45).before : hit.before;
        list.append(h('li', null, h('button', { type: 'button', class: 'ls-hit', onclick: () => {
          setJump({ id: r.book.id, q, o, unit: hit.unit, at: hit.at, match: hit.match, before: hit.before, after: hit.after });
          setReturn(asReturn(q)); asked = '';
          sh.close(); navigate(`/read/${r.book.id}`);
        } },
          h('span', { class: 'ls-where' }, r.book.format === 'pdf' ? t('pageN', { n: localDigits(hit.label) }) : [h('bdi', null, hit.label), hit.page ? ` · ${hit.page.includes('/') ? localDigits(hit.page) : t('pageN', { n: localDigits(hit.page) })}` : '']),
          h('span', { class: 'ls-ctx', dir: 'auto' }, before, h('mark', null, hit.match), hit.after))));
      }
      shown = Math.min(r.hits.length, shown + (shown ? 40 : SHOW));
      shownOf.set(r.book.id, shown);
      more.hidden = shown >= r.hits.length;
      const left = r.hits.length - shown;
      more.textContent = getLang() === 'ar' ? `عرض ${arCount(left, { one: 'نتيجة أخرى', two: 'نتيجتين أخريين', few: 'نتائج أخرى', many: 'نتيجة أخرى', hundred: 'نتيجة أخرى' })}` : t('showMoreN', { n: localDigits(left) });
    };
    more.addEventListener('click', drawMore);
    drawMore();
    while (shown < Math.min(want, r.hits.length)) drawMore();
    const head = h('summary', { class: 'ls-book' },
      cover ? h('img', { class: 'ls-cover', src: cover, alt: '' }) : h('span', { class: 'ls-cover blank' }, icon('books')),
      h('span', { class: 'ls-title' }, h('b', { dir: 'auto' }, r.book.title), h('small', null, `${FORMAT_LABEL[r.book.format] ?? formatLabel(r.book.format)}${r.book.author ? ' · ' : ''}`, r.book.author ? h('bdi', null, r.book.author) : '')),
      h('span', { class: 'ls-count' }, localDigits(r.total > r.hits.length ? `${r.hits.length}+` : String(r.total))));
    const el = h('details', { class: 'ls-group', open: true }, head, list, more);
    return el;
  }
}
