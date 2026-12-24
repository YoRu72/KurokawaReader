// GIF — the tools of the picture itself, one entry each: the range (with the smoothest loop, the soft ends, pictures
// left out and held), the crop and the turn, the speed and the way it plays, and what it is saved as (presets, the
// quality, «no larger than», the kind of file). What lies over the picture has its own (layerPanel.ts).
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { engineLine, gifControls } from '../capture/gifControls';
import { getSettings } from '../settings';
import { offerUndo } from '../ui/undo';
import { barPanel, layerPanel } from './layerPanel';
import { button, choice, field, onOff, seconds, stepper, type Child, type Ctx } from './parts';
import { cropPx, framesOf, HOLD_MOST, isWhole, maxStretch, mirror, momentOf, ratioOf, SHAPES, sideways, SPEEDS, turnRight, withRange, withSpeed, type Format, type GifProject, type PlayMode } from './project';
import { addPreset, isPreset, ownPresets, PRESETS, setPresets } from './store';
import { momentLabel } from './strip';

export interface Tool { id: string; icon: string; name(): string; panel(c: Ctx): Child[] }
const sec = (v: number): string => seconds(Math.round(v * 100) / 100);
/** Still pictures chosen by the person (not an animation taken apart): how long each shows can be set. */
export const chosen = (p: Pick<GifProject, 'src'>): boolean => p.src.kind === 'frames' && !p.src.apart && !!p.src.files?.length;
/** Every picture shown for `ms`; the range keeps its pictures, and one that was cut short by the length allowed takes
 *  in all that fits again. */
export function eachFor(p: GifProject, ms: number, phone: boolean): GifProject { const k = ms / p.src.ms![0]; const n = p.src.files!.length; const full = p.b - p.a >= maxStretch(p, phone) - 0.01; return withRange({ ...p, src: { ...p.src, ms: p.src.files!.map(() => ms), dur: (n * ms) / 1000, fps: Math.max(1, Math.round(100000 / ms) / 100) }, layers: p.layers.map((l) => ({ ...l, from: l.from === null ? null : l.from * k, to: l.to === null ? null : l.to * k })), cuts: [], holds: [] }, p.a * k, full ? (n * ms) / 1000 : p.b * k, phone); }

/* ---------- the range ---------- */
function trim(c: Ctx): Child[] {
  const { p } = c; const step = Math.max(p.src.kind === 'video' ? 0.04 : 0.01, p.speed / p.look.fps); const len = p.b - p.a; const long = p.src.kind === 'video' && p.src.dur > maxStretch(p, c.phone) * 1.5; const same = (x: number) => Math.abs(x - momentOf(p, c.at)) < p.speed / p.look.fps / 2;
  const pos = h('input', { type: 'range', class: 'gif-pos', dir: 'ltr', min: '0', max: String(Math.max(0.1, p.src.dur - len)), step: '0.1', value: String(p.a), 'aria-label': t('gifPlace'), 'data-act': 'gif-pos', oninput: (e: Event) => { const a = Number((e.target as HTMLInputElement).value); c.put(withRange(c.p, a, a + len, c.phone), { quiet: true, held: true, kind: 'range' }); }, onchange: () => c.put(c.p) }) as HTMLInputElement;
  const out: Child[] = [long ? field(t('gifPlace'), pos) : null, chosen(p) ? stepper(t('gifEachPicture'), 'each', p.src.ms![0] / 1000, 0.1, (v) => c.put(eachFor(c.p, Math.round(Math.min(5, Math.max(Math.min(0.1, c.p.src.ms![0] / 1000), v)) * 1000), c.phone)), { show: sec }) : null, chosen(p) ? button('gif-order', 'images', t('gifOrder'), () => c.reorder()) : null,
    stepper(t('gifStart'), 'start', p.a, step, (v) => c.put(withRange(c.p, v, c.p.b, c.phone, 'a')), { here: c.moment }), stepper(t('gifEnd'), 'end', p.b, step, (v) => c.put(withRange(c.p, c.p.a, v, c.phone, 'b')), { here: c.moment + step }), h('p', { class: 'hint' }, t('gifLongest', { n: localDigits(Math.round(maxStretch(p, c.phone) * 10) / 10) }))];
  // The smoothest place to start again.
  const L = c.loops; out.push(h('div', { class: 'gif-find' }, button('gif-loop', 'repeat', t(L === 'busy' ? 'gifLooking' : 'gifFindLoop'), () => c.findLoops(), { disabled: L === 'busy' }),
    Array.isArray(L) ? (L.length ? h('div', { class: 'gif-chips', role: 'group', 'aria-label': t('gifFindLoop'), 'data-seg': 'gifloops' }, ...L.map((l, i) => { const on = Math.abs(l.a - p.a) < 0.02 && Math.abs(l.b - p.b) < 0.02; return h('button', { type: 'button', class: 'chip', 'data-v': String(i), 'aria-pressed': String(on), onclick: () => c.put({ ...withRange(c.p, l.a, l.b, c.phone), play: 'forward' }) }, h('b', { dir: 'ltr' }, `${momentLabel(l.a)} – ${momentLabel(l.b)}`), h('small', null, t(l.smooth > 0.85 ? 'gifSmooth3' : l.smooth > 0.6 ? 'gifSmooth2' : 'gifSmooth1'))); })) : h('p', { class: 'hint' }, t('gifNoLoop'))) : null));
  if (p.play === 'forward') out.push(onOff(t('gifSoft'), 'gif-soft', p.soft, (soft) => c.put({ ...c.p, soft }), t('gifSoftHint')));
  // The picture on the screen left out, or held.
  const cut = p.cuts.some(same), hold = p.holds.find((x) => same(x.at)); const m = momentOf(p, c.at); const edits = p.cuts.length + p.holds.length;
  const left = framesOf(p).seq.length; out.push(field(t('gifThisPicture'), h('div', { class: 'gif-pair' }, button('gif-cut', 'minus', t('gifLeaveOut'), () => c.put({ ...c.p, cuts: [...c.p.cuts, m], holds: c.p.holds.filter((x) => !same(x.at)) }), { disabled: cut || left < 3 }), button('gif-hold', 'timer', hold ? t('gifHeld', { n: localDigits(hold.for) }) : t('gifHold'), () => c.put({ ...c.p, holds: [...c.p.holds.filter((x) => !same(x.at)), ...(hold && hold.for >= HOLD_MOST ? [] : [{ at: m, for: Math.min(HOLD_MOST, Math.round(((hold?.for ?? 0) + (hold && hold.for >= 1 ? 1 : 0.5)) * 10) / 10) }])] }), { pressed: !!hold }))));
  if (edits) out.push(button('gif-edits', 'undo', t('gifAllPictures', { n: localDigits(edits) }), () => c.put({ ...c.p, cuts: [], holds: [] })));
  return out;
}

/* ---------- the crop and the turn ---------- */
const crop = (c: Ctx): Child[] => {
  const turned = (q: GifProject) => { const s = c.shape; c.put(q); if (ratioOf(s)) c.setShape(s); };
  return [choice(t('gifShape'), 'gifshape', SHAPES.map((s) => [s, s === 'whole' ? t('gifShapeWhole') : s === 'free' ? t('gifShapeFree') : h('bdi', { dir: 'ltr' }, s)]), isWhole(c.p) && c.shape !== 'free' && !ratioOf(c.shape) ? 'whole' : c.shape, (s) => c.setShape(s)),
    h('div', { class: 'gif-pair three' }, button('gif-turn', 'rotate', t('gifTurn'), () => turned(turnRight(c.p))), button('gif-mirror', 'flipH', t('gifMirror'), () => c.put(mirror(c.p)), { pressed: (sideways(c.p) ? c.p.flipV : c.p.flipH) }), button('gif-upside', 'flipV', t('gifUpside'), () => c.put(sideways(c.p) ? { ...c.p, flipH: !c.p.flipH } : { ...c.p, flipV: !c.p.flipV }), { pressed: (sideways(c.p) ? c.p.flipH : c.p.flipV) }))];
};
const motion = (c: Ctx): Child[] => [choice(t('gifSpeed'), 'gifspeed', SPEEDS.map((s) => [String(s), h('bdi', { dir: 'ltr' }, `${s}×`)]), String(c.p.speed), (s) => c.put(withSpeed(c.p, Number(s), c.phone))),
  choice<PlayMode>(t('gifWay'), 'gifway', [['forward', t('gifForward')], ['reverse', t('gifReverse')], ['pingpong', t('gifPingpong')]], c.p.play, (play) => c.put({ ...c.p, play }))];

/* ---------- what it is saved as ---------- */
const MB = 1024 * 1024; const LIMITS = [null, 5, 8, 10, 15, 25] as const; const FPS = [10, 12, 15, 20, 25, 30], WIDTHS = [240, 320, 480, 640, 800, 1080, 1280];
/** A word or a number asked for in a small sheet. */
function ask(title: string, o: { value: string; number?: boolean; unit?: string }, done: (v: string) => void): void {
  const sh = openSheet(title, t('cancel'), { stack: true }); const go = () => { const v = inp.value.trim(); if (v) { sh.close(); done(v); } }; const inp = h('input', { type: o.number ? 'number' : 'text', class: 'gif-ask', dir: o.number ? 'ltr' : 'auto', value: o.value, maxlength: '40', 'aria-label': title, ...(o.number ? { inputmode: 'decimal', min: '0.5', max: '500', step: '0.5' } : {}), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); go(); } } }) as HTMLInputElement;
  sh.body.append(h('div', { class: 'gif-askrow' }, inp, o.unit ? h('span', null, o.unit) : null)); sh.actions.append(h('button', { type: 'button', class: 'btn primary', 'data-act': 'gif-ask-ok', onclick: go }, icon('check'), h('span', null, t('save')))); inp.focus(); inp.select();
}
function look(c: Ctx): Child[] {
  const { p } = c; const all = [...PRESETS.map((x) => ({ ...x, name: t(x.id === 'chat' ? 'gifPresetChat' : x.id === 'sticker' ? 'gifPresetSticker' : 'gifPresetSharp') })), ...ownPresets()]; const cur = all.find((x) => isPreset(p, x)); const own = cur?.id.startsWith('my') ? cur : null;
  const presets = field(t('gifPresets'), h('div', { class: 'gif-chips', role: 'group', 'aria-label': t('gifPresets'), 'data-seg': 'gifpreset' }, ...all.map((x) => h('button', { type: 'button', class: 'chip', 'data-v': x.id, 'aria-pressed': String(x === cur), onclick: () => c.setLook(x.look, { limit: x.limit, format: c.films.includes(x.format) ? x.format : 'gif' }) }, h('b', { dir: 'auto' }, x.name), h('small', { dir: 'ltr' }, x.limit ? `≤ ${localDigits(x.limit / MB)} MB` : `${localDigits(x.look.width)} px`))),
    own ? h('button', { type: 'button', class: 'chip', 'data-act': 'gif-preset-drop', 'aria-label': `${t('delete')}: ${own.name}`, onclick: () => { const was = ownPresets(); setPresets(was.filter((x) => x.id !== own.id)); c.redraw(); offerUndo(t('gifPresetGone', { name: own.name }), () => { setPresets(was); c.redraw(); }); } }, icon('trash')) : cur ? null : h('button', { type: 'button', class: 'chip', 'data-act': 'gif-preset-add', onclick: () => ask(t('gifPresetAdd'), { value: '' }, (name) => { addPreset(name, c.p); c.redraw(); toast(t('gifPresetSaved', { name })); }) }, icon('plus'), t('gifPresetAdd'))));
  const other = p.limit !== null && !LIMITS.some((x) => x !== null && x * MB === p.limit); const limit = field(t('gifLimit'), h('div', { class: 'gif-chips', role: 'group', 'aria-label': t('gifLimit'), 'data-seg': 'giflimit' }, ...LIMITS.map((x) => h('button', { type: 'button', class: 'chip', 'data-v': String(x ?? 0), 'aria-pressed': String(p.limit === (x === null ? null : x * MB)), onclick: () => c.put({ ...c.p, limit: x === null ? null : x * MB }) }, x === null ? t('gifNoLimit') : h('bdi', { dir: 'ltr' }, `${localDigits(x)} MB`))),
    h('button', { type: 'button', class: 'chip', 'data-v': 'other', 'aria-pressed': String(other), onclick: () => ask(t('gifLimit'), { value: p.limit ? String(Math.round((p.limit / MB) * 10) / 10) : '', number: true, unit: 'MB' }, (v) => { const n = Number(v); if (n > 0) c.put({ ...c.p, limit: Math.round(Math.min(500, Math.max(0.2, n)) * MB) }); }) }, other ? h('bdi', { dir: 'ltr' }, `${localDigits(Math.round((p.limit! / MB) * 10) / 10)} MB`) : t('gifLimitOther'))));
  const kinds = c.films.length ? choice<Format>(t('gifFormat'), 'gifformat', [['gif', 'GIF'], ...c.films.map((f): [Format, string] => [f, f === 'webp' ? 'WebP' : 'MP4'])], p.format, (format) => c.put({ ...c.p, format })) : null; const [w, hh] = cropPx(p);
  return [presets, limit, kinds, p.format === 'gif' ? null : h('p', { class: 'hint' }, t(p.format === 'mp4' ? 'gifMp4Hint' : 'gifWebpHint')), ...gifControls(p.look, (l) => c.setLook(l), { srcW: sideways(p) ? hh : w, lift: true, fps: FPS, widths: WIDTHS, film: p.format === 'gif' ? undefined : p.format }),
    p.format === 'gif' ? h('div', { class: 'gif-engine' }, engineLine(c.maker), c.maker !== 'addon' && getSettings().capture?.gifEngine !== 'builtin' ? h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'get-gif-addon', onclick: () => c.getAddon() }, icon('download'), h('span', null, t('gifAddonGet'))) : null) : null];
}

export const TOOLS: readonly Tool[] = [
  { id: 'trim', icon: 'scissors', name: () => t('gifTrim'), panel: trim }, { id: 'crop', icon: 'aspect', name: () => t('gifCrop'), panel: crop }, { id: 'motion', icon: 'gauge', name: () => t('gifMotionTool'), panel: motion },
  { id: 'layers', icon: 'type', name: () => t('gifLayersTool'), panel: layerPanel }, { id: 'bars', icon: 'capBars', name: () => t('gifBars'), panel: barPanel }, { id: 'look', icon: 'hq', name: () => t('quality'), panel: look },
];
