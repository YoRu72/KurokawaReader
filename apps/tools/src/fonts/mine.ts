// My fonts: every font on the device, a family a row, each drawn in its own face with the user's own line. Searched by
// any of its names, narrowed by place, kind and script, sorted; many selected at once; and what can go — the same font
// kept twice, fetched fonts nobody has drawn for two months, damaged files — offered in one line, never removed alone.
import { h, icon, iconButton, openSheet, pickSheet, fadeEdges, onLongPress, debounce } from '../ui/dom';
import { t, localDigits, formatBytes, getLang } from '../i18n';
import { vgrid, type VGridEl } from '../ui/vgrid';
import { pushLayer } from '../ui/backstack';
import type { ShelfFont, ShelfPlace } from '../player/fontNet/shelf';
import type { ScriptName } from '../../../../shared/font-ts/facts';
import type { AnyKind } from '../../../../shared/font-ts/kind';
import { chipsOf, faceOf, familiesOf, isDamaged, kindOf, narrowed, sorted, sparesOf, unusedOf, UNUSED_DAYS, type Family, type SortBy } from './families';
import { btn, emptyState, familyMenu, ring, sampleBar, sampleOf, searchField, sideOf } from './bits';
import { kindWord, metaLine, placeWord, PLACE, scriptWord } from './words';
import * as A from './act';
import { SIDES, type Ctx, type Part } from './ctx';

type Item = { head: string } | Family; const SORTS: SortBy[] = ['name', 'kind', 'used', 'size']; const KEPT = 'kt.fonts.sort';
const isHead = (x: Item): x is { head: string } => 'head' in x;

export function minePart(c: Ctx, add: (e: Event) => void): Part {
  let q = ''; let kind = ''; let script: ScriptName | undefined; let place: ShelfPlace | undefined; let by: SortBy = (() => { try { const v = localStorage.getItem(KEPT) as SortBy; return SORTS.includes(v) ? v : 'name'; } catch { return 'name'; } })();
  const picked = new Set<string>(); let anchor = ''; let list: Family[] = []; let offLayer: (() => void) | null = null;
  const find = searchField(t('fpSearchMine'), debounce((v: string) => { q = v; draw(); }, 120)); const chips = h('div', { class: 'fp-chips' }); const tidy = h('div', { class: 'fp-tidy', hidden: true }); const note = h('div', { class: 'fp-note', role: 'status' });
  const sort = iconButton('sort', t('sortBy'), (e) => pickSheet(t('sortBy'), SORTS.map((x) => [x, t(({ name: 'fpSortName', kind: 'fpSortKind', used: 'fpSortUsed', size: 'fpSortSize' } as const)[x])] as [SortBy, string]), by, (v) => { by = v; try { localStorage.setItem(KEPT, v); } catch { /* full */ } draw(); }, t('close'), e)); sort.dataset.act = 'fp-sort';
  const box = h('div', { class: 'fp-list', role: 'list' }); const bar = h('div', { class: 'fp-selbar', hidden: true, role: 'toolbar', 'aria-label': t('fpSelected', { n: '' }).trim() });
  const el = h('div', { class: 'fp-part fp-mine' }, h('div', { class: 'fp-tools' }, h('div', { class: 'fp-tools-row' }, find.el, sort), sampleBar(c), chips), tidy, note, box, bar);
  let grid: VGridEl<Item> | null = null;

  /* ---------- a row ---------- */
  const card = (x: Item): HTMLElement => {
    if (isHead(x)) return h('div', { class: 'fp-head', 'data-key': `#${x.head}` }, x.head);
    const f = x; const use = A.usesOf(f); const on = picked.has(f.key); const now = c.opened(); const cur = !!now && 'key' in now && now.key === f.key;
    const tap = (e: MouseEvent): void => { if (e.shiftKey && c.pc()) { e.preventDefault(); range(f.key); } else if (picked.size || ((e.ctrlKey || e.metaKey) && c.pc())) pick(f.key); else { anchor = f.key; c.open({ key: f.key }, row); } };
    const row = h('div', { class: 'fp-row' + (on ? ' picked' : '') + (cur ? ' cur' : ''), role: 'button', tabindex: 0, 'data-key': f.key, 'aria-pressed': picked.size ? String(on) : null, 'aria-current': cur ? 'true' : null, onclick: tap },
      picked.size ? h('span', { class: 'fp-tick' }, on ? icon('check') : null) : null,
      h('span', { class: 'fp-row-top' }, h('b', { dir: 'auto' }, f.name), ...f.places.map((p) => h('span', { class: 'fp-where', title: placeWord(p), 'aria-label': placeWord(p) }, icon(PLACE[p][0]))), use.subs ? h('span', { class: 'fp-tag' }, t('fpTagSubs')) : null, use.app ? h('span', { class: 'fp-tag' }, t('fpTagApp')) : null, h('small', { class: 'fp-meta' }, metaLine(f))),
      sampleOf(c, faceOf(f), f.scripts),
      c.pc() ? h('button', { type: 'button', class: 'icon-btn fp-more', 'aria-label': t('fnMore'), title: t('fnMore'), tabindex: -1, onclick: (e: MouseEvent) => { e.stopPropagation(); void familyMenu(c, f, e, { select: () => pick(f.key) }); } }, icon('more')) : null);
    onLongPress(row, (e) => { if (e.type === 'contextmenu' && c.pc()) void familyMenu(c, f, e, { select: () => pick(f.key) }); else pick(f.key); }); return row;
  };
  /* ---------- many at once ---------- */
  const families = (): Family[] => c.families().filter((f) => picked.has(f.key));
  function pick(key: string): void { if (picked.has(key)) picked.delete(key); else picked.add(key); anchor = key; mark(); }
  function range(key: string): void { const a = list.findIndex((f) => f.key === anchor), b = list.findIndex((f) => f.key === key); if (a < 0) return pick(key); for (const f of list.slice(Math.min(a, b), Math.max(a, b) + 1)) picked.add(f.key); mark(); }
  const none = (): void => { picked.clear(); mark(); };
  function mark(): void {
    if (picked.size && !offLayer) offLayer = pushLayer({ kind: 'selection', name: 'fonts-selection', on: () => picked.size > 0 && el.isConnected && !el.hidden, back: () => { none(); return true; } }); if (!picked.size) { offLayer?.(); offLayer = null; }
    drawBar(); fill();
  }
  function drawBar(): void {
    bar.hidden = !picked.size; el.classList.toggle('selecting', picked.size > 0); if (!picked.size) return; const fs = families(); const files = fs.flatMap((f) => f.files); const own = files.filter((x) => x.id); const x = iconButton('close', t('cancel'), none); x.dataset.act = 'fp-none';
    const act = (ic: string, label: string, id: string, run: () => unknown, dis = false): HTMLElement => h('button', { type: 'button', class: 'fp-bar-btn', 'data-act': id, disabled: dis, onclick: () => void run() }, icon(ic), h('span', null, label));
    bar.replaceChildren(h('div', { class: 'fp-bar-count' }, x, h('b', null, t('fpSelected', { n: localDigits(picked.size) })), h('button', { type: 'button', class: 'btn text small', 'data-act': 'fp-all', onclick: () => { for (const f of list) picked.add(f.key); mark(); } }, t('filesSelectAll'))),
      h('div', { class: 'fp-bar-acts' }, act('columns', t('fpCompare'), 'fp-side', () => { for (const f of fs.slice(0, SIDES)) if (!c.sides.some((s) => s.id === faceOf(f).ref)) c.toggleSide(sideOf(f)); none(); void import('./compare').then((m) => m.openCompare(c)); }, fs.length < 2 || fs.length > SIDES),
        c.mode ? act(c.mode === 'phone' ? 'folder' : 'download', t(c.mode === 'phone' ? 'fpSaveShort' : 'fpInstallShort'), 'fp-keep', async () => { await A.keepOut(own); none(); }, !own.length) : null,
        act(c.shares ? 'share' : 'download', t(c.shares ? 'share' : 'fpCopyShort'), 'fp-share', () => A.share(files)),
        act('trash', t('remove'), 'fp-remove', async () => { const n = own.length; none(); if (n) await A.removeFiles(own, fs.length === 1 ? fs[0].name : '', () => void c.reload()); }, !own.length)));
  }
  /* ---------- what can go ---------- */
  function drawTidy(): void {
    const s = c.shelf(); if (!s || q || kind || script || place) { tidy.hidden = true; return; } const twice = sparesOf(s.fonts, s.doubles); const old = unusedOf(s.fonts, { chosen: A.chosenNow() }).filter((x) => !twice.includes(x)); const bad = s.fonts.filter((x) => isDamaged(x) && x.place !== 'computer');
    const line = (ic: string, label: string, l: ShelfFont[], act: string, title: string, why: string): HTMLElement | null => (l.length ? h('button', { type: 'button', class: 'fp-tidy-row', 'data-act': act, onclick: () => review(c, title, why, l) }, icon(ic), h('span', { class: 'grow' }, `${label}: ${localDigits(l.length)}`), h('small', null, formatBytes(l.reduce((a, x) => a + x.size, 0))), icon('chevronRight')) : null);
    const rows = [line('copy', t('fpTwice'), twice, 'fp-twice', t('fpTwice'), t('fpTwiceWhy')), line('clock', t('fpUnused'), old, 'fp-unused', t('fpUnused'), t('fpUnusedWhy', { n: localDigits(UNUSED_DAYS) })), line('alert', t('fpDamaged'), bad, 'fp-damaged', t('fpDamaged'), t('fpDamagedWhy'))].filter((x): x is HTMLElement => !!x);
    tidy.hidden = !rows.length; tidy.replaceChildren(...rows);
  }
  /* ---------- drawn ---------- */
  function drawChips(all: Family[]): void {
    const x = chipsOf(all); if (kind && !x.kinds.some((k) => k.id === kind)) kind = ''; if (script && !x.scripts.some((k) => k.id === script)) script = undefined; if (place && !x.places.some((k) => k.id === place)) place = undefined;
    const chip = (label: string, on: boolean, act: string, run: (e: MouseEvent) => void, ...more: Node[]): HTMLElement => h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), 'data-act': act, onclick: run }, label, ...more); const sep = (): HTMLElement => h('span', { class: 'chip-sep' });
    const seen = new Set<string>(); const kinds = x.kinds.filter((k) => !seen.has(k.id) && seen.add(k.id)).slice(0, 14); const two = new Set(kinds.map((k) => kindWord(k.id.split(':')[1] as AnyKind)).filter((w, i, l) => l.indexOf(w) !== i));
    const kindLabel = (id: string): string => { const [hand, k] = id.split(':'); const w = kindWord(k as AnyKind); return two.has(w) ? `${w} (${hand === 'arabic' ? t('fnForArabic') : hand === 'latin' ? t('fnForLatin') : t('fpCjk')})` : w; };
    const kids = [
      x.places.length ? chip(place ? placeWord(place) : t('fpAnyPlace'), !!place, 'fp-place', (e) => pickSheet(t('fpWhere'), [['', t('fpAnyPlace')], ...x.places.map((p) => [p.id, `${placeWord(p.id)} (${localDigits(p.n)})`] as [string, string])] as [string, string][], place ?? '', (v) => { place = (v || undefined) as ShelfPlace | undefined; draw(); }, t('close'), e), icon('chevronDown')) : null,
      x.places.length && (kinds.length || x.scripts.length) ? sep() : null, ...kinds.map((k) => chip(kindLabel(k.id), kind === k.id, `fp-kind-${k.id}`, () => { kind = kind === k.id ? '' : k.id; draw(); })),
      kinds.length && x.scripts.length ? sep() : null, ...x.scripts.slice(0, 12).map((s) => chip(scriptWord(s.id), script === s.id, `fp-script-${s.id}`, () => { script = script === s.id ? undefined : s.id; draw(); })),
    ].filter((n): n is HTMLElement => !!n);
    chips.hidden = !kids.length; const at = chips.scrollLeft; chips.replaceChildren(...kids); fadeEdges(chips); chips.scrollLeft = at;
  }
  function fill(): void {
    let items: Item[] = list; if (by === 'kind') { items = []; let last = ''; for (const f of list) { const k = kindOf(f); const w = k ? kindWord(k.kind) : t('fpKOther'); if (w !== last) { items.push({ head: w }); last = w; } items.push(f); } }
    if (!grid) { grid = vgrid<Item>(items, { cls: 'fp-rows', card, overscan: 4, estimate: 92 }); box.replaceChildren(grid); } else grid.vg!.set(items, card); c.faces.sync();
  }
  function draw(): void {
    const s = c.shelf(); const all = c.families(); drawChips(all); drawTidy(); sort.classList.toggle('on', by !== 'name'); el.classList.toggle('none', !!s && !all.length);
    list = sorted(narrowed(all, { q, kind: kind || undefined, script, place }), by, getLang());
    const reading = !!s && s.read < s.total; note.replaceChildren(...(reading && s!.total > 40 ? [ring(), h('span', null, t('fontsScanning', { done: localDigits(s!.read), total: localDigits(s!.total) }))] : []));
    if (!s) { grid = null; box.replaceChildren(...Array.from({ length: 7 }, () => h('div', { class: 'fp-row fp-wait' }, h('span', { class: 'fp-bone' }), h('span', { class: 'fp-bone big' })))); return; }
    if (!all.length) { grid = null; box.replaceChildren(emptyState('type', t('fpNone'), t('fpNoneLine'), btn('plus', t('fpAddFonts'), 'fp-add', add, 'primary'), btn('search', t('fpFindOne'), 'fp-find', () => c.go('find')))); return; }
    if (!list.length) { grid = null; box.replaceChildren(emptyState('search', t('fontsNoneFound'), q ? t('fpNoneNamed', { name: q }) : '', btn('close', t('clearFilters'), 'fp-clear', () => { q = kind = ''; script = place = undefined; find.set(''); draw(); }), q ? btn('globe', t('fpFindNamed'), 'fp-find', () => c.go('find', { q }), 'primary') : null)); return; }
    for (const k of [...picked]) if (!all.some((f) => f.key === k)) picked.delete(k); drawBar(); fill();
  }
  /** The arrows walk the rows (the open font follows), Delete removes, Ctrl+A takes them all. */
  const key = (e: KeyboardEvent): boolean => {
    const typing = (e.target as Element | null)?.closest?.('input, textarea, [contenteditable]'); if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { find.input.focus(); find.input.select(); return true; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA' && !typing && list.length) { for (const f of list) picked.add(f.key); mark(); return true; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (!typing || (typing === find.input && e.key === 'ArrowDown')) && list.length && !(e.target as Element | null)?.closest?.('.fp-open')) {
      const row = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>('.fp-row[data-key]'); const now = c.opened(); const at = list.findIndex((f) => f.key === (row?.dataset.key ?? (now && 'key' in now ? now.key : ''))); const f = list[at < 0 ? 0 : Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      const to = box.querySelector<HTMLElement>(`.fp-row[data-key="${CSS.escape(f.key)}"]`); to?.focus({ preventScroll: true }); to?.scrollIntoView({ block: 'nearest' }); if (e.shiftKey) { picked.add(f.key); mark(); } else if (c.pc() && !picked.size) { anchor = f.key; c.open({ key: f.key }); } return true;
    }
    const row = (e.target as Element | null)?.closest?.<HTMLElement>('.fp-row[data-key]'); const f = row && list.find((x) => x.key === row.dataset.key);
    if (f && (e.key === 'Enter' || e.key === ' ') && e.target === row) { if (picked.size || e.key === ' ') pick(f.key); else c.open({ key: f.key }, row); return true; }
    if (f && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { void familyMenu(c, f, e, { select: () => pick(f.key) }); return true; }
    if (e.key === 'Delete' && !typing) { const fs = picked.size ? families() : f ? [f] : []; const own = fs.flatMap((x) => x.files).filter((x) => x.id); if (own.length) { none(); void A.removeFiles(own, fs.length === 1 ? fs[0].name : '', () => void c.reload()); return true; } }
    return false;
  };
  return { el, draw, key, shown: (o) => { if (o?.q !== undefined) { q = o.q; find.set(q); draw(); } }, dispose: () => { offLayer?.(); } };
}

/** The files that can go, all chosen, each one taken out of the choice with a tap; removed together, with one Undo. */
function review(c: Ctx, title: string, why: string, files: ShelfFont[]): void {
  const on = new Set(files.filter((x) => x.id).map((x) => x.ref)); let faces: { dispose(): void } | null = null; const sh = openSheet(title, t('close'), { onClose: () => faces?.dispose() }); sh.el.classList.add('fp-review'); const own = files.some((x) => x.id);
  const go = btn('trash', '', 'fp-review-go', () => { const l = files.filter((x) => on.has(x.ref)); sh.close(); if (l.length) void A.removeFiles(l, '', () => void c.reload()); }, 'primary'); const say = (): void => { const l = files.filter((x) => on.has(x.ref)); go.disabled = !l.length; go.lastElementChild!.textContent = t('fpRemoveN', { n: localDigits(l.length), size: formatBytes(l.reduce((a, x) => a + x.size, 0)) }); };
  const row = (x: ShelfFont): HTMLElement => { const f = familiesOf([x])[0]; const b = h('button', { type: 'button', class: 'fp-row', 'data-key': x.ref, 'aria-pressed': x.id ? String(on.has(x.ref)) : null, disabled: !x.id, onclick: () => { if (on.has(x.ref)) on.delete(x.ref); else on.add(x.ref); g.vg!.set(files); say(); } }, x.id ? h('span', { class: 'fp-tick' }, on.has(x.ref) ? icon('check') : null) : null,
    h('span', { class: 'fp-row-top' }, h('b', { dir: 'auto' }, f?.name ?? x.file), h('small', { class: 'fp-meta' }, [placeWord(x.place), formatBytes(x.size)].join(' · '))), f ? sampleOf(c, x, f.scripts) : null); b.classList.toggle('picked', on.has(x.ref)); return b; };
  const g = vgrid(files, { cls: 'fp-rows', card: row, estimate: 88 }); sh.body.append(h('p', { class: 'hint' }, why), g); if (own) sh.actions.append(go); say();
  void import('./faces').then((m) => { if (!sh.el.isConnected) return; const w = m.watchFaces(sh.el); faces = w; w.sync(); });
}
