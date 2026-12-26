import { getLang, t } from '../../i18n';
import { replaceAddress } from '../../router';
import { h, icon, iconButton, onLongPress } from '../../ui/dom';
import { skeletonGrid } from '../../ui/cards';
import { offerUndo } from '../../ui/undo';
import { vgrid, whenNearEnd, type VGridEl } from '../../ui/vgrid';
import { askAll, countAll, type AskHandle, type Asking } from '../../manga/askAll';
import { leaveOn, takeUp } from '../../manga/askOn';
import { mangaEngine, type EngineSource, type MangaEngine } from '../../manga/engine';
import { adultOn, isAdult, onPolicyChange, ratingsChosen, recentForget, recentNow, savedDrop, savedNow, searchBrought, searchRun, sourcesAllowed } from '../../manga/policy';
import { startRatings } from '../../manga/rating';
import { loadLearned } from '../../manga/tagLearn';
import { typeAhead, warm, worthAsking } from '../../manga/typeAhead';
import { changeSaved, chosenCount, emptyQuery, forgetSearch, fromLink, isEmpty, parseTyped, setTri, toLink, type MangaQuery, type SavedSearch } from '../../manga/query';
import type { Work } from '../../manga/types';
import { aheadList } from './aheadList';
import { askSign } from './askSign';
import { chosenOf, chosenRow, withoutAdult } from './chosen';
import { closeFilters, filtersOpen, openFilters, syncFilters } from './filterPanel';
import { saveSheet } from './saveSearch';
import { stuckLine } from './stuckLine';
import { siteKeys } from '../../manga/siteCheck';
import { waitingSheet } from './waitingSheet';
import { actMenu, isPc, iso, linesApart, markCards, num, onLibrary, workCard } from './ui';

export interface Field { input: HTMLInputElement; filter?: HTMLElement; onInput?: () => void; onSubmit?: () => void }
export interface SearchFrame { root: HTMLElement; field: Field; engine: () => Promise<MangaEngine | null> }
const PATH = '/manga/search'; const SIDE = 'kt.manga.side'; const SOON = 100, EMPTIED = 300, REST = 1500;

export function both(a: MangaQuery, b: MangaQuery): MangaQuery {
  const list = <T>(x: T[], y: T[]): T[] => [...new Set([...x, ...y])], e = emptyQuery(); const people = [...a.people.filter((p) => !b.people.some((x) => x.name === p.name && x.role === p.role)), ...b.people];
  return {
    ...a, text: b.text, tags: { ...a.tags, ...b.tags }, types: { ...a.types, ...b.types }, audience: { ...a.audience, ...b.audience }, origin: { ...a.origin, ...b.origin }, magazines: { ...a.magazines, ...b.magazines }, groups: { ...a.groups, ...b.groups }, people,
    status: list(a.status, b.status), ratings: list(a.ratings, b.ratings), readIn: list(a.readIn, b.readIn), ...(b.chapters ? { chapters: b.chapters } : {}), ...(b.years ? { years: b.years } : {}), ...(b.score ? { score: b.score } : {}), ...(b.added ? { added: b.added } : {}), ...(b.inLibrary ? { inLibrary: b.inLibrary } : {}),
    sources: b.sources === e.sources ? a.sources : b.sources, ...(b.sort !== e.sort ? { sort: b.sort, ascending: b.ascending } : {}),
  };
}
export function saysQuery(q: MangaQuery, name?: (id: string) => string | undefined): string { const c = chosenOf(q, name).map((x) => (x.state === -1 ? `− ${x.label}` : x.label)); return [q.text.trim(), ...c.slice(0, 3)].filter(Boolean).map(iso).join(' · ') + (c.length > 3 ? ` +${num(c.length - 3)}` : '') || t('mfAll'); }

export function render(body: HTMLElement, at: string, f: SearchFrame): () => void {
  const pc = isPc(), { field } = f, { input } = field, stop = new AbortController(), { signal } = stop; body.classList.add('mgs-search');
  let base: MangaQuery = at ? { ...fromLink(at), text: '' } : { ...emptyQuery(), ratings: ratingsChosen() }, sources: EngineSource[] = [], handle: AskHandle | null = null, asked = '', state: Asking | null = null, unknown: string[] = []; input.value = fromLink(at).text;
  const now = (): MangaQuery => { const p = parseTyped(input.value); unknown = p.unknown; return both(withoutAdult(base), p.query); };
  const forAdults = (a: Asking | null): boolean | undefined => (a?.works.length ? a.works.some(isAdult) || (a.busy ? undefined : false) : undefined), brought = (q: MangaQuery): boolean | undefined => (toLink(q) === asked ? forAdults(state) : undefined);
  const nameOf = (id: string): string | undefined => sources.find((s) => s.id === id)?.name;

  const chips = chosenRow(base, (q) => { base = { ...q, text: '' }; if (toLink(now()) !== toLink(q)) input.value = q.text; go(); }, { wrap: pc, sourceName: nameOf });
  const start = h('div', { class: 'mgs-start' }), said = h('div', { class: 'mgs-said' }), odd = h('p', { class: 'mgs-odd', hidden: true, dir: 'auto' }), box = h('div', { class: 'mgs-results' }), open = h('div', { class: 'mgs-open', hidden: true }), foot = h('button', { type: 'button', class: 'mgs-foot btn text', hidden: true }), live = h('p', { class: 'mgs-live', role: 'status' });
  const end = stuckLine({ retry: (ids) => handle?.retry(ids), sources: () => sources });
  let typing = false, scrolled = 0, before: { query: MangaQuery; label: string }[] = [], soon: number | undefined, rest: number | undefined; const there = (): boolean => body.isConnected && !typing, held = (): void => { clearTimeout(soon); clearTimeout(rest); };
  const pick = (q: MangaQuery): void => { use(q); note(); if (!pc) input.blur(); }, list = aheadList({ input, held, run: () => field.onSubmit?.(), use: pick, tag: (id) => pick(setTri({ ...now(), text: '' }, id, 1)), source: (ids) => pick({ ...now(), text: '', sources: ids }) });
  const badge = h('span', { class: 'mgs-badge', hidden: true }), filterB = field.filter ?? h('button', { type: 'button', class: 'btn tonal small mgs-filter' }, icon('filter'), h('span', null, t('animeFilters'))); filterB.append(badge); filterB.addEventListener('click', () => void filters(), { signal });
  const keepB = iconButton('bookmarkAdd', t('mfSaveSearch'), () => { const q = now(); saveSheet(q, use, brought(q)); }); keepB.classList.add('mgs-keep');
  body.replaceChildren(h('div', { class: 'mgs-over' }, start, chips, odd, said), list.el, box, open, end.el, foot, live); const near = whenNearEnd(foot, () => handle?.more());
  const side = h('aside', { class: 'mgs-side', hidden: true }); if (pc) { f.root.append(side); }

  const button = (label: string, ic: string | null, run: () => void, cls = 'btn text small'): HTMLElement => h('button', { type: 'button', class: cls, onclick: run }, ic ? icon(ic) : null, label);
  function drawStart(q: MangaQuery): void {
    const empty = isEmpty({ ...q, ratings: [] }), kept = savedNow(), last = empty ? recentNow() : []; start.hidden = !(empty && (kept.length || last.length)); if (start.hidden) { start.replaceChildren(); return; }
    const chip = (label: string, run: () => void, ic: string, menu: (e: Event) => void): HTMLElement => { const c = h('button', { type: 'button', class: 'chip small', onclick: run }, icon(ic), h('span', { dir: 'auto' }, label)); onLongPress(c, menu); return c; };
    const again = (): void => drawStart(now());
    const savedChip = (s: SavedSearch): HTMLElement => chip(s.name, () => use(s.query), 'bookmark', (e) => actMenu(s.name, [
      { icon: s.row ? 'check' : 'plus', label: t('mgsInRow'), run: () => { changeSaved(s.id, { row: !s.row }); again(); } },
      { icon: 'trash', label: t('mgsUnsave'), danger: true, run: () => { const undo = savedDrop(s.id); again(); offerUndo(t('mfSavedGone'), () => { undo(); again(); }); } }], e));
    start.replaceChildren(...[kept.length ? h('div', { class: 'mgs-row' }, h('h3', null, t('mfSavedList')), h('div', { class: 'chip-row wrap' }, ...kept.map(savedChip))) : null,
      last.length ? h('div', { class: 'mgs-row' }, h('h3', null, t('recentSearches'), button(t('clearAll'), null, () => { const undo = recentForget(); again(); offerUndo(t('mgsCleared'), () => { undo(); again(); }); })), h('div', { class: 'chip-row wrap' }, ...last.map((x) => chip(saysQuery(x, nameOf), () => use(x), 'history', (e) => actMenu(saysQuery(x, nameOf), [{ icon: 'trash', label: t('mgsForget'), run: () => { forgetSearch(x); again(); } }], e)))))
        : null].flatMap((x) => x ?? []));
  }
  const waits = (a: typeof state): number => { if (!a?.waiting.length) return 0; const key = siteKeys(); return new Set(a.waiting.map((w) => (w.source.home ? key(w.source.home) : w.source.id))).size; };
  const toWaiting = (n: number, cls: string): HTMLElement => button(t('mgsWaiting', { n: num(n) }), 'hand', () => waitingSheet(() => sources), cls);
  const bare = (a: NonNullable<typeof state>): boolean => !a.works.length && !a.busy && (a.done || a.over || a.asked >= a.of);
  const sign = askSign(); function drawSaid(): void {
    const a = state, q = now(), n = chosenCount(q); badge.hidden = !n; badge.textContent = num(n); filterB.setAttribute('aria-label', n ? `${t('animeFilters')}, ${t('mfChosenN', { n: num(n) })}` : t('animeFilters')); if (pc) filterB.setAttribute('aria-pressed', String(filtersOpen()));
    odd.hidden = !unknown.length; odd.textContent = unknown.length ? t('mgsNotRead', { what: unknown.map(iso).join(' · ') }) : ''; const empty = isEmpty(q);
    const left = a && !a.done && !a.busy && a.asked < a.of, wait = waits(a); end.set(a?.stuck ?? [], !!a && (a.done || a.over), !!a?.busy);
    const count = a?.total && !empty ? `${num(a.total.n)}${a.total.more ? '+' : ''}` : '';
    said.replaceChildren(...[
      pc ? filterB : null, h('span', { class: 'mgs-count' }, a?.busy || !a ? (sign.set(a?.asked ?? 0, a?.of ?? 0), sign.el) : null, h('span', null, count ? t('mgsResults', { n: `\u2066${count}\u2069` }) : empty ? t('mgsTrending') : t('loading'))),
      a && a.of > 0 && !empty ? h('span', { class: 'mgs-asked' }, t('mgsAsked', { n: num(a.asked), all: num(a.of) })) : null, left ? button(t('mgsAskRest'), null, () => handle?.askTheRest()) : null,
      a && a.otherLangs > 0 && !empty && q.text.trim() ? button(t('mgsOtherLangs'), 'globe', () => handle?.askTheRest(true)) : null,
      wait && a && !bare(a) ? toWaiting(wait, 'btn text small mgs-wait-b') : null, empty ? null : keepB,
    ].flatMap((x) => x ?? []));
  }

  const seen = new WeakMap<Work, { el: HTMLElement; sub?: string }>(); let apart = new Map<string, string>();
  const card = (w: Work): HTMLElement => { const sub = apart.get(w.key), had = seen.get(w); if (had && had.sub === sub) return had.el; const el = workCard(w, { sub }); el.addEventListener('click', note, { capture: true }); seen.set(w, { el, sub }); return el; };
  const put = (host: HTMLElement, list: Work[]): void => { const g = host.querySelector<VGridEl<Work>>(':scope > .vgrid'); if (g?.vg) g.vg.set(list, card); else host.append(vgrid(list, { cls: 'mgs-grid kc-grid', card })); };
  function draw(): void {
    if (typing) return; const a = state; drawSaid(); if (!a) return; const q = now(), sure = a.works.slice(0, a.knownTo), rest = a.works.slice(a.knownTo);
    if (!a.works.length) {
      open.hidden = true; foot.hidden = true;
      if (!bare(a)) { if (!box.querySelector('.kc-grid-skel')) box.replaceChildren(skeletonGrid(pc ? 18 : 9)); return; }
      const wait = waits(a), head = wait && !a.asked ? t('mangaWait') : t('mgsNone');
      box.replaceChildren(h('div', { class: 'empty mgs-none' }, h('div', { class: 'glyph' }, icon(wait ? 'hand' : a.missing.length && a.noEngine ? 'wifi' : 'search')), h('h2', null, head), h('p', null, t(wait ? 'mangaPassNote' : 'mgsNoneHint')), h('div', { class: 'mgs-none-acts' }, wait ? toWaiting(wait, 'btn primary mgs-wait-b') : null, a.over ? button(t('mgsAskRest'), null, () => handle?.askTheRest(), 'btn tonal') : null,
        chosenCount(q) ? button(t('mgsClearFilters'), null, () => { base = emptyQuery(); input.value = parseTyped(input.value).query.text; syncFilters(base); go(); }, 'btn tonal') : null, a.otherLangs && q.text.trim() ? button(t('mgsOtherLangs'), 'globe', () => handle?.askTheRest(true), 'btn tonal') : null, a.missing.length ? button(t('retry'), 'refresh', () => go(true), 'btn tonal') : null)));
      live.textContent = head; return;
    }
    apart = linesApart(a.works);
    if (sure.length) { box.querySelector('.kc-grid-skel')?.remove(); box.querySelector('.mgs-none')?.remove(); put(box, sure); } else box.replaceChildren();
    open.hidden = !rest.length; if (rest.length) { if (!open.firstChild) open.append(h('h3', { class: 'mgs-open-h' }, t('mgsUnknown'))); put(open, rest); } else open.replaceChildren();
    foot.hidden = a.done || a.over; near.again();
  }
  function go(force = false): void {
    const q = now(), link = toLink(q), was = typed(); chips.update({ ...q, text: '' }); syncFilters(q); drawStart(q); replaceAddress(`${PATH}${link ? `?${link}` : ''}`);
    if (link === asked && handle && !force) { if (was) { handle.back(there); draw(); body.scrollTop = scrolled; } else drawSaid(); return; } asked = link; handle?.stop(); state = null; box.replaceChildren(skeletonGrid(pc ? 18 : 9)); open.replaceChildren(); open.hidden = true; foot.hidden = true; body.scrollTop = 0; if (!force && back(link)) return; drawSaid();
    const r: Round = { state: null, on: heard, handle: null! }; round = r; handle = r.handle = askAll(q, (a) => { r.state = a; if (r.noted && !a.busy) { const x = forAdults(a); if (x !== undefined) searchBrought(r.noted, x); } r.on?.(a); }, { engine: () => f.engine(), need: () => (r.on ? 1 : 2), there, renews: true });
  }
  interface Round { state: Asking | null; on: ((a: Asking) => void) | null; handle: ReturnType<typeof askAll>; noted?: MangaQuery }
  let round: Round | null = null; const heard = (a: Asking): void => { state = a; draw(); }, keyOf = (link: string): string => `${link}|${adultOn() ? 1 : 0}`;
  const back = (link: string): boolean => { const r = takeUp<Round>('search', [keyOf(link)]); if (!r) return false; r.on = heard; round = r; handle = r.handle; handle.back(there); state = r.state; draw(); return true; };
  const leave = (): void => { const r = round; if (!r) return; r.on = null; if (r.state?.works.length && asked !== undefined) leaveOn('search', keyOf(asked), r, () => r.handle.stop()); else r.handle.stop(); };
  function note(): void { const q = now(); if (isEmpty(q)) return; if (round && toLink(q) === asked) round.noted = q; searchRun(q, brought(q)); }
  function use(q: MangaQuery): void { base = { ...q, text: '' }; input.value = q.text; go(); }

  const allSources = async (): Promise<EngineSource[]> => { const e = await f.engine().catch(() => null); if (e) sources = await e.sources().catch(() => sources); return sourcesAllowed(sources); };
  async function filters(): Promise<void> {
    if (filtersOpen()) { closeFilters(); return; } if (!pc) held();
    const take = (to: MangaQuery): void => { const typedNow = parseTyped(input.value).query, q = to.text === typedNow.text ? to : both(to, typedNow); base = { ...q, text: '' }; if (toLink(now()) !== toLink(q)) input.value = q.text; go(); };
    if (pc) { side.hidden = false; side.style.insetBlockStart = `${body.offsetTop}px`; f.root.classList.add('mgs-sided'); try { localStorage.setItem(SIDE, '1'); } catch { } }
    const p = openFilters(now(), { ...(pc ? { host: side, onChange: take } : {}), count: countAll, brought, sources: allSources }); drawSaid(); const got = await p; if (signal.aborted) return;
    if (pc) { side.hidden = true; f.root.classList.remove('mgs-sided'); try { localStorage.removeItem(SIDE); } catch { } } if (got) { take(got); note(); } else if (!pc && toLink(now()) !== asked) field.onInput?.(); drawSaid();
  }

  function typed(): boolean { held(); if (!typing) return false; typing = false; body.classList.remove('mgs-typing'); list.hide(); return true; }
  function ahead(): void {
    const line = input.value.trim(), text = parseTyped(line).query.text; if (!line || !body.isConnected) return; if (!typing) { typing = true; before = recentNow().map((query) => ({ query, label: saysQuery(query, nameOf) })); scrolled = body.scrollTop; if (scrolled) body.scrollTop = 0; body.classList.add('mgs-typing'); }
    const same = (): boolean => typing && input.value.trim() === line, show = (): void => { const rows = typeAhead(text, { lang: getLang(), searches: before, sources, seen: state?.works ?? [] }); requestAnimationFrame(() => { if (same()) list.show(line, rows); }); }; show(); void warm(getLang())?.then(() => { if (same()) show(); });
  }
  field.onInput = () => {
    held(); const q = now(); if (handle && toLink(q) === asked) { go(); return; } if (!input.value.trim()) { rest = window.setTimeout(go, EMPTIED); return; }
    soon = window.setTimeout(ahead, SOON); if (!q.text || worthAsking(q.text)) rest = window.setTimeout(() => { if (body.isConnected) go(); }, REST);
  };
  field.onSubmit = () => { go(); note(); if (!pc) input.blur(); };
  const offs = [onPolicyChange(() => { base = { ...fromLink(toLink(base)), text: '' }; go(true); })]; onLibrary(body, () => markCards(body), signal);
  const named = /~|%7e/i.test(at), taught = loadLearned().catch(() => undefined).then(() => { if (signal.aborted) return; if (!named) { drawStart(now()); return; } base = { ...fromLink(at), text: '' }; go(true); });
  startRatings(); if (!named) go(); else void taught;
  if (mangaEngine()) void allSources().then(() => { if (!signal.aborted) chips.update({ ...now(), text: '' }); }); let wasOpen = false; try { wasOpen = pc && localStorage.getItem(SIDE) === '1'; } catch { } if (wasOpen) requestAnimationFrame(() => { if (!signal.aborted && !filtersOpen()) void filters(); });
  if (!pc && !at) requestAnimationFrame(() => input.focus({ preventScroll: true }));
  requestAnimationFrame(() => setTimeout(() => { if (!signal.aborted) void warm(getLang()); }, 400));
  return () => { const panel = filtersOpen(); stop.abort(); held(); leave(); if (panel) closeFilters(); side.remove(); f.root.classList.remove('mgs-sided'); for (const x of offs) x(); list.stop(); field.onInput = field.onSubmit = undefined; if (!field.filter) filterB.remove(); };
}
