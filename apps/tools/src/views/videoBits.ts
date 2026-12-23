// What the parts of the video sheet share: the choices being made, and the few controls all of them are built from (a row
// of chips, a switch, a line that folds open, a round tick).
import { h, icon } from '../ui/dom';
import { t, countVideos, formatBytes, getLang, localDigits } from '../i18n';
import type { VideoOptions } from '../downloads/videoArgs';
import type { Part, Segment } from '../downloads/videoCut';
import type { Big, BigPicks, Size } from '../video/bigPicks';
import type { DeviceVideo } from '../downloads/formatPick';
import type { PageInfo, VideoInfo } from '../video/ytdlp';
import type { VideoList } from './videoList';

export interface Cut { how: 'whole' | 'part' | 'marks'; parts: { start: number; end: number }[]; at: number; exact: boolean; marks: Set<number>; match: string; /** SponsorBlock's answer for this video: asked for when its choice is on. */ found?: Segment[] | 'asking' | 'failed' }
export interface VideoState {
  info: PageInfo; o: VideoOptions; ff: boolean; device: DeviceVideo | null;
  /** A single video's big choices, and the one chosen; none for a list. */
  big: BigPicks | null; pick: Big | null;
  cut: Cut; bilingual: boolean; list: VideoList | null;
  /** The parts to download, when it is not the whole video. */
  parts(): Part[];
  /** Something changed: the values, the size and the button said anew; `redraw` draws the open parts again too. */
  change(): void; redraw(): void;
}
/** «95+ videos» while the list is not read to its end. */
export const videosPlus = (n: number, more: boolean): string => (more ? countVideos(n).replace(/[\d٠-٩]+(?=\D*$)/, (x) => `${x}+`) : countVideos(n));
export const videoOf = (s: VideoState): VideoInfo | null => (s.info.kind === 'video' && !s.list ? s.info : null);

export const isPc = (): boolean => document.documentElement.classList.contains('pc');
export const sizeWords = (s: Size | null | undefined): string => (!s ? '' : s.about ? t('vcApprox', { size: formatBytes(s.bytes) }) : formatBytes(s.bytes));
/** 20251203 → «3 Dec 2025». */
export function dayWords(d: string | number | undefined): string {
  const m = typeof d === 'string' ? /^(\d{4})(\d\d)(\d\d)$/.exec(d) : null; const at = typeof d === 'number' ? new Date(d) : m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  if (!at || Number.isNaN(at.getTime())) return ''; const l = getLang(); try { return localDigits(new Intl.DateTimeFormat(l === 'ar' ? 'ar-u-nu-latn' : l, { day: 'numeric', month: 'short', year: 'numeric' }).format(at)); } catch { return ''; }
}

type Kid = Node | null | false | undefined;
export const kids = (xs: Kid[]): Node[] => xs.filter((x): x is Node => !!x);
/** `k` names a control, so the focus finds it again after the sheet is drawn anew. */
export const chip = (label: string, on: boolean, onclick: () => void, o: { k?: string; sub?: string; ic?: string; cls?: string; title?: string } = {}): HTMLElement =>
  h('button', { type: 'button', class: `vp-chip${on ? ' on' : ''}${o.cls ? ` ${o.cls}` : ''}`, 'aria-pressed': String(on), 'data-k': o.k ?? `chip:${label}`, title: o.title, onclick }, o.ic ? icon(o.ic) : null, h('span', { dir: 'auto' }, label), o.sub ? h('small', null, o.sub) : null);
export const chips = (label: string, ...xs: Kid[]): HTMLElement => h('div', { class: 'vp-chips', role: 'group', 'aria-label': label }, ...kids(xs));
export const block = (label: string, ...xs: Kid[]): HTMLElement => h('div', { class: 'vp-block' }, h('h4', null, label), ...kids(xs));
export const note = (text: string, cls = ''): HTMLElement => h('p', { class: `vp-note${cls ? ` ${cls}` : ''}` }, text);
export const sw = (label: string, on: boolean, set: (v: boolean) => void, hint?: string, k?: string): HTMLElement =>
  h('label', { class: 'switch-row vp-switch' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, 'data-k': k ?? `sw:${label}`, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
export const tick = (): HTMLElement => h('span', { class: 'vp-tick', 'aria-hidden': 'true' }, icon('check'));

export interface Fold { key: string; ic: string; title: string; value: () => string; body: () => Kid[] }
/** Lines that fold open, one at a time; only the open one is drawn. */
export function folds(xs: Fold[], open: string | null, toggle: (key: string | null) => void): HTMLElement[] {
  return xs.map((f) => h('section', { class: `vp-fold${open === f.key ? ' open' : ''}`, 'data-fold': f.key },
    h('button', { type: 'button', class: 'vp-fold-head', 'aria-expanded': String(open === f.key), 'data-k': `fold:${f.key}`, onclick: () => toggle(open === f.key ? null : f.key) }, icon(f.ic), h('span', { class: 'vp-fold-text' }, h('b', null, f.title), h('small', { dir: 'auto', 'data-value': '' }, f.value())), icon('chevronDown')),
    open === f.key ? h('div', { class: 'vp-fold-body' }, ...kids(f.body())) : null));
}
