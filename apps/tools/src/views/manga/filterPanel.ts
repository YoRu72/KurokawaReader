// The filters of a manga search: a full page on a phone, a panel beside the results on a computer (`host`), where every
// change is told at once (onChange). A thing is wanted, left out or off: a tap goes round, a right click or a long press
// leaves out at once. What is for adults is not there at all while its switch is off. Closing it any way keeps what was
// chosen. The chips of a closed group are made when it is first opened.
import { addedText, filterCss, chosenRow, langName, roleName, scoreText, spanText, withoutAdult } from './chosen';
import { debounce, h, icon, iconButton, onLongPress } from '../../ui/dom';
import { pushLayer } from '../../ui/backstack';
import { navigate } from '../../router';
import { rangeSlider, type RangeSlider, type Span } from '../../ui/rangeSlider';
import { getLang, localDigits, t } from '../../i18n';
import type { Strings } from '../../i18n/en';
import { catName } from '../../anime/tagFilter';
import type { EngineSource } from '../../manga/engine';
import { ADDED, AUDIENCES, LEFT_OUT_TYPES, SORTS, STATUSES, TYPES, audienceId, chosenCount, clean, emptyQuery, isEmpty, lastingOf, namedTri, nextTri, personTri, setNamed, setPerson, setTri, toLink, triOf, type LeftOut, type LeftOutType, type MangaQuery, type PersonRole, type Rating, type Sort, type Tri } from '../../manga/query';
import { OLD_OTHER } from '../../manga/kinds';
import { onBook, openBook } from '../../manga/nameBook';
import { namesFound, namesHere, type NameHit } from '../../manga/nameFind';
import { adultOn, alwaysOut, choicesNow, onPolicyChange, ratingsNow, rememberRatings, savedNow, setAlwaysOut, sourcesAllowed, tagsNow } from '../../manga/policy';
import { readingLangs } from '../../manga/prefs';
import { findTags, loadAliases } from '../../manga/tagFind';
import { learnedTags, loadLearned, onLearned, type LearnedTag } from '../../manga/tagLearn';
import { mayName, tagById, tagName, type TagGroup } from '../../manga/tags';

/** `can`: how many of the extensions can filter by it themselves, when that is known. `adult`: whether works for adults are
 *  among what it finds (not said: taken to be, while they may be). */
export interface FilterCount { n: number; more: boolean; can?: number; adult?: boolean }
export interface FilterOptions {
  /** A computer: the side panel's place, beside the results. Without it, a page over everything. */
  host?: HTMLElement;
  onChange?: (q: MangaQuery) => void;
  /** How many works a query finds (null: nobody can say). */
  count: (q: MangaQuery, signal: AbortSignal) => Promise<FilterCount | null>;
  /** Whether what a query found has works for adults in it, where that is known beside the number (`FilterCount.adult`). */
  brought?: (q: MangaQuery) => boolean | undefined;
  /** The extensions one may choose among. */
  sources?: () => Promise<readonly EngineSource[]>;
}
interface Panel { take(q: MangaQuery): void; close(): void }
let now: Panel | null = null;
/** Open the filters on a query. Answers when they close: the query as chosen, or null when nothing was changed and they
 *  were only closed (the big button always answers with the query). */
export function openFilters(q: MangaQuery, o: FilterOptions): Promise<MangaQuery | null> {
  now?.close(); return new Promise((done) => { now = panel(q, o, (v) => { now = null; done(v); }); });
}
export const filtersOpen = (): boolean => !!now;
/** The query changed elsewhere while the panel is open (a chip over the results, the typed field). */
export const syncFilters = (q: MangaQuery): void => now?.take(q);
export const closeFilters = (): void => now?.close();

/* ---------- chips ---------- */
/** One chip: what it stands at, a tap, and (where a thing can be left out) leaving it out at once. */
interface Chip { el: HTMLButtonElement; paint(): void; tap(): void; out?: () => void }
interface ChipOpts { id?: string; label: string; /** Words beside it, smaller. */ note?: string; /** What the note means, where it is only a number. */ tip?: string; at: () => Tri | undefined; tap: () => void; out?: () => void; /** Its icon when wanted, a check if none. */ mark?: () => string; /** More said after its name. */ more?: () => string; plain?: string }

const SORT_KEYS: Record<Sort, keyof Strings> = { match: 'mfSortMatch', follows: 'mfSortFollows', score: 'sortScore', latest: 'mfSortLatest', added: 'mfSortAdded', title: 'sortTitle', year: 'animeYear', views7: 'mfViews7', views30: 'mfViews30', views90: 'mfViews90', viewsAll: 'mfViewsAll' };
const CHAPTERS = [0, 1, 5, 10, 20, 30, 40, 50, 75, 100, 150, 200, 300, 500, 750, 1000];
const years = (): number[] => { const end = new Date().getFullYear(); return [...[1950, 1960, 1965, 1970, 1975, 1980, 1985], ...Array.from({ length: end - 1989 }, (_, i) => 1990 + i)]; };
const SCORES = [0, 10, 20, 30, 40, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95];
const READ_FIRST = ['ar', 'en', 'ja', 'ko', 'zh']; const READ_MORE = ['es', 'es-419', 'pt-BR', 'pt', 'fr', 'de', 'it', 'ru', 'tr', 'id', 'vi', 'th', 'pl', 'uk', 'fa', 'hi', 'ms', 'fil', 'zh-Hant'];
const ORIGIN_FIRST = ['ja', 'ko', 'zh', 'en']; /** (Languages that are a type of their own are among the types.) */
const ORIGIN_MORE = ['fr', 'es', 'it', 'de', 'pt', 'ru', 'pl', 'tr'];
/** Which groups were opened or closed by hand, kept while the app runs. */
const opened = new Map<string, boolean>();

function panel(q0: MangaQuery, o: FilterOptions, done: (q: MangaQuery | null) => void): Panel {
  filterCss(); void loadAliases().then(() => find.input.value && search(), () => undefined); void loadLearned().then(() => { if (closed) return; teach(); paint(); }, () => undefined);
  const pc = document.documentElement.classList.contains('pc'); const lang = getLang(); const start = toLink(q0);
  let q = withoutAdult(q0); let out: LeftOut = alwaysOut(); let closed = false;
  let given: readonly EngineSource[] | null = null; let sources: readonly EngineSource[] | null = null; let stops: (() => void)[] = [];
  /** A query without what is not there now: ratings, tags and extensions for adults while their switch is off. */
  const allowed = (x: MangaQuery): MangaQuery => {
    const y = withoutAdult(x); if (!given || !Array.isArray(y.sources)) return y; const here = new Set(sources?.map((s) => s.id)); const no = new Set(given.filter((s) => !here.has(s.id)).map((s) => s.id));
    const ids = y.sources.filter((id) => !no.has(id)); return ids.length === y.sources.length ? y : { ...y, sources: ids.length ? ids : 'all' };
  };

  /* ---------- the query, changed ---------- */
  const chips = new Map<HTMLElement, Chip>(); let paints: (() => void)[] = [];
  const paint = (): void => { for (const c of chips.values()) c.paint(); for (const f of paints) f(); };
  // (`soon`: a slider being drawn along tells the page of results once it rests, not at every step.)
  let telling = 0; const tell = (soon = false): void => { clearTimeout(telling); if (soon) telling = window.setTimeout(() => o.onChange?.(q), 250); else o.onChange?.(q); };
  const change = (to: MangaQuery, soon = false): void => { const next = allowed(to); if (toLink(next) === toLink(q)) return; q = next; paint(); recount(); tell(soon); };
  const always = (id: string): boolean => { const at = lastingOf(id); return !!at && (out[at[0]] as string[]).includes(at[1]); };
  /** What a tag or a type stands at: what this search says, else what is always left out. */
  const stand = (id: string): Tri | undefined => triOf(q, id) ?? (always(id) ? -1 : undefined);
  const word = (id: string, note?: string, tip?: string): Chip => {
    const name = tagName(id, lang); const only = tagById(id)?.young === 'never'; const told = () => `${name}: ${stand(id) === 1 ? t('tagRequired') : stand(id) === -1 ? t('tagLeftOut') : t('animeAny')}`;
    const to = (next: MangaQuery) => { change(next); say(told()); };
    return chip({ id, label: name, note: note ?? (only ? t('mfOnlyOut') : undefined), tip, at: () => stand(id),
      // (Always left out: a tap asks for it in this one search, a second goes back.)
      tap: () => to(always(id) ? setTri(q, id, triOf(q, id) === 1 || only ? undefined : 1) : nextTri(q, id)), out: () => to(setTri(q, id, triOf(q, id) === -1 ? undefined : -1)) });
  };
  function chip(c: ChipOpts): Chip {
    const el = h('button', { type: 'button', class: 'mf-chip', tabindex: '-1', ...(c.id ? { 'data-id': c.id } : {}), ...(c.tip ? { title: c.tip } : {}) }) as HTMLButtonElement; let was = '';
    const name = h('span', { class: 'mf-n', dir: 'auto' }, c.label); const note = c.note ? h('small', { dir: 'auto' }, c.note) : null;
    const me: Chip = { el, tap: c.tap, out: c.out, paint: () => {
      const s = c.at(); const mark = s === 1 ? c.mark?.() ?? 'check' : s === -1 ? 'minus' : c.plain ?? ''; const more = c.more?.() ?? ''; const key = `${s}|${mark}|${more}`; if (key === was) return; was = key;
      el.className = `mf-chip${s === 1 ? ' yes' : s === -1 ? ' no' : ''}`; el.setAttribute('aria-pressed', String(s === 1 || s === -1));
      const state = s === -1 ? t('tagLeftOut') : s === 1 && c.out ? t('tagRequired') : ''; el.setAttribute('aria-label', [c.label, c.tip ?? c.note, more, state].filter(Boolean).join(t('listSep')));
      el.replaceChildren(...(mark ? [icon(mark)] : []), name, ...(note ? [note] : []));
    } };
    me.paint(); return me;
  }
  /** A row of chips, one stop for the Tab key; the arrows go between them. */
  const row = (label: string, list: Chip[], cls = ''): HTMLElement => {
    const el = h('div', { class: `mf-row${cls}`, role: 'group', 'aria-label': label });
    fillRow(el, list); onLongPress(el, (e) => { const c = chips.get((e.target as Element).closest<HTMLElement>('.mf-chip')!); c?.out?.(); }); return el;
  };
  const fillRow = (el: HTMLElement, list: Chip[]): void => {
    const had = [...el.children].indexOf(document.activeElement!); for (const x of el.children) chips.delete(x as HTMLElement); for (const c of list) chips.set(c.el, c); el.replaceChildren(...list.map((c) => c.el)); if (list[0]) list[0].el.tabIndex = 0;
    if (had >= 0) list[Math.min(had, list.length - 1)]?.el.focus({ preventScroll: true });
  };

  /* ---------- groups ---------- */
  const badge = (ids: () => string[], total?: number | (() => number)): HTMLElement => {
    const el = h('span', { class: 'mf-badge' }); const draw = (): void => {
      const all = ids().map((id) => triOf(q, id)); const yes = all.filter((x) => x === 1).length, no = all.filter((x) => x === -1).length;
      el.classList.toggle('has', !!(yes || no)); el.hidden = !yes && !no && total === undefined;
      if (yes && no) { el.setAttribute('aria-label', `${t('mfChosenN', { n: localDigits(yes) })}, ${t('mfOutN', { n: localDigits(no) })}`); el.replaceChildren(icon('check'), localDigits(yes), icon('minus'), localDigits(no)); }
      else { el.removeAttribute('aria-label'); el.textContent = yes ? t('mfChosenN', { n: localDigits(yes) }) : no ? t('mfOutN', { n: localDigits(no) }) : localDigits((typeof total === 'function' ? total() : total) ?? 0); }
    }; paints.push(draw); draw(); return el;
  };
  interface GroupOpts { title: string; badge?: HTMLElement; hint?: string; /** Beside the title. */ side?: HTMLElement; body: () => (HTMLElement | null)[]; /** Closed or open to begin with; without it, it cannot be closed. */ open?: boolean; cls?: string }
  const group = (id: string, g: GroupOpts): HTMLElement => {
    const title = h('span', { class: 'mf-t' }, g.title); const box = h('div', { class: 'mf-in', id: `mf-${id}` }); const hint = g.hint ? h('p', { class: 'mf-hint' }, g.hint) : null;
    if (g.open === undefined) { box.append(...g.body().filter((x) => x !== null)); return h('section', { class: `mf-g${g.cls ? ` ${g.cls}` : ''}`, 'data-g': id }, h('div', { class: 'mf-gh' }, h('h3', null, title), g.badge, h('span', { class: 'grow' }), g.side), hint, box); }
    let made = false; const head = h('button', { type: 'button', class: 'mf-gh', 'aria-controls': `mf-${id}` }, title, g.badge, h('span', { class: 'grow' }), icon('chevronDown'));
    const set = (on: boolean) => { head.setAttribute('aria-expanded', String(on)); box.hidden = !on; if (hint) hint.hidden = !on; if (on && !made) { made = true; box.append(...g.body().filter((x) => x !== null)); } };
    head.addEventListener('click', () => { const on = !!box.hidden; opened.set(id, on); set(on); }); set(opened.get(id) ?? g.open);
    return h('section', { class: `mf-g folds${g.cls ? ` ${g.cls}` : ''}`, 'data-g': id }, h('h3', null, head), hint, box);
  };
  const seg = (label: string, opts: [string, string][], at: () => string, pick: (v: string) => void): HTMLElement => {
    const bs = opts.map(([v, name]) => h('button', { type: 'button', onclick: () => pick(v) }, name)); const draw = () => bs.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === at())));
    paints.push(draw); draw(); return h('div', { class: 'mf-seg', role: 'group', 'aria-label': label }, ...bs);
  };
  /** A group of tags. `first`: only so many to begin with (and those chosen), the rest at a tap. */
  const tagGroup = (id: string, title: string, list: string[], { first = Infinity, ...g }: Partial<GroupOpts> & { open?: boolean; first?: number }): HTMLElement => {
    let all = list.length <= first + 6;
    const body = () => {
      const el = row(title, []); const draw = () => fillRow(el, [...(all ? list : list.slice(0, first)).map((x) => word(x)), ...(all ? [] : [chip({ id: `${id}:all`, label: t('showAllN', { n: localDigits(list.length) }), plain: 'plus', at: () => undefined, tap: () => { all = true; draw(); } })])]);
      const see = () => { if (!all && list.slice(first).some((x) => stand(x))) { all = true; draw(); } }; draw(); see(); paints.push(see); return [el];
    };
    return group(id, { title, badge: badge(() => list, list.length), body, ...g });
  };
  const field = (label: string, name: string): { el: HTMLElement; input: HTMLInputElement; clear: () => void } => {
    const input = h('input', { type: 'text', placeholder: label, 'aria-label': label, enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-field': name }) as HTMLInputElement;
    const clear = () => { input.value = ''; input.dispatchEvent(new Event('input')); }; const x = iconButton('close', t('tagFieldClear'), () => { clear(); input.focus(); }); x.hidden = true; input.addEventListener('input', () => { x.hidden = !input.value; if (input.value) input.dir = 'auto'; else input.removeAttribute('dir'); });
    return { el: h('div', { class: 'mf-field' }, icon('search'), input, x), input, clear };
  };

  /* ---------- a tag, found ---------- */
  const find = field(t('animeTagSearch'), 'tag'); const found = h('div', { class: 'mf-found', hidden: true }); const foundRow = row(t('animeTagSearch'), []); const none = h('p', { class: 'mf-hint' }, t('tagNoMatch')); found.append(foundRow, none);
  let scrolled = 0;
  function search(): void {
    const text = find.input.value.trim(); if (text && !root.classList.contains('finding')) scrolled = body.scrollTop;
    const list = text ? findTags(text, { lang, adult: adultOn(), limit: 40 }) : [];
    fillRow(foundRow, list.map((f) => word(f.id, f.outOnly ? t('mfOnlyOut') : f.by))); found.hidden = !text; none.hidden = !!list.length; foundRow.hidden = !list.length;
    const was = root.classList.contains('finding'); root.classList.toggle('finding', !!text); if (text) body.scrollTop = 0; else if (was) body.scrollTop = scrolled;
  }
  find.input.addEventListener('input', search);
  find.input.addEventListener('keydown', (e) => {
    if (e.isComposing) return; const first = foundRow.querySelector<HTMLElement>('.mf-chip');
    if (e.key === 'Enter' && first) { e.preventDefault(); chips.get(first)?.tap(); find.input.select(); } else if (e.key === 'ArrowDown' && first) { e.preventDefault(); e.stopPropagation(); first.focus(); }
  });

  /* ---------- people, magazines, groups of translators ---------- */
  const books: (() => void)[] = [];
  const nameField = (kind: 'people' | 'magazines' | 'groups', label: string, role: PersonRole = 'any'): HTMLElement => {
    const f = field(label, kind === 'people' ? role : kind); const picked = row(label, [], ' mf-picked'); const list = h('div', { class: 'mf-names', role: 'group', 'aria-label': label, hidden: true }); const note = h('p', { class: 'mf-hint', role: 'status', hidden: true });
    const get = (x: NameHit, r: PersonRole = role): Tri | undefined => (kind === 'people' ? personTri(q, { ...x, role: r }) : namedTri(q, kind, x.name));
    const put = (from: MangaQuery, x: NameHit, v: Tri | undefined, r: PersonRole = role): MangaQuery => (kind === 'people' ? setPerson(from, { name: x.name, key: x.key, role: r }, v) : setNamed(from, kind, x.name, v));
    let had = '';
    const draw = (): void => {
      const mine: (NameHit & { role?: PersonRole })[] = kind === 'people' ? q.people.filter((p) => p.role === role || (role === 'author' && p.role === 'any')) : Object.keys(q[kind]).map((name) => ({ name }));
      const key = JSON.stringify(mine.map((x) => [x.name, x.role])); if (key !== had) {
        had = key; fillRow(picked, mine.map((x) => { const r = x.role; const go = (v: Tri | undefined) => { change(put(q, x, v, r)); say(`${x.name}: ${v === 1 ? t('tagRequired') : v === -1 ? t('tagLeftOut') : t('animeAny')}`); };
          return chip({ label: x.name, note: r === 'any' ? roleName('any') : undefined, at: () => get(x, r), tap: () => go(get(x, r) === 1 ? -1 : undefined), out: () => go(-1) }); }));
      } picked.hidden = !mine.length;
    }; paints.push(draw); draw();
    let ask: AbortController | null = null, heard = false; const shut = () => { ask?.abort(); ask = null; list.hidden = true; note.hidden = true; list.replaceChildren(); };
    const pick = (x: NameHit, v: Tri) => { const next = put(q, x, v); f.clear(); shut(); change(next); say(`${x.name}: ${t(v === 1 ? 'tagRequired' : 'tagLeftOut')}`); if (pc) f.input.focus({ preventScroll: true }); else picked.scrollIntoView({ block: 'nearest' }); };
    // (How many works and sources know the name: what tells the one that is meant from one written like it.)
    const nOf = (n: number, one: 'mnmWork1' | 'mnmSource1', many: 'mlWorkN' | 'mnmSourceN'): string => (n === 1 ? t(one) : t(many, { n: localDigits(n.toLocaleString('en-US')) }));
    const known = (x: NameHit): HTMLElement | null => (x.works || x.sources ? h('small', { class: 'mf-c' }, ...[x.works ? h('span', null, nOf(x.works, 'mnmWork1', 'mlWorkN')) : null, x.sources ? h('span', null, nOf(x.sources, 'mnmSource1', 'mnmSourceN')) : null].filter((y) => !!y)) : null);
    let drawn = ''; const show = (hits: NameHit[], typed: string): void => {
      // (A name that may only be left out is not offered; what is typed can always be asked for as it stands.)
      const ok = hits.filter((x) => get(x) === undefined && toLink(put(emptyQuery(), x, 1)) !== toLink(emptyQuery())).slice(0, typed ? 7 : 5); const same = ok.some((x) => x.name.toLowerCase() === typed.toLowerCase()); const now = JSON.stringify([ok, typed]); if (now === drawn && list.children.length) return; drawn = now;
      const opt = (x: NameHit, label: string, ic: string) => { const b = h('button', { type: 'button', class: 'mf-name', onclick: () => pick(x, 1) }, icon(ic), h('span', { class: 'mf-nn' }, h('span', { class: 'mf-n', dir: 'auto' }, label), x.other ? h('small', { dir: 'auto' }, x.other) : null), known(x)); onLongPress(b, () => pick(x, -1)); return b; };
      list.replaceChildren(...ok.map((x) => opt(x, x.name, x.mine ? 'history' : kind === 'people' ? 'user' : kind === 'groups' ? 'translate' : 'books')), ...(typed && !same && toLink(put(emptyQuery(), { name: typed }, 1)) !== toLink(emptyQuery()) ? [opt({ name: typed }, t('mfUseName', { name: typed }), 'plus')] : []));
      list.hidden = !list.children.length;
      // (The names come into sight under the field: over the big button, and a phone's keyboard.)
      if (!list.hidden && wrap.contains(document.activeElement)) { const top = wrap.getBoundingClientRect().top - body.getBoundingClientRect().top; if (!pc) body.scrollTop += top - 12; else list.scrollIntoView({ block: 'nearest' }); }
    };
    stops.push(shut);
    // (A name taken before this ran has emptied the field: its list does not come back.)
    const later = debounce((typed: string) => { if (closed || f.input.value.trim() !== typed) return; ask?.abort(); const c = (ask = new AbortController()); f.el.classList.add('busy'); void namesFound(kind, typed, (hits) => { if (!c.signal.aborted) { heard = true; show(hits, typed); } }, { signal: c.signal, adult: adultOn() }).catch(() => false).then((ok) => { if (c.signal.aborted) return; f.el.classList.remove('busy'); note.hidden = ok; note.textContent = ok ? '' : t('mfNamesFail'); }); }, 300);
    const look = () => { const typed = f.input.value.trim(); heard = false; ask?.abort(); f.el.classList.remove('busy'); note.hidden = true; show(namesHere(kind, typed, { adult: adultOn() }), typed); if (typed) later(typed); };
    f.input.addEventListener('input', look); f.input.addEventListener('focus', () => { if (!f.input.value) look(); });
    // (The book is read when it is first asked: what it holds comes a moment later.)
    books.push(() => { if (!heard && (f.input.value.trim() || document.activeElement === f.input)) show(namesHere(kind, f.input.value.trim(), { adult: adultOn() }), f.input.value.trim()); });
    const wrap = h('div', { class: 'mf-people' }, f.el, note, list, picked);
    wrap.addEventListener('focusout', (e) => { if (!wrap.contains(e.relatedTarget as Node | null) && !f.input.value) setTimeout(() => { if (!wrap.contains(document.activeElement)) shut(); }, 150); });
    wrap.addEventListener('keydown', (e) => {
      if (e.isComposing) return; const all = [...list.querySelectorAll<HTMLElement>('.mf-name')]; const i = all.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'Enter' && document.activeElement === f.input) { const typed = f.input.value.trim(); if (typed) { e.preventDefault(); all[0]?.click(); } }
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && all.length && (i >= 0 || document.activeElement === f.input)) { e.preventDefault(); e.stopPropagation(); const to = i + (e.key === 'ArrowDown' ? 1 : -1); if (to < 0) f.input.focus(); else all[Math.min(to, all.length - 1)].focus(); }
    });
    return wrap;
  };

  /* ---------- extensions, languages, states, ratings, numbers ---------- */
  let drawCan = (): void => undefined;
  const extensions = (): HTMLElement => {
    const state = h('span', { class: 'mf-badge' }); const line = h('p', { class: 'mf-hint', hidden: true }); const some = row(t('mfExt'), []); let had = '';
    const pick = () => void import('./sourcePick').then((m) => m.pickSources(sources ?? [], Array.isArray(q.sources) ? q.sources : [], (ids) => change({ ...q, sources: ids.length ? ids : 'all' })));
    const kinds = row(t('mfExt'), [
      chip({ id: 'ext:all', label: t('mfExtAll'), at: () => (q.sources === 'all' ? 1 : undefined), tap: () => change({ ...q, sources: 'all' }) }), chip({ id: 'ext:pinned', label: t('mfExtPinned'), at: () => (q.sources === 'pinned' ? 1 : undefined), tap: () => change({ ...q, sources: 'pinned' }) }),
      ...(o.sources ? [chip({ id: 'ext:pick', label: t('mfExtPick'), at: () => (Array.isArray(q.sources) ? 1 : undefined), tap: pick })] : []),
    ]);
    const draw = () => {
      const ids = Array.isArray(q.sources) ? q.sources : []; const n = (x: number) => localDigits(x.toLocaleString('en-US')); const can = chosenCount(q) ? total?.can : undefined; const all = sources?.filter((s) => s.supported).length ?? 0; // (Those that run.)
      state.hidden = !ids.length && !all; state.classList.toggle('has', !!ids.length); state.textContent = ids.length ? t('mfChosenN', { n: n(ids.length) }) : n(all); line.hidden = can === undefined; if (can !== undefined) line.textContent = t('mfExtCan', { n: n(can) });
      const key = `${ids.join()}|${sources?.length}`; if (key !== had) { had = key; fillRow(some, ids.slice(0, 12).map((id) => chip({ label: sources?.find((s) => s.id === id)?.name ?? id, at: () => 1, tap: () => change({ ...q, sources: ((l) => (l.length ? l : 'all'))((Array.isArray(q.sources) ? q.sources : []).filter((x) => x !== id)) }) }))); } some.hidden = !ids.length || !sources;
    }; paints.push(draw); drawCan = draw; draw();
    return group('ext', { title: t('mfExt'), badge: state, body: () => [line, kinds, some] });
  };
  const langGroup = (id: 'read' | 'origin', title: string, first: string[], rest: string[]): HTMLElement => {
    const own = id === 'read'; const mine = (): string[] => (own ? q.readIn : [...Object.keys(q.origin), ...out.langs]); let shown: string[] = []; let all = false;
    const one = (l: string): Chip => (own
      ? chip({ id: `read:${l}`, label: langName(l, true), at: () => (q.readIn.includes(l) ? 1 : undefined), tap: () => change({ ...q, readIn: q.readIn.includes(l) ? q.readIn.filter((x) => x !== l) : [...q.readIn, l] }) })
      : ((v: (to: Tri | undefined) => void) => chip({ id: `origin:${l}`, label: langName(l), at: () => q.origin[l] ?? (out.langs.includes(l) ? -1 : undefined), tap: () => v(q.origin[l] === undefined ? 1 : q.origin[l] === 1 && !out.langs.includes(l) ? -1 : undefined), out: () => v(q.origin[l] === -1 ? undefined : -1) }))(
        (to) => { const x = { ...q.origin }; if (to) x[l] = to; else delete x[l]; change({ ...q, origin: x }); say(`${langName(l)}: ${to === 1 ? t('tagRequired') : to === -1 ? t('tagLeftOut') : t('animeAny')}`); }));
    const el = row(title, []); const fill = () => { const more = [...new Set([...rest, ...(own ? (sources ?? []).map((s) => s.lang).filter((l) => /^[a-z]{2,3}(-|$)/.test(l) && l !== 'all') : [])])].filter((l) => !first.includes(l)); shown = [...new Set([...first, ...shown, ...mine(), ...(all ? more : [])])];
      fillRow(el, [...(own ? [chip({ id: 'read:any', label: t('mfAnyLang'), at: () => (q.readIn.length ? undefined : 1), tap: () => change({ ...q, readIn: [] }) })] : []), ...shown.map(one), ...(all ? [] : [chip({ id: `${id}:more`, label: t('mfMoreLangs'), plain: 'plus', at: () => undefined, tap: () => { const at = el.children.length - 1; all = true; fill(); (el.children[at] as HTMLElement | undefined)?.focus({ preventScroll: true }); } })])]); };
    // (One asked for elsewhere, by a saved search or a link, stands here too.)
    fill(); paints.push(() => { if (mine().some((l) => !shown.includes(l))) fill(); }); return group(id, { title, body: () => [el] });
  };
  const ratings = (): HTMLElement => {
    const here = ratingsNow(); const on = (r: Rating) => !q.ratings.length || q.ratings.includes(r);
    // (Every one of them chosen, or none, is the same as not asking.)
    const tap = (r: Rating) => { const next = here.filter((x) => (x === r ? !on(r) : on(x))); const ratings = next.length === here.length ? [] : next; rememberRatings(ratings); change(clean({ ...q, ratings })); };
    return group('rating', { title: t('mfRating'), body: () => [row(t('mfRating'), here.map((r) => chip({ id: `rating:${r}`, label: tagName(`rating:${r}`, lang), at: () => (on(r) ? 1 : undefined), tap: () => tap(r) })))] });
  };
  const slider = (id: 'chapters' | 'years' | 'score', title: string, stops: number[]): HTMLElement => {
    const get = (): Span => (id === 'score' ? [q.score ?? null, null] : q[id] ?? [null, null]); const text = () => (id === 'score' ? scoreText(q.score) : spanText(q[id], id === 'years')); const value = h('output', { class: 'mf-val' });
    const s: RangeSlider = rangeSlider({ value: get(), stops, one: id === 'score', low: id === 'score' ? title : t('mfLow', { name: title }), high: t('mfHigh', { name: title }), say: (v) => (v === null ? t('animeAny') : `${localDigits(v)}${id === 'score' ? '%' : ''}`),
      onChange: (v) => change(id === 'score' ? { ...q, score: v[0] ?? undefined } : { ...q, [id]: v[0] === null && v[1] === null ? undefined : v }, true) });
    const draw = () => { value.textContent = text(); value.classList.toggle('has', text() !== t('animeAny')); s.set(get()); }; paints.push(draw); draw();
    return h('div', { class: 'mf-num', 'data-num': id }, h('div', { class: 'mf-nh' }, h('span', { class: 'mf-t' }, title), value), s.el);
  };
  const sorts = (): HTMLElement => group('sort', { title: t('animeSort'), body: () => [row(t('animeSort'), SORTS.map((s) => chip({ id: `sort:${s}`, label: t(SORT_KEYS[s]), at: () => (q.sort === s ? 1 : undefined), mark: () => (s === 'match' ? 'check' : q.ascending ? 'arrowUp' : 'arrowDown'), more: () => (q.sort === s && s !== 'match' ? t(q.ascending ? 'mfAsc' : 'mfDesc') : ''),
    // (Titles from A on, everything else from the most; the same chip again turns it round.)
    tap: () => { const { ascending: up, ...rest } = q; const next = q.sort === s ? s !== 'match' && !up : s === 'title'; change({ ...rest, sort: s, ...(next ? { ascending: true } : {}) }); } })))] });

  /* ---------- always left out ---------- */
  const keep = <K extends keyof LeftOut>(k: K, v: string): void => { const l = (out[k] ?? []) as string[]; setAlwaysOut({ [k]: l.includes(v) ? l.filter((x) => x !== v) : [...l, v] }); };
  const alwaysManhwa = (): HTMLElement => {
    const box = h('input', { type: 'checkbox', role: 'switch', onchange: () => { if (box.checked !== out.types.includes('manhwa')) keep('types', 'manhwa'); if (box.checked && q.types.manhwa) change(setTri(q, 'type:manhwa', undefined)); } }) as HTMLInputElement;
    const draw = () => { box.checked = out.types.includes('manhwa'); }; paints.push(draw); draw();
    return h('label', { class: 'switch-row mf-always' }, h('span', { class: 'grow' }, h('b', null, t('mfAlwaysManhwa')), h('small', null, t('mfAlwaysHint'))), box);
  };
  const alwaysGroup = (): HTMLElement => {
    const el = row(t('mfAlways'), []); const n = h('span', { class: 'mf-badge' }); let had = '';
    // (The usual types, what is kept out already, and what this search leaves out: a tap keeps that out for good.)
    const things = (): { k: keyof LeftOut; v: string; label: string }[] => { const here = (id: string) => { const x = tagById(id); return !!x && mayName(x, adultOn()); }; const uniq = (a: string[], b: string[]) => [...new Set([...a, ...b])]; const no = (r: Partial<Record<string, Tri>>) => Object.keys(r).filter((x) => r[x] === -1);
      return [...LEFT_OUT_TYPES.filter((x) => x !== 'manhwa' && (!(OLD_OTHER as readonly string[]).includes(x) || out.types.includes(x) || triOf(q, `type:${x}`) === -1)).map((v: LeftOutType) => ({ k: 'types' as const, v, label: tagName(tagById(v) ? v : `type:${v}`, lang) })), ...uniq(out.tags, [...no(q.tags), ...no(q.audience)]).filter((id) => here(id) && lastingOf(id)?.[0] === 'tags').map((v) => ({ k: 'tags' as const, v, label: tagName(v, lang) })),
        ...uniq(out.people ?? [], q.people.filter((p) => p.want === -1).map((p) => p.name)).map((v) => ({ k: 'people' as const, v, label: v })), ...uniq(out.groups, no(q.groups)).map((v) => ({ k: 'groups' as const, v, label: v })), ...uniq(out.langs, no(q.origin)).map((v) => ({ k: 'langs' as const, v, label: langName(v) })), ...(sources ? out.sources.flatMap((v) => { const s = sources!.find((x) => x.id === v); return s ? [{ k: 'sources' as const, v, label: s.name }] : []; }) : [])]; };
    const draw = () => { const all = things(); const on = all.filter((x) => ((out[x.k] ?? []) as string[]).includes(x.v)).length; n.hidden = !on; n.textContent = localDigits(on); const key = JSON.stringify(all); if (key === had || !el.isConnected) return; had = key; fillRow(el, all.map((x) => { const flip = () => { keep(x.k, x.v); say(`${x.label}: ${t(((out[x.k] ?? []) as string[]).includes(x.v) ? 'mfAlways' : 'animeAny')}`); }; return chip({ label: x.label, at: () => (((out[x.k] ?? []) as string[]).includes(x.v) ? -1 : undefined), tap: flip, out: flip }); })); };
    paints.push(draw); const g = group('always', { title: t('mfAlways'), badge: n, hint: t('mfAlwaysHint'), open: false, body: () => { queueMicrotask(draw); return [el]; } }); draw(); return g;
  };

  /* ---------- words only the reader's own extensions have ---------- */
  let teach = (): void => undefined;
  const learnedGroup = (adult: boolean): HTMLElement => {
    const el = row(t('mfLearned'), []); let list: LearnedTag[] = [], most = 60, had = '';
    const g = group('learned', { title: t('mfLearned'), badge: badge(() => list.map((x) => x.id), () => list.length), open: false, body: () => { queueMicrotask(fill); return [el]; } });
    function fill(): void {
      if (!el.isConnected) return; const key = `${most}|${list.map((x) => x.id + x.sources).join()}`; if (key === had) return; had = key;
      fillRow(el, [...list.slice(0, most).map((x) => (x.sources > 1 ? word(x.id, localDigits(x.sources), t('mfExtN', { n: localDigits(x.sources) })) : word(x.id))), ...(list.length > most ? [chip({ id: 'learned:more', label: t('mfMoreTags'), plain: 'plus', at: () => undefined, tap: () => { most += 120; fill(); } })] : [])]);
    }
    teach = () => { list = learnedTags({ adult, lang }).tags; g.hidden = !list.length; fill(); }; teach(); return g;
  };

  /* ---------- the page ---------- */
  const strip = pc ? null : chosenRow(q, (next) => change(next), { sourceName: (id) => sources?.find((s) => s.id === id)?.name });
  // (The first chip brings the strip, the last one takes it away: what is under the finger stays there.)
  let high = 0; const drawStrip = (): void => { if (!strip) return; const had = !strip.hidden; strip.update(q); if (had === !strip.hidden || !root.isConnected) return; const now = strip.offsetHeight; body.scrollTop += now - high; high = now; };
  const live = h('div', { class: 'mf-say', role: 'status' }); const say = (text: string): void => { live.textContent = text; };
  const resetB = h('button', { type: 'button', class: 'btn text mf-reset', onclick: () => { find.clear(); if (q.ratings.length) rememberRatings([]); change({ ...emptyQuery(), text: q.text }); say(t('reset')); } }, t('reset')) as HTMLButtonElement;
  const xB = iconButton('close', t('close'), () => close());
  const title = h('h2', null, t('animeFilters')); const head = h('div', { class: 'mf-head' }, ...(pc ? [title, resetB, xB] : [xB, title, resetB]));
  const body = h('div', { class: 'mf-body' });
  const showB = h('button', { type: 'button', class: 'btn primary mf-show', onclick: () => finish(q) }) as HTMLButtonElement;
  const saveB = h('button', { type: 'button', class: 'btn tonal mf-save', 'aria-label': t('mfSaveSearch'), title: t('mfSaveSearch'), onclick: () => void import('./saveSearch').then((m) => m.saveSheet(q, (next) => { find.clear(); change(next); }, o.brought?.(q) ?? (question() === answered ? total?.adult : undefined))) }, icon('bookmark'), pc ? h('span', null, t('save')) : null) as HTMLButtonElement;
  const root = h('div', { class: `mf ${o.host ? 'side' : pc ? 'page drawer' : 'page'}`, role: o.host ? 'complementary' : 'dialog', 'aria-label': t('animeFilters'), tabindex: '-1', ...(o.host ? {} : { 'aria-modal': 'true' }) }, head, strip, body, h('div', { class: 'mf-foot' }, saveB, showB), live);

  function build(): void {
    const adult = adultOn(); for (const f of stops) f(); stops = []; chips.clear(); paints = []; books.length = 0; out = alwaysOut(); const listed = tagsNow().filter((x) => x.young !== 'never' && (x.id !== 'incest' || adult || !!q.tags[x.id])); /* (As drawn: this one only with 18+ on. «Find a tag» still finds it, to leave it out.) */ const byName = (a: string, b: string) => tagName(a, lang).localeCompare(tagName(b, lang), lang);
    const of = (...g: TagGroup[]) => listed.filter((x) => g.includes(x.group)).map((x) => x.id); const sorted = (l: string[]) => l.sort(byName);
    fillRow(foundRow, []);
    const type = h('section', { class: 'mf-type', 'data-g': 'type' }, h('div', { class: 'mf-gh' }, h('h3', null, h('span', { class: 'mf-t' }, t('mfType'))), h('small', null, t(pc ? 'mfHintClick' : 'mfHintTap'))), row(t('mfType'), TYPES.map((x) => word(`type:${x}`))));
    // (The forms stand open above: not twice.)
    const usual = choicesNow([]).usual.filter((id) => !id.startsWith('type:') && tagById(id)?.group !== 'format').slice(0, 8); const often = usual.length ? h('section', { class: 'mf-usual', 'data-g': 'usual' }, h('div', { class: 'mf-gh' }, h('h3', null, h('span', { class: 'mf-t' }, t('mfUsual')))), row(t('mfUsual'), usual.map((x) => word(x)))) : null;
    const themes = [...sorted(of('theme')), ...sorted(of('content'))]; const more = listed.filter((x) => x.group === 'more'); const cats = [...new Set(more.map((x) => x.cat ?? ''))].map((c) => ({ c, name: catName(c), ids: sorted(more.filter((x) => (x.cat ?? '') === c).map((x) => x.id)) })).sort((a, b) => a.name.localeCompare(b.name, lang));
    const tagIds = () => Object.keys(q.tags); const noMode = h('div', { class: 'mf-mode' }, h('span', null, t('mfNoMode')), seg(t('mfNoMode'), [['any', t('mfNoAny')], ['all', t('mfNoAll')]], () => q.noMode, (v) => change({ ...q, noMode: v as 'any' | 'all' })));
    const drawMode = () => { noMode.hidden = tagIds().filter((x) => q.tags[x] === -1).length < 2; }; paints.push(drawMode); drawMode();
    const findBox = h('div', { class: 'mf-find' }, find.el, found);
    // (Where a work comes from, then what form it has: every form in sight.)
    const format = tagGroup('format', t('animeFormat'), sorted(of('format')), { open: true });
    const groups = [
      tagGroup('genre', t('animeGenres'), sorted(of('genre')), { open: undefined, badge: badge(() => of('genre')), side: seg(t('mfYesMode'), [['all', t('mfAll')], ['any', t('mfAny')]], () => q.yesMode, (v) => change({ ...q, yesMode: v as 'all' | 'any' })) }),
      tagGroup('theme', t('mfThemes'), themes, { open: true }),
      tagGroup('others', t('mfOthers'), of('story', 'world', 'mood'), { open: true, first: 30, hint: t('mfOthersHint') }),
      group('more', { title: t('mfMoreTags'), badge: badge(() => more.map((x) => x.id), more.length), open: false, body: () => cats.map((c) => tagGroup(`more-${c.c.replace(/\W+/g, '-')}`, c.name, c.ids, { open: false, cls: 'sub' })) }), learnedGroup(adult), noMode,
      group('people', { title: t('mfPeople'), side: h('button', { type: 'button', class: 'btn text small mf-all', onclick: () => { if (!o.host) close(); setTimeout(() => navigate('/manga/names')); } }, t('mnmBrowse')), body: () => [nameField('people', t('mfArtist'), 'artist'), nameField('people', t('mfAuthor'), 'author'), nameField('magazines', t('mfMagazine')), nameField('groups', t('mfGroup'))] }),
      extensions(), langGroup('read', t('mfReadIn'), [...new Set([...readingLangs(), ...READ_FIRST])], READ_MORE), langGroup('origin', t('mfOrigin'), ORIGIN_FIRST, ORIGIN_MORE),
      group('status', { title: t('animeStatus'), body: () => [row(t('animeStatus'), STATUSES.map((s) => { const id = `status:${s}`; return chip({ id, label: tagName(id, lang), at: () => triOf(q, id), tap: () => change(setTri(q, id, triOf(q, id) ? undefined : 1)) }); }))] }),
      ratings(), h('section', { class: 'mf-g nums', 'data-g': 'nums' }, slider('chapters', t('mfChapters'), CHAPTERS), slider('years', t('animeYear'), years()), slider('score', t('mfScore'), SCORES)),
      group('added', { title: t('mfAdded'), hint: t('mfAddedHint'), body: () => [row(t('mfAdded'), [undefined, ...ADDED].map((n) => chip({ id: `added:${n ?? 'any'}`, label: n ? addedText(n) : t('fsDateAny'), at: () => (q.added === n ? 1 : undefined), tap: () => change({ ...q, added: n }) })))] }),
      group('audience', { title: t('mfAudience'), body: () => [row(t('mfAudience'), AUDIENCES.map((x) => word(audienceId(x))))] }), sorts(), alwaysGroup(),
    ];
    // (The field first: of six hundred tags most are found by their name, and it stays where it is while one types.)
    const top = body.scrollTop; body.replaceChildren(...[findBox, type, format, alwaysManhwa(), often].filter((x) => x !== null), ...groups);
    paints.push(() => { drawStrip(); const n = chosenCount(q); resetB.disabled = !n && q.sort === 'match' && !q.ascending; saveB.disabled = isEmpty(q) && !savedNow().length; });
    if (find.input.value) search(); paint(); body.scrollTop = top;
  }

  /* ---------- how many ---------- */
  let counting: AbortController | null = null; let timer = 0; let total: FilterCount | null | undefined;
  const drawCount = (busy: boolean): void => {
    showB.classList.toggle('busy', busy); showB.toggleAttribute('aria-busy', busy); const none = !busy && total?.n === 0 && !total.more; showB.disabled = none;
    showB.replaceChildren(h('span', null, none ? t('mfNone') : total && (total.n || total.more) ? t('mfShow', { n: `\u2066${localDigits(total.n.toLocaleString('en-US'))}${total.more ? '+' : ''}\u2069` }) : t('mfShowAny')));
  };
  // (The same question is never asked twice running: a chip tapped round and back costs nothing.)
  let answered = ''; const question = (): string => `${toLink(q)}|${JSON.stringify(out)}|${adultOn()}`;
  function recount(wait = 400): void {
    clearTimeout(timer); counting?.abort(); if (total && question() === answered) { drawCount(false); return; } const c = (counting = new AbortController()); drawCount(true);
    timer = window.setTimeout(() => { const mine = q; const asked = question(); o.count(mine, c.signal).then((r) => r, () => null).then((r) => { if (c.signal.aborted || closed) return; const first = total === undefined; total = r; answered = asked; drawCount(false); drawCan(); if (r && !first) say(showB.textContent ?? ''); }); }, wait);
  }

  /* ---------- keys, and closing ---------- */
  root.addEventListener('click', (e) => { chips.get((e.target as Element).closest<HTMLElement>('.mf-chip')!)?.tap(); });
  root.addEventListener('focusin', (e) => { const c = (e.target as Element).closest<HTMLElement>('.mf-row > .mf-chip'); if (!c) return; for (const x of c.parentElement!.children) (x as HTMLElement).tabIndex = x === c ? 0 : -1; });
  const near = (from: HTMLElement, down: boolean): HTMLElement | undefined => {
    const a = from.getBoundingClientRect(); const mid = (r: DOMRect) => r.left + r.width / 2; let best: HTMLElement | undefined; let least = Infinity;
    for (const x of body.querySelectorAll<HTMLElement>('.mf-row > .mf-chip')) { const r = x.getBoundingClientRect(); if (!r.width) continue; const dy = down ? r.top - a.bottom : a.top - r.bottom; if (dy < -2) continue; const d = dy * 1000 + Math.abs(mid(r) - mid(a)); if (d < least) { least = d; best = x; } }
    return best;
  };
  root.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement; if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (el instanceof HTMLInputElement && el.value && el.type === 'text') { el.value = ''; el.dispatchEvent(new Event('input')); } else close(); return; }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !el.matches('.mf-row > .mf-chip')) return;
    const all = [...el.parentElement!.children] as HTMLElement[]; const i = all.indexOf(el); const on = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    const to = e.key === 'ArrowRight' ? all[i + on] : e.key === 'ArrowLeft' ? all[i - on] : e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : e.key === 'ArrowDown' ? near(el, true) : e.key === 'ArrowUp' ? near(el, false) : null;
    if (to === null) return; e.preventDefault(); if (to) to.focus(); else if (e.key === 'ArrowUp') find.input.focus();
  });
  const opener = document.activeElement as HTMLElement | null; const inert: HTMLElement[] = [];
  const unLayer = pushLayer({ kind: o.host ? 'subpage' : 'overlay', back: () => { close(); return true; }, on: () => root.isConnected, name: 'manga-filters' });
  let adultWas = adultOn();
  void openBook(); const offs = [onBook(() => { for (const f of books) f(); }), onLearned(() => { teach(); paint(); if (find.input.value) search(); }), onPolicyChange(() => { if (given) sources = sourcesAllowed(given); if (adultOn() === adultWas) { out = alwaysOut(); paint(); recount(); return; } adultWas = !adultWas; const next = allowed(q); const moved = toLink(next) !== toLink(q); q = next; build(); recount(); if (moved) o.onChange?.(q); })];
  function finish(v: MangaQuery | null): void {
    if (closed) return; closed = true; clearTimeout(timer); clearTimeout(telling); for (const f of stops) f(); counting?.abort(); unLayer(); for (const f of offs) f(); for (const x of inert) x.inert = false; root.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); done(v);
  }
  const close = (): void => finish(toLink(q) === start ? null : q);

  build(); drawCount(true); recount(0);
  if (o.sources) void o.sources().then((l) => { if (closed) return; given = l; sources = sourcesAllowed(l); const next = allowed(q); if (toLink(next) === toLink(q)) paint(); else change(next); }, () => undefined);
  if (o.host) o.host.replaceChildren(root);
  else { for (const x of document.body.children) if (x instanceof HTMLElement && !x.inert && !x.matches('.toast, script, style')) { x.inert = true; inert.push(x); } document.body.append(root); high = strip?.offsetHeight ?? 0; }
  if (!o.host) root.focus({ preventScroll: true });
  return { take: (next) => { if (toLink(next) !== toLink(q)) { clearTimeout(telling); q = allowed(next); paint(); recount(); } }, close };
}
