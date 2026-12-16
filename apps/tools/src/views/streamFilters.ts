// A named stream filter made or changed (src/streams/customFilters.ts): its name; chips for the resolutions, kinds of
// release, codecs and audio it keeps (none ticked: any); switches for HDR only and cached only; at least so many
// seeders, at most so many GB. Saved into the settings; one can be deleted. Opened from the stream list's chips and
// from Settings → Streaming.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { normalizeFilters, newFilter, isEmptyFilter, summarizeFilter, RES_OPTIONS, SOURCE_OPTIONS, CODEC_OPTIONS, AUDIO_OPTIONS, type StreamFilter } from '../streams/customFilters';

export const savedFilters = (): StreamFilter[] => normalizeFilters(getSettings().streamFilterList);
/** A filter's summary in the app's language. */
export const filterSummary = (f: StreamFilter): string => summarizeFilter(f, { hdr: 'HDR', cached: t('tvCached'), seeds: (n) => t('streamFilterSeedsN', { n: localDigits(n) }), size: (n) => `≤ ${localDigits(n)} GB` }) || t('streamFilterAny');

/** The sheet: `onDone` told the filter saved (or null when it was deleted). */
export function filterSheet(initial: StreamFilter | null, onDone?: (f: StreamFilter | null) => void): void {
  const f: StreamFilter = initial ? structuredClone(initial) : newFilter('');
  const sh = openSheet(initial ? t('streamFilterEdit') : t('streamFilterNew'), t('close'), { stack: true }); sh.el.classList.add('stream-filter-sheet');
  const name = h('input', { type: 'text', class: 'stream-filter-name', maxlength: '40', value: f.name, placeholder: t('streamFilterNamePh'), dir: 'auto' }) as HTMLInputElement;
  const summary = h('small', { class: 'src stream-filter-summary', dir: 'auto' });
  const sum = () => { summary.textContent = filterSummary(f); };
  /** One group of chips, several may be on (none: any). */
  const chips = <T extends string>(label: string, all: readonly T[], key: 'resolution' | 'source' | 'codec' | 'audio', show: (v: T) => string = (v) => v) => {
    const box = h('div', { class: 'chip-row wrap', role: 'group', 'aria-label': label });
    const draw = () => box.replaceChildren(...all.map((v) => { const on = ((f[key] ?? []) as string[]).includes(v); return h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), dir: 'ltr', onclick: () => { const cur = (f[key] ?? []) as string[]; (f as unknown as Record<string, string[]>)[key] = on ? cur.filter((x) => x !== v) : [...cur, v]; draw(); sum(); } }, show(v)); }));
    draw(); return h('div', { class: 'stream-filter-part' }, h('span', { class: 'label' }, label), box);
  };
  const sw = (label: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); sum(); } }));
  const num = (label: string, v: number | undefined, step: string, set: (n: number | undefined) => void) => h('label', { class: 'num-field' }, h('span', null, label),
    h('input', { type: 'number', min: '0', step, inputmode: 'decimal', value: v ? String(v) : '', placeholder: '–', onchange: (e: Event) => { const n = Number((e.target as HTMLInputElement).value.replace(',', '.')); set(n > 0 ? n : undefined); sum(); } }));
  sh.body.append(
    h('label', { class: 'field' }, h('span', null, t('streamFilterName')), name), summary,
    chips(t('streamFilterRes'), RES_OPTIONS, 'resolution'),
    chips(t('streamFilterSource'), SOURCE_OPTIONS, 'source', (v) => (v === 'Other' ? t('streamFilterOther') : v)),
    chips(t('streamFilterCodec'), CODEC_OPTIONS, 'codec', (v) => (v === 'Other' ? t('streamFilterOther') : v === 'AVC' ? 'H.264' : v)),
    chips(t('streamFilterAudio'), AUDIO_OPTIONS, 'audio', (v) => (v === 'Other' ? t('streamFilterOther') : v)),
    sw(t('streamFilterHdr'), !!f.hdr, (v) => { f.hdr = v; }),
    sw(t('streamFilterCached'), !!f.cachedOnly, (v) => { f.cachedOnly = v; }),
    h('div', { class: 'num-row' }, num(t('streamFilterMinSeeds'), f.minSeeders, '1', (n) => { f.minSeeders = n ? Math.round(n) : undefined; }), num(t('streamFilterMaxSize'), f.maxSizeGb, '0.5', (n) => { f.maxSizeGb = n; })));
  sum();
  const save = () => {
    f.name = name.value.trim().slice(0, 40);
    if (!f.name) { name.focus(); toast(t('streamFilterNameNeeded'), 'error'); return; }
    if (isEmptyFilter(f)) { toast(t('streamFilterEmpty'), 'error'); return; }
    const all = savedFilters(); const i = all.findIndex((x) => x.id === f.id);
    if (i >= 0) all[i] = f; else all.push(f);
    updateSettings({ streamFilterList: normalizeFilters(all) }); sh.close(); onDone?.(f);
  };
  if (initial) sh.actions.append(h('button', { type: 'button', class: 'btn text danger', onclick: () => {
    updateSettings({ streamFilterList: savedFilters().filter((x) => x.id !== f.id), ...(getSettings().streamFilterOn === f.id ? { streamFilterOn: '' } : {}) }); sh.close(); onDone?.(null);
  } }, icon('trash'), t('remove')));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: save }, t('save')));
}
/** Settings → Streaming: the filters kept, each opened to change it, and «New filter». */
export function filterRows(rerender: () => void): HTMLElement {
  const list = savedFilters();
  return h('div', { class: 'stream-filter-rows' },
    h('span', { class: 'label' }, t('streamFiltersTitle')), h('small', { class: 'src' }, t('streamFiltersHint')),
    ...list.map((f) => h('button', { type: 'button', class: 'dest-row stream-filter-row', onclick: () => filterSheet(f, rerender) }, icon('filter'), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, f.name), h('small', { class: 'src', dir: 'auto' }, filterSummary(f))), icon('chevronRight'))),
    h('button', { type: 'button', class: 'btn tonal stream-filter-add', onclick: () => filterSheet(null, rerender) }, icon('plus'), t('streamFilterNew')));
}
