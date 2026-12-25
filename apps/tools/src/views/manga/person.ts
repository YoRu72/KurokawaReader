// The page of an author, an artist, a circle: everything they made, found in every catalogue and every extension, one
// card per work. The works stand there as each answers, with how many of how many have; the chips say what they did, and
// the search field, the filters and the order of the Search page work on top. Its address says who is meant, so Back, a
// reload and a link lead to the same page. And the name itself, as every other screen writes it: a tap opens the page,
// a long press or a right click offers the rest.
import css from '../../styles/manga-person.css' with { type: 'text' };
import { getLang, t } from '../../i18n';
import { nativePlatform } from '../../native';
import { back, navigate, replaceAddress } from '../../router';
import { debounce, fadeEdges, h, icon, iconButton, onLongPress, openSheet, pickSheet, toast } from '../../ui/dom';
import { isFavourite, star } from '../../releases/favourites';
import { skeletonGrid } from '../../ui/cards';
import { offerUndo } from '../../ui/undo';
import { vgrid, type VGridEl } from '../../ui/vgrid';
import type { EngineSource } from '../../manga/engine';
import { follow, newWorks, refollow, unfollow } from '../../manga/follow';
import { nameByKey, nameOf, openBook, type NameSort } from '../../manga/nameBook';
import { askPerson, followOf, inChip, isNobody, personAddress, personOf, readAddress, sawPerson, samePerson, type AskedPerson, type Chip, type Person, type PersonAsking, type PersonCard } from '../../manga/people';
import { alwaysOut, coverOf, isAdult, setAlwaysOut, shown, sourcesAllowed } from '../../manga/policy';
import { nameKey, chosenCount, emptyQuery, fromLink, setNamed, setPerson, toLink, type MangaQuery } from '../../manga/query';
import { sameAuthors, splitNames } from '../../manga/titles';
import type { Work } from '../../manga/types';
import { engineReady } from '../../manga/updateRun';
import { tellApart } from '../../manga/works';
import { chosenRow } from './chosen';
import { closeFilters, filtersOpen, openFilters, syncFilters } from './filterPanel';
import { initials, otherNames, personHead } from './personHead';
import { stuckLine } from './stuckLine';
import { waitingSheet } from './waitingSheet';
import { facts, isPc, iso, kindOf, markCards, num, onLibrary, styles, titleOf, workCard } from './ui';

export type Role = 'any' | 'author' | 'artist';
type Key = Parameters<typeof t>[0];
function personStyles(): void { if (!document.getElementById('mpr-css')) document.head.append(h('style', { id: 'mpr-css' }, css as string)); }

/* ---------- a name anywhere ---------- */
const whole = (p: AskedPerson): AskedPerson & Person => (p.names?.length && p.key ? (p as AskedPerson & Person) : { ...personOf(p.names?.[0] ?? p.name ?? ''), ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as AskedPerson & Person);
const isMaker = (s: NameSort = 'person'): boolean => s === 'person' || s === 'circle';
/** Where a name leads: to everything they made, or with that character or parody in it; a group's and a magazine's works
 *  are a search of their own. */
export function nameAddress(p: AskedPerson): string {
  const name = p.names?.[0] ?? p.name ?? ''; return p.sort === 'group' ? `/manga/search?${toLink(setNamed(emptyQuery(), 'groups', name, 1))}` : p.sort === 'magazine' || p.sort === 'publisher' ? `/manga/search?${toLink(setNamed(emptyQuery(), 'magazines', name, 1))}` : personAddress(whole(p));
}
/** Everything by them. `p`: a Person, or only a name (`of`: the key of a work it stands beside). */
export function openPerson(p: AskedPerson, role: Role = 'any'): void { void role; navigate(nameAddress(p)); }

/** A name that leads to everything they made. «Unknown» and «Various» are only words. */
export function personLink(name: string, work?: Pick<Work, 'key'>, role: Role = 'any'): HTMLElement {
  if (isNobody(name)) return h('bdi', { class: 'person-name' }, name); personStyles();
  const each = splitNames(name).names; if (each.length > 1) return h('span', { class: 'person-names' }, ...each.flatMap((n, i) => [i ? ', ' : '', personLink(n, work, role)]));
  return nameLink(personOf(name, work), role, name);
}
/** The same for a name of any sort that is known already (views/manga/names.ts). */
export function nameLink(p: AskedPerson, role: Role = 'any', name = p.names?.[0] ?? p.name ?? ''): HTMLElement {
  personStyles(); const el = h('a', { class: 'person-link', href: `#${nameAddress(p)}`, draggable: 'false' }, h('bdi', null, name));
  // (Ctrl or the middle button opens it beside, where there is a «beside»: the app's own window is the only one it has.)
  const beside = (e: MouseEvent): boolean => nativePlatform() === 'web' && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1);
  const go = (e: Event): void => { e.stopPropagation(); if (beside(e as MouseEvent)) return; e.preventDefault(); if ((e as MouseEvent).button !== 2) openPerson(p, role); };
  el.addEventListener('click', go); el.addEventListener('auxclick', go); onLongPress(el, (e) => { e.stopPropagation(); void personMenu(p, e, { role }); }); return el;
}

/** What can be done with a name. `here`: on their own page, which has its own «Follow». */
export async function personMenu(p0: AskedPerson, at?: Event, o: { role?: Role; here?: boolean } = {}): Promise<void> {
  personStyles(); const p = { ...whole(p0) }, name = p.names[0], pc = isPc(), sort = p.sort ?? 'person', maker = isMaker(sort), list = sort === 'group' ? 'groups' : 'people'; const on = maker ? await followOf(p).catch(() => undefined) : undefined, away = (alwaysOut()[list] ?? []).filter((n) => (maker ? sameAuthors([n], p.names) === 'same' : p.names.some((x) => nameKey(x) === nameKey(n))));
  // (What the book of names knows of them, if it is open yet.)
  await Promise.race([openBook(), new Promise((ok) => setTimeout(ok, 250))]); const byKey = /^(?:al|md):/.test(p.key) ? nameByKey(p.key) : null, known = (byKey?.sort === sort ? byKey : null) ?? nameOf(sort, name) ?? (p.sort ? null : nameOf('circle', name)); if (known) p.names = [...new Set([...p.names, ...known.spellings])];
  const s = openSheet(name, t('close'), at && pc ? { at } : {}); s.el.classList.add('lib-menu', 'p12-solid', 'mpr-menu'); const other = otherNames(name, p.names);
  if (!pc) s.el.querySelector('.sheet-head h3')?.replaceChildren(h('span', { class: 'mpr-face', 'aria-hidden': 'true' }, initials(name)), h('span', { class: 'mpr-who' }, h('bdi', null, name), other.length ? h('small', { dir: 'auto' }, other.join(' · ')) : null));
  const row = (ic: string, label: string, run: () => void, end = ''): HTMLElement => h('button', { type: 'button', class: 'dest-row', onclick: () => { s.close(); run(); } }, icon(ic), h('span', { class: 'grow', dir: 'auto' }, label), end ? h('small', null, end) : null); const as = o.role === 'author' ? 'author' as const : 'artist' as const;
  s.body.append(h('div', { class: 'dest-list' }, ...[
    o.here ? null : row('grid', maker ? t('mprBy', { name: iso(name) }) : t('mnmShow'), () => openPerson(p, o.role)),
    sort !== 'person' ? null : row('search', t(as === 'author' ? 'mprOnlyAuthor' : 'mprOnlyArtist'), () => navigate(`/manga/search?${toLink(setPerson(emptyQuery(), { name, ...(p.al || p.md?.length ? { key: p.key } : {}), role: as }, 1))}`)),
    !maker && sort !== 'group' ? null : away.length ? row('undo', t('mprTakeBack'), () => setAlwaysOut({ [list]: (alwaysOut()[list] ?? []).filter((n) => !away.includes(n)) }))
      : row('minus', t('mgsOut'), () => { const was = alwaysOut()[list] ?? []; setAlwaysOut({ [list]: [...was, name] }); offerUndo(t('mprLeft', { name: iso(name) }), () => setAlwaysOut({ [list]: was })); }),
    sort !== 'group' ? null : row('star', t(isFavourite('manga', [name]) ? 'favUnmark' : 'favMark'), () => star('manga', [name], !isFavourite('manga', [name]))),
    o.here || !maker ? null : row(on ? 'check' : 'bell', t(on ? 'mprFollowing' : 'mwFollow'), () => void setFollow(p, !on)),
    row('type', t('mnmSpellings'), () => void import('./nameSheet').then((m) => m.spellingSheet(known?.sort ?? sort, name, p.key)), known && known.spellings.length > 1 ? num(known.spellings.length) : ''),
    row('link', t('mnmSame'), () => void import('./nameSheet').then((m) => m.sameSheet(known?.sort ?? sort, name, p.key))),
    row('copy', t('mprCopy'), () => void import('../cardActions').then(async (m) => { if (await m.copyText(name)) toast(t('copied')); })),
  ].filter((x): x is HTMLElement => !!x)));
}
const FOLLOWS = 'kt-manga-follows';
/** Follows somebody or not, and says so. `works`: all of theirs, when it is certain that these are all. */
async function setFollow(p: Person, on: boolean, works?: readonly Work[]): Promise<void> {
  const clean: Person = { key: p.key, names: p.names.slice(0, 8), ...(p.al ? { al: p.al } : {}), ...(p.md?.length ? { md: p.md } : {}), ...(p.mb ? { mb: p.mb } : {}) }; const tell = (): void => { window.dispatchEvent(new Event(FOLLOWS)); };
  if (on) { await follow(clean, works); toast(t('mprTold')); } else { const was = await followOf(p); if (was) await unfollow(was.person.key); offerUndo(t('mprUntold'), () => { void follow(was?.person ?? clean, works).then(tell); }); } tell();
}

/** Works by people one follows, new since the last look: a row for the top of the Updates page; null when there are none. */
export async function newWorksRow(): Promise<HTMLElement | null> {
  const items = (await newWorks()).flatMap((d) => d.items).filter((x) => shown([x.work]).length).slice(0, 24); if (!items.length) return null; personStyles(); styles();
  return h('section', { class: 'mpr-news' }, h('h2', null, t('mprNews')), h('div', { class: 'kc-row' }, ...items.map((x) => workCard(x.work, { sub: x.by.join(', ') }))));
}

/* ---------- their page ---------- */
/** What a name is, said of one. */
const SORT_KEYS: Record<NameSort, Key> = { person: 'mnmOnePerson', circle: 'mnmOneCircle', group: 'mfGroup', magazine: 'mnmOneMagazine', publisher: 'mnmOnePublisher', parody: 'mnmOneParody', character: 'mnmOneCharacter' };
const CHIP_KEYS: Record<Chip, Key> = { all: 'mfAll', both: 'mprBoth', oneshot: 'mprOneShots', story: 'mprStory', art: 'mprArt', original: 'mprOriginal', design: 'mprDesign', library: 'mfInLibrary' };
const ORDER: readonly Chip[] = ['all', 'both', 'oneshot', 'story', 'art', 'original', 'design', 'library'];
const CATALOGUES = { al: 'AniList', md: 'MangaDex', mb: 'MangaBaka' } as const;
type Order = 'follows' | 'score' | 'year' | 'yearUp' | 'title';
const ORDERS: [Order, Key][] = [['follows', 'mfSortFollows'], ['score', 'sortScore'], ['year', 'mlNewFirst'], ['yearUp', 'mlOldFirst'], ['title', 'sortTitle']];
/** The name as this reader reads it: in their own script when it has one, else as it was tapped. */
function nameFor(p: Person): string {
  const l = getLang(), own = l === 'ja' ? /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u : l === 'ko' ? /\p{Script=Hangul}/u : l === 'zh' ? /\p{Script=Han}/u : l === 'ar' ? /\p{Script=Arabic}/u : null;
  return (own && p.names.find((n) => own.test(n))) || p.names.find((n) => /\p{Script=Latin}/u.test(n)) || p.names[0] || '';
}
const doing = (a: PersonAsking): string => { const best = (['both', 'story', 'art', 'original', 'design'] as const).map((c) => [c, a.counts[c]] as const).sort((x, y) => y[1] - x[1])[0]; return best[1] ? t(CHIP_KEYS[best[0]]) : ''; };

export function render(host: HTMLElement, at = ''): () => void {
  styles(); personStyles(); const pc = isPc(), stop = new AbortController(), { signal } = stop, start = readAddress(at), view = host; view.classList.add('mgs-person');
  const about = start.person.sort; let chip = start.chip, q: MangaQuery = fromLink(start.filters), person: Person = start.person, state: PersonAsking | null = null, sources: EngineSource[] = [], told = false, saw = '';
  const asked = (): MangaQuery => (q.sort === 'match' ? { ...q, sort: 'follows' } : q); const order = (): Order | undefined => (q.sort === 'match' || q.sort === 'follows' ? 'follows' : q.sort === 'year' ? (q.ascending ? 'yearUp' : 'year') : q.sort === 'score' || q.sort === 'title' ? q.sort : undefined);
  const button = (label: string, ic: string | null, run: () => void, cls = 'btn text small'): HTMLElement => h('button', { type: 'button', class: cls, onclick: run }, ic ? icon(ic) : null, h('span', null, label));

  /* ---- the bar ---- */
  const name = h('span', { dir: 'auto' }), menu = iconButton('more', t('more'), (e) => void personMenu({ ...person, sort: about }, e, { here: true })); menu.setAttribute('aria-haspopup', 'menu');
  const input = h('input', { type: 'search', class: 'mpr-q', enterkeyhint: 'search', autocomplete: 'off', dir: 'auto', value: q.text }) as HTMLInputElement, wipe = h('button', { type: 'button', class: 'mpr-x', 'aria-label': t('mgdClearWords'), title: t('mgdClearWords'), hidden: !q.text, onclick: () => { input.value = ''; words(); input.focus(); } }, icon('close'));
  const find = h('div', { class: 'mpr-find', role: 'search', hidden: !pc && !q.text }, icon('search'), input, wipe), glass = pc ? null : iconButton('search', t('search'), () => { find.hidden = false; title.hidden = true; glass!.hidden = true; input.focus(); });
  const title = h('div', { class: 'title', 'aria-hidden': 'true' }, pc ? h('span', null, t('navManga')) : name); if (!pc && q.text) { title.hidden = true; glass!.hidden = true; }
  const shut = (): boolean => { if (pc || find.hidden) return false; find.hidden = true; title.hidden = false; glass!.hidden = false; if (input.value) { input.value = ''; words(); } return true; };
  const bar = h('header', { class: 'topbar mpr-bar' }, iconButton('back', t('back'), () => { if (!shut()) back('/manga'); }), title, find, h('div', { class: 'topbar-actions' }, glass, menu));
  const typed = debounce(() => apply({ ...q, text: input.value.trim() }), 200); const words = (): void => { wipe.hidden = !input.value; typed(); };
  input.addEventListener('input', words); input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (input.value) { input.value = ''; words(); } else if (!shut()) input.blur(); } });

  /* ---- who it is ---- */
  const who: AskedPerson = { ...start.person }; const head = personHead(who, { name: nameFor(person), ...(about ? { still: true, role: t(SORT_KEYS[about]) } : {}) }); let most = -1, said1: Parameters<typeof head.set>[0] = {}; const followT = h('span', null, t('mwFollow')), followB = h('button', { type: 'button', class: 'btn primary mpr-follow', 'aria-pressed': 'false', hidden: !!about }, icon('bell'), followT); let follows = false;
  const drawFollow = async (): Promise<void> => {
    const f = await followOf(person).catch(() => undefined); if (signal.aborted) return; follows = !!f; followB.classList.toggle('primary', !follows); followB.classList.toggle('tonal', follows); followB.setAttribute('aria-pressed', String(follows)); followT.textContent = t(follows ? 'mprFollowing' : 'mwFollow'); followB.querySelector('svg')?.replaceWith(icon(follows ? 'check' : 'bell'));
    // (Followed by name alone, and now a catalogue knows them.)
    if (f && state?.settled && f.person.key !== person.key && samePerson(f.person, person)) void refollow(f.person.key, { ...person, names: person.names.slice(0, 8) });
  };
  followB.addEventListener('click', () => void setFollow(person, !follows, state?.settled && !Object.values(state.catalogues).includes('failed') ? handle.everything() : undefined)); window.addEventListener(FOLLOWS, () => void drawFollow(), { signal });
  const badge = h('span', { class: 'mgs-badge', hidden: true }), filterB = pc ? button(t('animeFilters'), 'filter', () => void filters(), 'btn text mpr-tool mgs-filter') : iconButton('filter', t('animeFilters'), () => void filters()); filterB.append(badge); filterB.classList.add('mgs-filter');
  const sort = (e: Event): void => pickSheet<Order>(t('sortBy'), ORDERS.map(([k, label]) => [k, t(label)]), order() as Order, (k) => { const { ascending: _, ...rest } = q; apply({ ...rest, sort: k === 'yearUp' ? 'year' : k === 'follows' ? 'match' : k, ...(k === 'yearUp' ? { ascending: true } : {}) }); }, t('close'), pc ? e : undefined);
  const sortT = h('span', null), sortB = pc ? h('button', { type: 'button', class: 'btn text mpr-tool', 'aria-haspopup': 'dialog', onclick: sort }, icon('sort'), sortT) : iconButton('sort', t('sortBy'), sort);
  if (pc) head.actions.append(followB); else { for (const b of [filterB, sortB]) b.classList.add('mpr-round'); head.actions.append(followB, filterB, sortB); }

  /* ---- what is shown of it ---- */
  const chips = new Map<Chip, { el: HTMLElement; n: HTMLElement }>(ORDER.map((c) => { const n = h('small'), el = h('button', { type: 'button', class: 'chip', 'data-chip': c, hidden: c !== 'all', onclick: () => { chip = c === chip ? 'all' : c; draw(); moved(); } }, h('span', null, t(CHIP_KEYS[c])), n); return [c, { el, n }]; }));
  const strip = h('div', { class: 'mpr-chips', role: 'group', 'aria-label': t('mprWorks', { n: '' }).replace(/[\s:：]+$/, '') }, ...[...chips.values()].map((x) => x.el)), chosen = chosenRow({ ...q, text: '' }, (to) => apply({ ...to, text: q.text }), { wrap: pc, sourceName: (id) => sources.find((s) => s.id === id)?.name });
  const label = h('span', { class: 'mpr-label' }), part = h('span', { class: 'mpr-part', dir: 'ltr' }), fill = h('i'), line = h('span', { class: 'mpr-line', role: 'progressbar', 'aria-label': t('mprLooking') }, fill), more = h('span', { class: 'mpr-more' }), said = h('div', { class: 'mpr-said' }, label, part, line, more), others = h('div', { class: 'mpr-others', hidden: true });
  const box = h('div', { class: 'mgs-results mpr-works' }), open = h('div', { class: 'mgs-open mpr-works', hidden: true }), live = h('p', { class: 'mgs-live', role: 'status' }), side = h('aside', { class: 'mgs-side mpr-side', hidden: true });
  const end = stuckLine({ retry: (ids) => handle.retry(ids), sources: () => sources });
  const row = h('div', { class: 'mpr-row' }, strip, pc ? h('div', { class: 'mpr-tools' }, filterB, sortB) : null);
  const body = h('div', { class: 'body mpr-body', tabindex: '-1' }, head.el, row, chosen, said, others, box, open, end.el, live); host.replaceChildren(bar, body, side); if (!pc) requestAnimationFrame(() => fadeEdges(strip));
  if (!pc) { const heading = head.el.querySelector('.mph-name')!; const solid = (): void => { bar.classList.toggle('solid', heading.getBoundingClientRect().bottom < bar.getBoundingClientRect().bottom); }; body.addEventListener('scroll', solid, { passive: true }); }

  /* ---- drawing ---- */
  const made = new WeakMap<Work, { sub: string; el: HTMLElement }>(); let lines = new Map<string, string>();
  const card = (c: PersonCard): HTMLElement => {
    const w = c.work, year = w.year ? String(w.year) : '', kind = kindOf(w); const extra = (lines.get(w.key) ?? '').split(' · ').filter((x) => x && x !== year && x !== kind && x !== formatWord(w.format)).map((x) => iso(x)); const sub = facts(...extra, kind, year && num(year));
    let m = made.get(w); if (m?.sub !== sub) made.set(w, (m = { sub, el: workCard(w, { sub }) })); return m!.el;
  };
  const formatWord = (f: Work['format']): string => t(f === 'novel' ? 'fmtNovel' : f === 'oneshot' ? 'fmtOneShot' : 'fmtManga');
  const put = (at2: HTMLElement, list: PersonCard[]): void => { const g = at2.querySelector<VGridEl<PersonCard>>(':scope > .vgrid'); if (g?.vg) g.vg.set(list, card); else at2.append(vgrid(list, { cls: 'mgs-grid kc-grid', card })); };
  const silent = (a: PersonAsking): string[] => [...(Object.keys(CATALOGUES) as (keyof typeof CATALOGUES)[]).filter((c) => a.catalogues[c] === 'failed').map((c) => CATALOGUES[c]), ...a.failed];
  const down = (a: PersonAsking): boolean => Object.values(a.catalogues).every((c) => c === 'failed');
  const again = (said1: string): HTMLElement => { const b = button(said1, 'refresh', () => handle.retry()); b.classList.add('mpr-silent'); b.setAttribute('aria-label', `${said1}. ${t('retry')}`); if (pc) b.title = t('retry'); return b; };
  function drawSaid(): void {
    const a = state, busy = !a || a.busy, on = busy && !!a?.total; end.set(a?.stuck ?? [], !busy, busy); const lost = !busy && !a!.found && down(a!); /* (How many there are stands on the chip.) */ label.hidden = !busy; label.textContent = !busy ? '' : on ? t('mprLooking') : t('loading'); said.classList.toggle('busy', busy); part.textContent = on ? `${num(a!.asked)} / ${num(a!.total)}` : ''; part.hidden = line.hidden = !busy; part.hidden ||= !on;
    line.classList.toggle('any', !on); const share = on ? Math.round((a!.asked / a!.total) * 100) : 0; fill.style.inlineSize = on ? `${Math.max(4, share)}%` : ''; if (on) line.setAttribute('aria-valuenow', String(share)); else line.removeAttribute('aria-valuenow');
    const none = a && a.settled && !lost ? silent(a) : [], waits = a ? new Set(a.waiting.map((w) => { try { return new URL(w.url ?? '').host; } catch { return w.id; } })).size : 0; const key = JSON.stringify([none, waits, busy ? 0 : a?.otherLangs, busy ? 0 : a?.rest]); if (more.dataset.key === key) { said.hidden = label.hidden && more.hidden && !busy; return; } more.dataset.key = key;
    more.replaceChildren(...[
      waits ? button(t('mgsWaiting', { n: num(waits) }), 'hand', () => waitingSheet(() => sources), 'btn text small mgs-wait-b') : null,
      none.length && !busy ? again(t('mprSilent', { names: none.slice(0, 2).map(iso).join(getLang() === 'ar' ? '، ' : ', ') + (none.length > 2 ? ` +${num(none.length - 2)}` : '') })) : null,
      a?.rest && !busy ? button(t('mgsAskRest'), null, () => handle.askTheRest()) : a?.otherLangs && !busy ? button(t('mgsOtherLangs'), 'globe', () => handle.askTheRest()) : null,
    ].filter((x): x is HTMLElement => !!x)); more.hidden = !more.childElementCount; said.hidden = label.hidden && more.hidden && !busy;
  }
  function drawOthers(a: PersonAsking): void {
    const l = [...a.others, ...a.also].slice(0, 6), key = l.map((p) => p.key).join(); others.hidden = !l.length; if (others.dataset.key === key) return; others.dataset.key = key;
    others.replaceChildren(h('h2', null, t('mprOthers')), h('div', { class: 'mpr-same' }, ...l.map((p) => { const n = nameFor(p), o = otherNames(n, p.names)[0]; return h('button', { type: 'button', class: 'chip', onclick: () => openPerson(p) }, h('bdi', null, n), o ? h('small', { dir: 'auto' }, o) : null); })));
  }
  const blank = (glyph: string, words2: string, hint: string | null, ...acts: (HTMLElement | null)[]): void => { box.replaceChildren(h('div', { class: 'empty mgs-none' }, h('div', { class: 'glyph' }, icon(glyph)), h('h2', null, words2), hint ? h('p', null, hint) : null, h('div', { class: 'mgs-none-acts' }, ...acts.filter((x): x is HTMLElement => !!x)))); live.textContent = words2; };
  function draw(): void {
    const a = state, n = chosenCount({ ...q, text: '' }); badge.hidden = !n; badge.textContent = num(n); filterB.setAttribute('aria-label', n ? `${t('animeFilters')}, ${t('mfChosenN', { n: num(n) })}` : t('animeFilters')); if (pc) { filterB.setAttribute('aria-pressed', String(filtersOpen())); const o = order(); sortT.textContent = t(ORDERS.find(([k]) => k === o)?.[1] ?? 'sortBy'); }
    const shownName = nameFor(person); name.textContent = shownName; input.placeholder = t('mprFind', { name: iso(shownName) }); input.setAttribute('aria-label', t('mprFind', { name: iso(shownName) }));
    for (const c of ORDER) { const x = chips.get(c)!, k = a?.counts[c] ?? 0; x.el.hidden = c !== 'all' && !k && c !== chip; x.el.classList.toggle('on', c === chip); x.el.setAttribute('aria-pressed', String(c === chip)); x.n.textContent = a && (k || !a.busy) ? num(k) : ''; }
    const list = (a?.cards ?? []).filter((c) => inChip(c, chip)); drawSaid(); if (!a) { if (!box.firstChild) box.append(skeletonGrid(pc ? 16 : 9)); return; } drawOthers(a);
    // (Nobody of this name, or nobody to ask: there is nothing to follow, to sort or to filter.)
    const nothing = !a.busy && !a.found; row.hidden = nothing; followB.hidden = nothing && !down(a); if (!pc) filterB.hidden = sortB.hidden = nothing;
    // (Who somebody is does not change with what is filtered: it is told from the fullest list there was.)
    if (a.cards.length >= most) { most = a.cards.length; const banner = [...a.cards].filter((c) => c.work.banner && coverOf(c.work, 'browse') === 'show').sort((x, y) => (y.work.popularity ?? 0) - (x.work.popularity ?? 0))[0]?.work.banner; const last = a.years?.[1] ?? 0, going = last >= new Date().getFullYear() - 5 || a.cards.some((c) => c.work.status === 'ongoing');
      said1 = { names: person.names, role: about ? t(SORT_KEYS[about]) : a.settled ? doing(a) : undefined, ...(a.years && a.settled ? { years: [a.years[0], going ? null : last] as [number, number | null] } : {}), ...(a.settled || banner ? { banner: banner ?? null } : {}) }; }
    who.names = person.names; if (person.al) who.al = person.al; if (person.md?.length) who.md = person.md; head.set({ name: shownName, ...said1 });
    if (!list.length) {
      open.hidden = true; open.replaceChildren(); if (a.busy) { if (!box.querySelector('.kc-grid-skel')) box.replaceChildren(skeletonGrid(pc ? 16 : 9)); return; }
      if (a.found && (n || q.text || chip !== 'all')) { blank('search', t('mgsNone'), null, button(t('mgsClearFilters'), null, () => { chip = 'all'; input.value = ''; wipe.hidden = true; apply({ ...emptyQuery(), sort: q.sort, ascending: q.ascending }); }, 'btn tonal')); return; }
      if (down(a)) { blank('wifi', t('mprFail'), t('mwFailNote'), button(t('retry'), 'refresh', () => handle.retry(), 'btn primary')); return; }
      blank('user', t('mprNone'), t('mprNoneHint'), button(t('search'), 'search', () => navigate(`/manga/search?q=${encodeURIComponent(person.names[0] ?? '')}`), 'btn tonal')); return;
    }
    const works = list.map((c) => c.work); lines = tellApart(works, { name: titleOf, say: { format: formatWord } }); const sure = list.filter((c) => c.fits !== 'unknown'), rest = list.filter((c) => c.fits === 'unknown');
    if (sure.length) { box.querySelector('.kc-grid-skel')?.remove(); box.querySelector('.mgs-none')?.remove(); put(box, sure); } else box.replaceChildren();
    open.hidden = !rest.length; if (rest.length) { if (!open.firstChild) open.append(h('h2', { class: 'mgs-open-h' }, t('mgsUnknown'))); put(open, rest); } else open.replaceChildren(); if (!a.busy) live.textContent = t('mprWorks', { n: num(list.length) });
  }

  /* ---- what changes it ---- */
  const address = (): string => { const p = personAddress({ ...person, sort: about }, chip), f = toLink(q); return f ? `${p}${p.includes('?') ? '&' : '?'}${f}` : p; };
  const moved = (): void => { if (view.isConnected && location.hash.startsWith('#/manga/person/')) replaceAddress(address()); };
  function apply(to: MangaQuery): void { const link = toLink(to); if (link === toLink(q)) { q = to; return; } q = to; if (input.value.trim() !== q.text) { input.value = q.text; wipe.hidden = !q.text; } chosen.update({ ...q, text: '' }); syncFilters(q); handle.filter(asked()); moved(); }
  const allSources = async (): Promise<EngineSource[]> => { try { sources = await (await engineReady()).sources(); } catch { /* none here */ } return sourcesAllowed(sources); };
  async function filters(): Promise<void> {
    if (filtersOpen()) { closeFilters(); return; } if (pc) { side.style.insetBlockStart = `${body.offsetTop}px`; side.hidden = false; view.classList.add('mgs-sided'); }
    const p = openFilters(asked().sort === q.sort ? q : { ...q, sort: 'follows' }, { ...(pc ? { host: side, onChange: take } : {}), count: async (x) => handle.count(x), sources: allSources }); draw(); const got = await p; if (signal.aborted) return;
    if (pc) { side.hidden = true; view.classList.remove('mgs-sided'); } if (got) take(got); draw();
  }
  const take = (x: MangaQuery): void => apply(x.sort === 'follows' ? { ...x, sort: 'match' } : x);

  const handle = askPerson(start.person, (a) => {
    if (signal.aborted) return; const was = person.key; state = a; person = a.person; if (was !== person.key) { void drawFollow(); moved(); } draw();
    if (a.settled && !told && a.cards.length) { told = true; head.works(a.cards.slice(0, 60).map((c) => c.work)); void drawFollow(); moved(); }
    if (!about && !a.busy && a.cards.length && saw !== person.key) { saw = person.key; void sawPerson(person, a.cards.every((c) => isAdult(c.work))); }
  }, { signal, engine: () => engineReady().catch(() => null), query: asked(), there: () => view.isConnected });
  draw(); void drawFollow(); void allSources().then(() => { if (!signal.aborted && chosenCount(q)) chosen.update({ ...q, text: '' }); });
  onLibrary(body, () => { markCards(body); handle.filter(asked()); }, signal);
  if (pc) view.addEventListener('keydown', (e) => { if ((e.key === '/' && !(e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) || (e.key === 'f' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); input.focus(); input.select(); } }, { signal });
  return () => { const panel = filtersOpen(); stop.abort(); handle.stop(); head.stop(); if (panel) closeFilters(); };
}

