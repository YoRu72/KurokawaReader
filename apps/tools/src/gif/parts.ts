// GIF — the small controls the tools are made of, and what a tool is given (Ctx): the project, what is at hand, and
// the ways to change it. Every control carries a name (data-seg, data-step, data-act), so the focus is found again when
// a panel is drawn anew (keyOf).
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import type { GifMaker } from '../capture/gifAddon';
import type { GifLook } from '../capture/gifLook';
import { fmt, valueSlider } from '../ui/valueSlider';
import type { Lines } from './cues';
import { COLOURS, type Layer, type LayerKind } from './layers';
import type { Loop } from './loop';
import type { Format, GifProject, Shape } from './project';
import { momentLabel } from './strip';

export type Child = Node | string | null;
/** How a change is told: `quiet` — a hand still moves it, the panels are not drawn again under it; `kind` — changes of
 *  one kind close to each other are one step to undo; `held` — however long the hand rests on the way. */
export interface PutHow { quiet?: boolean; kind?: string; held?: boolean }
export interface Ctx {
  readonly p: GifProject; readonly phone: boolean; /** Three columns: the layers have one of their own. */ readonly wide: boolean;
  readonly shape: Shape; readonly maker: GifMaker; /** What can be saved here besides a GIF. */ readonly films: Format[];
  /** The source's moment on the screen, and its picture's number on the way forward. */ readonly moment: number; readonly at: number;
  /** The layer at hand. */ readonly sel: Layer | null; readonly loops: Loop[] | 'busy' | null; readonly lines: Lines; readonly busy: string;
  put(p: GifProject, how?: PutHow): void; redraw(): void; getAddon(): void; setShape(s: Shape): void; /** The look (kept as the last one chosen), and what changes with it. */ setLook(l: GifLook, also?: Partial<GifProject>): void;
  pick(id: string | null): void; /** One layer changed. */ change(l: Layer, how?: PutHow): void; add(l: Layer): void; remove(id: string): void; copy(id: string): void; move(id: string, by: 1 | -1): void;
  addPicture(): void; addLines(all: boolean): void; chooseLines(): void; findLoops(): void; /** The chosen pictures put in order. */ reorder(): void;
}

/** A length in seconds as the reader's language writes it, kept whole whichever way the line runs. */
export const seconds = (v: string | number): string => `\u2068${t('secShort', { n: localDigits(v) })}\u2069`;
export const field = (label: string, ...kids: Child[]): HTMLElement => h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, label), ...kids);
export function choice<T extends string>(label: string, id: string, items: [T, Child, string?][], v: T | null, set: (x: T) => void, bare = false): HTMLElement {
  const row = h('div', { class: 'segmented', role: 'group', 'aria-label': label, 'data-seg': id }, ...items.map(([k, l, name]) => h('button', { type: 'button', 'data-v': k, 'aria-pressed': String(k === v), ...(name ? { 'aria-label': name, title: name } : {}), onclick: () => set(k) }, l))); return bare ? row : field(label, row);
}
/** A moment with a step back and a step on, and (`here`) set to the one on the screen. `none`: what an open end is called. */
export function stepper(label: string, id: string, v: number | null, step: number, set: (x: number) => void, o: { here?: number; none?: string; or?: number; show?: (v: number) => string } = {}): HTMLElement {
  const b = (d: number, sign: string, name: string) => h('button', { type: 'button', class: 'icon-btn', 'data-v': d < 0 ? 'less' : 'more', 'aria-label': `${name} — ${label}`, onclick: () => set((v ?? o.or ?? 0) + d * step) }, sign);
  return h('div', { class: 'row cap-steprow', 'data-step': id }, h('span', null, label), h('div', { class: 'cap-step', dir: 'ltr' }, b(-1, '−', t('capLess')), h('output', null, v === null ? o.none ?? '' : o.show ? o.show(v) : momentLabel(v, true)), b(1, '+', t('capMore')),
    o.here === undefined ? null : h('button', { type: 'button', class: 'icon-btn', 'data-v': 'here', 'aria-label': `${t('gifHere')} — ${label}`, title: t('gifHere'), onclick: () => set(o.here!) }, icon('target'))));
}
export const onOff = (label: string, id: string, v: boolean, set: (on: boolean) => void, hint = ''): HTMLElement => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: v, 'data-act': id, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
export const button = (act: string, glyph: string, label: string, fn: () => void, o: { pressed?: boolean; disabled?: boolean; cls?: string } = {}): HTMLElement => h('button', { type: 'button', class: `btn tonal ${o.cls ?? ''}`, 'data-act': act, disabled: !!o.disabled, ...(o.pressed === undefined ? {} : { 'aria-pressed': String(o.pressed) }), onclick: fn }, icon(glyph), h('span', null, label));
/** A slider with its value beside it; `v` in the unit shown. */
export function slide(c: Ctx, label: string, id: string, v: number, lo: number, hi: number, set: (v: number, how: PutHow) => void, o: { format?: (v: number) => string; step?: number; def?: number } = {}): HTMLElement {
  const s = valueSlider({ label, min: lo, max: hi, step: o.step ?? 1, value: v, def: o.def, format: o.format ?? fmt.pct, onInput: (x) => set(x, { quiet: true, held: true, kind: id }), onChange: (x) => { set(x, { quiet: true, held: true, kind: id }); c.put(c.p); } }); s.input.dataset.act = id; return s.el;
}
/** A row of colours, the person's own at its end. `none`: a first choice without any. */
export function colours(c: Ctx, label: string, id: string, v: string | null, set: (x: string | null, how?: PutHow) => void, none?: string): HTMLElement {
  const own = v !== null && !(COLOURS as readonly string[]).includes(v); const one = (k: string, cls: string, name: string, fill: string | null, kid: Child) => h('button', { type: 'button', class: `gif-sw ${cls}`, 'data-v': k, 'aria-pressed': String(k === (v ?? 'none')), 'aria-label': name, title: name, ...(fill ? { style: { '--sw': fill } } : {}), onclick: () => set(k === 'none' ? null : k) }, kid);
  const any = h('input', { type: 'color', value: v ?? '#ffffff', 'aria-label': t('gifOwnColour'), 'data-act': `${id}-own`, oninput: () => set(any.value, { quiet: true, held: true, kind: id }), onchange: () => c.put(c.p) }) as HTMLInputElement;
  return field(label, h('div', { class: 'gif-swatches', role: 'group', 'aria-label': label, 'data-seg': id }, none ? one('none', 'none', none, null, icon('close')) : null, ...COLOURS.map((k) => one(k, '', t('gifColourN', { c: k }), k, null)), h('label', { class: 'gif-sw own' + (own ? ' on' : ''), title: t('gifOwnColour'), ...(own ? { style: { '--sw': v } } : {}) }, icon('pencil'), any)));
}

/** The control that had the focus, to be found again in the panel drawn anew. */
export function keyOf(x: HTMLElement): string {
  if (x.dataset.act) return `[data-act="${x.dataset.act}"]`; const g = x.closest<HTMLElement>('[data-seg], [data-step], [data-layer]'); const v = x.dataset.v ? ` [data-v="${CSS.escape(x.dataset.v)}"]` : ''; if (!g) return '';
  return g.dataset.seg ? `[data-seg="${g.dataset.seg}"]${v}` : g.dataset.step ? `[data-step="${g.dataset.step}"]${v}` : `[data-layer="${g.dataset.layer}"]`;
}

/* ---------- what a layer is called ---------- */
export const KIND_ICON: Record<LayerKind, string> = { text: 'type', emoji: 'smile', shape: 'shapes', picture: 'picture' };
export const kindName = (k: LayerKind): string => t(k === 'text' ? 'gifText' : k === 'emoji' ? 'gifEmoji' : k === 'shape' ? 'gifShapeLayer' : 'gifPicture');
export const shapeName = (s: string): string => t(s === 'rect' ? 'gifRect' : s === 'round' ? 'gifRound' : s === 'oval' ? 'gifOval' : s === 'line' ? 'gifLine' : 'gifArrow');
export const layerName = (l: Layer): string => (l.kind === 'text' ? l.text.replace(/\s+/g, ' ').trim().slice(0, 60) || t('gifText') : l.kind === 'emoji' ? `${l.text}` : l.kind === 'shape' ? shapeName(l.shape) : t('gifPicture'));
/** From when to when, in words. */
export const spanLabel = (l: Layer): string => (l.from === null && l.to === null ? t('gifAllAlong') : `${l.from === null ? '' : momentLabel(l.from)} – ${l.to === null ? '' : momentLabel(l.to)}`);
