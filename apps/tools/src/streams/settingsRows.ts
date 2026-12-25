// Settings → Streaming: picking a stream by itself (the mode, where from, a pattern with its presets, how long to
// wait), the last link and the release group reused, the next episode's streams early, cached torrents through
// debrid, trying the next stream when one does not start; and what the stream list keeps of each source (order,
// lowest quality, how many, size, codecs).
import { h, pickButton } from '../ui/dom';
import { favouritesRow } from '../views/favouritesSheet';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { providers } from '../anime/providers';
import { pickPrefs, regexProblem, REGEX_PRESETS, TIMEOUT_STEPS, CACHE_HOURS, UNLIMITED, BANDWIDTH_STEPS, type PickPrefs } from './pick';
import { normalizeChoice, QUALITY_STEPS, RESULT_STEPS, PER_RES_STEPS, TIMEOUT_SEC_STEPS, type ChoicePrefs } from './filters';
import { deadCount, clearDead } from './dead';
import type { StreamMode } from './mode';

type Kit = { row: (label: string, control: Node, hint?: string) => HTMLElement; toggle: (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => HTMLElement; rerender: () => void };
const setPick = (o: Partial<PickPrefs>) => updateSettings({ streamPick: { ...pickPrefs(), ...o } });
const setChoice = (o: Partial<ChoicePrefs>) => updateSettings({ streamChoice: { ...normalizeChoice(getSettings().streamChoice), ...o } });
const regexWhy = (k: ReturnType<typeof regexProblem>) => (k === 'long' ? t('streamRegexLong') : k === 'complex' ? t('streamRegexSlow') : k === 'invalid' ? t('streamRegexBad') : k === 'empty' ? t('streamRegexEmpty') : '');

export function streamPickRows({ row, toggle, rerender }: Kit): HTMLElement[] {
  const p = pickPrefs(); const c = normalizeChoice(getSettings().streamChoice); const out: HTMLElement[] = [];
  const pick = <T extends string>(label: string, opts: [T, string][], v: T, set: (x: T) => void, hint?: string) => row(label, pickButton(label, opts, v, (x) => { set(x); rerender(); }, t('close')), hint);
  const secs = (n: number) => (n === 0 ? t('streamWaitNow') : n >= UNLIMITED ? t('streamWaitAll') : t('secShort', { n: localDigits(n) }));
  out.push(h('h4', null, t('streamPickTitle')), h('p', { class: 'hint' }, t('streamPickHint')),
    pick(t('streamPickMode'), [['MANUAL', t('streamModeManual')], ['FIRST_STREAM', t('streamModeFirst')], ['REGEX_MATCH', t('streamModeRegex')], ['BEST', t('streamModeBest')]], p.streamAutoPlayMode, (v) => setPick({ streamAutoPlayMode: v }), p.streamAutoPlayMode === 'BEST' ? t('streamModeBestHint') : undefined));
  if (p.streamAutoPlayMode === 'REGEX_MATCH') {
    const err = h('small', { class: 'field-error stream-regex-error', role: 'alert' });
    const input = h('input', { type: 'text', dir: 'ltr', spellcheck: 'false', autocapitalize: 'off', class: 'stream-regex', value: p.streamAutoPlayRegex, maxlength: '400',
      oninput: () => { const why = regexWhy(regexProblem(input.value)); err.textContent = why; input.setAttribute('aria-invalid', String(!!why)); },
      onchange: () => { if (!regexProblem(input.value)) setPick({ streamAutoPlayRegex: input.value.trim() }); } }) as HTMLInputElement;
    err.textContent = p.streamAutoPlayRegex ? regexWhy(regexProblem(p.streamAutoPlayRegex)) : '';
    const presets = h('div', { class: 'chip-row wrap stream-presets' }, ...REGEX_PRESETS.map((x) => h('button', { type: 'button', class: 'chip small' + (p.streamAutoPlayRegex === x.pattern ? ' on' : ''), onclick: () => { setPick({ streamAutoPlayRegex: x.pattern }); rerender(); } }, x.key ? t(x.key as 'streamPresetDual') : x.label)));
    out.push(h('label', { class: 'field' }, h('span', null, t('streamRegex')), h('small', { class: 'src' }, t('streamRegexHint')), input, err), h('span', { class: 'label' }, t('streamRegexPresets')), presets);
  }
  if (p.streamAutoPlayMode !== 'MANUAL') {
    out.push(pick(t('streamPickFrom'), [['ALL_SOURCES', t('pluginScopeAll')], ['INSTALLED_ADDONS_ONLY', t('pluginScopeAddons')], ['ENABLED_PLUGINS_ONLY', t('pluginScopePlugins')]], p.streamAutoPlaySource, (v) => setPick({ streamAutoPlaySource: v })));
    // (Which add-ons and plugins may be picked from: none ticked means all of them.)
    const box = h('div', { class: 'stream-pick-names' }); out.push(box);
    void providers().then((ps) => {
      const names = (kind: 'addon' | 'plugin') => [...new Set(ps.filter((x) => x.enabled && x.manifestEnabled !== false && (kind === 'plugin' ? x.format === 'plugin' : x.format !== 'plugin' && x.role !== 'stream')).map((x) => x.name))];
      const multi = (label: string, all: string[], on: string[], set: (v: string[]) => void): HTMLElement | null => { if (!all.length) return null; const chips = h('div', { class: 'chip-row wrap' }); const draw = () => chips.replaceChildren(...all.map((n) => h('button', { type: 'button', class: 'chip small' + (on.includes(n) ? ' on' : ''), 'aria-pressed': String(on.includes(n)), onclick: () => { on = on.includes(n) ? on.filter((x) => x !== n) : [...on, n]; set(on); draw(); } }, n))); draw(); return h('div', null, h('span', { class: 'label' }, label), h('small', { class: 'src' }, t('streamPickAnyHint')), chips); };
      box.replaceChildren(...[multi(t('streamPickAddons'), names('addon'), p.streamAutoPlaySelectedAddons, (v) => setPick({ streamAutoPlaySelectedAddons: v })), multi(t('streamPickPlugins'), names('plugin'), p.streamAutoPlaySelectedPlugins, (v) => setPick({ streamAutoPlaySelectedPlugins: v }))].filter((x): x is HTMLElement => !!x));
    }).catch(() => undefined);
    out.push(pick(t('streamWait'), TIMEOUT_STEPS.map((n) => [String(n), secs(n)] as [string, string]), String(p.streamAutoPlayTimeoutSeconds), (v) => setPick({ streamAutoPlayTimeoutSeconds: Number(v) }), t('streamWaitHint')));
    out.push(toggle(t('streamFallback'), p.streamAutoPlayFallbackOnFailure, (v) => { setPick({ streamAutoPlayFallbackOnFailure: v }); rerender(); }, t('streamFallbackHint')));
    if (p.streamAutoPlayFallbackOnFailure) out.push(
      pick(t('streamFallbackMax'), Array.from({ length: 10 }, (_, i) => [String(i + 1), localDigits(i + 1)] as [string, string]), String(p.streamAutoPlayFallbackMaxSources), (v) => setPick({ streamAutoPlayFallbackMaxSources: Number(v) })),
      pick(t('streamFallbackWait'), Array.from({ length: 9 }, (_, i) => [String((i + 1) * 5), t('secShort', { n: localDigits((i + 1) * 5) })] as [string, string]), String(p.streamAutoPlayFallbackStartupTimeoutSeconds), (v) => setPick({ streamAutoPlayFallbackStartupTimeoutSeconds: Number(v) })));
  }
  out.push(toggle(t('streamReuseLast'), p.streamReuseLastLinkEnabled, (v) => { setPick({ streamReuseLastLinkEnabled: v }); rerender(); }, t('streamReuseLastHint')));
  if (p.streamReuseLastLinkEnabled) out.push(pick(t('streamReuseHours'), CACHE_HOURS.map((n) => [String(n), t('streamHoursN', { n: localDigits(n) })] as [string, string]), String(p.streamReuseLastLinkCacheHours), (v) => setPick({ streamReuseLastLinkCacheHours: Number(v) })));
  out.push(toggle(t('streamBingePrefer'), p.streamAutoPlayPreferBingeGroup, (v) => { setPick({ streamAutoPlayPreferBingeGroup: v }); rerender(); }, t('streamBingePreferHint')));
  if (p.streamAutoPlayPreferBingeGroup) out.push(toggle(t('streamBingeReuse'), p.streamAutoPlayReuseBingeGroup, (v) => setPick({ streamAutoPlayReuseBingeGroup: v }), t('streamBingeReuseHint')),
    toggle(t('streamBingeFallback'), p.streamAutoPlayNextEpisodeFallbackEnabled, (v) => setPick({ streamAutoPlayNextEpisodeFallbackEnabled: v }), t('streamBingeFallbackHint')));
  out.push(toggle(t('streamPreload'), p.preloadNextEpisodeSources, (v) => setPick({ preloadNextEpisodeSources: v }), t('streamPreloadHint')));
  if (getSettings().addons.includes('debrid')) out.push(toggle(t('streamDebridCached'), p.streamDebridCached, (v) => setPick({ streamDebridCached: v }), t('streamDebridCachedHint')));
  // (The stream list: what each source's answer keeps.)
  const gb = (label: string, v: number, set: (n: number) => void) => h('label', { class: 'num-field' }, h('span', null, label), h('input', { type: 'number', min: '0', step: '0.5', inputmode: 'decimal', value: v ? String(v) : '', placeholder: '–', onchange: (e: Event) => set(Math.max(0, Number((e.target as HTMLInputElement).value.replace(',', '.')) || 0)) }));
  const codecs = h('div', { class: 'chip-row wrap' }); let out2 = [...c.codecsOut];
  const drawCodecs = () => codecs.replaceChildren(...(['hevc', 'avc', 'av1'] as const).map((k) => h('button', { type: 'button', class: 'chip small' + (out2.includes(k) ? ' on' : ''), 'aria-pressed': String(out2.includes(k)), onclick: () => { out2 = out2.includes(k) ? out2.filter((x) => x !== k) : [...out2, k]; setChoice({ codecsOut: out2 }); drawCodecs(); } }, k === 'hevc' ? 'HEVC' : k === 'avc' ? 'H.264' : 'AV1'))); drawCodecs();
  const steps = (xs: number[]) => xs.map((n) => [String(n), n ? localDigits(n) : t('streamNoLimit')] as [string, string]);
  // (Which kind of stream, the best pick's order and the connection's speed, the wait for each add-on: Harbor's.)
  const filterBox = h('div', { class: 'stream-filter-box' });
  const drawFilters = () => void import('../views/streamFilters').then((m) => filterBox.replaceChildren(m.filterRows(drawFilters))).catch(() => undefined); drawFilters();
  const dead = deadCount();
  out.push(h('h4', null, t('streamListTitle')), h('p', { class: 'hint' }, t('streamListHint')),
    pick<StreamMode>(t('streamModeKind'), [['both', t('streamModeBoth')], ['addons', t('streamModeAddons')], ['p2p', t('streamModeP2p')]], p.streamMode, (v) => setPick({ streamMode: v }), t('streamModeKindHint')),
    toggle(t('streamFollowOrder'), p.streamFollowOrder, (v) => setPick({ streamFollowOrder: v }), t('streamFollowOrderHint')),
    toggle(t('bdFirst'), !!getSettings().bluRayFirst, (v) => updateSettings({ bluRayFirst: v }), t('bdFirstHint')), favouritesRow(),
    pick(t('streamBandwidth'), BANDWIDTH_STEPS.map((n) => [String(n), n ? t('streamMbps', { n: localDigits(n) }) : t('streamBandwidthOff')] as [string, string]), String(p.streamBandwidthMbps), (v) => setPick({ streamBandwidthMbps: Number(v) }), t('streamBandwidthHint')),
    pick(t('streamAddonWait'), TIMEOUT_SEC_STEPS.map((n) => [String(n), t('secShort', { n: localDigits(n) })] as [string, string]), String(c.timeoutSec), (v) => setChoice({ timeoutSec: Number(v) }), t('streamAddonWaitHint')),
    row(t('streamFailedLately'), h('button', { type: 'button', class: 'btn tonal small stream-dead-clear', disabled: !dead, onclick: () => { clearDead(); rerender(); } }, t('streamDeadClear')), dead ? t('streamDeadN', { n: localDigits(dead) }) : t('streamDeadNone')),
    filterBox,
    pick(t('streamSort'), [['default', t('streamSortDefault')], ['quality', t('tvSortQuality')], ['size', t('sortSize')]], c.sort, (v) => setChoice({ sort: v })),
    pick(t('streamMinQuality'), QUALITY_STEPS.map((n) => [String(n), n ? `${n}p` : t('allQualities')] as [string, string]), String(c.minQuality), (v) => setChoice({ minQuality: Number(v) })),
    pick(t('streamMaxResults'), steps(RESULT_STEPS), String(c.maxResults), (v) => setChoice({ maxResults: Number(v) })),
    pick(t('streamPerRes'), steps(PER_RES_STEPS), String(c.perResolution), (v) => setChoice({ perResolution: Number(v) })),
    h('span', { class: 'label' }, t('streamSizeRange')), h('div', { class: 'num-row' }, gb(t('streamSizeMin'), c.sizeMinGb, (n) => setChoice({ sizeMinGb: n })), gb(t('streamSizeMax'), c.sizeMaxGb, (n) => setChoice({ sizeMaxGb: n }))),
    h('span', { class: 'label' }, t('streamCodecsOut')), codecs);
  return out;
}
