// The player's preferences, in groups (Appearance, Layout, Seek bar, Gestures, Controls, Playback, Chapters, Subtitles,
// Audio, Video, Recovery & stats): one panel, shown in the player's own sheet and on the Player add-on's page in Settings.
import { DECODING_KEYS, validateMpvConf } from './mpvOptions';
import { markDecodingChanged } from './decodingState';
import { STALL_WAIT_OPTIONS } from './recovery';
import { ASPECT_PRESETS } from './picMath';
import { fontRows as subFontRows } from './subFont';
import { audioDeviceRow } from './audioDeviceRow';
import { subFpsOptions } from './subFps';
import { h, icon, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getPrefs, updatePrefs, resetPrefs, isPhone, DEFAULT_PREFS, SEEK_STEP_OPTIONS, type PlayerPrefs, type TapAction } from './prefs';
import { getSettings, updateSettings } from '../settings';
import { valueSlider, fmt as sliderFmt } from '../ui/valueSlider';
import { nativePlatform } from '../native';
import { subPrefs, setSubPrefs, type SubPrefs, type OffsetPos } from './subPrefs';
import { addableSpeed, CURATED_SLEEP } from './pc/speedMenu';
import { iconRows } from './iconRows';
import { silenceRows } from './silenceRows';
import { SILENCE_KEYS } from './silenceRules';
import { parseBlockWords } from './subLook';

type K = keyof PlayerPrefs;
export function playerPrefsPanel(onChange: (keys: K[]) => void = () => undefined): HTMLElement {
  const p = getPrefs();
  // (mpv.conf lines that load code or open a door — scripts, an IPC server, input files, yt-dlp's raw options — said
  // under the box, with lines it cannot read.)
  const confWarn = h('small', { class: 'src kt-conf-warn', role: 'status', hidden: true });
  const confCheck = (raw: string) => { const c = validateMpvConf(raw); const parts = [...(c.risky.length ? [t('ppMpvConfRisky', { keys: c.risky.join(', ') })] : []), ...(c.skipped ? [t('ppMpvConfSkipped', { n: localDigits(c.skipped) })] : [])]; confWarn.textContent = parts.join(' '); confWarn.hidden = !parts.length; };
  confCheck(p.mpvConf ?? '');
  // (S16: the sample line over the subtitle style rows, drawn again at every change — subFontPick.ts previewBox.)
  let preview: (() => void) | null = null;
  const set = (o: Partial<PlayerPrefs>) => { updatePrefs(o); if (Object.keys(o).some((k) => (DECODING_KEYS as string[]).includes(k))) markDecodingChanged(); onChange(Object.keys(o) as K[]); preview?.(); };
  const previewSlot = (): HTMLElement => { const box = h('div', { class: 'kt-subprev-slot' }); void Promise.all([import('./subFontPick'), import('./subFont')]).then(([SP, SF]) => { const b = SP.previewBox(); preview = () => b.update(getPrefs().subFont || SF.placeholderFont()); preview(); box.replaceWith(b.el); }); return box; };
  const num = (label: string, key: K, min: number, max: number, step = 1, hint?: string) => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(p[key]), style: { width: '6em' }, onchange: (e: Event) => { const v = Math.max(min, Math.min(max, Number((e.target as HTMLInputElement).value) || 0)); set({ [key]: v } as Partial<PlayerPrefs>); } }));
  // (0.26.7) A slider with its value beside its label (ui/slider.ts): a tap on the value types it, reset when changed.
  const vnum = (label: string, key: K, min: number, max: number, step: number, format: (v: number) => string, hint?: string) => valueSlider({ label, hint, min, max, step, value: Number(p[key]), def: Number(DEFAULT_PREFS[key]), format, typed: true, cls: `kt-vs-${String(key)}`, onInput: (v) => set({ [key]: v } as Partial<PlayerPrefs>) }).el;
  const sw = (label: string, key: K, hint?: string) => h('label', { class: 'row switch-row', 'data-pref': String(key) }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: !!p[key], onchange: (e: Event) => set({ [key]: (e.target as HTMLInputElement).checked } as Partial<PlayerPrefs>) }));
  const pick = <T extends string>(label: string, key: K, opts: [T, string][]) => h('div', { class: 'row' }, h('span', null, label), pickButton(label, opts, String(p[key]) as T, (v) => set({ [key]: (/^\d+$/.test(v) && typeof DEFAULT_PREFS[key] === 'number' ? Number(v) : v) } as Partial<PlayerPrefs>), t('close')));
  const colour = (label: string, key: K) => h('div', { class: 'row' }, h('span', null, label), h('input', { type: 'color', value: String(p[key]), oninput: (e: Event) => set({ [key]: (e.target as HTMLInputElement).value } as Partial<PlayerPrefs>) }));
  const langList = (label: string, hint: string, get: () => string[], put: (v: string[]) => void) => h('div', { class: 'row' }, h('span', null, label, h('small', { class: 'src' }, hint)), h('input', { type: 'text', dir: 'ltr', value: get().join(', '), placeholder: 'ar, en, ja', style: { width: '10em' }, onchange: (e: Event) => put((e.target as HTMLInputElement).value.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z]{2,3}$/.test(x))) }));
  // (A computer's speed menu: the speeds and sleep minutes the reader added to its lists, typed here too.)
  const numList = (label: string, hint: string, key: 'pcSpeeds' | 'pcSleepMins', ok: (v: number, kept: number[]) => number | null) => h('div', { class: 'row', 'data-pref': key }, h('span', null, label, h('small', { class: 'src' }, hint)),
    h('input', { type: 'text', dir: 'ltr', inputmode: 'decimal', 'aria-label': label, value: p[key].join(', '), placeholder: '—', style: { width: '10em' }, onchange: (e: Event) => {
      const kept: number[] = []; for (const x of (e.target as HTMLInputElement).value.split(/[\s,،]+/)) { const v = ok(Number(x), kept); if (x && v !== null) kept.push(v); }
      kept.sort((a, b) => a - b); (e.target as HTMLInputElement).value = kept.join(', '); set({ [key]: kept } as Partial<PlayerPrefs>); } }));
  // (A finger's vertical drags — volume on one side, brightness on the other — are the phone's; a computer has its wheel and keys.)
  const touchRows = (...r: HTMLElement[]): HTMLElement[] => (document.documentElement.classList.contains('pc') ? [] : r);
  // (Rows that only concern a phone — its system bars, its turn, its floating window, the brightness its finger sets, two
  // fingers' zoom —: not offered on a computer, where they would do nothing.)
  const phoneRows = touchRows;
  const pcRows = (...r: HTMLElement[]): HTMLElement[] => (document.documentElement.classList.contains('pc') ? r : []);
  const taps: [TapAction, string][] = [['seek', t('tapSeek')], ['subseek', t('tapSubSeek')], ['playpause', t('tapPlayPause')], ['chapter', t('tapChapter')], ['prev', t('tapPrevVideo')], ['next', t('tapNextVideo')], ['custom', t('tapCustom')], ['none', t('tapNothing')]];
  const group = (title: string, keys: K[], ...rows: HTMLElement[]) => h('details', { class: 'pp-group', 'data-g': String(keys[0]) }, h('summary', null, h('b', null, title)), ...rows,
    h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn text small', onclick: (e: Event) => {
      // (undo-redo) The group's values as they were kept: Undo puts them back, Redo resets again.
      const was = JSON.parse(JSON.stringify(Object.fromEntries(keys.map((k) => [k, getPrefs()[k]])))) as Partial<PlayerPrefs>;
      // (Only this group drawn again, where it is — in the panel, or in a sub-group of Settings → Player.)
      let shown = (e.currentTarget as HTMLElement).closest('.pp-group') as HTMLElement | null; const gk = shown?.dataset.g;
      const redraw = () => { const fresh = playerPrefsPanel(onChange).querySelector<HTMLDetailsElement>(`.pp-group[data-g="${gk}"]`); if (!fresh) return; fresh.open = true; if (shown?.isConnected) shown.replaceWith(fresh); shown = fresh; };
      const reset = () => { resetPrefs(keys); onChange(keys); redraw(); };
      reset(); offerUndo(t('groupReset', { name: title }), () => { updatePrefs(JSON.parse(JSON.stringify(was)) as Partial<PlayerPrefs>); onChange(keys); redraw(); }, reset);
    } }, t('reset'))));
  // (The bar's tools — the Layout page —: ticked on or off, moved up or down, as in the player's own sheet.)
  const TOOL_NAMES: [string, string][] = [['chapters', t('toolChaptersBookmarks')], ['speed', t('playbackSpeed')], ['decoder', t('toolDecoder')], ['rotation', t('toolScreenRotation')], ['frames', t('toolFramesAb')], ['zoom', t('toolZoom')], ['pip', t('pip')], ['aspect', t('toolAspect')], ['lock', t('lockScreen')], ['audio', t('audioTracks')], ['subs', t('navSubs')], ['chapter', t('toolCurrentChapter')], ['repeat', t('repeatMode')], ['shuffle', t('toolShuffle')], ['flipH', t('toolFlipH')], ['flipV', t('toolFlipV')], ['ab', t('toolAbLoop')], ['skip', t('toolCustomSkip')], ['background', t('backgroundPlay')], ['mini', t('mpMini')], ['ambient', t('ambientMode')], ['sleep', t('sleepTimer')], ['quality', t('toolQuality')], ['cut', t('toolCut')], ['shot', t('screenshot')], ['capture', t('capTool')], ['bookmark', t('addBookmark')], ['jump', t('jumpToTime')], ['info', t('mediaInfo')], ['stats', t('statsOverlay')], ['keys', t('shortcutsTitle')], ['copyTime', t('copyTime')], ['episodes', t('episodes')], ['streams', t('scStreams')], ['autoskip', t('toolAutoSkip')], ['cliplast', t('scClipLast')], ['silence', t('skipSilence')], ...(document.documentElement.classList.contains('pc') ? [['rtx', t('toolRtx')] as [string, string]] : [])];
  const layoutList = h('div', { class: 'dest-list pp-layout' });
  const drawLayout = () => { const bar = getPrefs().bar; const all = [...bar.map((id) => TOOL_NAMES.find((x) => x[0] === id)).filter((x): x is [string, string] => !!x), ...TOOL_NAMES.filter((x) => !bar.includes(x[0]))];
    layoutList.replaceChildren(...all.map(([id, label]) => { const on = bar.includes(id); const i = bar.indexOf(id);
      return h('div', { class: 'dest-row' + (on ? ' on' : '') }, h('input', { type: 'checkbox', checked: on, 'aria-label': label, onchange: () => { set({ bar: on ? bar.filter((y) => y !== id) : [...bar, id] }); drawLayout(); } }), h('span', { class: 'name grow' }, label),
        on ? h('button', { type: 'button', class: 'icon-btn small', 'aria-label': t('moveUp'), disabled: i <= 0, onclick: () => { const b2 = [...bar]; [b2[i - 1], b2[i]] = [b2[i], b2[i - 1]]; set({ bar: b2 }); drawLayout(); } }, '↑') : null,
        on ? h('button', { type: 'button', class: 'icon-btn small', 'aria-label': t('moveDown'), disabled: i >= bar.length - 1, onclick: () => { const b2 = [...bar]; [b2[i + 1], b2[i]] = [b2[i], b2[i + 1]]; set({ bar: b2 }); drawLayout(); } }, '↓') : null); })); };
  drawLayout();
  // (The layout groups: each tool in the bottom bar, at the top bar's end, upright only, or in the tools sheet; moved between groups and reordered.)
  const groupsList = h('div', { class: 'dest-list pp-layout-groups' });
  const drawGroups = () => {
    const P2 = getPrefs(); const groups: [string, 'bar' | 'topTools' | 'portraitTools', string[]][] = [[t('ppGroupBottom'), 'bar', P2.bar], [t('ppGroupTop'), 'topTools', P2.topTools ?? []], ...(document.documentElement.classList.contains('pc') ? [] : [[t('ppGroupPortrait'), 'portraitTools', P2.portraitTools ?? []] as [string, 'portraitTools', string[]]])];
    const placed = new Set(groups.flatMap((g) => g[2])); const rest = TOOL_NAMES.filter((x) => !placed.has(x[0]));
    const moveTo = (id: string, from: 'bar' | 'topTools' | 'portraitTools' | null, to: 'bar' | 'topTools' | 'portraitTools' | null) => { const patch: Partial<PlayerPrefs> = {}; if (from) patch[from] = (P2[from] ?? []).filter((y) => y !== id); if (to) patch[to] = [...(P2[to] ?? []).filter((y) => y !== id), id]; set(patch); drawGroups(); drawLayout(); };
    const row = (id: string, label: string, where: 'bar' | 'topTools' | 'portraitTools' | null, i: number, list: string[]) => h('div', { class: 'dest-row', draggable: 'true', ondragstart: (e: DragEvent) => { e.dataTransfer?.setData('text/kt-tool', `${id}|${where ?? ''}`); } }, h('span', { class: 'name grow' }, label),
      ...(where ? [h('button', { type: 'button', class: 'icon-btn small', 'aria-label': t('moveUp'), disabled: i <= 0, onclick: () => { const l = [...list]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; set({ [where]: l } as Partial<PlayerPrefs>); drawGroups(); drawLayout(); } }, '↑'), h('button', { type: 'button', class: 'icon-btn small', 'aria-label': t('moveDown'), disabled: i >= list.length - 1, onclick: () => { const l = [...list]; [l[i + 1], l[i]] = [l[i], l[i + 1]]; set({ [where]: l } as Partial<PlayerPrefs>); drawGroups(); drawLayout(); } }, '↓')] : []),
      pickButton(t('ppGroupWhere'), [['bar', t('ppGroupBottom')], ['topTools', t('ppGroupTop')], ...(document.documentElement.classList.contains('pc') ? [] : [['portraitTools', t('ppGroupPortrait')] as [string, string]]), ['', t('ppGroupSheet')]], (where ?? '') as 'bar', (v) => moveTo(id, where, (v || null) as 'bar' | null), t('close')));
    const section = (label: string, where: 'bar' | 'topTools' | 'portraitTools' | null, list: string[]) => h('div', { class: 'pp-layout-group', ondragover: (e: DragEvent) => e.preventDefault(), ondrop: (e: DragEvent) => { e.preventDefault(); const d = e.dataTransfer?.getData('text/kt-tool') ?? ''; const [id, from] = d.split('|'); if (id) moveTo(id, (from || null) as 'bar' | null, where); } }, h('small', { class: 'src files-drawer-label' }, label), ...list.map((id, i) => { const nm = TOOL_NAMES.find((x) => x[0] === id)?.[1] ?? id; return row(id, nm, where, i, list); }));
    groupsList.replaceChildren(...groups.map(([label, where, list]) => section(label, where, list)), section(t('ppGroupSheet'), null, rest.map((x) => x[0])));
  };
  drawGroups();
  const advisoryForget = (): HTMLElement => { const n = (() => { try { return (JSON.parse(localStorage.getItem('kt.advisory.ignored') ?? '[]') as unknown[]).length; } catch { return 0; } })();
    const b = h('button', { type: 'button', class: 'btn tonal small', disabled: !n, onclick: () => { void import('./advisory').then((a) => { a.clearIgnored(); b.disabled = true; note.textContent = t('ppAdvisoryForgetHint', { n: localDigits(0) }); }); } }, t('ppAdvisoryForget'));
    const note = h('small', { class: 'src' }, t('ppAdvisoryForgetHint', { n: localDigits(n) }));
    return h('div', { class: 'row', 'data-pref': 'advisoryForget' }, h('span', null, t('ppAdvisoryForget'), note), b); };
  const accentRow = h('div', { class: 'row' }, h('span', null, t('ppAccent'), h('small', { class: 'src' }, t('ppAccentHint'))), h('div', { class: 'row-actions pp-accent-acts' }, h('input', { type: 'color', value: p.accent || '#6750a4', oninput: (e: Event) => set({ accent: (e.target as HTMLInputElement).value }) }), h('button', { type: 'button', class: 'btn text small', onclick: () => { set({ accent: '' }); } }, t('ppAccentApp'))));
  // (The settings search: the rows whose words match are shown, their groups opened; the rest hidden.)
  const search = h('input', { type: 'search', class: 'pp-search', placeholder: t('settingsSearch'), oninput: () => { const q = search.value.trim().toLowerCase(); const panel = search.closest('.pp-panel'); if (!panel) return; for (const g of panel.querySelectorAll<HTMLDetailsElement>('.pp-group')) { let any = false; for (const row of g.querySelectorAll<HTMLElement>(':scope > .row, :scope > .switch-row, :scope > .dest-list > .dest-row, :scope > .hint')) { const hit = !q || (row.textContent ?? '').toLowerCase().includes(q); row.classList.toggle('pp-hidden', !hit); any ||= hit; } g.classList.toggle('pp-hidden', !!q && !any); if (q && any) g.open = true; } } }) as HTMLInputElement;
  return h('div', { class: 'pp-panel' }, search,
    group(t('ppAppearance'), ['accent', 'glassControls', 'reduceMotion', 'alwaysDark', 'controlsDim', 'showTitle', 'controlSize', 'showClock', 'showRemaining', 'titleScale', 'titleSeriesFirst', 'hdrBadge', 'advisoryToast'],
      accentRow, sw(t('ppGlass'), 'glassControls'), sw(t('ppReduceMotion'), 'reduceMotion'), sw(t('ppAlwaysDark'), 'alwaysDark'), num(t('ppControlsDim'), 'controlsDim', 0, 100, 5, t('ppControlsDimHint')),
      pick(t('ppControlSize'), 'controlSize', [['small', t('ppSizeSmall')], ['normal', t('ppSizeNormal')], ['large', t('ppSizeLarge')]]), sw(t('ppShowTitle'), 'showTitle'), sw(t('showClock'), 'showClock'), sw(t('showRemaining'), 'showRemaining'),
      // (look.ts: the title's size and order; a computer's HDR chip beside the quality.)
      vnum(t('ppTitleScale'), 'titleScale', 0.8, 1.6, 0.05, sliderFmt.times), ...pcRows(sw(t('ppTitleSeriesFirst'), 'titleSeriesFirst', t('ppTitleSeriesFirstHint')), sw(t('ppHdrBadge'), 'hdrBadge', t('ppHdrBadgeHint'))),
      // (advisory.ts: off unless turned on — nothing asked while off —; the titles hidden with «Not for this title» shown again.)
      sw(t('ppAdvisory'), 'advisoryToast', t('ppAdvisoryHint')), advisoryForget()),
    group(t('ppFsClock'), ['fsClock', 'fsClockStyle', 'fsClockSize', 'fsClockFormat', 'fsClockSeconds', 'fsClockEnds', 'fsClockWindowed'],
      sw(t('ppFsClock'), 'fsClock', t('ppFsClockHint')), pick(t('ppFsClockStyle'), 'fsClockStyle', [['glass', t('fscGlass')], ['minimal', t('fscMinimal')], ['solid', t('fscSolid')], ['accent', t('fscAccent')]]),
      vnum(t('ppFsClockSize'), 'fsClockSize', 11, 24, 1, sliderFmt.px), pick(t('ppFsClockFormat'), 'fsClockFormat', [['system', t('fscSystem')], ['12h', t('fsc12')], ['24h', t('fsc24')]]),
      sw(t('ppFsClockSeconds'), 'fsClockSeconds'), sw(t('ppFsClockEnds'), 'fsClockEnds', t('ppFsClockEndsHint')), sw(t('ppFsClockWindowed'), 'fsClockWindowed', t('ppFsClockWindowedHint'))),
    group(t('ppLayout'), ['bar', 'topTools', 'portraitTools', 'seekBelowButtons', 'playControls', 'showPrevNext', 'phoneLayout', 'ctlStyle'], h('p', { class: 'hint' }, t('playerLayoutHint')),
      // (C1: a layout of the reader's own — the player's «Edit layout» — wins over these lists on a phone; said, with the way back.)
      ...phoneRows(...(p.phoneLayout ? [h('div', { class: 'row pp-ownlayout' }, h('span', null, t('ppOwnLayout')), h('button', { type: 'button', class: 'btn tonal small', onclick: (e: Event) => { set({ phoneLayout: undefined, phoneLayoutKnows: undefined }); (e.currentTarget as HTMLElement).closest('.pp-ownlayout')?.remove(); } }, t('ppOwnLayoutReset')))] : [])),
      groupsList, iconRows(),
      // (C16: play, previous and next in the centre, at the start of the bottom row, or hidden; previous and next shown.)
      ...phoneRows(pick(t('ppPlayControls'), 'playControls', [['center', t('ppPlayCenter')], ['bottom', t('ppPlayBottom')], ['hidden', t('ppPlayHidden')]]), sw(t('ppShowPrevNext'), 'showPrevNext')),
      // (A computer's choice: a phone's button row is above the seek bar always, as REX Player's.)
      ...pcRows(sw(t('ppSeekBelow'), 'seekBelowButtons'))),
    group(t('setSeekBar'), ['seekStyle', 'heatmap', 'seekHeight', 'seekDot', 'seekDotShape', 'seekDotHover', 'seekColor', 'seekBuffered', 'seekBufOpacity', 'seekBounce', 'seekGlass', 'speedRemaining', 'preciseSeek', 'seekNoTap', 'seekRelative', 'seekReleaseCancel'],
      pick(t('setBarStyle'), 'seekStyle', [['thin', t('ppSeekThin')], ['thick', t('ppSeekThick')], ['rounded', t('ppSeekRounded')], ['simple', t('ppSeekSimple')], ['wave', t('ppSeekWave')]]), sw(t('heatmap'), 'heatmap', t('heatmapHint')),
      // (look.ts: the track's height and the dot's size over the style — 0 the style's own —, its shape, its colour, the loaded part.)
      vnum(t('ppSeekHeight'), 'seekHeight', 0, 14, 1, (v) => (v ? sliderFmt.px(Math.max(3, v)) : t('ppSeekAuto'))), vnum(t('ppSeekDot'), 'seekDot', 0, 64, 1, (v) => (v ? sliderFmt.px(Math.max(8, v)) : t('ppSeekAuto'))),
      pick(t('ppSeekDotShape'), 'seekDotShape', [['circle', t('dotCircle')], ['square', t('dotSquare')], ['hidden', t('dotHidden')]]), ...pcRows(sw(t('ppSeekDotHover'), 'seekDotHover')),
      h('div', { class: 'row', 'data-pref': 'seekColor' }, h('span', null, t('ppSeekColor'), h('small', { class: 'src' }, t('ppSeekColorHint'))), h('div', { class: 'row-actions pp-accent-acts' }, h('input', { type: 'color', 'aria-label': t('ppSeekColor'), value: p.seekColor || p.accent || '#6750a4', oninput: (e: Event) => set({ seekColor: (e.target as HTMLInputElement).value }) }), h('button', { type: 'button', class: 'btn text small', onclick: () => { set({ seekColor: '' }); } }, t('ppAccentApp')))),
      sw(t('ppSeekBuffered'), 'seekBuffered'), vnum(t('ppSeekBufOpacity'), 'seekBufOpacity', 5, 100, 5, sliderFmt.pct),
      sw(t('ppSeekBounce'), 'seekBounce', t('ppSeekBounceHint')), sw(t('ppSeekGlass'), 'seekGlass', t('ppSeekGlassHint')), sw(t('ppSpeedRemaining'), 'speedRemaining', t('ppSpeedRemainingHint')), sw(t('ppPreciseSeek'), 'preciseSeek', t('ppPreciseSeekHint')),
      // (A finger on the phone's bar — another player's choices —; a computer's bar seeks where it is clicked.)
      ...touchRows(sw(t('ppSeekNoTap'), 'seekNoTap', t('ppSeekNoTapHint')), sw(t('ppSeekRelative'), 'seekRelative', t('ppSeekRelativeHint')), sw(t('ppSeekCancel'), 'seekReleaseCancel', t('ppSeekCancelHint')))),
    group(t('ppGestures'), ['doubleTapSeek', 'singleTap', 'pcClick', 'pcSpeedWheel', 'tapLeft', 'tapCentre', 'tapRight', 'reverseDoubleTap', 'doubleTapArea', 'swipeSeek', 'swipeVolume', 'swipeBrightness', 'swapSides', 'swipeSensitivity', 'pinchZoom', 'longPressSpeed', 'holdSwipeSpeed', 'rememberHoldSpeed', 'fourFingerMore', 'singleTapSides', 'instantControls', 'holdSpeedOn', 'holdSpeedMemory', 'holdPill', 'dtapLook', 'dtapTime', 'subDragOn', 'subPinch', 'gesturesInPanels', 'levelBounce', 'chapterDoubleTap'],
      // (A finger's tap on a phone; a computer's click — play or pause at once by default — and the wheel over the speed button.)
      // (REX port: a tap's controls at once or after the double-tap window; one tap running the centre's action — any of
      // them —, or the sides' too.)
      ...touchRows(sw(t('ppInstantControls'), 'instantControls', t('ppInstantControlsHint')), pick(t('ppSingleTap'), 'singleTap', [['controls', t('ppSingleTapControls')], ['playpause', t('ppSingleTapAction')]]), sw(t('ppSingleTapSides'), 'singleTapSides', t('ppSingleTapSidesHint'))),
      ...pcRows(pick(t('pcClickSetting'), 'pcClick', [['playpause', t('tapPlayPause')], ['controls', t('ppSingleTapControls')]]), sw(t('pcSpeedWheelSetting'), 'pcSpeedWheel', t('pcSpeedWheelHint'))), num(t('doubleTapSeek'), 'doubleTapSeek', 3, 120), pick(t('tapLeft'), 'tapLeft', taps), pick(t('tapCentre'), 'tapCentre', taps), pick(t('tapRight'), 'tapRight', taps), h('p', { class: 'hint', 'data-pref': 'tapCustom' }, t('tapCustomHint')),
      ...touchRows(pick(t('dtapLook'), 'dtapLook', [['capsule', t('dtapCapsule')], ['oval', t('dtapOval')], ['top', t('dtapTop')]]), sw(t('dtapTime'), 'dtapTime')), ...touchRows(sw(t('reverseDoubleTap'), 'reverseDoubleTap', t('reverseDoubleTapHint'))), num(t('doubleTapArea'), 'doubleTapArea', 15, 45, 5),
      sw(t('swipeSeek'), 'swipeSeek'), num(t('swipeSensitivity'), 'swipeSensitivity', 25, 400, 25, t('swipeSensitivityHint')), ...touchRows(sw(t('swipeVolume'), 'swipeVolume'), sw(t('swipeBrightness'), 'swipeBrightness'), sw(t('swapSides'), 'swapSides', t('swapSidesHint'))), ...phoneRows(sw(t('pinchZoom'), 'pinchZoom'), sw(t('ppPanZoomed'), 'panZoomed')), sw(t('ppSubtitleSwipe'), 'subtitleSwipe', t('ppSubtitleSwipeHint')), ...phoneRows(sw(t('subDragSetting'), 'subDragOn', t('subDragSettingHint')), sw(t('subPinchSetting'), 'subPinch', t('subPinchSettingHint')), sw(t('gesturesInPanels'), 'gesturesInPanels', t('gesturesInPanelsHint'))), ...touchRows(sw(t('levelBounce'), 'levelBounce')),
      sw(t('holdSpeedOn'), 'holdSpeedOn', t('holdSpeedOnHint')), num(t('longPressSpeed'), 'longPressSpeed', 1.25, 8, 0.25), sw(t('holdSwipeSpeed'), 'holdSwipeSpeed', t('holdSwipeSpeedHint')),
      h('div', { class: 'row', 'data-pref': 'holdSpeedMemory' }, h('span', null, t('holdSpeedMemory'), h('small', { class: 'src' }, t('holdSpeedMemoryHint'))), pickButton(t('holdSpeedMemory'), [['reset', t('holdMemReset')], ['global', t('holdMemGlobal')], ['video', t('holdMemVideo')]] as ['reset' | 'global' | 'video', string][], p.holdSpeedMemory ?? 'reset', (v) => set({ holdSpeedMemory: v, rememberHoldSpeed: v === 'global' }), t('close'))),
      sw(t('holdPill'), 'holdPill', t('holdPillHint')), ...touchRows(sw(t('fourFingerMore'), 'fourFingerMore')), sw(t('ppChapterDoubleTap'), 'chapterDoubleTap', t('ppChapterDoubleTapHint'))),
    group(t('ppControls'), ['controlsTimeout', 'controlsOnPlay', 'loadingCircle', 'keyboardPauseShowsControls', 'seekStepBack', 'seekStepFwd', 'seekStepShort', 'seekStepLong', 'seekPreview', 'abMarker', 'abSeparate', 'shotOpens', 'frameSubs', 'clipSubs', 'clipLastSecs', 'skipAmount', 'skipSponsor'],
      // (A phone's wait; a computer's bars keep another player's timings — chromeVis.ts —, a play or pause by key as set.)
      ...phoneRows(num(t('controlsTimeout'), 'controlsTimeout', 1, 30, 0.5, t('secondsUnit'))), sw(t('ppControlsOnPlay'), 'controlsOnPlay', t('ppControlsOnPlayHint')), sw(t('ppLoadingCircle'), 'loadingCircle', t('ppLoadingCircleHint')), ...pcRows(sw(t('keyboardPauseShowsControls'), 'keyboardPauseShowsControls', t('keyboardPauseShowsControlsHint')),
        // (The seek buttons' steps — their menu changes them too —, the short and the long one: the arrows, Ctrl+Shift and Shift with them.)
        ...([['seekStepBack', 'ppSeekStepBack'], ['seekStepFwd', 'ppSeekStepFwd'], ['seekStepShort', 'pcxShortSeek'], ['seekStepLong', 'pcxLongSeek']] as [K, 'pcxShortSeek'][]).map(([k, l]) => pick(t(l), k, SEEK_STEP_OPTIONS.map((n) => [String(n), t('pcxNs', { n: localDigits(n) })] as [string, string])))), sw(t('seekPreview'), 'seekPreview', t('seekPreviewHint')),
      // (The floating A|B marker: on a computer by default, on a phone once switched on.)
      h('label', { class: 'row switch-row' }, h('span', null, t('abMarkerSetting'), h('small', { class: 'src' }, t('abMarkerHint'))), h('input', { type: 'checkbox', role: 'switch', 'data-pref': 'abMarker', checked: (p.abMarker ?? 'auto') === 'on' || ((p.abMarker ?? 'auto') === 'auto' && document.documentElement.classList.contains('pc')), onchange: (e: Event) => { set({ abMarker: (e.target as HTMLInputElement).checked ? 'on' : 'off' }); window.dispatchEvent(new Event('kt-abmarker')); } })),
      // (Frames and A/B are one tool; the old A/B button beside it when asked.)
      sw(t('ppAbSeparate'), 'abSeparate', t('ppAbSeparateHint')),
      // (PL1: the camera button opens the «Save frame» sheet, or straight the floating frame strip.)
      pick(t('shotOpens'), 'shotOpens', [['sheet', t('shotOpensSheet')], ['strip', t('shotOpensStrip')]]),
      // (PL1: two stored choices — a picture's and a clip's —, the strips' subtitles buttons and the sheets mirror them.)
      sw(t('picSubsSetting'), 'frameSubs'), sw(t('clipSubsSetting'), 'clipSubs'), pick(t('ppClipLast'), 'clipLastSecs', [10, 15, 20, 30, 45, 60, 90, 120].map((n) => [String(n), t('pcxNs', { n: localDigits(n) })] as [string, string])),
      num(t('skipAhead'), 'skipAmount', 5, 300, 5), pick(t('skipSponsor'), 'skipSponsor', [['button', t('autoSkipButton')], ['auto', t('autoSkipAuto')], ['off', t('autoSkipOff')]])),
    group(t('skipSilence'), [...SILENCE_KEYS], silenceRows({ changed: onChange })),
    group(t('ppPlayback'), ['resume', 'autoResumeAsk', 'autoplayOnOpen', 'keepScreenPaused', 'defaultSpeed', 'pcSpeeds', 'pcSleepMins', 'autoplayNext', 'repeat', 'closeAtEnd', 'watchedAt', 'markWatched', 'keepScreenOn', 'backgroundPlay', 'backgroundKind', 'pipOnLeave', 'pipOnBack', 'backMini', 'mediaButtons', 'mediaPrev', 'mediaPlay', 'mediaNext', 'orientation', 'autoRotateFull', 'rememberBrightness', 'startBrightness', 'pitchCorrection', 'rememberAspect', 'autoQueueFolder', 'immersive', 'confirmLeave'],
      sw(t('confirmLeaveSetting'), 'confirmLeave', t('confirmLeaveHint')), sw(t('ppRememberAspect'), 'rememberAspect'), sw(t('ppAutoQueue'), 'autoQueueFolder', t('ppAutoQueueHint')), ...phoneRows(pick(t('ppImmersive'), 'immersive', [['both', t('ppImmersiveBoth')], ['status', t('ppImmersiveStatus')], ['none', t('ppImmersiveNone')]])),
      pick(t('resumePlayback'), 'resume', [['always', t('resumeAlways')], ['ask', t('resumeAsk')], ['never', t('resumeNever')]]), sw(t('ppAutoResumeAsk'), 'autoResumeAsk', t('ppAutoResumeAskHint')), sw(t('ppAutoplayOpen'), 'autoplayOnOpen', t('ppAutoplayOpenHint')), num(t('defaultSpeed'), 'defaultSpeed', 0.25, 4, 0.05),
      ...pcRows(numList(t('pcSpeedsSetting'), t('pcSpeedsHint'), 'pcSpeeds', (v, kept) => addableSpeed(v, kept)), numList(t('pcSleepSetting'), t('pcSleepHint'), 'pcSleepMins', (v, kept) => { const m = Math.round(v); return Number.isFinite(m) && m >= 1 && m <= 1440 && !CURATED_SLEEP.includes(m) && !kept.includes(m) ? m : null; })),
      sw(t('pitchCorrection'), 'pitchCorrection'),
      sw(t('autoplayNext'), 'autoplayNext'), pick(t('repeatMode'), 'repeat', [['off', t('repeatOff')], ['all', t('repeatAll')], ['one', t('repeatOne')]]), sw(t('closeAtEnd'), 'closeAtEnd'),
      num(t('watchedAt'), 'watchedAt', 50, 100, 5), sw(t('markWatchedAuto'), 'markWatched'), sw(t('keepScreenOn'), 'keepScreenOn'), ...phoneRows(sw(t('ppKeepScreenPaused'), 'keepScreenPaused', t('ppKeepScreenPausedHint'))), sw(t('backgroundPlay'), 'backgroundPlay', t('backgroundPlayHint')),
      // (C24, REX Player's: what plays on — everything, sound files only, videos only.)
      pick(t('bgPlayKind'), 'backgroundKind', [['all', t('bgPlayKindAll')], ['audio', t('bgPlayKindAudio')], ['video', t('bgPlayKindVideo')]]),
      ...pcRows(sw(t('backCorner'), 'backMini', t('backCornerHint'))),
      ...phoneRows(sw(t('pipOnLeave'), 'pipOnLeave', t('pipOnLeaveHint')), ...(nativePlatform() === 'android' ? [sw(t('pipOnBack'), 'pipOnBack', t('pipOnBackHint'))] : []), sw(t('backMini'), 'backMini', t('backMiniHint')), sw(t('rememberBrightness'), 'rememberBrightness', t('rememberBrightnessHint')),
      // (REX port: a fixed brightness each time the player opens, when none is remembered — the phone's own window level.)
      h('div', { class: 'row', 'data-pref': 'startBrightness' }, h('span', null, t('startBrightness'), h('small', { class: 'src' }, t('startBrightnessHint'))), pickButton(t('startBrightness'), [['-1', t('startBrightnessSystem')], ...[10, 25, 50, 75, 100].map((n) => [String(n / 100), `${localDigits(n)}%`] as [string, string])], String(p.startBrightness ?? -1), (v) => set({ startBrightness: Number(v) }), t('close'))),
      // (C20, REX Player's nine: the sensor, by the video, «Smart», then each way upright and sideways.)
      pick(t('orientation'), 'orientation', [['auto', t('orientationAuto')], ['video', t('orientationVideo')], ['smart', t('orientationSmart')], ['portrait', t('orientationPortrait')], ['reversePortrait', t('orientationReversePortrait')], ['sensorPortrait', t('orientationSensorPortrait')], ['landscape', t('orientationLandscape')], ['reverseLandscape', t('orientationReverseLandscape')], ['sensor', t('orientationSensor')]])),
      // (C29, C30, G24: the headset's and Bluetooth buttons — ignored, or what previous, play and next do; a computer's
      // media keys take previous and next too.)
      ...(nativePlatform() === 'android' ? [sw(t('mediaButtons'), 'mediaButtons', t('mediaButtonsHint')), pick(t('mediaPlayKey'), 'mediaPlay', [['playpause', t('tapPlayPause')], ['none', t('tapNothing')]])] : []),
      ...(['mediaPrev', 'mediaNext'] as const).map((k) => pick(t(k === 'mediaPrev' ? 'mediaPrevKey' : 'mediaNextKey'), k, [['track', t('mediaActTrack')], ['seek', t('mediaActSeek')], ['chapter', t('tapChapter')], ['playpause', t('tapPlayPause')], ['none', t('tapNothing')]])),
      // (Phones only: a computer has no turn to follow.)
      ...(isPhone() ? [sw(t('ppAutoRotateFull'), 'autoRotateFull', t('ppAutoRotateFullHint'))] : [])),
    group(t('setChapters'), ['chapterMarks'], sw(t('ppChapterMarks'), 'chapterMarks')),
    group(t('ppSubtitles'), ['subSize', 'subColor', 'subOutline', 'subOutlineWidth', 'subBackground', 'subBgOpacity', 'subOpacity', 'subBoxColor', 'subFont', 'subBold', 'subItalic', 'subPos', 'subSpeed', 'subFps', 'subForceLtr', 'subCodepage'],
      // (A7: a phone sets the look in the player's Subtitles menu — its tabs —; here only on a computer.)
      previewSlot(),
      ...pcRows(vnum(t('subSize'), 'subSize', 40, 250, 5, sliderFmt.pct), colour(t('subColor'), 'subColor'), vnum(t('subOpacity'), 'subOpacity', 20, 100, 5, sliderFmt.pct), colour(t('subOutlineColor'), 'subOutline'), vnum(t('subOutlineWidth'), 'subOutlineWidth', 0, 8, 0.5, sliderFmt.px),
        // (The stored «none» is the outline edge — a ring round the letters, nothing at width 0.)
        pick(t('subBackground'), 'subBackground', [['none', t('psOutline')], ['shadow', t('subBgShadow')], ['box', t('subBgBox')]]), colour(t('subBoxColor'), 'subBoxColor'), vnum(t('subBgOpacity'), 'subBgOpacity', 0, 100, 5, sliderFmt.pct)),
      ...subFontRows(() => preview?.()),
      ...pcRows(sw(t('subBold'), 'subBold'), sw(t('subItalic'), 'subItalic'), vnum(t('subPosition'), 'subPos', 0, 100, 1, sliderFmt.pct)),
      num(t('subSpeed'), 'subSpeed', 0.5, 2, 0.001, t('subSpeedHint')), pick(t('subFps'), 'subFps', subFpsOptions({ none: t('subFpsNone'), auto: t('subFpsAuto') }, null)), ...pcRows(sw(t('subForceLtr'), 'subForceLtr')),
      ),
    group(t('ppAudio'), ['audioLangs', 'audioOriginal', 'audioChannels', 'volumeBoost', 'audioDevice', 'normalize', 'mono', 'balance', 'audioDelay'],
      langList(t('audioPreferredLangs'), t('audioPreferredLangsHint'), () => getPrefs().audioLangs, (v) => set({ audioLangs: v })), sw(t('audioOriginal'), 'audioOriginal', t('audioOriginalHint')), pick(t('audioChannels'), 'audioChannels', [['auto', t('audioChannelsAuto')], ['all', t('audioChannelsAll')], ['stereo', t('audioChannelsStereo')], ['mono', t('audioChannelsMono')], ['swap', t('audioChannelsSwap')]]),
      num(t('volumeBoost'), 'volumeBoost', 0, nativePlatform() === 'desktop' ? 500 : nativePlatform() === 'android' ? 200 : 100, 10), ...(nativePlatform() === 'desktop' ? [audioDeviceRow()] : []), sw(t('normalizeAudio'), 'normalize', t('normalizeAudioHint')), sw(t('monoAudio'), 'mono'), num(t('audioBalance'), 'balance', -100, 100, 5, t('audioBalanceHint')), num(t('audioDelay'), 'audioDelay', nativePlatform() === 'web' ? 0 : -5, 5, 0.05, t('audioDelayHint'))),
    ...(nativePlatform() === 'android' ? [group(t('toolDecoder'), ['hwdec', 'gpuNext'],
      pick(t('toolDecoder'), 'hwdec', [['hw', t('decoderHw')], ['direct', t('decoderDirect')], ['sw', t('decoderSoftware')]]), sw(t('decoderGpuNext'), 'gpuNext', t('decoderGpuNextHint')),
      h('label', { class: 'field' }, h('span', null, t('ppMpvConf'), h('small', { class: 'src' }, t('ppMpvConfHint'))), h('textarea', { rows: 4, dir: 'ltr', spellcheck: 'false', placeholder: 'cache-secs=60\nsub-ass-override=force', oninput: (e: Event) => confCheck((e.target as HTMLTextAreaElement).value), onchange: (e: Event) => set({ mpvConf: (e.target as HTMLTextAreaElement).value }) }, p.mpvConf ?? ''), confWarn))] : []),
    group(t('ppVideo'), ['aspect', 'ambient'],
      pick(t('defaultAspect'), 'aspect', (['fit', 'fill', 'stretch', ...ASPECT_PRESETS, ...(getPrefs().customAspects ?? [])] as PlayerPrefs['aspect'][]).map((a) => [a, a === 'fit' ? t('aspectFit') : a === 'fill' ? t('aspectFill') : a === 'stretch' ? t('aspectStretch') : localDigits(a)] as [string, string])),
      sw(t('ambientMode'), 'ambient', t('ambientModeHint'))),
    group(t('setRecoveryStats'), ['recoverBlack', 'recoverStuck', 'statsAtOpen', 'statsPage', 'stallWait', 'streamCheck', 'stubCheck'],
      sw(t('recoverBlackSetting'), 'recoverBlack', t('recoverBlackHint')), sw(t('recoverStuckSetting'), 'recoverStuck', t('recoverStuckHint')),
      // (The statistics page shown as each video opens — off, or one of the overlay's pages, stats.ts.)
      h('div', { class: 'row', 'data-pref': 'statsPage' }, h('span', null, t('statsPageSetting'), h('small', { class: 'src' }, t('statsPageHint'))), pickButton(t('statsPageSetting'), ([['off', t('statsPageOff')], ...(['overview', 'frames', 'cache', 'keys', 'tracks', 'system'] as const).map((x) => [x, t(`statsPage${x[0].toUpperCase()}${x.slice(1)}` as 'statsPageOverview')])] as [string, string][]), p.statsAtOpen ? p.statsPage : 'off', (v) => set(v === 'off' ? { statsAtOpen: false } : { statsAtOpen: true, statsPage: v as PlayerPrefs['statsPage'] }), t('close'))),
      h('div', { 'data-pref': 'stallWait' }, pick(t('stallWaitSetting'), 'stallWait', STALL_WAIT_OPTIONS.map((n) => [String(n), n ? t('stallWaitSec', { n: localDigits(n) }) : t('stallWaitAuto')] as [string, string]))),
      sw(t('streamCheckSetting'), 'streamCheck', t('streamCheckHint')), sw(t('stubCheckSetting'), 'stubCheck', t('stubCheckHint'))),
  );
}

/** (S11) Settings → Player → Subtitles, as Harbor's subtitle pages: «Dual subtitles», «Choosing a track», «Turning them
 *  on», sound descriptions, styled (ASS) subtitles, the sync indicator, auto-sync and «Reset subtitle style» (the style
 *  rows themselves are the group above). The languages and the automatic search are the Subtitles card's (one place
 *  each). The same values as the computer's subtitle panel and the phone's menu. */
export function subtitleSections(): HTMLElement {
  const sp = subPrefs();
  const sw = (label: string, hint: string, on: boolean, put: (v: boolean) => void, key: string) => h('label', { class: 'row switch-row', 'data-pref': key }, h('span', null, label, h('small', { class: 'src' }, hint)), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => put((e.target as HTMLInputElement).checked) }));
  const pill = (o: Partial<SubPrefs['offsetPill']>) => setSubPrefs({ offsetPill: { ...subPrefs().offsetPill, ...o } });
  const POS: OffsetPos[] = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
  const lazy = (cls: string, mk: () => Promise<HTMLElement>) => { const box = h('div', { class: cls }); void mk().then((el) => box.replaceWith(el)); return box; };
  const section = (key: string, title: string, hint: string | null, ...rows: Node[]) => h('section', { class: 'kt-subsec', 'data-sec': key }, h('h4', { class: 'kt-subsec-head' }, title), ...(hint ? [h('p', { class: 'hint' }, hint)] : []), ...rows);
  // (S14, Harbor's «Never auto-select tracks containing»: words, commas between; shared with the audio track's own pick.)
  const blockRow = (): HTMLElement => {
    const chips = h('div', { class: 'chips kt-blockwords-chips', dir: 'auto' }); const draw = () => chips.replaceChildren(...getPrefs().trackBlockWords.map((w) => h('span', { class: 'chip', dir: 'auto' }, w)));
    const inp = h('input', { type: 'text', class: 'kt-blockwords', dir: 'auto', 'aria-label': t('subBlockWords'), placeholder: t('subBlockWordsPh'), value: getPrefs().trackBlockWords.join(', '), oninput: () => { updatePrefs({ trackBlockWords: parseBlockWords(inp.value) }); draw(); } }) as HTMLInputElement;
    draw(); return h('label', { class: 'field kt-blockwords-row', 'data-pref': 'trackBlockWords' }, h('span', null, t('subBlockWords'), h('small', { class: 'src' }, t('subBlockWordsHint'))), inp, chips);
  };
  // («Reset subtitle style»: the look back to the defaults — never the font choice, which is the reader's own.)
  const reset = h('button', { type: 'button', class: 'btn tonal small kt-subreset', 'data-act': 'sub-reset', onclick: () => {
    const keys: (keyof PlayerPrefs)[] = ['subSize', 'subColor', 'subOutline', 'subOutlineWidth', 'subBackground', 'subBgOpacity', 'subOpacity', 'subBoxColor', 'subBold', 'subItalic', 'subPos'];
    const was = { p: Object.fromEntries(keys.map((k) => [k, getPrefs()[k]])) as Partial<PlayerPrefs>, s: { align: subPrefs().align, spacing: subPrefs().spacing, assMode: subPrefs().assMode, assNormalize: subPrefs().assNormalize } };
    const put = (p: Partial<PlayerPrefs>, s: Partial<SubPrefs>) => { updatePrefs(p); setSubPrefs(s); window.dispatchEvent(new Event('kt-subsprefs')); };
    resetPrefs(keys); setSubPrefs({ align: 'center', spacing: 0, assMode: 'no', assNormalize: false }); window.dispatchEvent(new Event('kt-subsprefs'));
    offerUndo(t('subResetDone'), () => put(was.p, was.s), () => { resetPrefs(keys); put({}, { align: 'center', spacing: 0, assMode: 'no', assNormalize: false }); });
  } }, icon('undo'), t('subResetStyle'));
  return h('div', { class: 'pp-panel pp-part pp-flat kt-subchoice-rows' }, h('details', { class: 'pp-group', open: true }, h('summary', null, h('b', null, t('dualTitle'))),
    lazy('kt-dual-slot', async () => (await import('./dualRows')).dualRows()),
    section('choosing', t('subChoosing'), t('subChoosingHint'),
      sw(t('subPreferEmbedded'), t('subPreferEmbeddedHint'), sp.preferEmbedded, (v) => setSubPrefs({ preferEmbedded: v }), 'preferEmbedded'),
      sw(t('subForcedNative'), t('subForcedNativeHint'), sp.forcedWhenNativeAudio, (v) => setSubPrefs({ forcedWhenNativeAudio: v }), 'forcedWhenNativeAudio'),
      sw(t('subAutoUpgrade'), t('subAutoUpgradeHint'), sp.autoUpgrade, (v) => setSubPrefs({ autoUpgrade: v }), 'autoUpgrade'), blockRow()),
    section('turning', t('subTurningOn'), t('subTurningOnHint'),
      sw(t('subStartOff'), t('subStartOffHint'), sp.startOff, (v) => setSubPrefs({ startOff: v }), 'startOff'),
      sw(t('subIndicator'), t('subIndicatorHint'), getPrefs().subIndicator !== false, (v) => { updatePrefs({ subIndicator: v }); window.dispatchEvent(new Event('kt-subsprefs')); }, 'subIndicator'),
      sw(t('subShowInPip'), t('subShowInPipHint'), getPrefs().subShowInPip !== false, (v) => updatePrefs({ subShowInPip: v }), 'subShowInPip')),
    section('sdh', t('subSdhTitle'), null, sw(t('subHideSdh'), t('subHideSdhHint'), sp.hideSdh, (v) => { setSubPrefs({ hideSdh: v }); window.dispatchEvent(new Event('kt-subsprefs')); }, 'hideSdh')),
    lazy('kt-assmode-slot', async () => (await import('./assModeRows')).assModeRows({ normalize: true })),
    section('pill', t('psPill'), null,
      sw(t('psPillOn'), t('psPillHint'), sp.offsetPill.on, (v) => pill({ on: v }), 'offsetPill'),
      h('div', { class: 'row' }, h('span', null, t('psPillWhere')), pickButton(t('psPillWhere'), POS.map((x) => [x, t(`psPos_${x.replace('-', '_')}` as 'psPos_top')] as [OffsetPos, string]), sp.offsetPill.pos, (v) => pill({ pos: v }), t('close'))),
      h('div', { class: 'row' }, h('span', null, t('psPillSize')), pickButton(t('psPillSize'), [['small', t('psSmall')], ['medium', t('psMedium')], ['large', t('psLarge')]] as ['small' | 'medium' | 'large', string][], sp.offsetPill.size, (v) => pill({ size: v }), t('close')))),
    lazy('kt-autosync-slot', async () => (await import('./autoSyncRows')).autoSyncRows()),
    section('reset', t('subResetStyle'), t('subResetHint'), h('div', { class: 'row-actions' }, reset))));
}
