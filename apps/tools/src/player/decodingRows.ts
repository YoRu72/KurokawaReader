// Settings → Player → «Decoding» (mpvOptions.ts maps them to mpv): on a phone, the in-app mpv's rows; on a computer,
// those that apply to mpv on this PC, under one line saying the app's own player has none of them. A risky row
// carries a one-line hint; «Reset decoding settings» puts them all back, with Undo.
import { h, icon, pickButton, toast } from '../ui/dom';
import { getSettings, updateSettings } from '../settings';
import { t, formatBytes, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getPrefs } from './prefs';
import { DECODING_ROWS, PC_WINDOWS_ROWS, TONE_MAPPINGS, validateMpvConf, HWDEC_CHOICES, decodingIsDefault, decodingOf, hwdecFor, type DecodingKey, type Hwdec } from './mpvOptions';
import { setDecoding, resetDecoding, restoreDecoding } from './decodingState';

const toggle = (key: DecodingKey, label: string, on: boolean, set: (v: boolean) => void, hint?: string, disabled = false): HTMLElement => h('label', { class: 'row switch-row', 'data-dec': key }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, disabled, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const row = (key: DecodingKey, label: string, control: HTMLElement, hint?: string): HTMLElement => { control.dataset.dec = key; return h('div', { class: 'row', 'data-dec': key }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control); };

/** (Windows; an Android APK with mpv inside) mpv's files: ready, missing (the repair pack's size, a Download button) or coming (how far). */
function mpvPackLine(P: typeof import('../packs'), rerender: () => void, why: 'packWhyMpvPc' | 'packWhyMpvPhone' = 'packWhyMpvPc'): HTMLElement {
  const state = h('small', { class: 'src kt-pc-engine-state', role: 'status' });
  const get = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'get-mpv', hidden: true, onclick: async () => { get.disabled = true; await P.ensurePacks(['mpv'], t(why), { start: true, force: true }).catch(() => false); rerender(); } }, icon('download'), t('download'));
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

type Screen = { id: string; device: string; name: string; primary: boolean; width: number; height: number; scale: number };
/** A screen's line: its model's name (else its device name), its size in real pixels, its scaling; «main» for the primary. */
export const screenLabel = (m: Screen): string => [m.name || m.device.replace(/^\\\\\.\\/, ''), `${m.width} × ${m.height}`, `${Math.round(m.scale * 100)} %`, ...(m.primary ? [t('decMonitorMain')] : [])].join(' · ');
/** (Windows) The separate window's screen: Automatic (the main window's) or one of the screens the shell lists, in mpv's
 *  order; one kept but not connected now said so (Automatic is used meanwhile). Filled once the shell has answered. */
function monitorRow(cur: string, pick: (v: string) => void): HTMLElement {
  const choices = (list: Screen[]): [string, string][] => [['', t('decMonitorAuto')], ...list.map((m) => [m.id, screenLabel(m)] as [string, string]), ...(cur && !list.some((m) => m.id === cur) ? [[cur, t('decMonitorGone')] as [string, string]] : [])];
  const r = row('mpvMonitor', t('decMonitor'), pickButton(t('decMonitor'), choices([]), cur, pick, t('close')), t('decMonitorHint'));
  const ask = (window as unknown as { kurokawaTools?: { mpvMonitors?(): Promise<Screen[]> } }).kurokawaTools?.mpvMonitors;
  void ask?.().then((list) => { const old = r.querySelector('.pick-btn'); if (!old || !Array.isArray(list)) return; const b = pickButton(t('decMonitor'), choices(list), cur, pick, t('close')); b.dataset.dec = 'mpvMonitor'; old.replaceWith(b); }).catch(() => undefined);
  return r;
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
    else if (k === 'mpvAssRes') rows.push(row(k, t('decAssRes'), pickButton(t('decAssRes'), [['screen', t('decAssResScreen')], ['video', t('decAssResVideo')]], d.mpvAssRes, (v) => set({ mpvAssRes: v as 'screen' | 'video' }), t('close')), t('decAssResHint')));
    else if (k === 'mpvAssScale') rows.push(toggle(k, t('decAssScale'), d.mpvAssScale, (v) => set({ mpvAssScale: v }), t('decAssScaleHint')));
    else if (k === 'gpuNext') rows.push(row(k, t('decRenderer'), pickButton(t('decRenderer'), [['default', t('decRendererDefault')], ['next', t('decRendererNext')]], d.gpuNext ? 'next' : 'default', (v) => set({ gpuNext: v === 'next' }), t('close')), t('decRendererHint')));
    else if (k === 'yuv420p') rows.push(toggle(k, t('decYuv'), d.yuv420p, (v) => set({ yuv420p: v }), t('decYuvHint')));
    else if (k === 'matchRefresh') rows.push(toggle(k, t('decRefresh'), d.matchRefresh, (v) => set({ matchRefresh: v }), t(pc ? 'decRefreshHintPc' : 'decRefreshHintPhone')));
    else if (k === 'deband') { const cur = getPrefs().debanding ?? (d.deband ? 'gpu' : 'none');
      rows.push(row(k, t('decDeband'), pickButton(t('decDeband'), [['none', t('debandNone')], ['cpu', t('debandCpu'), t('debandCpuHint')], ['gpu', t('debandGpu'), t('debandGpuHint')]], cur, (v) => set({ debanding: v, deband: v === 'gpu' } as never), t('close')), t('decDebandHint'))); }
    else if (k === 'mpvQuality') rows.push(row(k, t('decQuality'), pickButton(t('decQuality'), [['performance', t('decQualityPerf'), t('decQualityPerfHint')], ['balanced', t('decQualityBal'), t('decQualityBalHint')], ['quality', t('decQualityMax'), t('decQualityMaxHint')]], d.mpvQuality, (v) => set({ mpvQuality: v as 'performance' | 'balanced' | 'quality' }), t('close')), t(d.mpvQuality === 'performance' ? 'decQualityPerfHint' : d.mpvQuality === 'quality' ? 'decQualityMaxHint' : 'decQualityBalHint')));
    else if (k === 'toneMapping') { const lab: Record<string, string> = { '': t('decToneAuto'), 'bt.2390': t('decToneRef'), hable: t('decToneHable'), mobius: t('decToneMobius'), reinhard: t('decToneReinhard'), spline: t('decToneSpline') };
      rows.push(row(k, t('decTone'), pickButton(t('decTone'), TONE_MAPPINGS.map((v) => [v || 'auto', lab[v]] as [string, string]), d.toneMapping || 'auto', (v) => set({ toneMapping: (v === 'auto' ? '' : v) as typeof d.toneMapping }), t('close')), t('decToneHint'))); }
    else if (k === 'pcRenderer') rows.push(row(k, t('decRenderer'), pickButton(t('decRenderer'), [['gpu-next', t('decRendererGpuNext')], ['gpu', t('decRendererGpu')]], d.pcRenderer, (v) => set({ pcRenderer: v as 'gpu-next' | 'gpu' }), t('close')), t(d.pcRenderer === 'gpu' ? 'decRendererGpuHint' : 'decRendererGpuNextHint')));
    else if (k === 'motionInterp') rows.push(toggle(k, t('decInterp'), d.motionInterp, (v) => set({ motionInterp: v }), t('decInterpHint')));
    else if (k === 'sdrBoost') rows.push(toggle(k, t('decSdrBoost'), d.sdrBoost, (v) => set({ sdrBoost: v }), t('decSdrBoostHint')));
    else if (k === 'hdrToSdr') rows.push(toggle(k, t('decHdrToSdr'), d.hdrToSdr, (v) => set({ hdrToSdr: v }), t('decHdrToSdrHint')));
    else if (k === 'displayPanel') rows.push(row(k, t('decPanel'), pickButton(t('decPanel'), [['auto', t('decPanelAuto')], ['oled', 'OLED'], ['lcd', 'LCD']], d.displayPanel, (v) => set({ displayPanel: v as 'auto' | 'oled' | 'lcd' }), t('close')), t('decPanelHint')));
    else if (k === 'hdrDisplay') rows.push(toggle(k, t('decHdrDisplay'), d.hdrDisplay && !d.hdrToSdr, (v) => set({ hdrDisplay: v }), t('decHdrDisplayHint'), d.hdrToSdr));
    else if (k === 'rtxHdr') rows.push(toggle(k, t('decRtxHdr'), d.rtxHdr && !d.hdrToSdr, (v) => set({ rtxHdr: v }), t('decRtxHdrHint'), d.hdrToSdr));
    else if (k === 'rtxVsr') rows.push(toggle(k, t('decRtxVsr'), d.rtxVsr, (v) => set({ rtxVsr: v }), t('decRtxVsrHint')));
    else if (k === 'd3d11Flip') rows.push(toggle(k, t('decFlip'), d.d3d11Flip, (v) => set({ d3d11Flip: v }), t('decFlipHint')));
    else if (k === 'mpvSeparate') rows.push(toggle(k, t('decSeparate'), d.mpvSeparate, (v) => set({ mpvSeparate: v }), t('decSeparateHint')));
    else if (k === 'mpvMonitor' && d.mpvSeparate) rows.push(monitorRow(d.mpvMonitor, (v) => set({ mpvMonitor: v })));
  }
  // (A computer: mpv is the player — on Windows its files' line (ready, or missing with Download to fetch them again);
  // elsewhere mpv not loading said, with the shell's reason.)
  if (pc) {
    const warn = h('div', { class: 'row kt-pc-engine-missing', hidden: true, role: 'status' });
    rows.unshift(warn);
    void import('../packs').then((P) => { if (P.mpvPackHere() && warn.parentNode) warn.before(mpvPackLine(P, rerender)); });
    void import('./mpv').then((m) => m.mpvProbe()).then(async (p) => { if (p.available || !warn.isConnected || (await import('../packs')).mpvPackHere()) return; warn.hidden = false;
      warn.replaceChildren(h('span', { class: 'grow' }, t('pcEngineMissing'), p.reason ? h('small', { class: 'src', dir: 'ltr' }, p.reason) : null)); });
  }
  // (A phone whose APK ships mpv: the same line, missing files fetched again from it.)
  else { const at = h('div', { hidden: true }); rows.unshift(at); void import('./mpv').then((m) => m.mpvProbe()).then(async (p) => { if (p.bundled && at.parentNode) at.replaceWith(mpvPackLine(await import('../packs'), rerender, 'packWhyMpvPhone')); }); }
  const reset = h('button', { type: 'button', class: 'btn tonal kt-dec-reset', disabled: decodingIsDefault(plat, getPrefs()),
    onclick: () => { const was = resetDecoding(); rerender(); offerUndo(t('decodingResetDone'), () => { restoreDecoding(was); rerender(); }, () => { resetDecoding(); rerender(); }); } }, t('decodingReset'));
  // (A computer: mpv's playback cache in a folder of the reader's choosing, or the app's own.)
  const pickDir = (window as unknown as { kurokawaTools?: { pickDir?(): Promise<string | null> } }).kurokawaTools?.pickDir;
  if (pc && pickDir) { const cur = getPrefs().mpvCacheDir ?? '';
    rows.push(h('div', { class: 'row', 'data-dec': 'mpvCacheDir' }, h('span', null, t('cacheDirTitle'), h('small', { class: 'src' }, t('cacheDirHint')), h('small', { class: 'src', dir: 'auto' }, cur || t('cacheDirDefault'))),
      h('span', { class: 'row-btns' }, h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const d = await pickDir().catch(() => null); if (d) { setDecoding({ mpvCacheDir: d } as never); rerender(); } } }, t('cacheDirChoose')),
        cur ? h('button', { type: 'button', class: 'btn text small', onclick: () => { setDecoding({ mpvCacheDir: '' } as never); rerender(); } }, t('cacheDirReset')) : null))); }
  // (A computer: the reader's own mpv.conf lines — applied after everything above —, the risky keys and unreadable
  // lines said under the box. The phone's box is the player's own group's, panel.ts; there the lines its mpv does not
  // take at open are set once the file is in, engineLive.ts.)
  if (pc) { const warn = h('small', { class: 'src kt-conf-warn', role: 'status', hidden: true });
    const check = (raw: string) => { const c = validateMpvConf(raw); const parts = [...(c.risky.length ? [t('ppMpvConfRisky', { keys: c.risky.join(', ') })] : []), ...(c.skipped ? [t('ppMpvConfSkipped', { n: localDigits(c.skipped) })] : [])]; warn.textContent = parts.join(' '); warn.hidden = !parts.length; };
    check(getPrefs().mpvConf ?? '');
    rows.push(h('label', { class: 'field', 'data-dec': 'mpvConf' }, h('span', null, t('ppMpvConf'), h('small', { class: 'src' }, t('ppMpvConfHint'))),
      h('textarea', { rows: 4, dir: 'ltr', spellcheck: 'false', placeholder: 'cache-secs=60\nsub-ass-override=force', oninput: (e: Event) => check((e.target as HTMLTextAreaElement).value), onchange: (e: Event) => setDecoding({ mpvConf: (e.target as HTMLTextAreaElement).value } as never) }, getPrefs().mpvConf ?? ''), warn)); }
  // (A computer: mpv's log, its end copied for a report.)
  const mpvLog = (window as unknown as { kurokawaTools?: { mpvLog?(): Promise<{ text: string }> } }).kurokawaTools?.mpvLog;
  if (pc && mpvLog) rows.push(h('div', { class: 'row', 'data-dec': 'mpvLog' }, h('span', null, t('mpvLogTitle'), h('small', { class: 'src' }, t('mpvLogHint'))),
    h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const r = await mpvLog().catch(() => null); if (!r) return; await navigator.clipboard?.writeText(r.text).catch(() => undefined); toast(t('copied')); } }, t('mpvLogCopy'))));
  // (A computer, Windows with mpv inside the window: the shaders — shaderRows.ts, loaded when the page is drawn.)
  const shadersAt = h('div', { class: 'kt-shaders-at' });
  if (pc) void import('../packs').then((K) => { if (K.mpvPackHere()) void import('./shaderRows').then((m) => shadersAt.replaceChildren(m.shaderRows(rerender))); });
  // (A computer: SVP motion smoothing — svpRows.ts, loaded when the page is drawn.)
  const svpAt = h('div', { class: 'kt-svp-at' });
  if (pc) void import('./svpRows').then((m) => { if (m.svpHere()) svpAt.replaceChildren(m.svpRows(rerender)); });
  // (The phone's mpv: its profile, Vulkan, the shaders — Anime4K, hdr-toys —, the codecs here; both: input.conf, and the
  // phone's Lua scripts — engineRows.ts, loaded when the page is drawn.)
  const engineAt = h('div', { class: 'kt-engine-at' });
  void import('./engineRows').then((m) => engineAt.replaceChildren(m.engineRows(pc, rerender)));
  if (!pc) void import('./shaderRows').then((m) => shadersAt.replaceChildren(m.shaderRows(rerender, true)));
  return h('div', { class: 'kt-set-rows kt-dec-rows', 'data-plat': pc ? 'pc' : 'phone' },
    h('h4', null, t('decodingGroup')),
    ...(pc ? [h('p', { class: 'hint kt-dec-pc-hint' }, t('decodingPcHint'))] : []),
    ...rows,
    h('div', { class: 'kt-dec-reset-row' }, reset), shadersAt, svpAt, engineAt);
}
