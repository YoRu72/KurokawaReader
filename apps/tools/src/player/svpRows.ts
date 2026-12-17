// (A computer's mpv) Settings → Playback → Video & decoder → «SVP frame interpolation»: the SVP install the shell found
// (desktop-tauri svp.rs) — ready, not installed, not detected, needing repair —, Check again, Open SVP or Get SVP;
// «Enable SVP» (the VapourSynth script written for the chosen rate), where it applies and the smoothed rate. SVP itself
// is the user's own install; nothing of it is shipped.
import { h } from '../ui/dom';
import { t } from '../i18n';
import { getPrefs, updatePrefs, type PlayerPrefs } from './prefs';

type Status = { supported: boolean; reason?: string | null; installed: boolean; ready: boolean; loadable?: boolean | null; loadError?: string | null; linux?: boolean };
type Bridge = { svpStatus(): Promise<Status>; svpLaunch(): Promise<boolean>; svpApply(o: { target: string }): Promise<string> };
const bridge = (): Bridge | null => { const k = (window as unknown as { kurokawaTools?: Partial<Bridge> }).kurokawaTools; return k?.svpStatus && k.svpApply ? (k as Bridge) : null; };
export const svpHere = (): boolean => !!bridge();

export function svpRows(rerender: () => void): HTMLElement {
  const b = bridge(); const box = h('div', { class: 'kt-set-rows kt-svp-rows', 'data-row': 'svp' });
  let status: Status | null = null; let failed = false; let busy = false; let error = ''; let fixOpen = false;
  const check = () => { status = null; failed = false; draw(); void b?.svpStatus().then((s) => { if (s && typeof s === 'object') status = s; else failed = true; }).catch(() => { failed = true; }).finally(draw); };
  const set = (o: Partial<PlayerPrefs>) => { updatePrefs(o); draw(); rerender(); };
  const apply = async (target: string, on: boolean) => {
    if (!b || busy) return; busy = true; error = ''; draw();
    try { const vpy = await b.svpApply({ target }); set({ svpVpy: vpy, ...(on ? { svp: true } : {}) }); } catch (e) { error = t('svpErrSetup', { err: String((e as Error)?.message ?? e) }); }
    busy = false; draw();
  };
  const launch = async () => { if (!b || busy) return; busy = true; error = ''; draw(); try { await b.svpLaunch(); } catch (e) { error = t('svpErrLaunch', { err: String((e as Error)?.message ?? e) }); } busy = false; draw(); };
  const draw = () => {
    const P = getPrefs(); const s = status; const linux = !!s?.linux; const checking = !s && !failed;
    const supported = !!s?.supported; const ready = !!s?.ready; const loadFailed = s?.loadable === false;
    const eng: [string, 'ok' | 'bad' | 'neutral', string] = failed ? [t('svpCheckFailed'), 'bad', t('svpCheckFailedHint')] : checking ? [t('svpChecking'), 'neutral', t('svpCheckingHint')]
      : !supported ? [t('svpUnavailable'), 'bad', t('svpUnsupported')] : loadFailed ? [t('svpNeedsRepair'), 'bad', t('svpNeedsRepairHint')]
      : ready ? [t('svpReady'), 'ok', linux ? t('svpReadyLinux') : t('svpReadyHint')] : s?.installed ? [t('svpNotDetected'), 'bad', t('svpNotDetectedHint')] : [t('svpNotInstalled'), 'neutral', t('svpNotInstalledHint')];
    const btn = (label: string, act: string, fn: () => void, primary = false) => h('button', { type: 'button', class: `btn ${primary ? 'filled' : 'tonal'} small`, 'data-act': act, disabled: busy, onclick: fn }, label);
    const engine = h('div', { class: 'row kt-svp-engine', 'data-svp': 'engine', 'data-state': eng[1] }, h('span', null, t('svpEngine'), h('small', { class: 'src' }, eng[2])),
      h('div', { class: 'kt-svp-acts' }, h('span', { class: 'kt-svp-pill', 'data-tone': eng[1], role: 'status' }, h('i', { 'aria-hidden': 'true' }), eng[0]),
        ...(checking ? [] : [btn(t('svpCheckAgain'), 'check', check)]), ...(loadFailed ? [btn(t('svpHowFix'), 'fix', () => { fixOpen = !fixOpen; draw(); })] : []),
        ...(!supported ? [] : s?.installed ? [btn(t('svpOpen'), 'open', () => void launch())] : [btn(t('svpGet'), 'get', () => void import('../native').then((N) => N.openExternal(linux ? 'https://www.svp-team.com/wiki/SVP:Linux' : 'https://www.svp-team.com/get/')), true)])));
    const canOn = P.svp || (ready && !loadFailed && !busy);
    const lock = busy ? t('svpBusy') : P.svp ? '' : checking ? t('svpCheckingLock') : failed ? t('svpCheckFirst') : !supported ? t('svpUnsupported') : !ready || loadFailed ? t('svpFinishSetup') : '';
    const enable = h('label', { class: 'row switch-row', 'data-svp': 'enable' }, h('span', null, t('svpEnable'), h('small', { class: 'src' }, lock || (ready ? (linux ? t('svpEnableHintLinux') : t('svpEnableHint')) : t('svpEnableNotReady')))),
      h('input', { type: 'checkbox', role: 'switch', checked: !!P.svp, disabled: !canOn, onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; if (!on) set({ svp: false }); else void apply(P.svpTarget ?? 'double', true); } }));
    const seg = (key: string, label: string, hint: string, opts: [string, string][], cur: string, fn: (v: string) => void) => h('div', { class: 'row kt-svp-seg', 'data-svp': key, 'aria-disabled': String(!P.svp) }, h('span', null, label, h('small', { class: 'src' }, P.svp ? hint : t(key === 'scope' ? 'svpScopeLock' : 'svpRateLock'))),
      h('div', { class: 'kt-svp-segs kt-join', role: 'radiogroup', 'aria-label': label }, ...opts.map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === cur), class: v === cur ? 'on' : '', disabled: !P.svp || busy, onclick: () => fn(v) }, l))));
    const scope = seg('scope', t('svpScope'), t('svpScopeHint'), [['all', t('svpAll')], ['anime', t('svpAnimeOnly')], ['non-anime', t('svpFilms')]], P.svpScope ?? 'all', (v) => set({ svpScope: v as PlayerPrefs['svpScope'] }));
    const rate = seg('rate', t('svpRate'), t('svpRateHint'), [['double', t('svpDouble')], ['48', t('svp48')], ['60', t('svp60')], ['display', t('svpDisplay')]], P.svpTarget ?? 'double', (v) => { updatePrefs({ svpTarget: v as PlayerPrefs['svpTarget'] }); if (P.svp) void apply(v, false); else draw(); });
    box.replaceChildren(h('h4', null, t('svpTitle')), h('p', { class: 'hint' }, linux ? t('svpSubLinux') : t('svpSub')), engine,
      ...(fixOpen && loadFailed ? [h('p', { class: 'hint kt-svp-fix', role: 'note' }, t('svpFixText', { err: s?.loadError ?? 'load error' }))] : []),
      enable, h('div', { class: 'kt-svp-nested' }, scope, rate), ...(error ? [h('p', { class: 'kt-svp-err', role: 'alert' }, error)] : []));
  };
  if (!document.getElementById('kt-svp-css')) document.head.append(h('style', { id: 'kt-svp-css' }, CSS));
  check();
  return box;
}
const CSS = `.kt-svp-acts{display:flex;flex-wrap:wrap;align-items:center;gap:8px;justify-content:flex-end}
.kt-svp-pill{display:inline-flex;align-items:center;gap:8px;font-size:14px;opacity:.85}
.kt-svp-pill i{width:8px;height:8px;border-radius:50%;background:currentColor;opacity:.35}
.kt-svp-pill[data-tone=ok] i{background:#22a06b;opacity:1}.kt-svp-pill[data-tone=bad] i{background:#e5484d;opacity:1}
.kt-svp-nested{padding-inline-start:16px;border-inline-start:2px solid color-mix(in srgb,currentColor 12%,transparent)}
.kt-svp-nested>.kt-svp-seg{padding-block:8px}
.kt-svp-seg[aria-disabled=true]{opacity:.55}
.kt-svp-seg .kt-svp-segs{display:inline-flex;flex-wrap:wrap;gap:4px;padding:3px;border-radius:10px;background:color-mix(in srgb,currentColor 8%,transparent)}
.kt-svp-seg .kt-svp-segs button{border:0;background:none;color:inherit;font:inherit;font-size:13px;min-height:40px;padding:6px 12px;border-radius:8px;cursor:pointer}
html:not(.pc) .kt-svp-seg .kt-svp-segs button{min-height:48px}
.kt-svp-seg .kt-svp-segs button.on{background:var(--kt-accent,#3b82f6);color:#fff}
.kt-svp-seg .kt-svp-segs button:disabled{cursor:default}
.kt-svp-err{color:#e5484d;margin:8px 0 0}`;
