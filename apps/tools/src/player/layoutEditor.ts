// The live layout editor (REX Player's LayoutEditorHost and LayoutEditorSheet, adapted): opened from More (or the tools
// grid), it edits the real player's bars — the orientation the phone is held in, sideways and upright kept apart —
// with a panel docked at the bottom (the bars lifted above it). A tap on a button or a capsule selects it (a second tap
// on the selected button, its capsule); the panel moves it, groups it, ungroups it, sends it to another region, removes
// it, adds buttons and capsules, and sets the capsules' look. Copy and paste the layout as text. Save or Cancel.
import { h, icon, toast, pickSheet, closeSheets } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { pushLayer } from '../ui/backstack';
import { valueSlider, fmt } from '../ui/valueSlider';
import { getPrefs, updatePrefs } from './prefs';
import * as LY from './layout';
import { layoutItems, itemIcon, hasMore, type PhoneChrome } from './chrome/phone';
import type { Controls } from './controls';
import type { PlayerApi } from './core';

type Sel = { r: LY.Region; node?: string; btn?: string } | null;
const NAME: Record<LY.Region, string> = { tl: 'tl', tr: 'tr', center: 'center', bl: 'bl', br: 'br', ptl: 'tl', ptr: 'tr', pcenter: 'center', pb: 'pb' };
export const regionName = (r: LY.Region): string => t(`ledRegion_${NAME[r]}` as 'ledRegion_tl');
/** The layout without its ids (two layouts alike whatever their nodes are called). */
const shape = (L: LY.PhoneLayout): string => JSON.stringify([...LY.LAND, ...LY.PORT].map((r) => (L[r] ?? []).map((x) => x.g ?? x.b)));

/** The editor open now (one at a time). A player closed under it — the next file opened at the end of this one — leaves
 *  it behind: it is let go then, so the next player's editor still opens and no listener of the gone one stays. */
let live: { root: HTMLElement; close(save: boolean): void } | null = null;
export function openLayoutEditor(o: { api: PlayerApi; ctl: Controls; chrome: PhoneChrome }): void {
  if (live?.root.isConnected) return; live?.close(false);
  let open = true;
  const { api, ctl, chrome } = o; const root = api.root;
  closeSheets();
  // (The bars shown, and kept so while editing.)
  root.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); api.holdChrome(true, 'panel');
  let draft: LY.PhoneLayout = LY.normalize(chrome.layoutNow()); let style = LY.cleanStyle(getPrefs().ctlStyle); let sel: Sel = null; let tab: 'layout' | 'style' = 'layout';
  let withStyle = true;
  const portrait = () => window.innerHeight > window.innerWidth;
  const items = layoutItems(ctl); const itemOf = (id: string) => items.find((x) => x.id === id);
  const labelOf = (id: string) => itemOf(id)?.label ?? id;
  const panel = h('div', { class: 'kt-led', role: 'dialog', 'aria-label': t('ledTitle'), dir: document.documentElement.dir || 'ltr' });
  const body = h('div', { class: 'kt-led-body' });
  root.classList.add('kt-editing'); root.append(panel);
  const ro = new ResizeObserver(() => root.style.setProperty('--kt-led-h', `${panel.getBoundingClientRect().height}px`)); ro.observe(panel);

  /** The bars drawn from the draft, the selection lit on them. */
  const paintBars = () => {
    chrome.edit.draft = draft; chrome.edit.style = style; api.redraw();
    for (const e of root.querySelectorAll('.kt-sel')) e.classList.remove('kt-sel');
    if (!sel) return;
    const q = sel.btn ? `.kt-top [data-lbtn="${sel.btn}"], .kt-bottom [data-lbtn="${sel.btn}"], .kt-ctr [data-lbtn="${sel.btn}"]` : sel.node ? `.kt-lnode[data-lnode="${sel.node}"]` : '';
    if (q) for (const e of root.querySelectorAll(q)) e.classList.add('kt-sel');
  };
  const set = (L: LY.PhoneLayout, s: Sel = sel) => { draft = L; sel = s; draw(); };
  const nodeOf = (r: LY.Region, id?: string) => (id ? (draft[r] ?? []).find((x) => x.id === id) : undefined);

  // ---- the Layout tab
  const chip = (label: string, on: boolean, run: () => void, ...pre: (Element | null)[]) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: run }, ...pre, h('span', { dir: 'auto' }, label));
  /** «Left» and «Right» as on the bar (left to right in every language), whatever way the panel reads. */
  const lr = (l: HTMLElement, r: HTMLElement) => h('span', { class: 'kt-led-lr', dir: 'ltr' }, l, r);
  const act = (label: string, run: () => void, ok = true) => h('button', { type: 'button', class: 'btn tonal small', disabled: !ok, onclick: run }, label);
  function layoutTab(): HTMLElement[] {
    const P = portrait(); const regions = LY.regionsOf(P);
    if (sel && LY.isPortraitRegion(sel.r) !== P) sel = null;
    const r = sel?.r ?? (P ? 'pb' : 'br'); const nodes = draft[r] ?? [];
    const node = nodeOf(r, sel?.node); const btn = sel?.btn;
    const inGroup = !!(btn && node?.g); const groups = nodes.filter((x) => x.g);
    const said = btn ? t('ledButtonLabel', { name: labelOf(btn) }) : node?.g ? t('ledGroupSummary', { n: localDigits(node.g.length) }) : t('ledHint');
    const out: HTMLElement[] = [
      h('p', { class: 'kt-led-said', dir: 'auto' }, said),
      h('div', { class: 'chips kt-led-regions' }, ...regions.map((x) => chip(regionName(x), x === r, () => { sel = { r: x }; draw(); }))),
      h('div', { class: 'chips kt-led-nodes', dir: 'ltr' }, ...(nodes.length ? nodes.map((x) => x.g
        ? chip(t('ledGroupN', { n: localDigits(groups.indexOf(x) + 1) }), sel?.node === x.id && !btn, () => { sel = { r, node: x.id }; draw(); }, ...x.g.slice(0, 4).map((b) => { const it = itemOf(b); return it ? itemIcon(it) : null; }))
        : chip(labelOf(x.b!), sel?.btn === x.b, () => { sel = { r, node: x.id, btn: x.b }; draw(); }, (() => { const it = itemOf(x.b!); return it ? itemIcon(it) : null; })()))
        : [h('span', { class: 'src' }, t('ledEmptyRegion'))])),
    ];
    // (What the selection can do.)
    const acts: HTMLElement[] = [];
    if (btn) {
      acts.push(lr(act(t('ledMoveLeft'), () => { const [L, id] = LY.moveButton(draft, P, btn, -1); set(L, { r, node: id ?? undefined, btn }); }),
        act(t('ledMoveRight'), () => { const [L, id] = LY.moveButton(draft, P, btn, 1); set(L, { r, node: id ?? undefined, btn }); })),
        act(t('ledRemove'), () => set(LY.removeButton(draft, P, btn), { r })));
      if (inGroup) acts.push(act(t('ledUngroup'), () => { const [L, id] = LY.ungroup(draft, P, btn); set(L, { r, node: id ?? undefined, btn }); }));
      else {
        acts.push(act(t('ledGroup'), () => { const [L, id] = LY.groupAlone(draft, P, btn); set(L, { r, node: id ?? undefined, btn }); }));
        if (groups.length) acts.push(act(t('ledMoveIntoGroup'), () => pickSheet(t('ledMoveIntoGroup'), groups.map((g) => [g.id, t('ledGroupN', { n: localDigits(groups.indexOf(g) + 1) }), undefined] as [string, string, undefined]), '', (gid) => set(LY.moveIntoGroup(draft, P, btn, gid), { r, node: gid, btn }), t('close'))));
      }
    } else if (node) {
      acts.push(lr(act(t('ledMoveLeft'), () => set(LY.moveNode(draft, r, node.id, -1))), act(t('ledMoveRight'), () => set(LY.moveNode(draft, r, node.id, 1)))),
        act(t('ledRemoveGroup'), () => set(LY.removeNode(draft, r, node.id), { r })), act(t('ledUngroup'), () => set(LY.dissolve(draft, r, node.id), { r })));
    }
    if (node) acts.push(act(t('ledMoveTo'), () => pickSheet(t('ledMoveTo'), regions.filter((x) => x !== r).map((x) => [x, regionName(x), undefined] as [LY.Region, string, undefined]), r, (to) => {
      let L = draft; let id = node.id; if (btn && node.g) { const [L2, id2] = LY.ungroup(L, P, btn); L = L2; id = id2 ?? id; }
      set(LY.moveToRegion(L, r, id, to), { r: to, node: id, btn });
    }, t('close'))));
    acts.push(act(t('ledAddGroup'), () => { const [L, id] = LY.addGroup(draft, r); set(L, { r, node: id }); }));
    out.push(h('div', { class: 'row-actions kt-led-acts' }, ...acts));
    // (Buttons not placed in this orientation: into the selected capsule, else alone at the region's end.)
    const into = node?.g ? node.id : undefined;
    const free = LY.unused(draft, P, items.map((x) => x.id));
    out.push(h('h5', null, into ? t('ledAddToGroup') : t('ledAddButton')),
      h('div', { class: 'chips kt-led-free' }, ...free.map((id) => { const c = chip(labelOf(id), false, () => set(LY.addButton(draft, r, id, into), { r, node: into ?? undefined, btn: into ? undefined : id }), (() => { const it = itemOf(id); return it ? itemIcon(it) : null; })()); c.dataset.id = id; return c; })));
    // ---- the layout as text, and the default
    const inc = h('input', { type: 'checkbox', role: 'switch', checked: withStyle, onchange: () => { withStyle = inc.checked; } }) as HTMLInputElement;
    out.push(h('div', { class: 'row-actions kt-led-share' },
      h('button', { type: 'button', class: 'btn text small', onclick: () => void copy() }, icon('copy'), t('ledCopy')),
      h('button', { type: 'button', class: 'btn text small', onclick: () => void paste() }, icon('paste'), t('ledPaste')),
      h('label', { class: 'row switch-row kt-led-inc' }, h('span', null, t('ledIncludeStyle')), inc),
      h('button', { type: 'button', class: 'btn text small', onclick: () => { const d = LY.derivedLayout(getPrefs()); draft = P ? { ...draft, ...Object.fromEntries(LY.PORT.map((x) => [x, d[x]])) } : { ...draft, ...Object.fromEntries(LY.LAND.map((x) => [x, d[x]])) }; sel = null; draw(); } }, t('ledResetLayout'))));
    return out;
  }
  // ---- the Style tab (REX's ControlStyle)
  function styleTab(): HTMLElement[] {
    const sw = (label: string, on: boolean, fn: (v: boolean) => void) => { const i = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: () => { fn(i.checked); } }) as HTMLInputElement; return h('label', { class: 'row switch-row' }, h('span', null, label), i); };
    const restyle = (s: Partial<LY.CtlStyle>, again = false) => { style = LY.cleanStyle({ ...style, ...s }); paintBars(); if (again) draw(); };
    return [
      valueSlider({ label: t('ledCorner'), min: 0, max: LY.MAX_RADIUS, step: 1, value: style.r, def: LY.DEFAULT_STYLE.r, format: fmt.px, cls: 'kt-led-radius', onInput: (v) => restyle({ r: v }) }).el,
      sw(t('ledShowBg'), style.bg, (v) => restyle({ bg: v }, true)),
      ...(style.bg ? [valueSlider({ label: t('ledBgOpacity'), min: 0, max: 100, step: 1, value: Math.round(style.bgO * 100), def: Math.round(LY.DEFAULT_STYLE.bgO * 100), format: fmt.pct, onInput: (v) => restyle({ bgO: v / 100 }) }).el] : []),
      sw(t('ledShowBorder'), style.bd, (v) => restyle({ bd: v }, true)),
      ...(style.bd ? [valueSlider({ label: t('ledBorderOpacity'), min: 0, max: 100, step: 1, value: Math.round(style.bdO * 100), def: Math.round(LY.DEFAULT_STYLE.bdO * 100), format: fmt.pct, onInput: (v) => restyle({ bdO: v / 100 }) }).el] : []),
      h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn text small', onclick: () => { style = { ...LY.DEFAULT_STYLE }; draw(); } }, t('ledResetStyle'))),
    ];
  }
  // ---- copy and paste (REX's PlayerLayoutShare)
  const known = (id: string) => !!itemOf(id);
  async function copy() {
    const text = LY.encodeShare(draft, withStyle ? style : undefined);
    try { await navigator.clipboard.writeText(text); toast(t('ledCopied')); } catch { toast(t('ledCopyFailed'), 'error'); }
  }
  async function paste() {
    const text = await (await import('../native')).clipboardText();
    const got = LY.decodeShare(text, known); if (!got.ok) { toast(got.why === 'empty' ? t('ledEmptyClip') : t('ledInvalid'), 'error'); return; }
    pickSheet(t('ledApplyAs'), [['land', t('ledApplyLand')], ['port', t('ledApplyPort')], ['both', t('ledApplyBoth')]], portrait() ? 'port' : 'land', (as) => {
      draft = LY.applyShare(draft, got.layout, as); if (withStyle && got.style) style = got.style; sel = null; draw();
    }, t('close'));
  }
  // ---- the panel
  const tabBtn = (k: typeof tab, label: string) => h('button', { type: 'button', role: 'tab', class: 'kt-subtab', 'aria-selected': String(tab === k), onclick: () => { tab = k; draw(); } }, label);
  function draw(): void {
    paintBars();
    const head = h('div', { class: 'kt-led-head' },
      h('div', { class: 'kt-subtabs kt-led-tabs', role: 'tablist' }, tabBtn('layout', t('ledTabLayout')), tabBtn('style', t('ledTabStyle'))),
      h('small', { class: 'kt-led-which' }, portrait() ? t('ledPortrait') : t('ledLandscape')),
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn text small kt-led-cancel', onclick: () => close(false) }, t('cancel')),
      h('button', { type: 'button', class: 'btn primary small kt-led-save', onclick: () => close(true) }, t('save')));
    const st = body.scrollTop;
    body.replaceChildren(...(tab === 'layout' ? layoutTab() : styleTab()));
    panel.replaceChildren(head, body); body.scrollTop = st;
  }
  // ---- a tap on the bars selects (nothing on them runs while editing)
  const onBars = (e: Event) => { const el = e.target as HTMLElement; return !panel.contains(el) && !!el.closest?.('.kt-top, .kt-bottom, .kt-ctr'); };
  const block = (e: Event) => { if (onBars(e)) { e.stopPropagation(); if (e.type !== 'pointerdown') e.preventDefault(); } };
  const pick = (e: Event) => {
    if (!onBars(e)) return; e.stopPropagation(); e.preventDefault();
    const el = e.target as HTMLElement; const b = el.closest<HTMLElement>('[data-lbtn]'); const n = el.closest<HTMLElement>('[data-lnode]');
    const nodeId = b?.dataset.lnode ?? n?.dataset.lnode; if (!nodeId) return;
    const P = portrait(); const r = (P ? LY.PORT : LY.LAND).find((x) => (draft[x] ?? []).some((y) => y.id === nodeId)); if (!r) return;
    const node = nodeOf(r, nodeId)!; const id = b?.dataset.lbtn;
    // (A second tap on the selected button of a capsule, or a tap on the capsule itself: the capsule.)
    if (id && !(node.g && sel?.btn === id)) sel = { r, node: nodeId, btn: id }; else sel = { r, node: nodeId };
    tab = 'layout'; draw();
  };
  for (const ev of ['pointerdown', 'pointerup', 'contextmenu', 'dblclick'] as const) root.addEventListener(ev, block, true);
  root.addEventListener('click', pick, true);
  const resize = () => { if (!root.isConnected) close(false); else draw(); }; window.addEventListener('resize', resize);
  const popBack = pushLayer({ kind: 'editor', name: 'layout-editor', on: () => root.isConnected, back: () => { if (!root.isConnected) { close(false); return false; } close(false); return true; } });
  function close(save: boolean): void {
    if (!open) return; open = false; if (live?.root === root) live = null;
    const here = root.isConnected;
    if (save && here) {
      const L = LY.normalize(draft, undefined, true);
      // (The default kept as «none of the reader's own», so the bar's prefs still shape it.)
      const own = shape(L) !== shape(LY.normalize(LY.derivedLayout(getPrefs()), undefined, true));
      updatePrefs({ phoneLayout: own ? L : undefined, phoneLayoutKnows: own ? LY.LATE_IDS : undefined, ctlStyle: style });
      if (!hasMore(L, true) || !hasMore(L, false)) { updatePrefs({ fourFingerMore: true }); toast(t('ledNoMore'), 'info', 8000); }
    }
    for (const ev of ['pointerdown', 'pointerup', 'contextmenu', 'dblclick'] as const) root.removeEventListener(ev, block, true);
    root.removeEventListener('click', pick, true); window.removeEventListener('resize', resize); popBack(); ro.disconnect();
    panel.remove(); root.classList.remove('kt-editing'); root.style.removeProperty('--kt-led-h');
    for (const e of root.querySelectorAll('.kt-sel')) e.classList.remove('kt-sel');
    chrome.edit.draft = null; chrome.edit.style = null; if (here) { api.holdChrome(false, 'panel'); api.redraw(); }
  }
  live = { root, close };
  draw();
}
