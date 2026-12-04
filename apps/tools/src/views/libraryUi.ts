// The library's sheets: a card's menu (open, add to a collection, and what the card's row adds — «Remove from continue
// watching»), «Add to collection», the collections managed (rename, order, shown on the home or in the library, delete
// with Undo, a file out and in), the computer's home layout (rows shown and their order — drag, or the keys —, the
// hero, the density, titles not out yet, «Reset layout» with Undo), and the home rows the layout puts in place.
import { h, icon, iconButton, openSheet, toast, onLongPress } from '../ui/dom';
import { t, localDigits, countLabel } from '../i18n';
import { offerUndo } from '../ui/undo';
import { navigate } from '../router';
import * as C from '../library/collections';
import * as L from '../library/homeLayout';
import type { ColItem } from '../library/collections';

const isPc = (): boolean => document.documentElement.classList.contains('pc');
const sw = (label: string, on: boolean, set: (v: boolean) => void, hint?: string, cls = ''): HTMLElement =>
  h('label', { class: 'row switch-row ' + cls }, h('span', { dir: 'auto' }, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const named = (key: 'colAdded', name: string): string => t(key, { name: `⁨${name}⁩` });
export const titleHrefOf = (x: Pick<ColItem, 'kind' | 'id' | 'type'>): string => (x.kind === 'anime' ? `/anime/${x.id}` : `/tv/${x.type ?? 'series'}/${encodeURIComponent(x.id)}`);

export interface MenuRow { icon: string; label: string; run: () => void; danger?: boolean }
/** A card's menu: a menu beside the pointer on a computer, a sheet on a phone. */
export function cardMenu(item: Omit<ColItem, 'added'>, at: Event, extra: MenuRow[] = []): void {
  const sh = openSheet(item.name, t('close'), { at }); sh.el.classList.add('lib-menu', 'p12-solid');
  const row = (r: MenuRow) => h('button', { type: 'button', class: 'dest-row' + (r.danger ? ' danger' : ''), onclick: () => { sh.close(); r.run(); } }, icon(r.icon), h('span', { class: 'grow' }, r.label));
  sh.body.append(h('div', { class: 'dest-list' }, ...[{ icon: 'arrowRight', label: t('libOpen'), run: () => navigate(titleHrefOf(item)) }, { icon: 'bookmarkAdd', label: t('colAddTo'), run: () => addToCollectionSheet(item) }, ...extra].map(row)));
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
  const list = h('div', { class: 'col-list' });
  const changed = () => { draw(); onChange?.(); };
  const draw = () => {
    const all = C.collections();
    list.replaceChildren(...(all.length ? all.map((c, i) => {
      const name = h('input', { type: 'text', class: 'col-name', dir: 'auto', value: c.name, maxlength: '80', 'aria-label': t('colRename'), onchange: (e: Event) => { const was = C.snapshot(); C.renameCollection(c.id, (e.target as HTMLInputElement).value); offerUndo(t('colRenamed'), () => { C.restore(was); changed(); }); onChange?.(); } });
      const up = iconButton('arrowUp', t('moveUp'), () => { if (C.moveCollection(c.id, -1)) changed(); }); up.disabled = i === 0;
      const down = iconButton('arrowDown', t('moveDown'), () => { if (C.moveCollection(c.id, 1)) changed(); }); down.disabled = i === all.length - 1;
      const del = iconButton('trash', t('colDelete'), () => { const snap = C.snapshot(); C.deleteCollection(c.id); changed(); offerUndo(t('colDeleted', { name: `⁨${c.name}⁩` }), () => { C.restore(snap); changed(); }); }); del.classList.add('danger');
      return h('div', { class: 'col-item', 'data-col': c.id },
        h('div', { class: 'col-item-top' }, name, h('small', { class: 'src col-count' }, countLabel(c.items.length)), up, down, del),
        sw(isPc() ? t('colOnHome') : t('colInLibrary'), c.home, (on) => { C.setOnHome(c.id, on); onChange?.(); }));
    }) : [h('p', { class: 'hint' }, t('colNone'))]));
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
 *  density as chosen. A computer only: a phone keeps its classic home. */
export function applyHomeLayout(body: HTMLElement, page: L.HomePage, heroBox: HTMLElement, rows: HomeRow[], locked: string): void {
  if (!isPc()) return;
  const l = L.layout(); const by = new Map(rows.map((r) => [r.key, r]));
  const order = L.arrange(page, rows.map((r) => r.key), locked);
  let after: Element = heroBox;
  for (const k of order) { const r = by.get(k); if (!r) continue; after.after(r.el); after = r.el; r.el.dataset.row = k; r.el.classList.toggle('dc-row-off', L.isHidden(page, k)); }
  heroBox.classList.toggle('dc-hero-off', !l.hero); body.classList.toggle('dc-compact', l.density === 'compact');
  body.classList.toggle('dc-nohero', !l.hero);
}
/** The button at the foot of a computer's home that opens its layout. */
export function customizeButton(open: () => void): HTMLElement {
  return h('div', { class: 'dc-foot pc-only' }, h('button', { type: 'button', class: 'btn tonal dc-customize', onclick: open }, icon('layout'), t('homeCustomize')));
}
/** The layout editor: the rows (the first locked), each shown or hidden and moved — dragged by its handle, or Alt+↑/↓,
 *  or its arrows —; the hero, the density, titles not out yet; «Reset layout» (Undo). `redraw` after each change. */
export function homeLayoutSheet(page: L.HomePage, rows: { key: string; label: string }[], locked: string, redraw: () => void): void {
  // (Titles not out yet are left out when a row is filled: a change there draws the page again once the sheet closes.)
  const hideWas = L.layout().hideUnreleased;
  const sh = openSheet(t('homeCustomize'), t('close'), { onClose: () => { if (L.layout().hideUnreleased !== hideWas) window.dispatchEvent(new Event('kt:remount')); } }); sh.el.classList.add('hl-sheet', 'p12-solid');
  const list = h('div', { class: 'hl-list', role: 'list' });
  const keys = rows.map((r) => r.key); const name = new Map(rows.map((r) => [r.key, r.label]));
  const move = (k: string, to: number, focus = false) => { L.moveRow(page, keys, k, to, locked); draw(); redraw(); if (focus) list.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"] .hl-handle`)?.focus(); };
  const draw = () => {
    const order = L.arrange(page, keys, locked);
    list.replaceChildren(...order.map((k, i) => {
      const lockedRow = k === locked;
      if (lockedRow) return h('div', { class: 'hl-row hl-locked', role: 'listitem', 'data-k': k }, h('span', { class: 'hl-handle', 'aria-hidden': 'true' }, icon('lock')), h('span', { class: 'grow', dir: 'auto' }, name.get(k) ?? k), h('small', { class: 'hl-note' }, t('homeRowLocked')));
      const handle = h('button', { type: 'button', class: 'icon-btn hl-handle', 'aria-label': t('homeRowMove', { name: `⁨${name.get(k) ?? k}⁩` }), title: t('homeRowMoveHint') }, icon('menu'));
      handle.addEventListener('keydown', (e) => { if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault(); move(k, i + (e.key === 'ArrowUp' ? -1 : 1), true); });
      handle.addEventListener('pointerdown', (e) => dragRow(e, k, i));
      const up = iconButton('arrowUp', t('moveUp'), () => move(k, i - 1)); up.disabled = i <= 1;
      const down = iconButton('arrowDown', t('moveDown'), () => move(k, i + 1)); down.disabled = i === order.length - 1;
      const on = h('input', { type: 'checkbox', role: 'switch', checked: !L.isHidden(page, k), 'aria-label': name.get(k) ?? k, onchange: (e: Event) => { L.setHidden(page, k, !(e.target as HTMLInputElement).checked); redraw(); } });
      return h('div', { class: 'hl-row check-row', role: 'listitem', 'data-k': k }, handle, h('span', { class: 'grow', dir: 'auto' }, name.get(k) ?? k), up, down, on);
    }));
  };
  // (A drag by the handle: the row follows the pointer; it drops where the pointer is among the rows below the locked one.)
  const dragRow = (e: PointerEvent, k: string, from: number) => {
    if (e.button !== 0) return; const rowEl = (e.currentTarget as HTMLElement).closest<HTMLElement>('.hl-row')!; const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId); rowEl.classList.add('dragging'); const y0 = e.clientY; let to = from;
    const others = [...list.children] as HTMLElement[];
    const mv = (ev: PointerEvent) => { rowEl.style.transform = `translateY(${ev.clientY - y0}px)`; to = from; others.forEach((o, j) => { if (o === rowEl) return; const b = o.getBoundingClientRect(); const mid = b.top + b.height / 2; if (j > from && ev.clientY > mid) to = Math.max(to, j); if (j < from && ev.clientY < mid) to = Math.min(to, j); }); to = Math.max(1, to); };
    const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); rowEl.classList.remove('dragging'); rowEl.style.transform = ''; if (to !== from) move(k, to); };
    handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  };
  const box = h('div', { class: 'hl-opts' });
  const drawOpts = () => { const l = L.layout(); box.replaceChildren(
    sw(t('homeHero'), l.hero, (v) => { L.setLayout({ hero: v }); redraw(); }, undefined, 'hl-hero'),
    sw(t('spotlight'), l.spotlight, (v) => { L.setLayout({ spotlight: v }); redraw(); }, t('spotlightHint'), 'hl-spotlight'),
    h('div', { class: 'row hl-density' }, h('span', null, t('homeDensity')), h('div', { class: 'segmented' }, ...(['comfortable', 'compact'] as const).map((d) => h('button', { type: 'button', 'aria-pressed': String(l.density === d), onclick: () => { L.setLayout({ density: d }); drawOpts(); redraw(); } }, t(d === 'compact' ? 'homeDensityCompact' : 'homeDensityComfortable'))))),
    sw(t('hideUnreleased'), l.hideUnreleased, (v) => { L.setLayout({ hideUnreleased: v }); }, t('hideUnreleasedHint'), 'hl-unreleased')); };
  sh.body.append(h('p', { class: 'hint' }, t('homeCustomizeHint')), list, box);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal hl-reset', onclick: () => { const was = L.resetLayout(); draw(); drawOpts(); redraw(); offerUndo(t('homeLayoutReset'), () => { L.putLayout(was); draw(); drawOpts(); redraw(); }); } }, icon('refresh'), t('homeResetLayout')));
  draw(); drawOpts();
}

/** The collections shown on a computer's home: a row each (its titles as the home's cards), keyed «col:<id>». */
export async function collectionRows(): Promise<HomeRow[]> {
  if (!isPc()) return [];
  const { rail, poster } = await import('../ui/discover');
  return C.collections().filter((c) => c.home && c.items.length).map((c) => {
    const r = rail(c.name, 'bookmark', { kind: 'land', count: Math.min(4, c.items.length) }); r.el.classList.add('dc-col-rail');
    r.fill(c.items.map((x) => withMenu(poster({ key: `${x.kind}:${x.id}`, shape: 'landscape', image: x.poster, title: x.name, sub: [x.year, x.rating ? `★ ${localDigits(x.rating)}` : ''].filter(Boolean).join(' • '), onClick: () => navigate(titleHrefOf(x)) }), x, [{ icon: 'eyeOff', label: t('colRemoveFrom', { name: `⁨${c.name}⁩` }), run: () => { const snap = C.snapshot(); C.removeFromCollection(c.id, x); window.dispatchEvent(new Event('kt:remount')); offerUndo(t('colRemoved', { name: `⁨${c.name}⁩` }), () => { C.restore(snap); window.dispatchEvent(new Event('kt:remount')); }); } }])));
    return { key: `col:${c.id}`, el: r.el, label: c.name };
  });
}
/** A card given its menu (long press on a phone, right-click or the context key on a computer). */
export function withMenu(card: HTMLElement, item: Omit<ColItem, 'added'>, extra: MenuRow[] | (() => MenuRow[]) = []): HTMLElement {
  onLongPress(card, (e) => cardMenu(item, e, typeof extra === 'function' ? extra() : extra));
  card.setAttribute('aria-haspopup', 'menu'); return card;
}
