// The picture menu's mpv rows (another player's deband card and Anime4K chips), live: debanding — none, the CPU
// filter, the GPU's — with the GPU's iterations, threshold, range and grain and a Reset; Anime4K's mode (Off, A, B,
// C, A+A, B+B, C+A) and quality (Fast, Balanced, High; a computer also its best), held off for 4K and larger pictures,
// the shaders pack offered when missing. And the Lua scripts' panel (the phone's mpv), opened from the decoder menu.
import { h, icon, toast } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { valueSlider } from '../../ui/valueSlider';
import { getPrefs, updatePrefs, type PlayerPrefs } from '../prefs';
import { DEBAND_SETTINGS, applyDeband, applyShaders, debandOf, debandValue, tooBigForAnime4k, type Debanding } from '../engineLive';
import { ANIME4K_MODES } from '../shaderCatalog';
import type { MpvControl } from '../mpv';
import { openMenu } from './host';

const desk = (): boolean => !!(window as unknown as { kurokawaTools?: unknown }).kurokawaTools;
const chipRow = <T extends string>(label: string, items: [T, string][], cur: () => T, set: (v: T) => void, attr: string, disabled = false): HTMLElement & { redraw(): void } => {
  const box = h('div', { class: 'chips kt-engine-chips', role: 'group', 'aria-label': label, 'data-row': attr });
  const draw = () => box.replaceChildren(...items.map(([v, l]) => h('button', { type: 'button', class: 'chip small' + (cur() === v ? ' on' : ''), 'aria-pressed': String(cur() === v), disabled, 'data-v': v, onclick: () => { set(v); draw(); } }, l)));
  draw(); return Object.assign(box, { redraw: draw });
};

export function engineVideoRows(mpv: MpvControl, o: { anime: boolean; w: () => number; h: () => number }): Node[] {
  // ---- debanding
  const sliders = h('div', { class: 'kt-deband-sliders' });
  const setDeband = (p: Partial<PlayerPrefs>) => { updatePrefs(p); applyDeband(mpv, getPrefs()); };
  const drawSliders = () => { const P = getPrefs(); sliders.hidden = debandOf(P) !== 'gpu'; sliders.replaceChildren(...DEBAND_SETTINGS.map((s) => valueSlider({ label: t(`deband_${s.key}` as 'deband_debandIterations'), min: s.min, max: s.max, step: 1, value: debandValue(P, s.key), def: s.def, format: (v) => localDigits(Math.round(v)), cls: `kt-vs-${s.key}`, onInput: (v) => setDeband({ [s.key]: v }) }).el)); };
  const modes: [Debanding, string][] = [['none', t('debandNone')], ['cpu', t('debandCpu')], ['gpu', t('debandGpu')]];
  const debandRow = chipRow(t('debandTitle'), modes, () => debandOf(getPrefs()), (v) => { setDeband({ debanding: v, deband: v === 'gpu' }); drawSliders(); }, 'deband');
  const reset = h('button', { type: 'button', class: 'btn text small kt-deband-reset', onclick: () => { setDeband({ debanding: 'none', deband: false, debandIterations: undefined, debandThreshold: undefined, debandRange: undefined, debandGrain: undefined }); debandRow.redraw(); drawSliders(); } }, icon('undo'), h('span', null, t('reset')));
  drawSliders();
  // ---- Anime4K
  const big = tooBigForAnime4k(o.w(), o.h());
  const apply = async () => { if (!(await applyShaders(mpv, { anime: true, w: o.w(), h: o.h() }))) { const K = await import('../../packs'); if (await K.ensurePacks(['shaders'], t('shPackWhy')).catch(() => false)) await applyShaders(mpv, { anime: true, w: o.w(), h: o.h() }); } };
  const modeItems: [string, string][] = [['off', t('a4kOff')], ...ANIME4K_MODES.map((m) => [m, t(`a4k_${m}` as 'a4k_A')] as [string, string])];
  const tiers: [PlayerPrefs['anime4kTier'], string][] = [['light', t('a4kLight')], ['fast', t('a4kBalanced')], ['high', t('a4kHigh')], ...(desk() ? [['hq', t('a4kHq')] as [PlayerPrefs['anime4kTier'], string]] : [])];
  const a4kMode = chipRow(t('a4kMode'), modeItems, () => (getPrefs().anime4k ? getPrefs().anime4kMode ?? 'A' : 'off'), (v) => { updatePrefs(v === 'off' ? { anime4k: false } : { anime4k: true, anime4kMode: v as PlayerPrefs['anime4kMode'] }); void apply(); }, 'anime4k', big);
  const a4kTier = chipRow(t('a4kTier'), tiers, () => getPrefs().anime4kTier ?? (desk() ? 'hq' : 'fast'), (v) => { updatePrefs({ anime4kTier: v }); if (getPrefs().anime4k) void apply(); }, 'anime4kTier', big);
  return [
    h('div', { class: 'kt-engine-head' }, h('h4', null, t('debandTitle')), reset), debandRow, sliders,
    h('h4', null, t('a4kTitle')), ...(big ? [h('p', { class: 'src kt-a4k-big' }, t('a4kTooBig'))] : []), a4kMode, h('small', { class: 'src' }, t('a4kTier')), a4kTier,
  ];
}

/** The Lua scripts' panel: each script with its switch (on: loaded now; off: stops when the app starts again), and a
 *  line to run a script's binding or send a message. */
export function luaPanel(mpv: MpvControl): void {
  const sh = openMenu(t('luaTitle'), { id: 'lua' });
  void import('../luaScripts').then((L) => {
    const P = getPrefs(); const list = L.cleanScripts(P.luaScripts);
    if (!P.luaOn || !list.length) { sh.body.append(h('p', { class: 'hint' }, P.luaOn ? t('luaNone') : t('luaOffHint'))); return; }
    const rows = list.map((s) => h('label', { class: 'row switch-row', 'data-script': s.name }, h('span', null, h('span', { dir: 'ltr' }, `${s.name}.lua`), h('small', { class: 'src' }, L.loadedNow().has(s.name) ? t('luaLoaded') : t('luaNotLoaded'))),
      h('input', { type: 'checkbox', role: 'switch', checked: s.on, onchange: async (e: Event) => { const on = (e.target as HTMLInputElement).checked; const next = L.cleanScripts(getPrefs().luaScripts).map((x) => (x.name === s.name ? { ...x, on } : x)); updatePrefs({ luaScripts: next });
        if (on) { const got = await L.loadOn(mpv, next.filter((x) => x.name === s.name)); toast(got.length ? t('luaLoadedNow', { name: s.name }) : t('luaLoadFailed', { name: s.name }), got.length ? 'info' : 'error'); } else toast(t('luaOffNext', { name: s.name })); } })));
    const line = h('input', { type: 'text', class: 'input', dir: 'ltr', spellcheck: 'false', placeholder: t('luaRunPlaceholder'), 'aria-label': t('luaRun') }) as HTMLInputElement;
    const run = h('button', { type: 'button', class: 'btn tonal', onclick: async () => { const cmd = L.runLine(line.value); if (!cmd) return; try { await mpv.exec(...cmd); toast(t('luaSent')); } catch { toast(t('luaRunFailed'), 'error'); } } }, t('luaRun'));
    sh.body.append(h('div', { class: 'dest-list' }, ...rows), h('h4', null, t('luaRun')), h('small', { class: 'src' }, t('luaRunHint')), h('div', { class: 'row kt-lua-run' }, line, run));
  });
}
