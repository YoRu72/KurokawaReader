// Settings → Controllers & TV: a game controller on or off (and, on a computer, while the window is behind another),
// TV mode, the controllers connected now, what the buttons do while browsing (fixed) and in the player (each button's
// action chosen here; Reset puts the defaults back), and the stick's deadzone with the repeat of a held direction.
// The controller itself: ui/gamepad.ts; the tables: ui/padMap.ts.
import { h, icon, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { Strings } from '../i18n/en';
import { nativePlatform } from '../native';
import * as M from '../ui/padMap';
import { padNames, padPrefsChanged, startGamepad } from '../ui/gamepad';
import { KEY_ACTIONS } from '../player/keyTable';
import { valueSlider } from '../ui/valueSlider';
import { cursorMarkup } from '../ui/padCursor';

/** A picture of one's own for the pointer: shrunk to 128 px, as WEBP, or null when it cannot be used. */
async function cursorImageFrom(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/') || file.size > 4 * 1024 * 1024) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = url; });
    const k = Math.min(1, 128 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k)); c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/webp', 0.85); return out.length > M.CURSOR_IMAGE_MAX ? null : out;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

const row = (label: string, control: Node, hint?: string) => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
const toggle = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null),
  h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

/** A button as printed on an Xbox pad and on a PlayStation one. */
export function padGlyph(b: M.PadButton): string {
  const d = t('padDpad');
  const G: Record<M.PadButton, string> = { south: 'A · ✕', east: 'B · ○', west: 'X · □', north: 'Y · △', lb: 'LB · L1', rb: 'RB · R1', lt: 'LT · L2', rt: 'RT · R2', back: 'View · Share', start: 'Menu · Options',
    lstick: 'LS · L3', rstick: 'RS · R3', dup: `${d} ↑`, ddown: `${d} ↓`, dleft: `${d} ←`, dright: `${d} →`, guide: 'Xbox · PS' };
  return G[b];
}
const glyph = (s: string) => h('span', { class: 'pad-glyph' }, s);
/** A player action's name (the key table's own, so it reads as in Settings → Shortcuts). */
export function actionName(id: string): string {
  if (!id) return t('padNothing'); if (id === 'close') return t('padExitPlayer');
  // (The key table's «Back» and «Forward» read as places here: named as seeking.)
  if (id === 'seekBack') return t('padSeekBack'); if (id === 'seekFwd') return t('padSeekFwd');
  const a = KEY_ACTIONS.find((x) => x.id === id); return a ? t(a.label as keyof Strings) : id;
}

export function controllerRows(rerender: () => void): HTMLElement[] {
  const p = M.loadPad(); const set = (o: Partial<M.PadPrefs>, again = false) => { M.savePad(o); padPrefsChanged(); if (again) rerender(); };
  const tv = pickButton(t('tvMode'), [['auto', t('tvModeAuto')], ['on', t('tvModeOn')], ['off', t('tvModeOff')]], M.tvPref(), (v) => {
    try { if (v === 'auto') localStorage.removeItem(M.TV_KEY); else localStorage.setItem(M.TV_KEY, v); } catch { /* private */ }
    window.dispatchEvent(new Event('kt:tvmode')); startGamepad();
  }, t('close'));
  // (The controllers connected now, kept up to date while this page is open.)
  const list = h('div', { class: 'pad-list', role: 'list' });
  const draw = () => {
    const names = padNames();
    list.replaceChildren(...(names.length ? names.map((n) => h('div', { class: 'pad-item', role: 'listitem' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'grow', dir: 'ltr' }, n), h('small', { class: 'src' }, t('padIsConnected'))))
      : [h('div', { class: 'pad-item none', role: 'listitem' }, icon('info'), h('span', { class: 'grow' }, t('padNone')))]));
  };
  draw(); const redraw = () => { if (!list.isConnected) { off(); return; } draw(); };
  const evs = ['kt:pads', 'gamepadconnected', 'gamepaddisconnected']; const off = () => evs.forEach((e) => window.removeEventListener(e, redraw)); evs.forEach((e) => window.addEventListener(e, redraw));
  const browse: [string, string][] = [[`${t('padDpad')} · ${t('padStick')}`, t('padMove')], ['A · ✕', t('padSelect')], ['B · ○', t('padBack')], ['X · □', t('padSearch')], ['Y · △', t('padMenu')], ['LB · RB', t('padTabs')], ['Menu · Options', t('padHome')], [t('padRightStick'), t('padPointerMove')]];
  const choices: [string, string][] = ['', ...M.PLAYER_CHOICES].map((id) => [id, actionName(id)]);
  const mapRows = M.PLAYER_BUTTONS.map((b) => row('', pickButton(padGlyph(b), choices, M.playerActionOf(b, p), (v) => set({ map: { ...M.loadPad().map, [b]: v } }), t('close'))));
  mapRows.forEach((r, i) => { const s = r.querySelector(':scope > span')!; s.replaceChildren(glyph(padGlyph(M.PLAYER_BUTTONS[i]))); r.dataset.keys = padGlyph(M.PLAYER_BUTTONS[i]); });
  const custom = Object.keys(p.map).some((b) => p.map[b] !== (M.PLAYER_DEFAULT[b] ?? ''));
  const ms = (v: number) => t('padMs', { n: localDigits(Math.round(v)) });
  // (The pointer: on or off, its look — a picture of one's own too —, size and how long it stays; a preview at its size.)
  const preview = h('span', { class: 'pad-cur-prev', 'aria-hidden': 'true' }); const paintPrev = () => { const q = M.loadPad(); preview.innerHTML = cursorMarkup(q.cursorStyle, q.cursorImage); preview.style.setProperty('--sz', `${q.cursorSize}px`); }; paintPrev();
  const looks: [M.CursorStyle, string][] = [['dot', t('padCursorDot')], ['ring', t('padCursorRing')], ['arrow', t('padCursorArrow')], ...(p.cursorImage ? [['custom', t('padCursorOwn')] as [M.CursorStyle, string]] : [])];
  const file = h('input', { type: 'file', accept: 'image/png,image/webp,image/svg+xml,image/gif,image/jpeg', hidden: true }) as HTMLInputElement;
  const bad = h('small', { class: 'src pad-cur-bad', role: 'alert', hidden: true }, t('padCursorBad'));
  file.addEventListener('change', async () => { const f = file.files?.[0]; file.value = ''; if (!f) return; const img = await cursorImageFrom(f); if (!img) { bad.hidden = false; return; } set({ cursorImage: img, cursorStyle: 'custom' }, true); });
  const cursorRows = p.cursor ? [
    row(t('padCursorLook'), h('span', { class: 'pad-cur-look' }, preview, pickButton(t('padCursorLook'), looks, p.cursorStyle, (v) => { set({ cursorStyle: v }); paintPrev(); }, t('close')))),
    h('div', { class: 'row pad-cur-own' }, h('span', null, t('padCursorOwn'), h('small', { class: 'src' }, t('padCursorOwnHint')), bad),
      h('span', { class: 'row-btns' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => file.click() }, icon('images'), p.cursorImage ? t('replace') : t('padCursorUpload')),
        ...(p.cursorImage ? [h('button', { type: 'button', class: 'btn text small', onclick: () => set({ cursorImage: '', cursorStyle: p.cursorStyle === 'custom' ? 'dot' : p.cursorStyle }, true) }, t('padCursorRemove'))] : []), file)),
    valueSlider({ label: t('padCursorSize'), min: 16, max: 72, step: 2, value: p.cursorSize, def: M.PAD_DEFAULTS.cursorSize, format: (v) => t('padPx', { n: localDigits(Math.round(v)) }), onInput: (v) => preview.style.setProperty('--sz', `${v}px`), onChange: (v) => { set({ cursorSize: v }); paintPrev(); } }).el,
    valueSlider({ label: t('padCursorHide'), min: 500, max: 10000, step: 500, value: p.cursorHideMs, def: M.PAD_DEFAULTS.cursorHideMs, format: (v) => t('padSec', { n: localDigits(Math.round(v / 100) / 10) }), onInput: () => undefined, onChange: (v) => set({ cursorHideMs: v }) }).el,
  ] : [];
  return [
    h('p', { class: 'hint' }, t('padHint')),
    toggle(t('padOn'), p.on, (v) => set({ on: v }, true), t('padOnHint')),
    ...(p.on && nativePlatform() === 'desktop' ? [toggle(t('padBackground'), p.background, (v) => set({ background: v }), t('padBackgroundHint'))] : []),
    row(t('tvMode'), tv, t('tvModeHint')),
    h('h4', null, t('padConnectedTitle')), list,
    ...(p.on ? [
      h('h4', null, t('padBrowsing')), h('div', { class: 'pad-browse' }, ...browse.flatMap(([g, a]) => [glyph(g), h('span', null, a)])),
      h('p', { class: 'hint' }, `${t('padKbdRow')}: ${t('padKbdHint')}`),
      h('h4', null, t('padCursorTitle')), toggle(t('padCursor'), p.cursor, (v) => set({ cursor: v }, true), t('padCursorHint')), ...cursorRows,
      h('h4', null, t('padInPlayer')), h('p', { class: 'hint' }, t('padPlayerHint')), h('div', { class: 'pad-map' }, ...mapRows),
      ...(custom ? [h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small pad-reset', onclick: () => set({ map: {} }, true) }, icon('undo'), t('padReset')))] : []),
      h('h4', null, t('padTiming')),
      valueSlider({ label: t('padDeadzone'), hint: t('padDeadzoneHint'), min: 0.05, max: 0.6, step: 0.05, value: p.deadzone, def: M.PAD_DEFAULTS.deadzone, format: (v) => `${localDigits(Math.round(v * 100))}%`, onInput: () => undefined, onChange: (v) => set({ deadzone: v }) }).el,
      valueSlider({ label: t('padRepeat'), hint: t('padRepeatHint'), min: 60, max: 400, step: 10, value: p.repeatMs, def: M.PAD_DEFAULTS.repeatMs, format: ms, onInput: () => undefined, onChange: (v) => set({ repeatMs: v }) }).el,
      valueSlider({ label: t('padDelay'), hint: t('padDelayHint'), min: 200, max: 700, step: 20, value: p.delayMs, def: M.PAD_DEFAULTS.delayMs, format: ms, onInput: () => undefined, onChange: (v) => set({ delayMs: v }) }).el,
    ] : []),
  ];
}
