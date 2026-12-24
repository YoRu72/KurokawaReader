// The reader's settings: three parts (Reading, Page, Colour), the same on a phone (a sheet) and a computer (the panel at
// the side). What is common stands first; the rest lies folded under its name. Only what works in the mode read now, and
// on this device, is shown.
import { t } from '../../i18n';
import { h, icon } from '../../ui/dom';
import { fmt } from '../../ui/valueSlider';
import { BLENDS, cropKey, MODES, readerPrefs, setReaderPrefs, setTapping, tapping, TURNS, type Own, type ReaderPrefs, type Turn } from '../../manga/readerPrefs';
import { mangaPrefs, setMangaPrefs } from '../../manga/prefs';
import { isStrip, type Mode } from '../../../../../shared/comic-ts/viewer';
import { glyph, headline, more, num, pickRow, slideRow, switchRow, type Key } from './readerUi';

export interface SettingsHost {
  mode(): Mode; setMode(m: Mode): void; own(): Own; setOwn(p: Partial<Own>): void;
  auto(): boolean; setAuto(on: boolean): void;
  /** The tap zones drawn over the page for a moment. */ showZones(): void;
  /** A phone (its keys, its rotation). */ phone: boolean;
}
export const MODE_NAME: Record<Mode, Key> = { 1: 'mrModeLtr', 2: 'mrModeRtl', 3: 'mrModeDown', 4: 'mrModeStrip', 5: 'mrModeGaps' };
export const TURN_NAME: Record<Turn, Key> = { free: 'mrTurnFree', portrait: 'mrTurnUp', landscape: 'mrTurnSide', 'portrait-lock': 'mrTurnUpLock', 'landscape-lock': 'mrTurnSideLock', 'portrait-reverse': 'mrTurnUpDown', 'landscape-reverse': 'mrTurnSideOver' };
const ZONES: Key[] = ['mrZoneUsual', 'mrZoneL', 'mrZoneCorner', 'mrZoneEdges', 'mrZoneSides'];
const KEYS: [string[], Key][] = [[['←', '→'], 'mrKeyTurn'], [['↑', '↓', 'Space'], 'mrKeyScroll'], [['Home', 'End'], 'mrKeyEnds'], [['N', 'P'], 'mrKeyChapter'], [['+', '−', '0'], 'mrKeyZoom'], [['C'], 'mrChapters'], [['S'], 'settings'], [['B'], 'mrMark'], [['F'], 'mrFullPc'], [['M'], 'mrKeyBars']];
const names = <T extends string>(m: Record<T, Key>): [T, string][] => (Object.keys(m) as T[]).map((k) => [k, t(m[k])]);
type Bools = { [K in keyof ReaderPrefs]: ReaderPrefs[K] extends boolean ? K : never }[keyof ReaderPrefs];
type Nums = { [K in keyof ReaderPrefs]: ReaderPrefs[K] extends number ? K : never }[keyof ReaderPrefs];

let tab: 'read' | 'page' | 'colour' = 'read'; const open = new Set<string>();
export function modeTiles(o: Pick<SettingsHost, 'mode' | 'setMode'>, done?: () => void): HTMLElement {
  const el = h('div', { class: 'mr-modes', role: 'radiogroup', 'aria-label': t('mrMode') }, ...MODES.map((m) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.mode() === m), 'data-mode': String(m), onclick: () => { o.setMode(m); el.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === String(m)))); done?.(); } }, glyph(`m${m}`), h('span', null, t(MODE_NAME[m]))))); return el;
}
export function settingsPanel(o: SettingsHost): HTMLElement {
  const el = h('div', { class: 'mr-set' }); const p = readerPrefs;
  const sw = (key: Bools, label: Key, note?: Key, again = false): HTMLElement => switchRow(t(label), note ? t(note) : null, p()[key], (on) => { setReaderPrefs({ [key]: on }); if (again) draw(); });
  const ask = (key: 'askSource' | 'askLang', label: Key, note: Key): HTMLElement => switchRow(t(label), t(note), mangaPrefs()[key], (on) => { setMangaPrefs({ [key]: on }); });
  const pick = <K extends keyof ReaderPrefs>(key: K, label: Key, of: [ReaderPrefs[K] & string, string][], after?: () => void): HTMLElement => pickRow(t(label), of, p()[key] as ReaderPrefs[K] & string, (v) => { setReaderPrefs({ [key]: v } as Partial<ReaderPrefs>); after?.(); });
  const pickN = (key: Nums, label: Key, of: [string, string][], after?: () => void): HTMLElement => pickRow(t(label), of, String(p()[key]), (v) => { setReaderPrefs({ [key]: Number(v) }); after?.(); });
  const slide = (key: Nums, label: Key, min: number, max: number, step: number, def: number, format: (v: number) => string): HTMLElement => slideRow({ label: t(label), min, max, step, def, value: p()[key], format, onInput: (v) => { setReaderPrefs({ [key]: v }); } });
  const fold = (id: string, label: Key, ...rows: (HTMLElement | null)[]): HTMLElement => { const d = more(t(label), open.has(id), ...rows); d.addEventListener('toggle', () => { if ((d as HTMLDetailsElement).open) open.add(id); else open.delete(id); }); return d; };

  const reading = (): (HTMLElement | null)[] => {
    const m = o.mode(), strip = isStrip(m), down = m >= 3, z = strip ? 'zonesStrip' : 'zones', inv = strip ? 'invertStrip' : 'invert', taps = tapping(strip);
    return [
      modeTiles(o, draw), h('p', { class: 'mr-kept' }, t('mrKept')),
      switchRow(t(strip ? 'mrTapMove' : 'mrTapTurn'), null, taps, (on) => { setTapping(on, strip); draw(); }), strip ? null : sw('transitions', 'mrSlide'),
      sw(cropKey(m), 'mrTrim'),
      strip ? pickN('padding', 'mrMargins', [0, 5, 10, 15, 20, 25].map((n) => [String(n), n ? fmt.pct(n) : t('mrNone')])) : null,
      strip && !o.phone ? pickN('stripMax', 'mrStripMax', [700, 900, 1100, 1400, 0].map((n) => [String(n), n ? t('mrPx', { n: num(n) }) : t('mrAllWidth')])) : null,
      m === 5 ? pickN('gap', 'mrGap', [4, 8, 16, 32, 64].map((n) => [String(n), t('mrPx', { n: num(n) })])) : null,
      strip ? null : pick('dual', 'mrTwo', names({ never: 'mrTwoNever', wide: 'mrTwoWide', always: 'mrTwoAlways' }), draw),
      strip || p().dual === 'never' ? null : switchRow(t('mrShift'), t('mrShiftNote'), o.own().shift !== true, (on) => o.setOwn({ shift: !on })),
      taps ? pickN(z, 'mrZones', ZONES.map((k, i) => [String(i), t(k)]), () => o.showZones()) : null,
      o.phone ? sw('volume', 'mrVolume2', undefined, true) : null, o.phone && p().volume ? sw('volumeSwap', 'mrVolumeSwap') : null,
      switchRow(t('mrAuto'), null, o.auto(), (on) => { o.setAuto(on); draw(); }),
      o.auto() ? slide('autoSpeed', strip ? 'mrAutoStrip' : 'mrAutoPage', 1, 30, 1, 8, (v) => t('mrSec', { n: num(v) })) : null,
      fold('on', 'mrGoingOn', ask('askSource', 'mgsAskSource', 'mgsAskHint'), ask('askLang', 'mgsAskLang', 'mgsAskLangHint'), sw('between', 'mrBetween', 'mrBetweenNote'), sw('aheadWifi', 'mrWifi', 'mrWifiNote'), sw('skipRead', 'mrSkipRead'), sw('skipOut', 'mrSkipOut', 'mrSkipOutNote')),
      fold('zones', 'mrTouch', ...(taps ? [pick(inv, 'mrZonesSwap', names({ none: 'mrSwapNo', h: 'mrSwapH', v: 'mrSwapV', both: 'mrSwapBoth' }), () => o.showZones()), h('button', { type: 'button', class: 'mr-row', onclick: () => o.showZones() }, h('span', { class: 'mr-two' }, t('mrZonesShow')), icon('eye'))] : []), strip ? sw('transitions', 'mrSlideStrip') : null, sw('longPress', 'mrLong', 'mrLongNote')),
      fold('screen', 'mrScreen',
        o.phone ? pickRow(t('mrTurnHere'), TURNS.map((x) => [x, t(TURN_NAME[x])]), o.own().turn ?? p().turn, (v) => o.setOwn({ turn: v })) : null,
        o.phone ? pick('turn', 'mrTurnAll', TURNS.map((x) => [x, t(TURN_NAME[x])])) : null,
        pickN('mode', 'mrModeAll', [['0', t('mrModeOrigin')], ...MODES.map((x): [string, string] => [String(x), t(MODE_NAME[x])])]),
        o.phone ? sw('full', 'mrFull') : null, o.phone ? sw('cutout', 'mrCutout') : null, sw('awake', 'mrAwake'), sw('number', 'mrNumber'), sw('showMode', 'mrShowMode'),
        down ? pick('rail', 'mrRail', names({ foot: 'mrRailFoot', left: 'mrLeft', right: 'mrRight' }), draw) : null,
        down && p().rail !== 'foot' ? slide('railHeight', 'mrRailHeight', 40, 100, 5, 65, fmt.pct) : null),
      o.phone ? null : fold('keys', 'mrKeys', ...KEYS.map(([k, label]) => h('div', { class: 'mr-key' }, h('span', null, t(label)), ...k.map((x) => h('kbd', null, x))))),
    ];
  };
  const page = (): (HTMLElement | null)[] => {
    const strip = isStrip(o.mode()), s = strip ? 'Strip' as const : '' as const; const k = <K extends string>(x: K): `${K}${typeof s}` => `${x}${s}`;
    return [
      ...(strip ? [sw('stripZoom', 'mrTapZoom'), sw('noZoomOut', 'mrNoOut')] : [
        pick('scale', 'mrFit', names({ fit: 'mrFitScreen', stretch: 'mrFitStretch', width: 'mrFitWidth', height: 'mrFitHeight', original: 'mrFitOwn', smart: 'mrFitSmart' })),
        pick('zoomStart', 'mrStart', names({ auto: 'mrStartAuto', left: 'mrLeft', right: 'mrRight', center: 'mrMiddle' })),
        sw('landscapeZoom', 'mrSideZoom', 'mrSideZoomNote'), sw('navPan', 'mrPan', 'mrPanNote'), sw('tapZoom', 'mrTapZoom'),
      ]),
      (strip ? p().stripZoom : p().tapZoom) ? slide('zoomMs', 'mrZoomSpeed', 0, 1000, 50, 500, (v) => (v ? t('mrMs', { n: num(v) }) : t('mrAtOnce'))) : null,
      headline(t('mrWide')), h('p', { class: 'mr-note' }, t('mrWideNote')),
      sw(k('split'), 'mrSplit', undefined, true), p()[k('split')] ? sw(k('splitInvert'), 'mrSplitSwap') : null, sw(k('rotate'), 'mrRotate', undefined, true), p()[k('rotate')] ? sw(k('rotateInvert'), 'mrRotateOther') : null,
      headline(t('mrSaved')), sw('folders', 'mrFolders', 'mrFoldersNote'),
    ];
  };
  const colour = (): (HTMLElement | null)[] => [
    h('div', { class: 'mr-field' }, h('span', null, t('mrBack')), h('div', { class: 'segmented mr-seg', role: 'group', 'aria-label': t('mrBack') }, ...names({ black: 'mrBlack', grey: 'mrGreyBg', white: 'mrWhite', auto: 'mrBgAuto' }).map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String(p().background === v), onclick: (e: Event) => { setReaderPrefs({ background: v }); (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, label)))),
    sw('bright', 'mrBright', undefined, true), p().bright ? slide('brightness', 'mrBrightness', -75, 100, 1, 0, (v) => fmt.signed(v)) : null,
    sw('grey', 'mrGrey'), sw('invertColours', 'mrInvert'),
    sw('tint', 'mrTint', undefined, true), ...(p().tint ? [
      slide('tintR', 'mrRed', 0, 255, 1, 0, fmt.plain), slide('tintG', 'mrGreen', 0, 255, 1, 0, fmt.plain), slide('tintB', 'mrBlue', 0, 255, 1, 0, fmt.plain), slide('tintA', 'mrStrength', 0, 255, 1, 0, (v) => fmt.pct(v / 2.55)),
      pick('tintBlend', 'mrBlend', BLENDS.map((b) => [b, t(({ normal: 'mrBlendNormal', multiply: 'mrBlendMultiply', screen: 'mrBlendScreen', overlay: 'mrBlendOverlay', lighten: 'mrBlendLighten', darken: 'mrBlendDarken' } as const)[b])])),
    ] : []),
    fold('ink', 'mrInk', sw('flash', 'mrFlash', 'mrFlashNote', true), ...(p().flash ? [slide('flashMs', 'mrFlashMs', 100, 1500, 100, 100, (v) => t('mrMs', { n: num(v) })), slide('flashEvery', 'mrFlashEvery', 1, 10, 1, 1, fmt.plain), pick('flashColour', 'mrFlashColour', names({ black: 'mrBlack', white: 'mrWhite', both: 'mrFlashBoth' }))] : [])),
  ];
  function draw(): void {
    const box = el.closest<HTMLElement>('.sheet-body, .mr-side-body') ?? el, y = box.scrollTop; const had = (document.activeElement as HTMLElement | null)?.closest('.mr-row')?.textContent;
    const tabs = h('div', { class: 'segmented mr-tabs', role: 'tablist' }, ...([['read', 'mrTabRead'], ['page', 'mrTabPage'], ['colour', 'mrTabColour']] as const).map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), 'aria-pressed': String(tab === id), onclick: () => { tab = id; draw(); box.scrollTop = 0; } }, t(label))));
    el.replaceChildren(tabs, h('div', { class: 'mr-rows', role: 'tabpanel' }, ...(tab === 'read' ? reading() : tab === 'page' ? page() : colour()).filter((x): x is HTMLElement => !!x))); box.scrollTop = y;
    if (had) [...el.querySelectorAll<HTMLElement>('.mr-row')].find((r) => r.textContent === had)?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
  }
  draw(); return el;
}
