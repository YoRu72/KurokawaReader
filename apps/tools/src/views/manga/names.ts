// The names page: everybody and everything the reader's own sources name — people, circles, groups, magazines and
// publishers, and the parodies and characters where there are any —, each once, however each source writes it. Kinds as
// tabs, a row of letters, an order, a field. A name leads to all its works; its menu (a long press, a right click, the
// three dots) has the rest: its spellings, «Same as another name». The book holds up to 200,000 names (nameBook.ts): only
// the rows on the screen exist, and only the pages of it that were looked at are read.
import { getLang, t } from '../../i18n';
import { fadeEdges, h, iconButton, onLongPress, pickSheet } from '../../ui/dom';
import { navigate, replaceAddress } from '../../router';
import { spelled } from '../../manga/nameAlias';
import { findNames, letters, listNames, onBook, openBook, type BookName, type NameSort } from '../../manga/nameBook';
import { namesFound, type NameHit } from '../../manga/nameFind';
import type { AskedPerson } from '../../manga/people';
import { adultOn, onPolicyChange } from '../../manga/policy';
import { button, page, state, waiting } from './daysUi';
import { KIND_OF, besides, dirOf, face, nameStyles, nSources, nWorks } from './nameSheet';
import { nameLink, openPerson, personMenu } from './person';
import { RowList } from './rowList';
import { isPc, iso, num } from './ui';

type Key = Parameters<typeof t>[0]; type Order = 'works' | 'name' | 'recent';
const KINDS: [NameSort, Key][] = [['person', 'mnmPeople'], ['circle', 'mnmCircles'], ['group', 'mnmGroups'], ['magazine', 'mnmMagazines'], ['publisher', 'mnmPublishers'], ['parody', 'mnmParodies'], ['character', 'mnmCharacters']];
/** (These are there only where the book has some.) */
const SOMETIMES: readonly NameSort[] = ['circle', 'parody', 'character'];
const ORDERS: [Order, Key][] = [['works', 'mnmByWorks'], ['name', 'sortName'], ['recent', 'mnmRecent']];
// (A list longer than this is taller than a phone can lay out: the letters and the field reach the rest.)
const PAGE = 60, MOST = 100_000, FEW = 40;
const who = (n: BookName): AskedPerson => ({ names: n.spellings, sort: n.sort, ...(n.ids.al ? { al: n.ids.al, key: `al:${n.ids.al}` } : {}), ...(n.ids.md ? { md: [n.ids.md], ...(n.ids.al ? {} : { key: `md:${n.ids.md}` }) } : {}) });
const letterName = (l: string): string => (l === '#' ? '#' : l.toLocaleUpperCase());

export function render(host: HTMLElement, at = ''): () => void {
  nameStyles(); const pc = isPc(), stop = new AbortController(), view = host, [path, qs = ''] = at.split('?'), from = new URLSearchParams(qs);
  let kind = KINDS.find(([k]) => k === path)?.[0] ?? 'person', order = ORDERS.find(([k]) => k === from.get('by'))?.[0] ?? 'works', letter = from.get('l') ?? '', q = from.get('q') ?? '', ready = false, late = false;
  let pages = new Map<number, BookName[]>(), found: (BookName | NameHit)[] = [], more: NameHit[] = [], total = 0, ask: AbortController | null = null, timer = 0;
  const adult = (): boolean => adultOn(), opts = () => ({ adult: adult(), order, ...(letter ? { letter } : {}) });

  /* ---- the frame ---- */
  const tabs = h('div', { class: 'chips filter-chips one-line tabline mgs-tabs mnm-kinds', role: 'group', 'aria-label': t('mnmTitle') }), strip = h('div', { class: 'mnm-letters', role: 'group', 'aria-label': t('mnmLetters'), hidden: true });
  const sort = iconButton('sort', t('sortBy'), (e) => pickSheet<Order>(t('sortBy'), ORDERS.map(([k, label]) => [k, t(label)]), order, (k) => { order = k; fresh(); }, t('close'), pc ? e : undefined));
  const p = page(host, t('mnmTitle'), { cls: 'mnm', tabs, find: { label: t('mnmFind'), on: (words) => { q = words; more = []; look(); fresh(); } }, actions: [sort] }); p.under.append(strip);
  const head = pc ? h('div', { class: 'mnm-head', 'aria-hidden': 'true' }, h('span'), h('span', null, t('mnmName')), h('span', null, t('mnmSpellings')), h('span', null, t('mnmWorks')), h('span', null, t('mnmSources')), h('span')) : null; if (head) p.under.append(head);
  const input = p.el.querySelector<HTMLInputElement>('.mgd-q')!; if (q) { input.value = q; input.nextElementSibling?.removeAttribute('hidden'); if (!pc) { p.search!.open(); input.blur(); } }

  /* ---- the rows ---- */
  const nameAt = (i: number): BookName | NameHit | undefined => {
    if (q) return found[i]; const k = Math.floor(i / PAGE); let l = pages.get(k); if (!l) { l = listNames(kind, { ...opts(), from: k * PAGE, count: PAGE }).names; pages.set(k, l); if (pages.size > 40) pages.delete(pages.keys().next().value!); } return l[i % PAGE];
  };
  const draw = (i: number): HTMLElement => {
    const n = nameAt(i); if (!n) return h('div', { class: 'mnm-row' }); const book = 'spellings' in n ? n : null, p0: AskedPerson = book ? who(book) : { names: [n.name, (n as NameHit).other].filter((x): x is string => !!x), sort: kind, ...hitIds((n as NameHit).key) }; const link = nameLink(p0), others = besides(p0.names!); link.dir = dirOf(n.name); const works = n.works ?? 0, sources = book ? book.sources.length : 0;
    const menu = iconButton('more', `${t('more')}: ${n.name}`, (e) => void personMenu(p0, e)); menu.setAttribute('aria-haspopup', 'menu'); const other = h('span', { class: 'mnm-o', dir: dirOf(others[0] ?? '') }, ...others.slice(0, 4).flatMap((x, k) => [k ? ' · ' : '', h('bdi', null, x)]));
    const el = pc ? h('div', { class: 'mnm-row' }, face(n.name), link, other, h('span', { class: 'mnm-n' }, works ? num(works) : ''), h('span', { class: 'mnm-n' }, sources ? num(sources) : ''), menu)
      : h('div', { class: 'mnm-row' }, face(n.name), h('span', { class: 'mnm-t' }, link, others.length || works || sources ? h('span', { class: 'mnm-sub' }, others.length ? other : null, works || sources ? h('span', { class: 'mnm-c' }, works ? nWorks(works) : nSources(sources)) : null) : null), menu);
    if (pc) onLongPress(el, (e) => { if (!(e.target as Element).closest('a')) void personMenu(p0, e); }); return el;
  };
  const list = new RowList<number>({ scroller: p.body, label: t('mnmTitle'), key: String, height: () => (pc ? 52 : 68), draw, sig: (i) => { const n = nameAt(i); return n ? JSON.stringify([n.name, 'spellings' in n ? n.spellings : n.other, n.works, 'spellings' in n ? n.sources.length : 0]) : ''; } });
  const box = h('div', { class: 'mnm-list' }, waiting(pc ? 12 : 9, 'mnm-waits')); p.body.append(box);

  /* ---- drawing ---- */
  const chips = new Map<NameSort, HTMLElement>();
  function drawTabs(): void {
    const n = new Map(KINDS.map(([k]) => [k, listNames(k, { adult: adult(), from: 0, count: 0 }).total])), there = KINDS.filter(([k]) => k === kind || !SOMETIMES.includes(k) || n.get(k)); const key = JSON.stringify(there.map(([k]) => k));
    if (tabs.dataset.key !== key) { tabs.dataset.key = key; chips.clear(); tabs.replaceChildren(...there.map(([k, label]) => { const el = h('button', { type: 'button', class: 'chip', 'data-kind': k, onclick: () => { if (k === kind) { p.body.scrollTo({ top: 0, behavior: 'smooth' }); return; } kind = k; letter = ''; more = []; look(); fresh(); } }, h('span', null, t(label)), h('small')); chips.set(k, el); return el; })); requestAnimationFrame(() => fadeEdges(tabs)); }
    for (const [k, el] of chips) { el.classList.toggle('on', k === kind); el.setAttribute('aria-pressed', String(k === kind)); el.lastElementChild!.textContent = n.get(k) ? num(n.get(k)!) : ''; }
    chips.get(kind)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function drawLetters(): void {
    const l = q ? [] : letters(kind, { adult: adult() }), sum = l.reduce((a, b) => a + b.count, 0); strip.hidden = !letter && (l.length < 2 || sum < FEW); if (strip.hidden) { strip.replaceChildren(); delete strip.dataset.key; return; }
    // (The reader's own alphabet first.)
    const own = getLang() === 'ar' ? /[\u0600-\u06ff]/ : getLang() === 'ja' ? /[ア漢]/ : getLang() === 'zh' ? /漢/ : getLang() === 'ko' ? /가/ : /[a-z]/, rank = (x: string): number => (own.test(x) ? 0 : /[a-z]/.test(x) ? 1 : x === '#' ? 3 : 2); const all = l.map((x) => x.letter).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
    if (letter && !all.includes(letter)) all.unshift(letter); const key = all.join(); if (strip.dataset.key !== key) { strip.dataset.key = key; strip.replaceChildren(...['', ...all].map((x) => h('button', { type: 'button', 'data-letter': x, onclick: () => { letter = x; fresh(); } }, x ? letterName(x) : t('mfAll')))); if (!pc) requestAnimationFrame(() => fadeEdges(strip)); }
    for (const b of strip.children) { const on = (b as HTMLElement).dataset.letter === letter; b.setAttribute('aria-pressed', String(on)); if (on && !pc) (b as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
  /** What is known now: as it is while one reads, moved to the top (`top`) when something else was asked for. */
  function show(top = false): void {
    if (!ready || stop.signal.aborted) return; late = false; pages = new Map(); drawTabs(); drawLetters();
    if (q) { const l = findNames(q, { sort: kind, adult: adult(), limit: 200 }), have = new Set(l.flatMap((n) => n.spellings).map((n) => spelled(n)?.key)); found = [...l, ...more.filter((m) => m.key && !m.works && !m.sources && !have.has(spelled(m.name)?.key))]; total = found.length; } else total = Math.min(MOST, listNames(kind, { ...opts(), from: 0, count: 0 }).total);
    p.el.classList.toggle('bare', !total); if (pc) { const [most] = listNames(kind, { adult: adult(), order: 'works', from: 0, count: 1 }).names; p.el.classList.toggle('plain', !most?.works && !most?.sources.length); } box.querySelectorAll('.mgd-state, .mgd-wait').forEach((x) => x.remove());
    if (!total && !(q && ask)) box.append(q ? state('search', t('mnmNone', { q: iso(q) }), null, kind === 'person' ? button(t('mprBy', { name: iso(q) }), () => openPerson({ name: q })) : button(t('mnmSearchAll'), () => navigate(`/manga/search?q=${encodeURIComponent(q)}`)))
      : letter ? state('user', t('mnmNoLetter'), null, button(t('mnmShowAll'), () => { letter = ''; fresh(); })) : state('user', t('mnmEmpty'), t('mnmEmptyHint'), button(t('search'), () => navigate('/manga/search'), { icon: 'search' })));
    if (list.el.parentElement !== box) box.prepend(list.el); if (list.size !== total) list.set(Array.from({ length: total }, (_, i) => i)); if (pc) p.el.style.setProperty('--sb', `${p.body.offsetWidth - p.body.clientWidth}px`); if (top) p.body.scrollTop = 0; list.paint();
  }
  const address = (): string => { const u = new URLSearchParams(); if (order !== 'works') u.set('by', order); if (letter) u.set('l', letter); if (q) u.set('q', q); const s = u.toString(); return `/manga/names/${kind}${s ? `?${s}` : ''}`; };
  function fresh(): void { show(true); if (view.isConnected && /^#\/manga\/names(?:[/?]|$)/.test(location.hash)) replaceAddress(address()); }
  // (The catalogues know people and groups that no source has said yet.)
  function look(): void {
    ask?.abort(); ask = null; clearTimeout(timer); p.el.classList.remove('busy'); const k = KIND_OF[kind]; if (!q || (kind !== 'person' && kind !== 'group') || !k) return; const c = (ask = new AbortController()); p.el.classList.add('busy');
    timer = window.setTimeout(() => void namesFound(k, q, (l) => { if (!c.signal.aborted) { more = l; show(); } }, { signal: c.signal, adult: adult() }).then(() => { if (c.signal.aborted) return; ask = null; p.el.classList.remove('busy'); show(); }), 300);
  }

  // The book learns all the time: what is on the screen changes only near its top, so that no name moves
  // under a finger — but for what the reader says himself, which is seen at once.
  let soon = 0; const changed = (byHand = false): void => { if (byHand) { show(); return; } if (soon) return; soon = window.setTimeout(() => { soon = 0; if (q || p.body.scrollTop < 240) show(); else { late = true; drawTabs(); } }, 700); };
  p.body.addEventListener('scroll', () => { if (late && p.body.scrollTop < 240) show(); }, { passive: true }); const offs = [onBook(changed), onPolicyChange(() => { letter = ''; more = []; fresh(); })];
  void openBook().then(() => { ready = true; if (q) look(); show(); });
  return () => { stop.abort(); ask?.abort(); clearTimeout(timer); clearTimeout(soon); for (const f of offs) f(); list.dispose(); p.drop(); };
}
const hitIds = (key?: string): Partial<AskedPerson> => { const m = /^(al|md):(.+)$/.exec(key ?? ''); return !m ? {} : m[1] === 'al' ? { key: key!, al: Number(m[2]) } : { key: key!, md: [m[2]] }; };
