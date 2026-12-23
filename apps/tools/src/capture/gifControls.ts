// Capture — the GIF controls shared by the editor's export panel, the player's Capture sheet and «frames → GIF»:
// «Quality» Smaller / Balanced / Best, then an «Advanced» fold (motion quality, lossy quality, fast, loop for ever /
// once / N times, frames a second, maximum width). Steppers, not number spinners; switches, not checkboxes.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { cleanLook, GIF_FPS, GIF_WIDTHS, type GifLook, type GifQuality } from './gifLook';
import type { GifMaker } from './gifAddon';

let advancedOpen = false;
// (A phone's build without the app's own encoder makes GIFs with ffmpeg's palette, which takes no quality, motion, lossy
// or fast: those controls are left out there rather than shown doing nothing. Asked once, when a GIF's look is drawn.)
let maker: GifMaker | null = null;
const askMaker = () => { if (maker) return; maker = 'builtin'; void import('./gifAddon').then((m) => m.engineNow()).then((e) => { maker = e; }).catch(() => undefined); };
/** The controls for one look; `set` gets the whole new look (made sane). `srcW`: widths above it are left out. */
/** `lift`: the frame rate and the size out of the fold, first («frames → GIF», where they are the main choices).
 *  `fps`, `widths`: the choices offered (the GIF section's own: with the picture's whole width when it is none of them).
 *  `film`: saved as a moving WebP or an MP4, which take the quality only. */
export function gifControls(look: GifLook, set: (l: GifLook) => void, opts: { srcW?: number; lift?: boolean; fps?: readonly number[]; widths?: readonly number[]; film?: 'webp' | 'mp4' } = {}): HTMLElement[] {
  askMaker(); const basic = maker === 'basic' && !opts.film; const plain = basic || !!opts.film;
  const put = (p: Partial<GifLook>) => set(cleanLook({ ...look, ...p }));
  const seg = <T extends string>(label: string, name: string, items: [T, string][], v: T, fn: (x: T) => void) => h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, label),
    h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': label, 'data-seg': name }, ...items.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === v), 'data-v': k, onclick: () => fn(k) }, l))));
  // (A stepper over 10–100 by tens, with «Auto» below 10: the quality's own value.)
  const pctStep = (label: string, name: string, v: number | null, fn: (x: number | null) => void, hint: string) => h('div', { class: 'row cap-steprow', 'data-step': name }, h('span', null, label, h('small', { class: 'src' }, hint)), h('div', { class: 'cap-step', dir: 'ltr' },
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capLess')} — ${label}`, disabled: v === null, onclick: () => fn(v === null || v <= 10 ? null : v - 10) }, '−'),
    h('output', { 'data-v': v === null ? 'auto' : String(v) }, v === null ? t('gifAuto') : localDigits(v)),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capMore')} — ${label}`, disabled: v === 100, onclick: () => fn(v === null ? 10 : Math.min(100, v + 10)) }, '+')));
  const full = opts.widths && opts.srcW ? Math.min(1280, Math.max(160, opts.srcW)) : 0; const widths: number[] = (opts.widths ?? GIF_WIDTHS).filter((w) => !opts.srcW || (full ? w < full * 0.95 : w <= opts.srcW)); if (full && full <= Math.max(...opts.widths!)) widths.push(full); const ws = widths.length ? widths : [GIF_WIDTHS[0]];
  const rateSize = [seg(t('cutGifFps'), 'giffps', (opts.fps ?? GIF_FPS).map((f) => [String(f), localDigits(f)] as [string, string]), String(look.fps), (v) => put({ fps: Number(v) })),
    seg(t('gifMaxWidth'), 'gifw', ws.map((w) => [String(w), localDigits(w)] as [string, string]), String(ws.includes(look.width) ? look.width : full && look.width < full ? ws.find((w) => w >= look.width) ?? full : ws[ws.length - 1]), (v) => put({ width: Number(v) }))];
  const adv = h('details', { class: 'cap-more gif-advanced', open: advancedOpen, 'data-fold': 'gif-advanced', ontoggle: (e: Event) => { advancedOpen = (e.target as HTMLDetailsElement).open; } }, h('summary', null, t('gifAdvanced')),
    ...(plain ? [] : [pctStep(t('gifMotion'), 'gifmotion', look.motion, (x) => put({ motion: x }), t('gifMotionHint')),
    pctStep(t('gifLossy'), 'giflossy', look.lossyQ, (x) => put({ lossyQ: x }), t('gifLossyHint')),
    h('label', { class: 'row switch-row' }, h('span', null, t('gifFast'), h('small', { class: 'src' }, t('gifFastHint'))), h('input', { type: 'checkbox', checked: look.fast, 'data-sw': 'giffast', onchange: (e: Event) => put({ fast: (e.target as HTMLInputElement).checked }) }))]),
    seg(t('gifLoop'), 'gifloop', [['forever', t('gifLoopForever')], ['once', t('gifLoopOnce')], ['n', t('gifLoopN')]], look.loop, (v) => put({ loop: v })),
    look.loop === 'n' ? h('div', { class: 'row cap-steprow', 'data-step': 'gifloopn' }, h('span', null, t('gifLoopTimes')), h('div', { class: 'cap-step', dir: 'ltr' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capLess')} — ${t('gifLoopTimes')}`, disabled: look.loopN <= 2, onclick: () => put({ loopN: look.loopN - 1 }) }, '−'), h('output', null, localDigits(look.loopN)),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capMore')} — ${t('gifLoopTimes')}`, disabled: look.loopN >= 20, onclick: () => put({ loopN: look.loopN + 1 }) }, '+'))) : null,
    ...(opts.lift ? [] : rateSize));
  if (opts.film === 'mp4') return [...rateSize, seg(t('quality'), 'gifq', ([['small', t('capEdQSmall')], ['balanced', t('capEdQBalanced')], ['best', t('capEdQBest')]] as [GifQuality, string][]), look.quality, (v) => put({ quality: v }))];   // (a film has no count of its own turns)
  const q = seg(t('quality'), 'gifq', ([['small', t('capEdQSmall')], ['balanced', t('capEdQBalanced')], ['best', t('capEdQBest')]] as [GifQuality, string][]), look.quality, (v) => put({ quality: v }));
  return [...(opts.lift ? rateSize : []), ...(basic ? [] : [q]), adv];
}
/** The engine line under the controls: which encoder makes the GIF here (the add-on, when it is). */
export function engineLine(engine: GifMaker): HTMLElement {
  return h('small', { class: 'src gif-engine-line', 'data-engine': engine }, engine === 'addon' ? t('gifByAddon') : engine === 'basic' ? t('gifByBasic') : t('gifByBuiltin'));
}
