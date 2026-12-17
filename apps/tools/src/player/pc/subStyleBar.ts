// A computer's subtitle appearance bar (P9): a toolbar dropped at the top of the picture, 68 px down, opened from the
// subtitle panel — the font (a menu of the default, the fonts added to the app and the font folder's, each written in
// itself; the Fonts list), the size (A − value A+, the value dragged sideways: a step every 6 px), bold, the colour
// (five swatches and any colour), the looks (subPresets.ts: apply, save, overwrite, save as new, right-click to
// delete) and the advanced menu (edge, thickness, position, alignment, line spacing, «Override with my style», the
// font in styled subtitles too, never the system's fonts). Every change writes its pref and is seen at once — plain
// lines through the CSS variables, styled ones through the renderer's styles (assStyle.ts). Closes on Escape, on Done,
// or after 7 s untouched.
import { h, toast } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getPrefs, updatePrefs } from '../prefs';
import { subPrefs, setSubPrefs } from '../subPrefs';
import { SEED_LOOKS, snapshot, matches, patchOf, addLook, overwriteLook, removeLook, stepOutline, stepSize, clamp, type SubLook } from '../subPresets';
import { pcIcon } from './icons';
import type { PlayerApi } from '../core';
import { zoomOf } from '../../ui/zoomOf';

export interface StyleBarHost { restyle(): void; fontChanged(): void; fontsList(): void }
/** No yellow: white, mint, sky, rose, lilac. */
export const SWATCHES = ['#ffffff', '#9ae6b4', '#93c5fd', '#fca5a5', '#c4b5fd'];
const IDLE_MS = 7000;
let open: { root: HTMLElement; close(): void } | null = null;
export const closeStyleBar = (): void => open?.close();

export function openStyleBar(api: PlayerApi, host: StyleBarHost): void {
  // (A bar left by a player that went away is closed first, and this press opens the new one.)
  if (open && !(open.root === api.root && api.root.isConnected)) open.close();
  if (open) { open.close(); return; }
  const dir = document.documentElement.dir || 'ltr';
  const now = () => snapshot(getPrefs(), subPrefs());
  const apply = () => { host.restyle(); paint(); };
  const set = (p: Parameters<typeof updatePrefs>[0]) => { updatePrefs(p); apply(); };
  let menu: HTMLElement | null = null; let menuOf: HTMLElement | null = null;
  const closeMenu = () => { menu?.remove(); menuOf?.setAttribute('aria-expanded', 'false'); menu = null; menuOf = null; };
  const openMenu = (btn: HTMLElement, body: HTMLElement, cls: string, w: number) => {
    if (menuOf === btn) { closeMenu(); return; } closeMenu();
    menu = h('div', { class: `pcx-sb-menu ${cls}`, dir, role: 'menu', style: { width: `${w}px` } }, body); api.root.append(menu);
    // (In the menu's own CSS px: the window's measures divided by its zoom — the interface size, pcwide.css.)
    { const r = btn.getBoundingClientRect(); const z = zoomOf(menu); Object.assign(menu.style, { top: `${Math.round((r.bottom + 8) / z)}px`, left: `${Math.round(Math.max(8, Math.min(r.left / z, innerWidth / z - w - 8)))}px` }); } menuOf = btn; btn.setAttribute('aria-expanded', 'true'); menu.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
  };
  // ---- font
  const fontBtn = h('button', { type: 'button', class: 'pcx-sb-font', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('subFont') }) as HTMLButtonElement;
  const paintFont = () => { const f = getPrefs().subFont; void import('../subFont').then((SF) => { const fam = f || SF.placeholderFont(); fontBtn.replaceChildren(h('span', { class: 'grow', dir: 'auto', style: { fontFamily: `"${fam}", sans-serif` } }, f || t('psDefaultFont')), pcIcon('chevronDown', 15, 2)); void SF.ensureFace(fam); }); };
  fontBtn.onclick = () => void (async () => {
    const F = await import('../fonts'); const SF = await import('../subFont'); const SP = await import('../subFontPick'); const lib = await F.library(); const known = new Set(lib.flatMap((x) => x.families));
    const folder = ((await F.folderIndex().catch(() => null)) ?? []).map((x) => x.families[0]).filter((x): x is string => !!x && !known.has(x));
    const cur = getPrefs().subFont; const items: [string, string][] = [['', t('psDefaultFont')], ...SP.SUB_PRESETS.map((x) => [x.fam, t(x.key)] as [string, string]), ...lib.map((x) => [x.families[0] ?? x.file, x.families[0] ?? x.file] as [string, string]), ...[...new Set(folder)].slice(0, 150).map((x) => [x, x] as [string, string])];
    if (cur && !items.some(([v]) => v === cur)) items.push([cur, cur]);
    const pick = async (fam: string) => {
      if (fam && (await SP.woffFamily(fam).catch(() => false))) { toast(t('subFontWoffNo', { name: fam }), 'error'); return; }
      if (fam && !(await SF.ensureFace(fam)) && (lib.some((x) => x.families.includes(fam)) || folder.includes(fam))) { toast(t('subFontCantLoad', { name: fam }), 'error'); return; }
      updatePrefs({ subFont: fam }); closeMenu(); host.restyle(); host.fontChanged(); paint();
    };
    openMenu(fontBtn, h('div', { class: 'pcx-sb-list' }, ...items.map(([v, l]) => { const fam = v || SF.placeholderFont(); const pre = SP.isPreset(fam); if (pre) SP.presetFaces(fam); else void SF.ensureFace(fam); return h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(v === cur), class: 'pcx-sb-item' + (v === cur ? ' on' : ''), style: { fontFamily: pre ? SP.cssFamily(fam) : `"${fam}", sans-serif` }, onclick: () => void pick(v) }, h('span', { class: 'grow', dir: 'auto' }, l), v === cur ? pcIcon('check', 15, 2) : null); }),
      h('button', { type: 'button', class: 'pcx-sb-item pcx-sb-fonts', onclick: () => { closeMenu(); host.fontsList(); } }, pcIcon('library', 14, 2), h('span', { class: 'grow' }, t('psFontsList')))), 'pcx-sb-fontmenu', 220);
  })();
  // ---- size: A − value A+ (the value dragged sideways)
  const sizeV = h('button', { type: 'button', class: 'pcx-sb-sizev', dir: 'ltr', 'aria-label': t('subSize'), title: t('psDragSize') }) as HTMLButtonElement;
  let drag: { x: number; v: number } | null = null;
  sizeV.addEventListener('pointerdown', (e) => { sizeV.setPointerCapture(e.pointerId); drag = { x: e.clientX, v: getPrefs().subSize }; });
  sizeV.addEventListener('pointermove', (e) => { if (!drag) return; const n = stepSize(drag.v, Math.round((e.clientX - drag.x) / 6) * 5); if (n !== getPrefs().subSize) set({ subSize: n }); });
  const endDrag = (e: PointerEvent) => { if (sizeV.hasPointerCapture(e.pointerId)) sizeV.releasePointerCapture(e.pointerId); drag = null; };
  sizeV.addEventListener('pointerup', endDrag); sizeV.addEventListener('pointercancel', endDrag);
  sizeV.addEventListener('keydown', (e) => { const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 5 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -5 : 0; if (!d) return; e.preventDefault(); e.stopPropagation(); set({ subSize: stepSize(getPrefs().subSize, d) }); });
  const smaller = h('button', { type: 'button', class: 'pcx-sb-a small', 'aria-label': t('psSmaller'), onclick: () => set({ subSize: stepSize(getPrefs().subSize, -5) }) }, 'A');
  const larger = h('button', { type: 'button', class: 'pcx-sb-a large', 'aria-label': t('psLarger'), onclick: () => set({ subSize: stepSize(getPrefs().subSize, 5) }) }, 'A');
  const bold = h('button', { type: 'button', class: 'pcx-sb-bold', 'aria-label': t('subBold'), title: t('subBold'), onclick: () => set({ subBold: !getPrefs().subBold }) }, 'B');
  // ---- colour
  const swatches = SWATCHES.map((c) => h('button', { type: 'button', class: 'pcx-sb-sw', style: { background: c }, 'aria-label': t('psColour', { c }), dataset: { c }, onclick: () => set({ subColor: c }) }));
  const any = h('input', { type: 'color', class: 'pcx-sb-any', 'aria-label': t('subColor'), oninput: () => set({ subColor: any.value }) }) as HTMLInputElement;
  // ---- looks
  const looksBox = h('div', { class: 'pcx-sb-group pcx-sb-looks' });
  let selId: string | null = null; let naming = false;
  const looks = (): SubLook[] => subPrefs().looks ?? SEED_LOOKS;
  const keep = (l: SubLook[]) => setSubPrefs({ looks: l });
  const lookName = (l: SubLook) => (l.seed ? t(`psLook_${l.seed}` as 'psLook_english') : l.name);
  const applyLook = (l: SubLook) => { const p = patchOf(l.values); updatePrefs(p.prefs); setSubPrefs(p.sub); selId = l.id; host.restyle(); host.fontChanged(); paint(); };
  const drawLooks = () => {
    const list = looks(); const v = now(); if (!selId || !list.some((x) => x.id === selId)) selId = list.find((x) => matches(x, v))?.id ?? null;
    const sel = list.find((x) => x.id === selId) ?? null; const dirty = !!sel && !matches(sel, v); const saved = !!sel && !dirty;
    if (naming) {
      const inp = h('input', { class: 'pcx-sb-name', dir: 'auto', placeholder: list.length ? t('psNewLookName') : t('psNameLook'), 'aria-label': t('psNameLook'), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.stopPropagation(); naming = false; drawLooks(); } }, oninput: () => { ok.disabled = !inp.value.trim(); } }) as HTMLInputElement;
      const save = () => { const n = inp.value.trim(); if (!n) return; const r = addLook(list, n, now()); keep(r.list); selId = r.id; naming = false; drawLooks(); };
      const ok = h('button', { type: 'button', class: 'pcx-sb-save', disabled: true, onclick: save }, pcIcon('check', 13, 2.6), t('save')) as HTMLButtonElement;
      looksBox.replaceChildren(inp, ok, h('button', { type: 'button', class: 'pcx-sb-icon', 'aria-label': t('cancel'), onclick: () => { naming = false; drawLooks(); } }, pcIcon('x', 15, 2)));
      window.setTimeout(() => inp.focus(), 0); return;
    }
    looksBox.replaceChildren(...list.map((l) => h('button', { type: 'button', class: 'pcx-sb-look' + (matches(l, v) ? ' on' : l.id === selId ? ' sel' : ''), title: t('psLookTip'), 'aria-pressed': String(matches(l, v)), onclick: () => applyLook(l), oncontextmenu: (e: MouseEvent) => { e.preventDefault(); keep(removeLook(list, l.id)); if (selId === l.id) selId = null; drawLooks(); } }, lookName(l), l.id === selId && dirty ? h('i', { class: 'pcx-sb-dirty', 'aria-label': t('psUnsaved') }) : null)),
      ...(list.length ? [h('span', { class: 'pcx-sb-sep', 'aria-hidden': 'true' })] : []),
      h('button', { type: 'button', class: 'pcx-sb-save', disabled: saved, title: sel ? (dirty ? t('psOverwriteHint', { name: lookName(sel) }) : t('psNoChanges')) : t('psSaveLook'), onclick: () => { if (sel && dirty) { keep(overwriteLook(list, sel.id, now())); drawLooks(); } else if (!sel) { naming = true; drawLooks(); } } }, pcIcon(sel ? 'check' : 'plus', 13, 2.6), saved ? t('psSaved') : sel ? t('psOverwrite', { name: lookName(sel) }) : t('psSaveLook')),
      ...(sel ? [h('button', { type: 'button', class: 'pcx-sb-icon', 'aria-label': t('psSaveAsNew'), title: t('psSaveAsNew'), onclick: () => { naming = true; drawLooks(); } }, pcIcon('plus', 16, 2))] : []));
  };
  // ---- advanced
  const adv = h('button', { type: 'button', class: 'pcx-sb-icon pcx-sb-adv', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('psMoreOptions'), title: t('psMoreOptions') }, pcIcon('settings2', 18, 2)) as HTMLButtonElement;
  const advBody = (): HTMLElement => {
    const p = getPrefs(); const s = subPrefs(); const body = h('div', { class: 'pcx-sb-adv-in' });
    const row = (label: string, ...c: (HTMLElement | null)[]) => h('div', { class: 'pcx-sb-row' }, h('span', { dir: 'auto' }, label), ...c);
    const seg = <T extends string>(opts: [T, string][], cur: T, fn: (v: T) => void, cls: string) => h('div', { class: `pcx-sb-seg ${cls}`, role: 'group' }, ...opts.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(v === cur), class: v === cur ? 'on' : '', onclick: () => { fn(v); redraw(); } }, l)));
    const step = (val: string, dec: () => void, inc: () => void, cls: string) => h('div', { class: `pcx-sb-step ${cls}` }, h('button', { type: 'button', 'aria-label': t('less'), onclick: () => { dec(); redraw(); } }, pcIcon('minus', 14, 2)), h('span', { dir: 'ltr' }, val), h('button', { type: 'button', 'aria-label': t('more'), onclick: () => { inc(); redraw(); } }, pcIcon('plus', 14, 2)));
    const swi = (label: string, hint: string, on: boolean, fn: (v: boolean) => void, cls: string) => h('button', { type: 'button', role: 'switch', 'aria-checked': String(on), class: `pcx-sb-switch ${cls}`, onclick: () => { fn(!on); redraw(); } }, h('span', { class: 'grow' }, h('b', { dir: 'auto' }, label), h('small', { dir: 'auto' }, hint)), h('span', { class: 'pcx-switch', 'aria-hidden': 'true' }, h('i')));
    const redraw = () => { body.replaceWith(advBody()); };
    body.append(
      row(t('psEdge'), seg<'shadow' | 'none' | 'box'>([['shadow', t('subBgShadow')], ['none', t('psOutline')], ['box', t('subBgBox')]], p.subBackground, (v) => set({ subBackground: v }), 'pcx-sb-edge')),
      // (Harbor's «Text opacity» — the whole line, 20–100 % — and the box's colour.)
      row(t('subOpacity'), step(`${localDigits(String(p.subOpacity ?? 100))}%`, () => set({ subOpacity: clamp((getPrefs().subOpacity ?? 100) - 10, 20, 100) }), () => set({ subOpacity: clamp((getPrefs().subOpacity ?? 100) + 10, 20, 100) }), 'pcx-sb-opacity')),
      row(t('subBoxColor'), h('input', { type: 'color', class: 'pcx-sb-boxcol', 'aria-label': t('subBoxColor'), value: /^#[0-9a-f]{6}$/i.test(p.subBoxColor) ? p.subBoxColor : '#000000', oninput: (e: Event) => set({ subBoxColor: (e.target as HTMLInputElement).value }) })),
      row(t('psThickness'), step(localDigits(String(p.subOutlineWidth)), () => set({ subOutlineWidth: stepOutline(p.subOutlineWidth, -0.5) }), () => set({ subOutlineWidth: stepOutline(p.subOutlineWidth, 0.5) }), 'pcx-sb-thick')),
      row(t('subPosition'), h('div', { class: 'pcx-sb-updown' }, h('button', { type: 'button', 'aria-label': t('psRaise'), onclick: () => { set({ subPos: clamp(getPrefs().subPos - 2, 0, 100) }); } }, pcIcon('chevronUp', 15, 2)), h('button', { type: 'button', 'aria-label': t('psLower'), onclick: () => { set({ subPos: clamp(getPrefs().subPos + 2, 0, 100) }); } }, pcIcon('chevronDown', 15, 2)))),
      row(t('psAlign'), seg<'left' | 'center' | 'right'>([['left', t('psLeft')], ['center', t('psCenter')], ['right', t('psRight')]], s.align, (v) => { setSubPrefs({ align: v }); apply(); }, 'pcx-sb-align')),
      row(t('psSpacing'), step(localDigits(String(s.spacing)), () => { setSubPrefs({ spacing: clamp(subPrefs().spacing - 1, 0, 12) }); apply(); }, () => { setSubPrefs({ spacing: clamp(subPrefs().spacing + 1, 0, 12) }); apply(); }, 'pcx-sb-spacing')),
      // (REX: the lines justified; the text's and the outline's own opacity; with the shadow, its offset — the box's colour is Harbor's row above.)
      row(t('subJustify'), seg<'auto' | 'left' | 'center' | 'right'>([['auto', t('subJustifyAuto')], ['left', t('psLeft')], ['center', t('psCenter')], ['right', t('psRight')]], s.justify, (v) => { setSubPrefs({ justify: v }); apply(); }, 'pcx-sb-justify')),
      row(t('subTextOpacity'), step(`${localDigits(Math.round(((p.subColorAlpha ?? 255) / 255) * 100))}%`, () => set({ subColorAlpha: clamp((p.subColorAlpha ?? 255) - 26, 0, 255) }), () => set({ subColorAlpha: clamp((p.subColorAlpha ?? 255) + 26, 0, 255) }), 'pcx-sb-texta')),
      row(t('subOutlineOpacity'), step(`${localDigits(Math.round(((p.subOutlineAlpha ?? 255) / 255) * 100))}%`, () => set({ subOutlineAlpha: clamp((p.subOutlineAlpha ?? 255) - 26, 0, 255) }), () => set({ subOutlineAlpha: clamp((p.subOutlineAlpha ?? 255) + 26, 0, 255) }), 'pcx-sb-outa')),
      ...(p.subBackground === 'shadow' ? [row(t('subShadowOffset'), step(localDigits(String(p.subShadow ?? 1.4)), () => set({ subShadow: clamp(Math.round(((p.subShadow ?? 1.4) - 0.5) * 10) / 10, 0, 20) }), () => set({ subShadow: clamp(Math.round(((p.subShadow ?? 1.4) + 0.5) * 10) / 10, 0, 20) }), 'pcx-sb-shadow'))] : []),
      h('div', { class: 'pcx-sb-hr' }),
      // (S10, as Harbor's advanced menu: «Use my style» on — mpv's «force» —, off back to the file's own; Settings has the three.)
      swi(t('assForce'), t('assForceHint'), s.assMode === 'force', (v) => { setSubPrefs({ assMode: v ? 'force' : 'no' }); apply(); window.dispatchEvent(new Event('kt-subsprefs')); }, 'pcx-sb-override'),
      swi(t('subNoSys'), t('subNoSysHint'), p.subNoSystemFonts === true, (v) => { updatePrefs({ subNoSystemFonts: v }); host.fontChanged(); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); apply(); }, 'pcx-sb-nosys'),
      swi(t('subItalic'), '', p.subItalic, (v) => set({ subItalic: v }), 'pcx-sb-italic'),
      swi(t('subScaleWindow'), t('subScaleWindowHint'), s.scaleByWindow, (v) => { setSubPrefs({ scaleByWindow: v }); apply(); }, 'pcx-sb-scalewin'));
    return body;
  };
  adv.onclick = () => openMenu(adv, advBody(), 'pcx-sb-advmenu', 340);
  // ---- the bar
  const done = h('button', { type: 'button', class: 'pcx-sb-icon', 'aria-label': t('psDone'), title: t('psDone'), onclick: () => close() }, pcIcon('x', 18, 2.2));
  const bar = h('div', { class: 'pcx-sb', role: 'toolbar', 'aria-label': t('psAppearance'), dir },
    h('div', { class: 'pcx-sb-group' }, fontBtn, h('span', { class: 'pcx-sb-sep', 'aria-hidden': 'true' }), h('div', { class: 'pcx-sb-size', dir: 'ltr' }, smaller, sizeV, larger), h('span', { class: 'pcx-sb-sep', 'aria-hidden': 'true' }), bold),
    h('div', { class: 'pcx-sb-group pcx-sb-colours' }, ...swatches, any), looksBox, adv, done);
  const wrap = h('div', { class: 'pcx-sb-wrap' }, bar);
  function paint() {
    const p = getPrefs(); sizeV.textContent = `${localDigits(p.subSize)}%`; bold.setAttribute('aria-pressed', String(p.subBold)); bold.classList.toggle('on', p.subBold);
    for (const s of swatches) { const on = s.dataset.c === p.subColor.toLowerCase(); s.classList.toggle('on', on); s.setAttribute('aria-pressed', String(on)); }
    any.value = /^#[0-9a-f]{6}$/i.test(p.subColor) ? p.subColor : '#ffffff'; paintFont(); if (!naming) drawLooks();
  }
  // ---- open, the idle timer, Escape
  let idle = 0; const bump = () => { window.clearTimeout(idle); idle = window.setTimeout(() => { if (!wrap.isConnected || (!menu && !naming)) close(); else bump(); }, IDLE_MS); };
  const onKey = (e: KeyboardEvent) => { bump(); if (e.key !== 'Escape') return; e.preventDefault(); e.stopImmediatePropagation(); if (menu) { const b = menuOf; closeMenu(); b?.focus(); } else close(); };
  const onDown = (e: PointerEvent) => { bump(); if (menu && !menu.contains(e.target as Node) && !menuOf?.contains(e.target as Node)) closeMenu(); };
  window.addEventListener('keydown', onKey, true); window.addEventListener('pointerdown', onDown, true); window.addEventListener('pointermove', bump);
  function close() { if (!open) return; open = null; window.clearTimeout(idle); closeMenu(); wrap.remove(); window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('pointermove', bump); api.holdChrome(false, 'panel'); }
  open = { root: api.root, close };
  api.root.append(wrap); api.holdChrome(true, 'panel'); paint(); bump(); fontBtn.focus({ preventScroll: true });
}
