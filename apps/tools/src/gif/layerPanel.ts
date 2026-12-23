// GIF — the tools of what lies over the picture: what can be put there, the list of what is there, and the settings of
// the one at hand — on a phone in short parts one at a time, so the picture stays in sight; on a computer all of them.
// The caption bars' tool is here too: its words are set the same way.
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { fmt } from '../ui/valueSlider';
import { BAR_H, EDGE_MOST, EMOJI, EMOJI_SIZE, LINE_MOST, MAX_LAYERS, newEmoji, newShape, newText, TEXT_SIZE, type Align, type Layer, type ShapeLayer, type Snap, type TextLayer } from './layers';
import { button, choice, colours, KIND_ICON, kindName, layerName, onOff, shapeName, slide, spanLabel, stepper, type Child, type Ctx, type PutHow } from './parts';
import type { Track } from './cues';

const uid = (): string => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; const P = 100;
/** The look of the last words set here: the next ones begin with it. */
let lastText: Partial<TextLayer> = {};
const LOOK = ['font', 'bold', 'size', 'color', 'edge', 'edgeColor', 'plate'] as const;
const lookOf = (l: TextLayer): Partial<TextLayer> => Object.fromEntries(LOOK.map((k) => [k, l[k]]));
const textLayer = (text: string): TextLayer => newText(uid(), text, { ...lastText });
/** A line spoken: at the foot of the picture, for as long as it is said. */
export const lineLayer = (text: string, from: number, to: number): TextLayer => newText(uid(), text, { size: 0.085, ...lastText, from, to });

/* ---------- pieces used by the texts and the bars ---------- */
const aligned = (v: Align, set: (a: Align) => void): HTMLElement => choice<Align>(t('gifAlign'), 'gifalign', [['left', icon('alignLeft'), t('gifLeft')], ['center', icon('alignCenter'), t('gifCentre')], ['right', icon('alignRight'), t('gifRight')]], v, set, true);
const fontRow = (font: string, act: string, set: (f: string) => void): HTMLElement => { const name = h('span', { class: 'grow', dir: 'auto' }, font || t('psDefaultFont')); if (font) void import('./draw').then((D) => D.loadFont(font).then(() => { name.style.fontFamily = D.fontCss(font, false, 16).replace(/^.*?px /, ''); })); return h('button', { type: 'button', class: 'btn tonal gif-fontbtn', 'data-act': act, onclick: () => void import('./fontPick').then((m) => m.pickFont(font, set)) }, icon('type'), h('span', { class: 'gif-dim' }, t('subFont')), name, icon('chevronDown')); };
const boldOf = (on: boolean, act: string, set: (b: boolean) => void): HTMLElement => h('button', { type: 'button', class: 'icon-btn gif-bold', 'data-act': act, 'aria-label': t('subBold'), title: t('subBold'), 'aria-pressed': String(on), onclick: () => set(!on) }, h('b', { 'aria-hidden': 'true' }, 'B'));
/** Words being typed: the panel stays as it is under them, and typing without a pause is one step to undo. */
const typing = (c: Ctx, act: string, v: string, hint: string, set: (s: string, how: PutHow) => void): HTMLTextAreaElement => { const a = h('textarea', { class: 'gif-words', dir: 'auto', rows: '2', maxlength: '500', placeholder: hint, 'aria-label': hint, 'data-act': act, oninput: () => set(a.value, { quiet: true, kind: act }) }, v) as HTMLTextAreaElement; a.value = v; return a; };

/* ---------- the settings of one layer, in parts ---------- */
type Part = { id: string; name: string; rows: Child[] };
function wordsPart(c: Ctx, l: TextLayer): Part {
  return { id: 'words', name: t('gifWords'), rows: [typing(c, 'gif-words', l.text, t('gifWordsHint'), (text, how) => c.change({ ...now(c, l), text }, how)), fontRow(l.font, 'gif-font', (font) => c.change({ ...now(c, l), font })), h('div', { class: 'gif-inline' }, boldOf(l.bold, 'gif-boldness', (bold) => c.change({ ...now(c, l), bold } as Layer)), aligned(l.align, (align) => c.change({ ...now(c, l), align } as Layer)))] };
}
/** The layer as it is now (a control may outlive the state it was drawn with). */
const now = <T extends Layer>(c: Ctx, l: T): T => (c.p.layers.find((x) => x.id === l.id) as T | undefined) ?? l;
function lookPart(c: Ctx, l: Layer): Part {
  const set = (o: Partial<TextLayer> | Partial<ShapeLayer> | { size?: number; w?: number; opacity?: number }, how?: PutHow) => { const n = { ...now(c, l), ...o } as Layer; if (n.kind === 'text') lastText = { ...lastText, ...lookOf(n) }; c.change(n, how); };
  const opacity = slide(c, t('gifOpacity'), 'gif-opacity', l.opacity * P, 5, 100, (v, how) => set({ opacity: v / P }, how), { def: 100 }); const rows: Child[] = [];
  if (l.kind === 'text') {
    rows.push(slide(c, t('gifSize'), 'gif-size', l.size * P, TEXT_SIZE[0] * P, TEXT_SIZE[1] * P, (v, how) => set({ size: v / P }, how), { step: 0.5, format: (v) => `${localDigits(Number(v.toFixed(1)))}%` }), colours(c, t('gifColour'), 'gif-color', l.color, (color, how) => set({ color: color! }, how)),
      slide(c, t('gifEdge'), 'gif-edge', l.edge * P, 0, EDGE_MOST * P, (v, how) => set({ edge: v / P }, how)), l.edge > 0 ? colours(c, t('gifEdgeColour'), 'gif-edgecolor', l.edgeColor, (edgeColor, how) => set({ edgeColor: edgeColor! }, how)) : null,
      colours(c, t('gifPlate'), 'gif-plate', l.plate, (plate, how) => set({ plate }, how), t('gifNone')), opacity);
    if (c.p.layers.filter((x) => x.kind === 'text').length > 1) rows.push(button('gif-same', 'copy', t('gifSameLook'), () => { const o = lookOf(now(c, l)); c.put({ ...c.p, layers: c.p.layers.map((x) => (x.kind === 'text' ? { ...x, ...o } : x)) }); }));
  } else if (l.kind === 'emoji') rows.push(slide(c, t('gifSize'), 'gif-size', l.size * P, EMOJI_SIZE[0] * P, EMOJI_SIZE[1] * P, (v, how) => set({ size: v / P }, how)), opacity);
  else if (l.kind === 'picture') rows.push(slide(c, t('gifSize'), 'gif-size', Math.min(100, l.w * P), 2, 100, (v, how) => set({ w: v / P }, how)), opacity);
  else {
    const flat = l.shape === 'line' || l.shape === 'arrow';
    rows.push(colours(c, flat ? t('gifColour') : t('gifEdgeColour'), 'gif-line', l.line, (line, how) => set({ line: line! }, how)), slide(c, t('gifThick'), 'gif-linew', (l.lineW / LINE_MOST) * P, flat ? 5 : 0, 100, (v, how) => set({ lineW: (v / P) * LINE_MOST }, how)),
      ...(flat ? [] : [colours(c, t('gifFill'), 'gif-fill', l.fill, (fill, how) => set({ fill }, how), t('gifNone')), l.fill ? slide(c, t('gifFillOpacity'), 'gif-fillop', l.fillOpacity * P, 5, 100, (v, how) => set({ fillOpacity: v / P }, how), { def: 100 }) : null]),
      slide(c, t('gifWidth'), 'gif-w', Math.min(100, l.w * P), 2, 100, (v, how) => set({ w: v / P }, how)), flat ? null : slide(c, t('gifHeight'), 'gif-h', Math.min(100, l.h * P), 2, 100, (v, how) => set({ h: v / P }, how)), opacity);
  }
  return { id: 'look', name: t('gifLookPart'), rows };
}
function placePart(c: Ctx, l: Layer): Part {
  const at = c.p.layers.findIndex((x) => x.id === l.id), n = c.p.layers.length; const cols = [t('gifLeft'), t('gifCentre'), t('gifRight')], rows = [t('gifTop'), t('gifMiddle'), t('gifBottom')];
  const pad = h('div', { class: 'gif-pad', dir: 'ltr', role: 'group', 'aria-label': t('gifPlacePart'), 'data-seg': 'gifsnap' }, ...([0, 1, 2] as const).flatMap((row) => ([0, 1, 2] as const).map((col) => { const on = l.snap?.col === col && l.snap.row === row; const name = `${rows[row]} · ${cols[col]}`; return h('button', { type: 'button', 'data-v': `${col}${row}`, 'aria-label': name, title: name, 'aria-pressed': String(on), onclick: () => c.change({ ...now(c, l), snap: { col, row } as Snap }) }, h('i')); })));
  return { id: 'place', name: t('gifPlacePart'), rows: [h('div', { class: 'gif-placing' }, pad, h('div', { class: 'gif-stack' }, n > 1 ? button('gif-front', 'up', t('gifForwardLayer'), () => c.move(l.id, 1), { disabled: at === n - 1 }) : null, n > 1 ? button('gif-behind', 'down', t('gifBackLayer'), () => c.move(l.id, -1), { disabled: at === 0 }) : null, n < 2 ? h('p', { class: 'hint' }, t(c.phone ? 'gifHandsHint' : 'gifMouseHint')) : null)),
    slide(c, t('gifTurnLayer'), 'gif-angle', l.turn > 180 ? l.turn - 360 : l.turn, -180, 180, (v, how) => c.change({ ...now(c, l), turn: (v + 360) % 360 }, how), { def: 0, format: (v) => `${localDigits(Math.round(v))}°` })] };
}
function timePart(c: Ctx, l: Layer): Part {
  const s = c.p.speed / c.p.look.fps; const hold = (v: number) => Math.min(c.p.b, Math.max(c.p.a, v)); const always = l.from === null && l.to === null; const { a, b } = c.p;
  return { id: 'time', name: t('gifTimePart'), rows: [
    stepper(t('gifFrom'), 'from', l.from, s, (v) => { const x = hold(v); const n = now(c, l); c.change({ ...n, from: x <= a + s / 2 ? null : Math.min(x, (n.to ?? b) - s) }); }, { here: c.moment, none: t('gifItsStart'), or: a }), stepper(t('gifTo'), 'to', l.to, s, (v) => { const x = hold(v); const n = now(c, l); c.change({ ...n, to: x >= b - s / 2 ? null : Math.max(x, (n.from ?? a) + s) }); }, { here: c.moment + s, none: t('gifItsEnd'), or: b }),
    onOff(t('gifFade'), 'gif-fade', l.fade, (fade) => c.change({ ...now(c, l), fade })), always ? null : button('gif-always', 'repeat', t('gifAllAlong'), () => c.change({ ...now(c, l), from: null, to: null }))] };
}
function partsOf(c: Ctx, l: Layer): Part[] {
  const own: Part[] = l.kind === 'text' ? [wordsPart(c, l)] : l.kind === 'emoji' ? [{ id: 'words', name: t('gifEmoji'), rows: [h('div', { class: 'gif-emoji', role: 'group', 'aria-label': t('gifEmoji'), 'data-seg': 'gifemoji' }, ...EMOJI.map((e) => h('button', { type: 'button', 'data-v': e, 'aria-pressed': String(e === l.text), onclick: () => c.change({ ...now(c, l), text: e } as Layer) }, e))),
    h('input', { type: 'text', class: 'gif-ownemoji', maxlength: '16', placeholder: t('gifOtherEmoji'), 'aria-label': t('gifOtherEmoji'), 'data-act': 'gif-ownemoji', value: (EMOJI as readonly string[]).includes(l.text) ? '' : l.text, oninput: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) c.change({ ...now(c, l), text: v } as Layer, { quiet: true, kind: 'emoji' }); } })] }]
    : l.kind === 'shape' ? [{ id: 'words', name: t('gifShapeLayer'), rows: [choice(t('gifShapeLayer'), 'gifshapes', (['rect', 'round', 'oval', 'line', 'arrow'] as const).map((s) => [s, h('span', { class: `gif-shape-i ${s}` }), shapeName(s)]), l.shape, (shape) => c.change({ ...now(c, l), shape, ...((shape === 'line' || shape === 'arrow') && !l.lineW ? { lineW: 0.015 } : {}) } as Layer), true)] }] : [];
  return [...own, lookPart(c, l), placePart(c, l), timePart(c, l)];
}
let part = 'words';
/** The settings of the layer at hand. */
function settings(c: Ctx, l: Layer): Child[] {
  const parts = partsOf(c, l); const cur = parts.find((x) => x.id === part) ?? parts[0];
  const head = h('div', { class: 'gif-lhead' }, c.wide ? null : h('button', { type: 'button', class: 'icon-btn', 'data-act': 'gif-layers', 'aria-label': t('gifLayers'), title: t('gifLayers'), onclick: () => c.pick(null) }, icon('back')), c.wide ? icon(KIND_ICON[l.kind]) : null, h('b', { dir: 'auto' }, layerName(l)),
    h('button', { type: 'button', class: 'icon-btn', 'data-act': 'gif-copy-layer', 'aria-label': t('gifCopyLayer'), title: t('gifCopyLayer'), onclick: () => c.copy(l.id) }, icon('copy')), h('button', { type: 'button', class: 'icon-btn', 'data-act': 'gif-drop-layer', 'aria-label': t('delete'), title: t('delete'), onclick: () => c.remove(l.id) }, icon('trash')));
  if (c.wide) return [head, ...parts.flatMap((x) => [h('h3', { class: 'gif-parth' }, x.name), ...x.rows])];
  return [head, choice(t('gifLayerParts'), 'gifpart', parts.map((x) => [x.id, x.name]), cur.id, (id) => { part = id; c.redraw(); }, true), ...cur.rows];
}
/** What can be put over the picture, and what is there. */
function overview(c: Ctx): Child[] {
  const full = c.p.layers.length >= MAX_LAYERS; const add = (act: string, glyph: string, label: string, fn: () => void, busy = false) => h('button', { type: 'button', class: 'gif-add', 'data-act': act, disabled: full || busy, onclick: fn }, busy ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : icon(glyph), h('span', null, label));
  const out: Child[] = [h('div', { class: 'gif-adds' }, add('gif-add-text', 'type', t('gifText'), () => { part = 'words'; c.add(textLayer(t('gifNewText'))); }),
    ...(c.lines.possible ? [add('gif-add-line', 'subtitles', t('gifLineHere'), () => c.addLines(false), c.busy === 'line'), add('gif-add-lines', 'list', t('gifLinesAll'), () => c.addLines(true), c.busy === 'lines')] : []),
    add('gif-add-shape', 'shapes', t('gifShapeLayer'), () => { part = 'words'; c.add(newShape(uid(), 'rect')); }), add('gif-add-emoji', 'smile', t('gifEmoji'), () => { part = 'words'; c.add(newEmoji(uid(), EMOJI[0])); }), add('gif-add-picture', 'picture', t('gifPicture'), () => c.addPicture(), c.busy === 'picture'))];
  if (full) out.push(h('p', { class: 'hint' }, t('gifLayersFull', { n: localDigits(MAX_LAYERS) }))); const tracks = c.lines.known; const cur = tracks?.find((x: Track) => x.id === c.lines.track); if (tracks && tracks.length > 1 && cur) out.push(h('button', { type: 'button', class: 'btn tonal small gif-fontbtn', 'data-act': 'gif-tracks', onclick: () => c.chooseLines() }, icon('subtitles'), h('span', { class: 'gif-dim' }, t('gifLinesFrom')), h('span', { class: 'grow', dir: 'auto' }, cur.label || t('gifShownInPlayer')), icon('chevronDown')));
  if (c.p.layers.length) out.push(h('div', { class: 'gif-layers', role: 'list', 'aria-label': t('gifLayers') }, ...[...c.p.layers].reverse().map((l) => h('div', { class: 'gif-layer', role: 'listitem' }, h('button', { type: 'button', 'data-layer': l.id, 'aria-pressed': String(c.sel?.id === l.id), onclick: () => c.pick(l.id) }, l.kind === 'emoji' ? h('span', { class: 'gif-glyph' }, l.text) : icon(KIND_ICON[l.kind]), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, l.kind === 'emoji' ? kindName('emoji') : layerName(l)), h('small', null, h('bdi', { dir: l.from === null && l.to === null ? 'auto' : 'ltr' }, spanLabel(l)))), c.wide ? null : icon('chevronRight'))))));
  else out.push(h('p', { class: 'hint' }, t('gifNoLayers')));
  return out;
}
/** The whole of it: in a column of its own the list stays above the settings; on a phone one takes the other's place. */
export function layerPanel(c: Ctx): Child[] { const l = c.sel; return !l ? overview(c) : c.wide ? [...overview(c), ...settings(c, l)] : settings(c, l); }

/* ---------- the caption bars ---------- */
let side: 'top' | 'bottom' = 'top';
export function barPanel(c: Ctx): Child[] {
  const b = c.p.bars[side]; const put = (o: Partial<typeof b>, how?: PutHow) => c.put({ ...c.p, bars: { ...c.p.bars, [side]: { ...c.p.bars[side], ...o } } }, how);
  const out: Child[] = [choice(t('gifBars'), 'gifbar', [['top', t('gifBarTop')], ['bottom', t('gifBarBottom')]], side, (s) => { side = s; c.redraw(); }, true), onOff(t(side === 'top' ? 'gifBarTopOn' : 'gifBarBottomOn'), 'gif-baron', b.on, (on) => put({ on }))]; if (!b.on) return out;
  out.push(typing(c, 'gif-barwords', b.text, t('gifWordsHint'), (text, how) => put({ text }, how)), fontRow(b.font, 'gif-barfont', (font) => put({ font })), h('div', { class: 'gif-inline' }, boldOf(b.bold, 'gif-barbold', (bold) => put({ bold })), aligned(b.align, (align) => put({ align }))),
    slide(c, t('gifHeight'), 'gif-barh', b.h * P, BAR_H[0] * P, BAR_H[1] * P, (v, how) => put({ h: v / P }, how), { format: fmt.pct }), colours(c, t('gifBarColour'), 'gif-barcolor', b.color, (color, how) => put({ color: color! }, how)), colours(c, t('gifColour'), 'gif-barink', b.ink, (ink, how) => put({ ink: ink! }, how)));
  return out;
}
