// Settings → Player → «Decoding» (mpvOptions.ts maps them to mpv): on a phone, the in-app mpv's rows; on a computer,
// those that apply to mpv on this PC, under one line saying the app's own player has none of them. A risky row
// carries a one-line hint; «Reset decoding settings» puts them all back, with Undo.
import { h, icon, pickButton } from '../ui/dom';
import { getSettings, updateSettings } from '../settings';
import { t, formatBytes, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getPrefs } from './prefs';
import { DECODING_ROWS, PC_WINDOWS_ROWS, TONE_MAPPINGS, HWDEC_CHOICES, decodingIsDefault, decodingOf, hwdecFor, type DecodingKey, type Hwdec } from './mpvOptions';
import { setDecoding, resetDecoding, restoreDecoding } from './decodingState';

const toggle = (key: DecodingKey, label: string, on: boolean, set: (v: boolean) => void, hint?: string, disabled = false): HTMLElement => h('label', { class: 'row switch-row', 'data-dec': key }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, disabled, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const row = (key: DecodingKey, label: string, control: HTMLElement, hint?: string): HTMLElement => { control.dataset.dec = key; return h('div', { class: 'row', 'data-dec': key }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control); };

/** (Windows) The mpv pack under the engine row: ready, not downloaded (its size, a Download button) or coming (how far). */
function mpvPackLine(P: typeof import('../packs'), rerender: () => void): HTMLElement {
  const state = h('small', { class: 'src kt-pc-engine-state', role: 'status' });
  const get = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'get-mpv', hidden: true, onclick: async () => { get.disabled = true; await P.ensurePacks(['mpv'], t('packWhyMpvPc'), { start: true }).catch(() => false); rerender(); } }, icon('download'), t('download'));
  const el = h('div', { class: 'row kt-pc-engine-pack', 'data-row': 'pcEnginePack' }, h('span', null, t('pcEnginePack'), state), get);
  let probed: boolean | null = null; let size: number | null = null;
  const draw = () => {
    const now = P.packNow(); const coming = now?.name === 'mpv';
    el.dataset.state = coming ? 'getting' : probed ? 'ready' : probed === false ? 'none' : '';
    state.textContent = coming ? t('pcEnginePackGetting', { pct: localDigits(now.total ? Math.floor((now.done * 100) / now.total) : 0) }) : probed ? t('pcEnginePackReady') : probed === false ? t('pcEnginePackNot') + (size ? ` · ${formatBytes(size)}` : '') : '';
    get.hidden = coming || probed !== false;
  };
  const off = P.onPackNow(() => { if (!el.isConnected) { off(); return; } draw(); });
  void import('./mpv').then((m) => m.mpvProbe()).then(async (p) => { probed = p.available; if (!p.available) size = await P.packOfferSize('mpv'); draw(); });
  draw();
  return el;
}

export function decodingRows(pc: boolean, rerender: () => void): HTMLElement {
  const plat = pc ? 'pc' : 'android'; const d = decodingOf(getPrefs());
  const set = (o: Parameters<typeof setDecoding>[0]) => { setDecoding(o); rerender(); };
  const hwLabel: Record<Hwdec, string> = { hw: t('decHwAuto'), hwfirst: t('decHwFirst'), direct: t('decHwFirst'), hwcopy: t('decHwCopy'), sw: t('decHwSoftware') };
  const hw = hwdecFor(plat, d.hwdec);
  const rows: HTMLElement[] = [];
  const win = /^win/.test((window as unknown as { kurokawaTools?: { os?: string } }).kurokawaTools?.os ?? '');
  for (const k of DECODING_ROWS[plat]) {
    if (pc && !win && PC_WINDOWS_ROWS.includes(k)) continue;
    if (k === 'hwdec') rows.push(row(k, t('decHwdec'), pickButton(t('decHwdec'), HWDEC_CHOICES[plat].map((v) => [v, hwLabel[v]] as [Hwdec, string]), hw, (v) => set({ hwdec: v }), t('close')), t(pc ? 'decHwdecHintPc' : 'decHwdecHintPhone')));
    else if (k === 'decodeRetrySw') rows.push(toggle(k, t('decRetrySw'), d.decodeRetrySw, (v) => set({ decodeRetrySw: v }), t('decRetrySwHint')));
    else if (k === 'mpvAssPlain') rows.push(row(k, t('decAss'), pickButton(t('decAss'), [['authored', t('decAssAuthored')], ['plain', t('decAssPlain')]], d.mpvAssPlain ? 'plain' : 'authored', (v) => set({ mpvAssPlain: v === 'plain' }), t('close')), t('decAssHint')));
    else if (k === 'mpvAssRes') rows.push(row(k, t('decAssRes'), pickButton(t('decAssRes'), [['screen', t('decAssResScreen')], ['video', t('decAssResVideo')]], d.mpvAssRes, (v) => set({ mpvAssRes: v as 'screen' | 'video' }), t('close')), t('decAssResHint')));
    else if (k === 'mpvAssScale') rows.push(toggle(k, t('decAssScale'), d.mpvAssScale, (v) => set({ mpvAssScale: v }), t('decAssScaleHint')));
    else if (k === 'gpuNext') rows.push(row(k, t('decRenderer'), pickButton(t('decRenderer'), [['default', t('decRendererDefault')], ['next', t('decRendererNext')]], d.gpuNext ? 'next' : 'default', (v) => set({ gpuNext: v === 'next' }), t('close')), t('decRendererHint')));
    else if (k === 'yuv420p') rows.push(toggle(k, t('decYuv'), d.yuv420p, (v) => set({ yuv420p: v }), t('decYuvHint')));
    else if (k === 'matchRefresh') rows.push(toggle(k, t('decRefresh'), d.matchRefresh, (v) => set({ matchRefresh: v }), t(pc ? 'decRefreshHintPc' : 'decRefreshHintPhone')));
    else if (k === 'deband') rows.push(toggle(k, t('decDeband'), d.deband, (v) => set({ deband: v }), t('decDebandHint')));
    else if (k === 'mpvQuality') rows.push(row(k, t('decQuality'), pickButton(t('decQuality'), [['performance', t('decQualityPerf'), t('decQualityPerfHint')], ['balanced', t('decQualityBal'), t('decQualityBalHint')], ['quality', t('decQualityMax'), t('decQualityMaxHint')]], d.mpvQuality, (v) => set({ mpvQuality: v as 'performance' | 'balanced' | 'quality' }), t('close')), t(d.mpvQuality === 'performance' ? 'decQualityPerfHint' : d.mpvQuality === 'quality' ? 'decQualityMaxHint' : 'decQualityBalHint')));
    else if (k === 'toneMapping') { const lab: Record<string, string> = { '': t('decToneAuto'), 'bt.2390': t('decToneRef'), hable: t('decToneHable'), mobius: t('decToneMobius'), reinhard: t('decToneReinhard'), spline: t('decToneSpline') };
      rows.push(row(k, t('decTone'), pickButton(t('decTone'), TONE_MAPPINGS.map((v) => [v || 'auto', lab[v]] as [string, string]), d.toneMapping || 'auto', (v) => set({ toneMapping: (v === 'auto' ? '' : v) as typeof d.toneMapping }), t('close')), t('decToneHint'))); }
    else if (k === 'sdrBoost') rows.push(toggle(k, t('decSdrBoost'), d.sdrBoost, (v) => set({ sdrBoost: v }), t('decSdrBoostHint')));
    else if (k === 'hdrToSdr') rows.push(toggle(k, t('decHdrToSdr'), d.hdrToSdr, (v) => set({ hdrToSdr: v }), t('decHdrToSdrHint')));
    else if (k === 'displayPanel') rows.push(row(k, t('decPanel'), pickButton(t('decPanel'), [['auto', t('decPanelAuto')], ['oled', 'OLED'], ['lcd', 'LCD']], d.displayPanel, (v) => set({ displayPanel: v as 'auto' | 'oled' | 'lcd' }), t('close')), t('decPanelHint')));
    else if (k === 'rtxHdr') rows.push(toggle(k, t('decRtxHdr'), d.rtxHdr && !d.hdrToSdr, (v) => set({ rtxHdr: v }), t('decRtxHdrHint'), d.hdrToSdr));
    else if (k === 'rtxVsr') rows.push(toggle(k, t('decRtxVsr'), d.rtxVsr, (v) => set({ rtxVsr: v }), t('decRtxVsrHint')));
    else if (k === 'd3d11Flip') rows.push(toggle(k, t('decFlip'), d.d3d11Flip, (v) => set({ d3d11Flip: v }), t('decFlipHint')));
  }
  // (A computer: which engine the in-app player uses — the web view's own <video> or mpv inside the window; mpv not
  // loading here said under it, with the shell's reason, and the web view's player used.)
  if (pc) {
    const s = getSettings(); const cur = s.pcEngine === 'mpv' ? 'mpv' : 'web';
    const warn = h('div', { class: 'row kt-pc-engine-missing', hidden: true, role: 'status' });
    rows.unshift(h('div', { class: 'row kt-pc-engine', 'data-row': 'pcEngine' }, h('span', null, t('pcEngine'), h('small', { class: 'src' }, t('pcEngineHint'))),
      pickButton(t('pcEngine'), [['web', t('pcEngineWeb')], ['mpv', 'mpv']], cur, (v) => { updateSettings({ pcEngine: v as 'web' | 'mpv' }); rerender(); }, t('close'))), warn);
    void import('../packs').then((P) => { if (P.mpvPackHere() && warn.parentNode) warn.before(mpvPackLine(P, rerender)); });
    if (cur === 'mpv') void import('./mpv').then((m) => m.mpvProbe()).then(async (p) => { if (p.available || !warn.isConnected || (await import('../packs')).mpvPackHere()) return; warn.hidden = false;
      warn.replaceChildren(h('span', { class: 'grow' }, t('pcEngineMissing'), p.reason ? h('small', { class: 'src', dir: 'ltr' }, p.reason) : null)); });
  }
  const reset = h('button', { type: 'button', class: 'btn tonal kt-dec-reset', disabled: decodingIsDefault(plat, getPrefs()),
    onclick: () => { const was = resetDecoding(); rerender(); offerUndo(t('decodingResetDone'), () => { restoreDecoding(was); rerender(); }, () => { resetDecoding(); rerender(); }); } }, t('decodingReset'));
  // (A computer, Windows with mpv inside the window: the shaders — shaderRows.ts, loaded when the page is drawn.)
  const shadersAt = h('div', { class: 'kt-shaders-at' });
  if (pc) void import('../packs').then((K) => { if (K.mpvPackHere()) void import('./shaderRows').then((m) => shadersAt.replaceChildren(m.shaderRows(rerender))); });
  return h('div', { class: 'kt-set-rows kt-dec-rows', 'data-plat': pc ? 'pc' : 'phone' },
    h('h4', null, t('decodingGroup')),
    ...(pc ? [h('p', { class: 'hint kt-dec-pc-hint' }, t('decodingPcHint'))] : []),
    ...rows,
    h('div', { class: 'kt-dec-reset-row' }, reset), shadersAt);
}
