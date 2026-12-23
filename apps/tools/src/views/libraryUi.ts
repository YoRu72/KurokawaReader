// The library's sheets: a card's menu (open, the title's own rows — views/cardActions.ts —, add to a collection, and what the card's row adds — «Remove from continue
// watching»), «Add to collection», the collections managed (rename, order, shown on the home or in the library, delete
// with Undo, a file out and in), the computer's home layout (rows shown and their order — drag, or the keys —, the
// hero, the density, titles not out yet, «Reset layout» with Undo), and the home rows the layout puts in place.
import { h, icon, iconButton, openSheet, toast, onLongPress } from '../ui/dom';
import { t, localDigits, countLabel } from '../i18n';
import { reorderList } from '../ui/reorder';
import { offerUndo } from '../ui/undo';
import { navigate } from '../router';
import * as C from '../library/collections';
import * as L from '../library/homeLayout';
import { setHideSeen } from '../library/hideSeen';
import type { ColItem } from '../library/collections';
import * as Q from '../library/queue';
import { itemFor, toggleQueued } from '../library/queuePlay';
import { menuCards } from './menuCards';

export const isPc = (): boolean => document.documentElement.classList.contains('pc');
const sw = (label: string, on: boolean, set: (v: boolean) => void, hint?: string, cls = ''): HTMLElement =>
  h('label', { class: 'row switch-row ' + cls }, h('span', { dir: 'auto' }, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const named = (key: 'colAdded', name: string): string => t(key, { name: `⁨${name}⁩` });
export const titleHrefOf = (x: Pick<ColItem, 'kind' | 'id' | 'type'>): string => (x.kind === 'anime' ? `/anime/${x.id}` : `/tv/${x.type ?? 'series'}/${encodeURIComponent(x.id)}`);

/** `group`: the card of the menu it goes to — opening it («go»: its page, its next episode), keeping it («keep»: library,
 *  status, collection, queue), what was watched («seen»: watched, auto-download), its address («web»: the browser, «Share»);
 *  none: a card of the row's own, after them. */
export interface MenuRow { icon: string; label: string; run: () => void; danger?: boolean; group?: 'go' | 'keep' | 'seen' | 'web' }
/** A card's menu, in cards (views/menuCards.ts): beside the pointer on a computer, a sheet on a phone. */
export function cardMenu(item: Omit<ColItem, 'added'>, at: Event, extra: MenuRow[] = []): void {
  const sh = openSheet(item.name, t('close'), { at }); sh.el.classList.add('lib-menu', 'p12-solid'); const m = menuCards(sh);
  // (Its genres first: views/tagTap.ts, a tap opens what has them.)
  const tags = h('div', { class: 'tag-row' }); sh.body.prepend(tags); void import('./tagTap').then((x) => tags.replaceWith(x.tagRow(x.wordsOfTitle(item))), () => tags.remove());
  const cards = { go: m.card(undefined, 'go'), keep: m.card(undefined, 'keep'), seen: m.card(undefined, 'seen'), web: m.card(undefined, 'web') }; const own = m.card(), last = m.card();
  const add = (r: MenuRow) => (r.danger ? last : r.group ? cards[r.group] : own).row(r.icon, r.label, r.run, { danger: r.danger });
  // (The first rows at once; the title's own — the next episode, in the library or not, its status, watched, auto-download,
  // the web page, «Share as link»: views/libActions.ts and cardActions.ts — in their places once read; an anime's AniList
  // entry is looked up first.)
  const wait = () => h('div', { class: 'lib-menu-wait', 'aria-busy': 'true' }, h('span', { class: 'spinner small' }));
  add({ icon: 'info', label: t('details'), group: 'go', run: () => navigate(titleHrefOf(item)) });
  const collect = add({ icon: 'bookmarkAdd', label: t('colAddTo'), group: 'keep', run: () => addToCollectionSheet(item) }); add(queueRow(item));
  const lib = wait(), more = wait(); cards.go.put(lib); cards.seen.put(more); extra.forEach(add);
  void import('./libActions').then((x) => x.libraryRows(item)).then((r) => { add(r.watch); collect.before(...r.rows.map(add)); }).catch(() => undefined).finally(() => lib.remove());
  void import('./cardActions').then((c) => c.titleRows(item)).catch(() => [] as MenuRow[]).then((rs) => { more.remove(); cards.seen.el.hidden = true; rs.forEach(add); });
}

/** «Add to queue» (or «Remove from queue»): a film as itself, a series or an anime as its next episode to watch. */
export function queueRow(item: Pick<ColItem, 'kind' | 'id' | 'type' | 'name' | 'poster'>): MenuRow {
  const x = itemFor({ ...item, type: item.kind === 'tv' ? item.type ?? 'series' : undefined });
  return { icon: 'list', label: Q.isQueued(x) ? t('queueRemove') : t('queueAdd'), group: 'keep', run: () => { toggleQueued(x); } };
}

/** «Add to collection»: each list with a switch (in it or not), and a new one made here. */
export function addToCollectionSheet(item: Omit<ColItem, 'added'>): void {
  const sh = openSheet(t('colAddTo'), t('close')); sh.el.classList.add('col-add', 'p12-solid');
  const list = h('div', { class: 'col-add-list' });
  const draw = () => list.replaceChildren(...(C.collections().length ? C.collections().map((c) => sw(c.name, C.inCollection(c.id, item), (on) => {
    const snap = C.snapshot(); if (on !== C.inCollection(c.id, item)) C.addToCollection(c.id, item);
    offerUndo(on ? t('colAdded', { name: `⁨${c.name}⁩` }) : t('colRemoved', { name: `⁨${c.name}⁩` }), () => { C.restore(snap); draw(); });
  }, countLabel(c.items.length))) : [h('p', { class: 'hint' }, t('colNone'))]));
  const input = h('input', { type: 'text', class: 'col-new-input', dir: 'auto', maxlength: '80', placeholder: t('colNewName'), 'aria-label': t('colNewName') }) as HTMLInputElement;
  const make = () => { const name = input.value.trim(); if (!name) { input.focus(); return; } const c = C.createCollection(name); if (!c) { toast(t('colFull'), 'error'); return; } C.addToCollection(c.id, item); input.value = ''; draw(); offerUndo(named('colAdded', c.name), () => { C.deleteCollection(c.id); draw(); }); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } });
  sh.body.append(h('p', { class: 'hint col-add-title', dir: 'auto' }, item.name), list, h('div', { class: 'col-new' }, input, h('button', { type: 'button', class: 'btn tonal col-new-go', onclick: make }, icon('plus'), t('colCreate'))));
  draw();
}

/** The collections managed: rename, order, where they show, delete (Undo); export and import. */
export function collectionsSheet(onChange?: () => void): void {
  const sh = openSheet(t('colManage'), t('close')); sh.el.classList.add('col-manage', 'p12-solid');
  // (In order by the one reorder list — ui/reorder.ts —: a handle to drag (or Alt+↑/↓), and ↑/↓.)
  const ro = reorderList({ listClass: 'col-list', rowClass: 'col-item', lineClass: 'col-item-top', moveLabel: (n) => t('homeRowMove', { name: `⁨${n}⁩` }),
    move: (id, to) => { const from = C.collections().findIndex((c) => c.id === id); const by = to - from; for (let k = 0; k < Math.abs(by); k++) if (!C.moveCollection(id, Math.sign(by))) break; changed(); } });
  const list = ro.el;
  const changed = () => { draw(); onChange?.(); };
  const draw = () => {
    const all = C.collections();
    if (!all.length) { ro.set([]); list.replaceChildren(h('p', { class: 'hint' }, t('colNone'))); return; }
    ro.set(all.map((c) => {
      const name = h('input', { type: 'text', class: 'col-name', dir: 'auto', value: c.name, maxlength: '80', 'aria-label': t('colRename'), onchange: (e: Event) => { const was = C.snapshot(); C.renameCollection(c.id, (e.target as HTMLInputElement).value); offerUndo(t('colRenamed'), () => { C.restore(was); changed(); }); onChange?.(); } });
      const del = iconButton('trash', t('colDelete'), () => { const snap = C.snapshot(); C.deleteCollection(c.id); changed(); offerUndo(t('colDeleted', { name: `⁨${c.name}⁩` }), () => { C.restore(snap); changed(); }); }); del.classList.add('danger');
      return { key: c.id, label: c.name, body: [name, h('small', { class: 'src col-count' }, countLabel(c.items.length))], tail: [del],
        below: [sw(isPc() ? t('colOnHome') : t('colInLibrary'), c.home, (on) => { C.setOnHome(c.id, on); onChange?.(); })] };
    }));
    for (const r of Array.from(list.querySelectorAll<HTMLElement>('.col-item'))) r.dataset.col = r.dataset.k ?? '';
  };
  const input = h('input', { type: 'text', class: 'col-new-input', dir: 'auto', maxlength: '80', placeholder: t('colNewName'), 'aria-label': t('colNewName') }) as HTMLInputElement;
  const make = () => { const n = input.value.trim(); if (!n) { input.focus(); return; } const c = C.createCollection(n); if (!c) { toast(t('colFull'), 'error'); return; } input.value = ''; changed(); offerUndo(named('colAdded', c.name), () => { C.deleteCollection(c.id); changed(); }); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } });
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; if (!f) return;
    if (f.size > C.COL_LIMITS.fileBytes) { toast(t('colImportBad', { why: t('colWhy_size') }), 'error', 5000); return; }
    const r = C.parseImport(await f.text());
    if (!r.ok) { toast(t('colImportBad', { why: t(`colWhy_${r.why}` as 'colWhy_size') }), 'error', 5000); return; }
    const snap = C.snapshot(); const n = C.applyImport(r.lists); if (!n) { toast(t('colImportBad', { why: t('colWhy_full') }), 'error', 5000); return; }
    changed(); offerUndo(t('colImported', { n: localDigits(n) }), () => { C.restore(snap); changed(); });
  } }) as HTMLInputElement;
  const exp = async () => { const { saveText } = await import('../native'); await saveText(`collections-${new Date().toISOString().slice(0, 10)}.json`, C.exportCollections(), 'application/json'); };
  sh.body.append(list, h('div', { class: 'col-new' }, input, h('button', { type: 'button', class: 'btn tonal col-new-go', onclick: make }, icon('plus'), t('colCreate'))), file);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => file.click() }, icon('import'), t('colImport')), h('button', { type: 'button', class: 'btn tonal', onclick: () => void exp() }, icon('share'), t('colExport')));
  draw();
}

/* ---------- the computer's home layout ---------- */
export interface HomeRow { key: string; el: HTMLElement; label: string }
/** The rows put in the profile's order after the hero (the first row locked), hidden ones hidden, the hero and the
 *  density as chosen. The order and the hidden rows a computer's only: a phone keeps its rows as they come. */
export function applyHomeLayout(body: HTMLElement, page: L.HomePage, heroBox: HTMLElement, rows: HomeRow[], locked: string): void {
  // (A row's own name, phone and computer alike: its title and its spoken name; the row's name kept to come back to.)
  for (const r of rows) { const tl = r.el.querySelector<HTMLElement>('.dc-title'); if (!tl) continue; r.el.dataset.name0 ??= r.label; const n = L.rowName(page, r.key, r.el.dataset.name0); if (tl.textContent !== n) { tl.textContent = n; r.el.setAttribute('aria-label', n); } r.el.classList.toggle('dc-renamed', n !== r.el.dataset.name0); body.querySelectorAll(`.dc-cat[data-for="${CSS.escape(r.key)}"] .dc-cat-text b`).forEach((b) => { if (b.textContent !== n) b.textContent = n; }); }
  // (The hero and the density, phone and computer alike — the home chosen at the first start, ui/onboard.ts —; the rows'
  // order and which show stay the computer's.)
  const l = L.layout(); heroBox.classList.toggle('dc-hero-off', !l.hero); body.classList.toggle('dc-compact', l.density === 'compact'); body.classList.toggle('dc-nohero', !l.hero);
  if (!isPc()) return;
  const by = new Map(rows.map((r) => [r.key, r]));
  const order = L.arrange(page, rows.map((r) => r.key), locked);
  let after: Element = heroBox;
  for (const k of order) { const r = by.get(k); if (!r) continue; after.after(r.el); after = r.el; r.el.dataset.row = k; r.el.classList.toggle('dc-row-off', L.isHidden(page, k)); }
}
/** The button at the foot of a computer's home that opens its layout. */
export function customizeButton(open: () => void): HTMLElement {
  return h('div', { class: 'dc-foot pc-only' }, h('button', { type: 'button', class: 'btn tonal dc-customize', onclick: open }, icon('layout'), t('homeCustomize')));
}
/** The layout editor: the rows (the first locked), each shown or hidden and moved — dragged by its handle, or Alt+↑/↓,
 *  or its arrows —; the hero, the density, titles not out yet; «Reset layout» (Undo). `redraw` after each change. */
/** A row of titles in the layout editor: it can show the Top-10 numerals (`ranked`, its default) and feed the hero. */
export interface SheetRow { key: string; label: string; titles?: { ranked: boolean } }
export function homeLayoutSheet(page: L.HomePage, rows: SheetRow[], locked: string, redraw: () => void): void {
  // (Titles not out yet, anime kept out, the numerals and the hero's rows are read when the rows are filled: a change
  // there draws the page again once the sheet closes.)
  const sig = () => { const l = L.layout(); return JSON.stringify([l.hideUnreleased, !!l.hideSeen, !!l.hideAnime, l.ranked?.[page] ?? {}, l.heroRows?.[page] ?? []]); }; const was = sig();
  const sh = openSheet(t('homeCustomize'), t('close'), { onClose: () => { if (sig() !== was) window.dispatchEvent(new Event('kt:remount')); } }); sh.el.classList.add('hl-sheet', 'p12-solid');
  const titleRows = rows.filter((r) => r.titles).map((r) => r.key);
  const keys = rows.map((r) => r.key); const name = new Map(rows.map((r) => [r.key, r.label]));
  // (The rows in order by the one reorder list — ui/reorder.ts —: the first locked; the others dragged by the handle,
  // Alt+↑/↓ on it, or ↑/↓; each shown or hidden by its switch.)
  const ro = reorderList({ listClass: 'hl-list', rowClass: 'hl-row check-row', handleClass: 'hl-handle', lockedClass: 'hl-locked', lockedNote: t('homeRowLocked'), moveLabel: (n) => t('homeRowMove', { name: `⁨${n}⁩` }),
    move: (k, to) => { L.moveRow(page, keys, k, to, locked); draw(); redraw(); } });
  const list = ro.el;
  let editing = '';
  const draw = () => {
    const order = L.arrange(page, keys, locked); const heroNow = L.heroRowsOf(page, titleRows);
    ro.set(order.map((k) => {
      const own = name.get(k) ?? k; const label = L.rowName(page, k, own);
      if (k === locked) return { key: k, label, locked: true, body: [h('span', { class: 'grow', dir: 'auto' }, label)] };
      const on = h('input', { type: 'checkbox', role: 'switch', checked: !L.isHidden(page, k), 'aria-label': label, onchange: (e: Event) => { L.setHidden(page, k, !(e.target as HTMLInputElement).checked); redraw(); } });
      // (Renamed: the name typed in place — Enter or leaving the field keeps it, Esc leaves it as it was —; «Renamed»
      // beside a row's own name puts its name back.)
      let body: Node[];
      if (editing === k) {
        const input = h('input', { type: 'text', class: 'hl-name-input grow', dir: 'auto', maxlength: '60', value: label, 'aria-label': t('hlRename', { name: `⁨${own}⁩` }) }) as HTMLInputElement;
        let done = false; const commit = (keep: boolean) => { if (done) return; done = true; if (keep) L.setRowName(page, k, input.value, own); editing = ''; draw(); redraw(); };
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commit(false); } });
        input.addEventListener('blur', () => commit(true)); requestAnimationFrame(() => { input.focus(); input.select(); });
        body = [input];
      } else {
        const renamed = label !== own;
        body = [h('span', { class: 'grow', dir: 'auto' }, label), renamed ? h('button', { type: 'button', class: 'chip small hl-renamed', title: t('hlResetName', { name: `⁨${own}⁩` }), onclick: () => { L.setRowName(page, k, '', own); draw(); redraw(); } }, t('hlRenamed')) : null].filter((x): x is HTMLElement => !!x);
      }
      const tools: HTMLElement[] = [iconButton('pencil', t('hlRename', { name: `⁨${own}⁩` }), () => { editing = k; draw(); })];
      const tr = rows.find((r) => r.key === k)?.titles;
      if (tr) {
        const ranked = L.isRanked(page, k, tr.ranked); const fed = heroNow.includes(k);
        const num = iconButton('hash', ranked ? t('hlNumeralsOff') : t('hlNumeralsOn'), () => { L.setRanked(page, k, !ranked, tr.ranked); draw(); }, { pressed: ranked }); num.classList.add('hl-num');
        const hero = iconButton('flash', fed ? t('hlHeroOff') : t('hlHeroOn'), () => { L.setHeroRow(page, k, !fed); draw(); }, { pressed: fed }); hero.classList.add('hl-feed');
        tools.push(num, hero);
      }
      tools[0].classList.add('hl-rename');
      return { key: k, label, body, tail: [...tools, on] };
    }));
  };
  const box = h('div', { class: 'hl-opts' });
  const drawOpts = () => { const l = L.layout(); box.replaceChildren(...[ 
    sw(t('homeHero'), l.hero, (v) => { L.setLayout({ hero: v }); redraw(); }, undefined, 'hl-hero'),
    sw(t('spotlight'), l.spotlight, (v) => { L.setLayout({ spotlight: v }); redraw(); }, t('spotlightHint'), 'hl-spotlight'),
    h('div', { class: 'row hl-density' }, h('span', null, t('homeDensity')), h('div', { class: 'segmented' }, ...(['comfortable', 'compact'] as const).map((d) => h('button', { type: 'button', 'aria-pressed': String(l.density === d), onclick: () => { L.setLayout({ density: d }); drawOpts(); redraw(); } }, t(d === 'compact' ? 'homeDensityCompact' : 'homeDensityComfortable'))))),
    sw(t('hideUnreleased'), l.hideUnreleased, (v) => { L.setLayout({ hideUnreleased: v }); }, t('hideUnreleasedHint'), 'hl-unreleased'),
    sw(t('hideSeen'), !!l.hideSeen, setHideSeen, t('hideSeenHint'), 'hl-hideseen'),
    page === 'tv' ? sw(t('hlHideAnime'), !!l.hideAnime, (v) => { L.setLayout({ hideAnime: v }); }, t('hlHideAnimeHint'), 'hl-hideanime') : null,
    titleRows.length ? h('p', { class: 'hint hl-hero-note' }, t('hlHeroHint', { n: localDigits(L.HERO_ROWS_MAX) })) : null].filter((x): x is HTMLElement => !!x)); };
  sh.body.append(h('p', { class: 'hint' }, t('homeCustomizeHint')), list, box);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal hl-reset', onclick: () => { const was = L.resetLayout(); draw(); drawOpts(); redraw(); offerUndo(t('homeLayoutReset'), () => { L.putLayout(was); draw(); drawOpts(); redraw(); }); } }, icon('refresh'), t('homeResetLayout')));
  draw(); drawOpts();
}

/** The collections shown on a computer's home: a row each (its titles as the home's cards), keyed «col:<id>». */
export async function collectionRows(): Promise<HomeRow[]> {
  if (!isPc()) return [];
  const [{ rail, poster }, { customCover, coversReady }] = await Promise.all([import('../ui/discover'), import('../anime/covers')]); await coversReady();
  return C.collections().filter((c) => c.home && c.items.length).map((c) => {
    const r = rail(c.name, 'bookmark', { kind: 'land', count: Math.min(4, c.items.length) }); r.el.classList.add('dc-col-rail');
    r.fill(c.items.map((x) => withMenu(poster({ key: `${x.kind}:${x.id}`, shape: 'landscape', image: customCover(x.kind === 'anime' ? Number(x.id) : x.id) ?? x.poster, title: x.name, sub: [x.year, x.rating ? `★ ${localDigits(x.rating)}` : ''].filter(Boolean).join(' • '), onClick: () => navigate(titleHrefOf(x)) }), x, [{ icon: 'eyeOff', label: t('colRemoveFrom', { name: `⁨${c.name}⁩` }), run: () => { const snap = C.snapshot(); C.removeFromCollection(c.id, x); window.dispatchEvent(new Event('kt:remount')); offerUndo(t('colRemoved', { name: `⁨${c.name}⁩` }), () => { C.restore(snap); window.dispatchEvent(new Event('kt:remount')); }); } }])));
    return { key: `col:${c.id}`, el: r.el, label: c.name };
  });
}
/** A card given its menu (long press on a phone, right-click or the context key on a computer) and, on a computer, its hover preview. */
export function withMenu(card: HTMLElement, item: Omit<ColItem, 'added'>, extra: MenuRow[] | (() => MenuRow[]) = []): HTMLElement {
  onLongPress(card, (e) => cardMenu(item, e, typeof extra === 'function' ? extra() : extra));
  // (A computer's mouse resting on it: the hover preview — ui/hoverPreview.ts, loaded on the first hover.)
  if (isPc()) {
    card.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') void import('../ui/hoverPreview').then((m) => m.hoverEnter(card, item, e.buttons)); });
    card.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') void import('../ui/hoverPreview').then((m) => m.hoverLeave(card)); });
  }
  card.setAttribute('aria-haspopup', 'menu'); return card;
}
