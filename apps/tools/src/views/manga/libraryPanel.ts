// What of the library is shown, in what order and how: three parts of one panel, a sheet on a phone and the page's side
// on a computer. Every choice counts at once; the works behind it change with it.
import { getLang, t } from '../../i18n';
import type { Strings } from '../../i18n/en';
import { clear, h, icon, iconButton } from '../../ui/dom';
import { categories } from '../../manga/library';
import { wordsShown } from '../../manga/policy';
import { BADGES, choices, FLAGS, filtersOn, KINDS, LAYOUTS, noFilter, shelfPrefs, SORTS, tagKey, turn, type ShelfFilter, type ShelfPrefs, type ShelfRow, type Sort, type Tri } from '../../manga/shelf';
import { tagById, tagName } from '../../manga/tags';
import { button, isPc, iso, langName, num, nWorks, segmented, switchRow, triChip } from './libraryUi';

export type Part = 'filter' | 'sort' | 'show';
type Key = keyof Strings;
type Group = 'kinds' | 'status' | 'langs' | 'tags' | 'sources';
export interface PanelOpts { rows: () => readonly ShelfRow[]; tab: () => string; /** Shown, of all there are. */ shown: () => [number, number]; source: (id: string) => string | undefined; part?: Part }
const FEW = 14; const GONE = '\u0000gone'; const ICONS = { compact: 'grid', comfortable: 'layout', covers: 'images', list: 'list' } as const; const FLIPPED: Partial<Record<Sort['by'], boolean>> = { title: false };
let part: Part = 'filter'; const whole = new Set<Group>();

export function shelfPanel(o: PanelOpts): { el: HTMLElement; /** What is left and the way back to all: on a phone it stands under the sheet's own scroll. */ foot: HTMLElement; refresh: () => void; part: (p: Part) => void } {
  if (o.part) part = o.part; const el = h('div', { class: 'ml-panel mf' }), body = h('div', { class: 'ml-pbody' }), foot = h('div', { class: 'ml-pfoot' }); let sig = '';
  const parts = (): HTMLElement => segmented<Part>(t('mlView'), [{ id: 'filter', label: t('filters') }, { id: 'sort', label: t('mlSort') }, { id: 'show', label: t('mlShow') }], part, (p) => { part = p; draw(true); const box = scroller(); if (box) box.scrollTop = 0; }); const head = h('div', { class: 'ml-phead' }, parts()); el.append(head, body, foot);
  const edit = (f: (p: ShelfPrefs) => ShelfPrefs): void => { shelfPrefs.edit(f); draw(true); };
  const section = (title: string, ...kids: (HTMLElement | null)[]): HTMLElement => h('section', { class: 'ml-sec' }, h('h4', null, title), ...kids);

  function filter(p: ShelfPrefs): HTMLElement[] {
    const rows = o.rows(), all = choices(rows), f = p.filter; const flag = (r: ShelfRow, k: typeof FLAGS[number]): boolean => (k === 'downloaded' ? r.downloaded > 0 || r.local : k === 'unread' ? r.unread > 0 : k === 'started' ? r.started : k === 'bookmarked' ? r.marks > 0 : k === 'finished' ? r.status === 'finished' : k === 'tracked' ? r.tracked : !!r.info.own);
    const set = (g: keyof ShelfFilter, ids: string[], to?: Tri): void => edit((q) => { let x = { ...q.filter[g] } as Record<string, Tri | undefined>; const next = to !== undefined ? (x[ids[0]] === to ? undefined : to) : turn(x, ids[0])[ids[0]]; x = { ...x }; for (const id of ids) if (next) x[id] = next; else delete x[id]; return { ...q, filter: { ...q.filter, [g]: x } }; });
    const chip = (g: keyof ShelfFilter, id: string, label: string, n: number, ids = [id]): HTMLElement => triChip(`${g}:${id === GONE ? 'gone' : id}`, label, (f[g] as Record<string, Tri | undefined>)[ids[0]], { n, tap: () => set(g, ids), out: () => set(g, ids, -1) });
    // (What finds nothing is not offered, unless it is chosen: then it can be taken back. «Finished» is one of the states below.)
    const flags = FLAGS.filter((k) => k !== 'finished' || f.flags.finished).map((k) => ({ k, n: rows.filter((r) => flag(r, k)).length })).filter((x) => x.n || f.flags[x.k]); const out: HTMLElement[] = [switchRow(t('mlOnlyDown'), p.onlyDownloaded, (on) => edit((q) => ({ ...q, onlyDownloaded: on })), undefined, 'onlyDownloaded')];
    if (flags.length) out.push(section(t('mlProgress'), h('div', { class: 'mf-row' }, ...flags.map((x) => chip('flags', x.k, t(`mlF_${x.k}` as Key), x.n)))));
    const group = (g: Group, title: string, list: { id: string; n: number; label: string; ids?: string[] }[]): void => {
      const chosen = Object.keys(f[g]); for (const id of chosen) if (!list.some((x) => x.id === id || x.ids?.includes(id))) list.push({ id, n: 0, label: g === 'langs' ? langName(id) : g === 'sources' ? o.source(id) ?? t('mlSrcGone') : id }); if (list.length < 2 && !chosen.length) return; const open = whole.has(g) || list.length <= FEW + 4; const shown = open ? list : list.filter((x, i) => i < FEW || (x.ids ?? [x.id]).some((y) => chosen.includes(y)));
      out.push(section(title, h('div', { class: 'mf-row' }, ...shown.map((x) => chip(g, x.id, x.label, x.n, x.ids)), list.length > FEW + 4 ? h('button', { type: 'button', class: 'mf-chip ml-allof', 'data-id': `all:${g}`, onclick: () => { if (open) whole.delete(g); else whole.add(g); draw(true); } }, h('span', { class: 'mf-n' }, open ? t('mlFewer') : t('mlAllOf', { n: num(list.length) }))) : null)));
    };
    group('kinds', t('mfType'), KINDS.map((k) => ({ id: k as string, n: all.kinds.find((x) => x.id === k)?.n ?? 0, label: t(`mlK_${k}` as Key) })).filter((x) => x.n)); group('status', t('mlStatus'), all.status.map((x) => ({ ...x, label: t(`mlS_${x.id}` as Key) }))); group('langs', t('mlLang'), all.langs.map((x) => ({ ...x, label: langName(x.id) })));
    const words = new Set(wordsShown(all.tags.map((x) => x.id))); group('tags', t('mlTags'), all.tags.filter((x) => words.has(x.id)).map((x) => ({ ...x, label: tagLabel(x.id) })));
    // (Extensions no longer here, together: their works are what one looks for to move them.)
    const known = all.sources.filter((x) => o.source(x.id)), lost = all.sources.filter((x) => !o.source(x.id)); const many = known.length ? lost : []; const n = many.length ? rows.filter((r) => r.sources.some((s) => many.some((x) => x.id === s))).length : 0;
    group('sources', t('mlSources'), [...known.map((x) => ({ ...x, label: o.source(x.id)! })), ...(many.length ? [{ id: GONE, n, label: t('mlSrcGone'), ids: many.map((x) => x.id) }] : [])]); return out;
  }
  function sort(p: ShelfPrefs): HTMLElement[] {
    const tab = o.tab(), cat = p.tabs ? categories().find((c) => c.id === tab) : undefined, own = cat && p.catSort[cat.id], now = own ?? p.sort;
    const pick = (by: Sort['by']): void => edit((q) => { const s: Sort = now.by === by && by !== 'random' ? { by, desc: !now.desc } : { by, desc: FLIPPED[by] ?? true }; const seed = by === 'random' ? 1 + Math.floor(Math.random() * 2 ** 30) : q.seed; return own ? { ...q, seed, catSort: { ...q.catSort, [cat!.id]: s } } : { ...q, seed, sort: s }; });
    const scored = o.rows().some((r) => r.mine), list = SORTS.filter((s) => s !== 'mine' || scored || now.by === 'mine');
    return [...(cat ? [switchRow(t('mlSortOwn', { c: iso(cat.name) }), !!own, (on) => edit((q) => { const c = { ...q.catSort }; if (on) c[cat.id] = q.sort; else delete c[cat.id]; return { ...q, catSort: c }; }), undefined, 'own')] : []),
      h('div', { class: 'ml-rows', role: 'radiogroup', 'aria-label': t('mlSort') }, ...list.map((s) => { const on = now.by === s; return h('button', { type: 'button', role: 'radio', class: `ml-mi${on ? ' on' : ''}`, 'data-id': s, 'aria-checked': String(on), onclick: () => pick(s) }, h('span', { class: 'grow' }, t(`mlSort_${s}` as Key)), on ? s === 'random' ? icon('shuffle') : h('small', { class: 'ml-dir' }, t(dirWord(s, now.desc))) : null, on && s !== 'random' ? icon(now.desc ? 'arrowDown' : 'arrowUp') : null); }))];
  }
  function show(p: ShelfPrefs): HTMLElement[] {
    const step = (key: 'upright' | 'sideways', label: string, lo: number, hi: number): HTMLElement => { const v = p[key], to = (d: number): void => edit((q) => { const n = q[key] + d; return { ...q, [key]: !q[key] ? (d > 0 ? lo : 0) : n < lo ? 0 : Math.min(hi, n) }; }); const less = iconButton('minus', t('mlFewerPer'), () => to(-1)), more = iconButton('plus', t('mlMorePer'), () => to(1)); less.disabled = !v; more.disabled = v >= hi; return h('div', { class: 'row ml-step', 'data-id': key }, h('span', { class: 'grow' }, label), less, h('output', null, v ? num(v) : t('mlAuto')), more); };
    const sw = (id: string, label: string, on: boolean, f: (q: ShelfPrefs, on: boolean) => ShelfPrefs): HTMLElement => switchRow(label, on, (x) => edit((q) => f(q, x)), undefined, id); const grid = p.layout !== 'list';
    return [h('div', { class: 'ml-lays', role: 'radiogroup', 'aria-label': t('mlLayout') }, ...LAYOUTS.map((l) => h('button', { type: 'button', role: 'radio', 'data-id': l, 'aria-checked': String(p.layout === l), onclick: () => edit((q) => ({ ...q, layout: l })) }, h('i', { class: `ml-mini ${l}`, 'aria-hidden': 'true' }, h('b'), h('b'), h('b'), h('b')), h('span', null, t(`mlL_${l}` as Key))))),
      ...(grid ? isPc() ? [step('sideways', t('mlPerRow'), 3, 14)] : [step('upright', t('mlUpright'), 2, 6), step('sideways', t('mlSideways'), 3, 12)] : []),
      section(t('mlBadges'), ...BADGES.filter((b) => b !== 'local' || o.rows().some((r) => r.local)).map((b) => sw(`b_${b}`, t(`mlB_${b}` as Key), p.badges[b], (q, on) => ({ ...q, badges: { ...q.badges, [b]: on } }))), sw('resume', t('mlResumeBtn'), p.resume, (q, on) => ({ ...q, resume: on }))),
      section(t('mlCats'), sw('tabs', t('mlTabs'), p.tabs, (q, on) => ({ ...q, tabs: on })), ...(p.tabs ? [sw('counts', t('mlCounts'), p.counts, (q, on) => ({ ...q, counts: on }))] : []))];
  }
  function draw(force = false): void {
    const p = shelfPrefs.get(), [n, all] = o.shown(), rows = o.rows(); const next = JSON.stringify([part, p, o.tab(), rows.length, getLang(), rows.filter((r) => r.unread).length, rows.filter((r) => r.downloaded).length, rows[0]?.sourceNames.length, categories()]); if (!force && next === sig) { said(n, all, p); return; } sig = next;
    const box = scroller(), y = box?.scrollTop ?? 0, held = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>('[data-id]')?.dataset.id; const inside = el.contains(document.activeElement); for (const b of head.querySelectorAll<HTMLElement>('[data-id]')) { b.setAttribute('aria-pressed', String(b.dataset.id === part)); b.setAttribute('aria-checked', String(b.dataset.id === part)); }
    body.replaceChildren(...(part === 'filter' ? filter(p) : part === 'sort' ? sort(p) : show(p))); if (inside && held) (body.querySelector<HTMLElement>(`[data-id="${CSS.escape(held)}"] input, button[data-id="${CSS.escape(held)}"]`))?.focus({ preventScroll: true }); if (box) box.scrollTop = y; said(n, all, p);
  }
  const scroller = (): HTMLElement | null => (isPc() ? body : el.closest<HTMLElement>('.sheet-body'));
  function said(n: number, all: number, p: ShelfPrefs): void { const on = filtersOn(p); clear(foot); foot.hidden = isPc() && !on; foot.append(h('span', { class: 'grow', 'aria-live': 'polite' }, on ? t('mlShown', { a: num(n), b: num(all) }) : nWorks(all))); if (on) foot.append(button(t('clearFilters'), () => edit((q) => ({ ...q, filter: noFilter(), onlyDownloaded: false })), { kind: 'text', small: true, id: 'clear' })); }
  return { el, foot, refresh: () => draw(), part: (p) => { part = p; draw(true); } };
}
/** A tag by its name in the app's language, or as its source writes it. */
const tagLabel = (word: string): string => { const id = tagKey(word); return tagById(id) ? tagName(id, getLang()) : word; };
/** Which end comes first, in words that fit what is sorted by. */
const dirWord = (s: Sort['by'], desc: boolean): Key => (s === 'title' ? (desc ? 'mlZA' : 'mlAZ') : s === 'chapters' || s === 'unread' || s === 'score' || s === 'mine' ? (desc ? 'mlMostFirst' : 'mlLeastFirst') : desc ? 'mlNewFirst' : 'mlOldFirst');
