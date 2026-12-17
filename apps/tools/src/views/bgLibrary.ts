// «Your pictures and videos» (Settings → Appearance, a computer's background): the library grid (theme/bgLib.ts) —
// add a picture, a moving picture or a looping video (copied into the app), choose one, adjust it (fit, place, veil,
// blur, panel tint, light glass, the app's colours from it, each one overridable), rename, delete with Undo, the
// storage used — and the Wallpaper Engine browser (theme/weLib.ts, read only): the wallpapers on this computer in a
// windowed grid with search, type and tag filters, sort and counts; a VIDEO wallpaper copied in as a background, the
// others shown and marked for a later update, their preview picture usable as a still. Loaded on first use only; every
// listener, observer, timer and picture it makes is released when its sheet closes.
import { h, icon, toast, openSheet, pickButton } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { libItems, addFile, saveItem, renameItem, deleteItem, sweep, storageUsed, thumbUrl, itemFile, setDraft, coloursOf, cleanName, baseName, lookOf, hexOf, parseHex, shiftHue, BgError, RANGE, DEFAULTS, FX_RANGE, FX_DEFAULTS, BARS, MAX_ITEMS, MAX_TOTAL, PIC_MAX_IN, ANIM_MAX_IN, VID_MAX_IN, VID_MAX_SEC, ANIM_MAX_FRAMES, NAME_MAX, type BgItem, type Fit, type GlassLight, type BgFault, type Look, type BarKey, type Fx, type Surf } from '../theme/bgLib';
import { PRESETS, PRESETS_MAX, ownPresets, savePreset, removePreset, samePreset, applyMockFx, wantSolid, type PresetLook } from '../theme/wallFx';
import { weBridge, detect, listAll, sourcesFromChosen, previewBitmap, readInside, WeError, type WeItem, type WeSource, type WeType, type WeBridge } from '../theme/weLib';
import { MAX_PIXELS } from '../anime/covers';
import type { RGBA } from '../theme/themes';

const CSS_ID = 'kt-bglib-css';
const STYLE = `.bgl .abg-thumb{position:relative}
.bgl-badge{position:absolute;inset-inline-start:6px;bottom:6px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:var(--md-surface-container-highest,var(--md-surface));color:var(--md-on-surface);box-shadow:0 0 0 1px var(--md-outline-variant)}
.bgl-missing .abg-thumb{opacity:.45}
.bgl-icon{display:grid;place-items:center;opacity:1;background:color-mix(in srgb,var(--md-primary) 10%,transparent);box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--md-primary) 40%,transparent)}
.bgl-icon svg{width:28px;height:28px;fill:none;stroke:var(--md-primary);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.bgl-tile-act .abg-name{color:var(--md-primary);font-weight:600}
.bgl-notes{display:flex;flex-direction:column;gap:4px;margin-top:10px}
.bg-sheet .mix-section{display:flex;flex-direction:column;gap:10px;padding:10px 14px 12px;border-radius:var(--sh-md,14px);background:color-mix(in srgb,var(--md-primary) 6%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--md-primary) 16%,transparent)}
.bg-sheet .mix-section>h4{margin:0;font-size:13.5px;font-weight:650;color:var(--md-on-surface)}
.bgl-swrow{display:grid;grid-template-columns:minmax(0,1fr);gap:6px}
.bgl-swrow>span{font-size:13px;color:var(--md-on-surface-variant)}
.bgl-sws{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.bgl-sw{width:32px;height:32px;border-radius:50%;border:0;padding:0;cursor:pointer;background:var(--sw);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--md-on-surface) 25%,transparent);position:relative;flex:none}
.bgl-sw.on{box-shadow:0 0 0 2px var(--md-surface),0 0 0 4px var(--md-on-surface)}
.bgl-sw.auto{width:auto;min-width:72px;padding-block:0;padding-inline:34px 12px;border-radius:999px;background:var(--md-surface-container-high,var(--md-surface));color:var(--md-on-surface);font:inherit;font-size:13px;height:32px}
.bgl-sw.auto::before{content:'';position:absolute;inset-inline-start:8px;top:7px;width:18px;height:18px;border-radius:50%;background:var(--sw)}
.bgl-sw.own{display:grid;place-items:center;background:var(--md-surface-container-high,var(--md-surface));overflow:hidden}
.bgl-sw.own svg{width:16px;height:16px;fill:none;stroke:var(--md-on-surface);stroke-width:2}
.bgl-sw.own input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer;border:0;padding:0}
.bg-sheet .switch-row{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:48px}
.bg-sheet .switch-row small{display:block;font-size:12.5px;color:var(--md-on-surface-variant);margin-top:2px}
html.pc .sheet.we-sheet{max-width:1040px;width:min(1040px,calc(100vw - 48px))}
.we-sheet .sheet-body{display:flex;flex-direction:column;gap:12px;padding-bottom:24px;font-size:14px}
.we-sheet .sheet-body>*{flex:none;margin:0}
.we-acts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;max-width:520px}
.we-acts .btn{min-width:0}
.we-filters{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.we-filters .chip{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 14px;border-radius:999px;border:0;cursor:pointer;font:inherit;font-size:13px;background:var(--md-surface-container-high,var(--md-surface));color:var(--md-on-surface);box-shadow:inset 0 0 0 1px var(--md-outline-variant)}
.we-filters .chip.on{background:var(--md-primary);color:var(--md-on-primary);box-shadow:none}
.we-picks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 24px}
@media (max-width:640px){.we-picks{grid-template-columns:minmax(0,1fr)}}
.we-search input{height:44px}
.we-grid{position:relative;width:100%}
.we-tile{position:absolute;top:0;left:0;display:flex;flex-direction:column;gap:6px;padding:4px;border:0;border-radius:var(--sh-md,14px);background:none;color:var(--md-on-surface);font:inherit;font-size:13px;text-align:start;cursor:pointer;box-sizing:border-box}
.we-tile:focus-visible{outline:2px solid var(--md-primary);outline-offset:2px}
.we-tile canvas{display:block;width:100%;aspect-ratio:16/9;border-radius:var(--sh-sm,10px);background:var(--md-surface-container-high,var(--md-surface));box-shadow:inset 0 0 0 1px var(--md-outline-variant)}
.we-tile .we-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-inline:2px}
html[dir='rtl'] .we-tile .we-name{text-align:right}
.we-tile .we-type{position:absolute;inset-inline-start:10px;top:10px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:var(--md-surface-container-highest,var(--md-surface));color:var(--md-on-surface);box-shadow:0 0 0 1px var(--md-outline-variant)}
.we-tile .we-later{position:absolute;inset-inline-end:10px;top:10px;padding:2px 8px;border-radius:999px;font-size:12px;background:color-mix(in srgb,var(--md-tertiary,var(--md-primary)) 22%,var(--md-surface));color:var(--md-on-surface)}
.we-detail canvas{display:block;width:100%;max-width:640px;aspect-ratio:16/9;border-radius:var(--sh-md,14px);background:var(--md-surface-container-high,var(--md-surface))}
.we-detail .sheet-body{display:flex;flex-direction:column;gap:10px}
.we-tags{display:flex;flex-wrap:wrap;gap:6px}
.we-tags span{padding:2px 10px;border-radius:999px;font-size:12px;background:var(--md-surface-container-high,var(--md-surface));box-shadow:inset 0 0 0 1px var(--md-outline-variant)}
html.pc .sheet.wall-sheet{max-width:720px}
.wall-previews{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.29fr);gap:14px;align-items:start;width:100%;max-width:600px;align-self:center}
.wall-previews figure{margin:0;display:flex;flex-direction:column;gap:6px;min-width:0}
.wall-previews figcaption{font-size:12.5px;color:var(--md-on-surface-variant);text-align:center;overflow-wrap:anywhere}
.wall-sheet .wall-previews .abg-preview{max-width:none;width:100%;align-self:stretch}
.wall-sheet .wall-previews .wall-wide{aspect-ratio:16/10}.wall-sheet .wall-previews .wall-tall{aspect-ratio:9/19.5;border-radius:var(--sh-md,14px)}
.wall-focus-wrap{display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.wall-focus{position:relative;max-width:100%;border-radius:var(--sh-md,14px);overflow:hidden;touch-action:none;cursor:crosshair;background:var(--md-surface-container-high,var(--md-surface));box-shadow:inset 0 0 0 1px var(--md-outline-variant);user-select:none}
.wall-focus img{display:block;width:100%;height:100%;object-fit:fill;pointer-events:none}
.wall-dot{position:absolute;width:48px;height:48px;margin:0;padding:0;border:0;background:none;transform:translate(-50%,-50%);cursor:grab;border-radius:50%}
.wall-dot::before{content:'';position:absolute;inset:12px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 2px rgb(0 0 0 / .65),inset 0 0 0 2px rgb(0 0 0 / .45)}
.wall-dot::after{content:'';position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:#fff;box-shadow:0 0 0 1px rgb(0 0 0 / .6)}
.wall-dot:focus-visible{outline:none}.wall-dot:focus-visible::before{box-shadow:0 0 0 2px rgb(0 0 0 / .65),0 0 0 6px var(--md-primary)}
.wall-sheet .segmented button{min-height:48px}
.wall-sheet .segmented button[aria-checked='true']{background:var(--md-primary);color:var(--md-on-primary);border-radius:var(--sh-full);font-weight:600}
.wall-reset small{display:block;font-weight:400;margin-top:2px}
.wall-sheet .wall-wide .abg-sample{pointer-events:none}
.wfx-mock{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-size:9.5px;line-height:1.25;color:var(--md-on-surface)}
.wfx-mock b,.wfx-mock small{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.wfx-mock small{color:var(--md-on-surface-variant);font-size:8.5px}
.wfx-m,.wfx-m-desk{position:absolute;box-sizing:border-box;padding:4px 6px;background-image:linear-gradient(rgb(var(--wfx-g) / var(--wfx-p,0)),rgb(var(--wfx-g) / var(--wfx-p,0)));transition:outline-color .2s}
.wfx-m-rail,.wfx-m-top,.wfx-m-nav,.wfx-m-status{background-color:color-mix(in srgb,var(--wfx-bar-base) 85%,transparent)}
.wfx-m-card{background-color:color-mix(in srgb,var(--wfx-pan-base) 88%,transparent);border-radius:7px;box-shadow:inset 0 0 0 1px var(--wfx-line)}
.wfx-m-sht{background-color:color-mix(in srgb,var(--wfx-sht-base) 94%,transparent);border-radius:9px;box-shadow:inset 0 0 0 1px var(--wfx-line),0 8px 18px -8px rgb(0 0 0 / .5)}
.wfx-m-desk{background:color-mix(in srgb,var(--wfx-desk-base) 92%,transparent);padding:0}
.wfx-m i{display:block;height:5px;margin-top:5px;border-radius:3px;background:color-mix(in srgb,var(--md-on-surface) 30%,transparent)}
.wall-wide .wfx-m-rail{inset-block:0;inset-inline-start:0;width:19%}.wall-wide .wfx-m-top{top:0;inset-inline:19% 0;height:12%;display:flex;align-items:center}
.wall-wide .wfx-m-desk{inset-block:12% 0;inset-inline:19% 0;border-start-start-radius:8px}.wall-wide .wfx-m-status{bottom:0;inset-inline:19% 0;height:9%;display:flex;align-items:center}
.wall-wide .wfx-m-card{top:19%;inset-inline-start:24%;width:42%;height:28%}.wall-wide .wfx-m-card+.wfx-m-card{top:52%;height:22%}
.wall-wide .wfx-m-sht{bottom:13%;inset-inline-end:5%;width:30%;height:44%}
.wall-tall .wfx-m-top{top:0;inset-inline:0;height:9%;display:flex;align-items:flex-end}.wall-tall .wfx-m-nav{bottom:0;inset-inline:0;height:9%;display:flex;align-items:center;justify-content:space-around}
.wall-tall .wfx-m-card{top:13%;inset-inline:6%;height:17%}.wall-tall .wfx-m-card+.wfx-m-card{top:34%}
.wall-tall .wfx-m-sht{bottom:0;inset-inline:0;height:30%;border-end-start-radius:0;border-end-end-radius:0}
.wfx-prev.wfx-hl-bars [data-g=bars],.wfx-prev.wfx-hl-pan [data-g=pan],.wfx-prev.wfx-hl-sht [data-g=sht]{outline:2px solid var(--md-primary);outline-offset:-2px}
.wall-sheet .wall-previews{position:sticky;top:-12px;z-index:3;padding-block:6px 10px;background:var(--th-solid-high,var(--md-surface-container-high,var(--md-surface)));box-shadow:0 10px 12px -12px rgb(0 0 0 / .45)}
@media (max-height:640px){.wall-sheet .wall-previews{position:static;box-shadow:none}}
html:not(.pc) .wall-sheet .wall-previews{max-width:340px}
@media (max-width:420px) and (max-height:760px){html:not(.pc) .wall-sheet .wall-previews{max-width:250px;gap:10px;padding-block:4px 6px}html:not(.pc) .wall-sheet .wall-previews figcaption{font-size:11.5px;line-height:14px}html:not(.pc) .wall-sheet .wall-previews figure{gap:3px}}
.wfx-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.wfx-head>h4{margin:0;font-size:13.5px;font-weight:650}
.wfx-head .btn{min-height:36px}html:not(.pc) .wfx-head .btn{min-height:48px}
.wfx-surf{display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid color-mix(in srgb,var(--md-on-surface) 10%,transparent)}.wfx-surf>h5{margin:0;font-size:13px;font-weight:600;color:var(--md-on-surface)}
.wfx-chips{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.wfx-chips .chip{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:0 14px;border-radius:999px;border:0;cursor:pointer;font:inherit;font-size:13px;background:var(--md-surface-container-high,var(--md-surface));color:var(--md-on-surface);box-shadow:inset 0 0 0 1px var(--md-outline-variant)}
.wfx-chips .chip[aria-checked='true']{background:color-mix(in srgb,var(--md-primary) 24%,var(--md-surface-container-high,var(--md-surface)));color:var(--md-on-surface);box-shadow:inset 0 0 0 1.5px var(--md-primary);font-weight:600}.wfx-own:has(.chip[aria-checked='true']){box-shadow:inset 0 0 0 1.5px var(--md-primary)}.wfx-own .chip[aria-checked='true']{box-shadow:none}
.wfx-own{display:inline-flex;align-items:center;border-radius:999px;box-shadow:inset 0 0 0 1px var(--md-outline-variant)}.wfx-own .chip{box-shadow:none}
.wfx-own .icon-btn{width:40px;height:40px}html:not(.pc) .wfx-chips .chip{min-height:48px}html:not(.pc) .wfx-own .icon-btn{width:48px;height:48px}
html:not(.pc) .bg-sheet .bgl-sw{width:48px;height:48px}html:not(.pc) .bg-sheet .bgl-sw.auto{width:auto;height:48px}html:not(.pc) .bg-sheet .bgl-sw.auto::before{top:15px}`;
function css(): void { if (!document.getElementById(CSS_ID)) { const s = document.createElement('style'); s.id = CSS_ID; s.textContent = STYLE; document.head.append(s); } }
const tk = (k: string, v?: Record<string, string | number>): string => t(k as 'bgAdd', v);
const pct = (v: number): string => `${localDigits(Math.round(v * 100))}%`;
const cssCol = (c: RGBA): string => `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`;
const isPc = (): boolean => document.documentElement.classList.contains('pc');

/** Why a file was refused, in the reader's words, with its cap. */
export function faultText(f: BgFault | string): string {
  switch (f) {
    case 'notMedia': return t('bgErrNotMedia');
    case 'tooLarge': return t('bgErrTooLarge', { pic: formatBytes(PIC_MAX_IN), anim: formatBytes(ANIM_MAX_IN), vid: formatBytes(VID_MAX_IN) });
    case 'tooBig': return t('bgErrTooBig', { n: localDigits(Math.round(MAX_PIXELS * 2 / 1e6)) });
    case 'tooLong': return t('bgErrTooLong', { min: localDigits(VID_MAX_SEC / 60), frames: localDigits(ANIM_MAX_FRAMES) });
    case 'tooShort': return t('bgErrTooShort');
    case 'store': return t('bgErrStore');
    case 'full': return t('bgErrFull', { n: localDigits(MAX_ITEMS) });
    case 'total': return t('bgErrTotal', { size: formatBytes(MAX_TOTAL) });
    case 'missing': return t('weErrMissing');
    case 'outside': return t('weErrOutside');
    case 'notImage': return t('bgErrNotMedia');
    default: return t('bgErrDecode');
  }
}
/** A file chosen on the computer (null when the chooser was closed). */
function pickLocal(): Promise<File | null> {
  return new Promise((res) => {
    // (A phone: pictures — a wallpaper there is drawn once and kept still.)
    const f = h('input', { type: 'file', accept: isPc() ? 'image/*,video/mp4,video/webm,video/quicktime,.gif,.apng,.webp,.mp4,.webm,.mov,.m4v' : 'image/*', style: { display: 'none' } }) as HTMLInputElement;
    f.addEventListener('change', () => { res(f.files?.[0] ?? null); f.remove(); });
    f.addEventListener('cancel', () => { res(null); f.remove(); });
    document.body.append(f); f.click();
  });
}
const reload = (): Promise<void> => import('../theme/animbg').then((m) => m.reloadAnimBg());
/** A file put into the library and chosen as the background, with what happened said. */
async function addAndUse(file: Blob, name: string, from: 'file' | 'we', rerender: () => void): Promise<boolean> {
  toast(t('bgAdding', { name }), 'info', 60_000);
  try {
    const it = await addFile(file, name, from);
    updateSettings({ animBg: `scene:user:${it.id}` });
    toast(t('bgAdded', { name: it.name })); rerender(); return true;
  } catch (e) { toast(faultText(e instanceof BgError || e instanceof WeError ? e.fault : 'decode'), 'error', 7000); return false; }
}

/* ---------- the grid in Appearance ---------- */
/** The library's rows (filled into `host`, a row the Appearance page drew): the tiles, the chosen one's actions, the
 *  storage used. */
export function fillLibrary(host: HTMLElement, rerender: () => void): void {
  css(); void sweep();
  const s = getSettings(); const items = libItems(); const cur = (s.animBg ?? '').startsWith('scene:user:') ? (s.animBg as string).slice(11) : '';
  const tiles: HTMLElement[] = [];
  const kindLabel = (it: BgItem): string => t(it.kind === 'video' ? 'bgKindVideo' : it.kind === 'anim' && !it.still ? 'bgKindAnim' : 'bgKindImage');
  for (const it of items) {
    const on = it.id === cur; const th = h('span', { class: 'abg-thumb' }, it.kind !== 'image' ? h('span', { class: 'bgl-badge' }, kindLabel(it)) : null);
    const b = h('button', { type: 'button', class: 'abg-tile' + (on ? ' on' : ''), role: 'radio', 'aria-checked': on ? 'true' : 'false', 'data-bg': it.id, title: `${it.name} · ${kindLabel(it)} · ${formatBytes(it.bytes)}`, onclick: () => { updateSettings({ animBg: `scene:user:${it.id}` }); rerender(); } },
      th, h('span', { class: 'abg-name', dir: 'auto' }, it.name));
    tiles.push(b);
    void thumbUrl(it.id).then((u) => { if (u) { th.style.backgroundImage = `url("${u}")`; th.classList.add('drawn'); } else b.classList.add('bgl-missing'); });
  }
  const act = (cls: string, ic: string, label: string, hint: string, run: () => void, data: string) => h('button', { type: 'button', class: `abg-tile bgl-tile-act ${cls}`, title: hint, [`data-${data}`]: '', onclick: run }, h('span', { class: 'abg-thumb bgl-icon' }, icon(ic)), h('span', { class: 'abg-name' }, label));
  const add = act('', 'plus', t('bgAdd'), t('bgAddHint', { pic: formatBytes(PIC_MAX_IN), vid: formatBytes(VID_MAX_IN), min: localDigits(VID_MAX_SEC / 60) }), () => void pickLocal().then((f) => { if (f) void addAndUse(f, baseName(f.name), 'file', rerender); }), 'bg-add');
  const we = isPc() && weBridge() ? act('', 'images', t('bgWe'), t('bgWeHint'), () => openWe(rerender), 'bg-we') : null;
  const head = h('div', { class: 'abg-group-title' }, items.length ? t('bgLibTitleN', { n: localDigits(items.length) }) : t('animBgMine'));
  const grid = h('div', { class: 'abg-tiles', role: 'radiogroup', 'aria-label': t('animBgMine') }, add, we, ...tiles);
  const chosen = items.find((x) => x.id === cur);
  const acts = h('div', { class: 'abg-mix-acts', hidden: !chosen },
    h('button', { type: 'button', class: 'btn tonal small', 'data-bg-act': 'adjust', onclick: () => chosen && openControls(chosen, rerender) }, icon('pen'), t('bgAdjust')),
    h('button', { type: 'button', class: 'btn tonal small', 'data-bg-act': 'rename', onclick: () => chosen && renameBg(chosen, rerender) }, icon('type'), t('bgRename')),
    h('button', { type: 'button', class: 'btn tonal small danger', 'data-bg-act': 'delete', onclick: () => chosen && deleteBg(chosen, rerender) }, icon('trash'), t('bgDelete')));
  const notes = h('div', { class: 'bgl-notes' },
    h('small', { class: 'src bgl-store', 'aria-live': 'polite' }, t('bgStorage', { size: formatBytes(storageUsed()), max: formatBytes(MAX_TOTAL) })),
    chosen?.still ? h('small', { class: 'src' }, t('bgStillNote')) : null);
  if (chosen) void thumbUrl(chosen.id).then((u) => { if (!u && notes.isConnected) notes.append(h('small', { class: 'src bgl-missing-note' }, t('bgMissing'))); });
  host.replaceChildren(h('div', { class: 'abg-group bgl' }, head, grid, acts, notes));
}

/** A background renamed (a small sheet with its name). */
function renameBg(it: BgItem, rerender: () => void): void {
  const sh = openSheet(t('bgRenameTitle'), t('close'));
  const input = h('input', { type: 'text', dir: 'auto', maxlength: String(NAME_MAX), value: it.name, 'aria-label': t('bgName'), 'data-bg': 'rename' }) as HTMLInputElement;
  const go = (): void => { if (!renameItem(it.id, input.value)) { input.focus(); return; } sh.close(); rerender(); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  sh.body.append(h('label', { class: 'field' }, h('span', { class: 'label' }, t('bgName')), input));
  sh.actions.classList.add('mix-actions');
  sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('bgCancel')), h('button', { type: 'button', class: 'btn primary', 'data-bg-act': 'rename-ok', onclick: go }, icon('check'), t('bgRename')));
  queueMicrotask(() => { input.focus(); input.select(); });
}
/** A background deleted — at once, with Undo; its files go when the Undo is no longer offered. */
function deleteBg(it: BgItem, rerender: () => void): void {
  const ms = 6000; const { item, restore } = deleteItem(it.id, ms); if (!item) return;
  rerender();
  toast(t('bgDeleted', { name: item.name }), 'info', ms, { label: t('undo'), run: () => { restore(); rerender(); } });
}

/* ---------- the controls sheet ---------- */
/** An own slider (as the mixer's: a styled range, never a number spinner). */
function slider(label: string, [lo, hi]: readonly [number, number], step: number, value: number, say: (v: number) => string, set: (v: number) => void, key: string): HTMLElement {
  const out = h('output', { class: 'mix-val' }, say(value));
  const input = h('input', { type: 'range', min: String(lo), max: String(hi), step: String(step), value: String(value), 'aria-label': label, 'data-bg': key }) as HTMLInputElement;
  const fill = (): void => { input.style.setProperty('--p', `${((Number(input.value) - lo) / (hi - lo)) * 100}%`); }; fill();
  input.addEventListener('input', () => { const v = Number(input.value); out.textContent = say(v); fill(); set(v); });
  return h('div', { class: 'mix-slider' }, h('div', { class: 'mix-slider-head' }, h('span', null, label), out), input);
}
const sw = (label: string, on: boolean, set: (v: boolean) => void, hint: string, key: string): HTMLElement => {
  const i = h('input', { type: 'checkbox', role: 'switch', checked: on, 'data-bg': key, onchange: () => set(i.checked) }) as HTMLInputElement;
  return h('label', { class: 'switch-row' }, h('span', null, label, h('small', null, hint)), i);
};
/** The sheet that adjusts one wallpaper (a background of the library), with live previews of it at two window shapes:
 *  how it is laid out (fit, zoom, its focus point dragged on the whole picture), how it is toned (veil, blur,
 *  brightness, contrast, saturation, a tint), how text stays readable over it (the guard, glass or solid panels, their
 *  opacity), a look of its own for light mode, the app's colours from it; Reset; Save. */
export function openControls(item: BgItem, rerender: () => void): void {
  css();
  const work: BgItem = { ...item, col: { ...item.col }, pal: [...item.pal], lt: item.lt ? { ...item.lt } : undefined };
  /** The look being edited: the dark one (the entry's own) or its light-mode one. */
  let mode: 'dark' | 'light' = document.documentElement.dataset.ui === 'light' && work.lt ? 'light' : 'dark';
  const look = (): Look => (mode === 'light' && work.lt ? work.lt : work);
  const set = <K extends keyof Look>(k: K, v: Look[K]): void => { (look() as Look)[k] = v; };
  const stops: (() => void)[] = []; let timer = 0; let gone = false; let picUrl = ''; let ownUrl = false;
  const sh = openSheet(t('bgCtlTitle', { name: item.name }), t('close'), { onClose: () => { gone = true; clearTimeout(timer); timer = 0; for (const f of stops.splice(0)) f(); setDraft(null); if (ownUrl) URL.revokeObjectURL(picUrl); } });
  sh.el.classList.add('mix-sheet', 'bg-sheet', 'wall-sheet');
  // (Two previews — a wide window and an upright phone —, so the focus point can be seen kept at both shapes.)
  // (Each preview carries the app's surfaces in small — the bars, a raised sheet, cards, a menu — drawn with the
  //  effects being edited, so each group's change shows at once; the group being changed is outlined.)
  const mb = (cls: string, g: string, ...kids: Node[]) => h('div', { class: `wfx-m ${cls}`, 'data-g': g }, ...kids);
  const wide = h('div', { class: 'abg-preview mix-preview wall-wide', role: 'img', 'aria-label': t('wallPreviewWide') },
    h('div', { class: 'wfx-mock', 'aria-hidden': 'true' }, h('div', { class: 'wfx-m-desk', 'data-g': 'pan' }),
      mb('wfx-m-rail', 'bars', h('b', null, t('wfxBarRail')), h('i'), h('i'), h('i')), mb('wfx-m-top', 'bars', h('b', null, t('wfxBarTop'))),
      mb('wfx-m-card', 'pan', h('b', null, t('animBgSample')), h('small', null, t('animBgSampleDim'))), mb('wfx-m-card', 'pan', h('b', null, t('wfxGroupPanels'))),
      mb('wfx-m-sht', 'sht', h('b', null, t('wfxGroupSheets')), h('i'), h('i'), h('i')), mb('wfx-m-status', 'bars', h('small', null, t('wfxBarStatus')))));
  const tall = h('div', { class: 'abg-preview wall-tall', role: 'img', 'aria-label': t('wallPreviewTall') },
    h('div', { class: 'wfx-mock', 'aria-hidden': 'true' }, mb('wfx-m-top', 'bars', h('b', null, t('wfxBarTop'))), mb('wfx-m-card', 'pan', h('b', null, t('animBgSample')), h('small', null, t('animBgSampleDim'))), mb('wfx-m-card', 'pan', h('b', null, t('wfxGroupPanels'))),
      mb('wfx-m-sht', 'sht', h('b', null, t('wfxGroupSheets')), h('i'), h('i')), mb('wfx-m-nav', 'bars', h('i', { style: { width: '14px' } }), h('i', { style: { width: '14px' } }), h('i', { style: { width: '14px' } }))));
  const previews = h('div', { class: 'wall-previews' },
    h('figure', null, wide, h('figcaption', null, t('wallPreviewWide'))), h('figure', null, tall, h('figcaption', null, t('wallPreviewTall'))));
  // (The previews: the draft drawn as it will be — the look being edited, in this mode's colours — re-made a moment after
  //  a change.)
  const show = (): void => {
    if (gone) return; const l = look(); setDraft({ ...work, ...l, lt: undefined });
    clearTimeout(timer); timer = window.setTimeout(() => { timer = 0; if (gone) return; void import('../theme/animbg').then((m) => { if (gone) return; for (const f of stops.splice(0)) f(); stops.push(m.previewAnimBg(wide, 'scene:user:~draft', { art: true }), m.previewAnimBg(tall, 'scene:user:~draft', { art: true })); }); }, stops.length ? 220 : 0);
  };
  // (The surfaces' effects on the previews: at once, no redraw of the picture. The theme's colours read once.)
  let th: { ground: RGBA; texts: RGBA[]; light: boolean } | null = null; let hlTimer = 0;
  void import('../theme/animbg').then((m) => { if (gone) return; const x = m.sceneTheme(); th = { ground: x.ground, texts: x.texts, light: x.light }; showFx(); });
  stops.push(() => clearTimeout(hlTimer));
  const showFx = (group?: 'bars' | 'pan' | 'sht'): void => {
    if (gone || !th) return; const l = look(); const ui = coloursOf(work);
    const ctx = { ground: th.ground, texts: th.texts, pic: ui?.tint ?? ui?.accent ?? null, solid: wantSolid(l.light === 'on'), rtl: document.documentElement.dir === 'rtl' };
    // (The picture's farthest colour from the ground — pushed toward its extreme, as a few of its pixels will be —, faded
    //  and veiled as the look says: what a clear surface's text must be read over.)
    const g = th.ground; const lumOf = (c: RGBA): number => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    const pal = work.pal.map(parseHex); let worst: RGBA | null = pal.reduce<RGBA | null>((a, c) => (!a || Math.abs(lumOf(c) - lumOf(g)) > Math.abs(lumOf(a) - lumOf(g)) ? c : a), null);
    const toward = (a: RGBA, b: RGBA, k: number): RGBA => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, 1];
    if (worst) { worst = toward(worst, th.light ? [0, 0, 0, 1] : [255, 255, 255, 1], 0.3); worst = toward(worst, g, 1 - l.fx.op); worst = toward(worst, g, l.dim); }
    for (const el of [wide, tall]) { el.style.setProperty('--wfx-g', `${Math.round(g[0])} ${Math.round(g[1])} ${Math.round(g[2])}`); applyMockFx(el, l.fx, ctx, worst); }
    if (group) { for (const el of [wide, tall]) { el.classList.remove('wfx-hl-bars', 'wfx-hl-pan', 'wfx-hl-sht'); el.classList.add(`wfx-hl-${group}`); } clearTimeout(hlTimer); hlTimer = window.setTimeout(() => { for (const el of [wide, tall]) el.classList.remove('wfx-hl-bars', 'wfx-hl-pan', 'wfx-hl-sht'); }, 1400); }
  };
  // (The focus point, dragged on the whole picture: a picture larger than the window keeps it in the middle as far as it
  //  can; the arrow keys move it too.)
  const dot = h('button', { type: 'button', class: 'wall-dot', 'aria-label': t('wallFocus'), 'data-bg': 'focus' });
  const img = h('img', { alt: '', draggable: false }) as HTMLImageElement;
  const ratio = Math.max(1, work.w) / Math.max(1, work.h);
  const pad = h('div', { class: 'wall-focus', dir: 'ltr', style: { aspectRatio: `${Math.max(1, work.w)} / ${Math.max(1, work.h)}`, width: `min(100%, ${Math.round(230 * ratio)}px)` } }, img, dot);
  const sayFocus = (): void => { dot.style.left = `${look().x * 100}%`; dot.style.top = `${look().y * 100}%`; dot.setAttribute('aria-valuetext', `${pct(look().x)}, ${pct(look().y)}`); };
  const moveTo = (e: PointerEvent): void => { const r = pad.getBoundingClientRect(); if (!r.width || !r.height) return; set('x', +Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)).toFixed(3)); set('y', +Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)).toFixed(3)); sayFocus(); syncXY(); show(); };
  pad.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); pad.setPointerCapture(e.pointerId); dot.focus({ preventScroll: true }); moveTo(e); });
  pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) moveTo(e); });
  dot.addEventListener('keydown', (e) => {
    // (The picture is never mirrored: left is its left in either direction.)
    const d = e.shiftKey ? 0.1 : 0.02;
    const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0; const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
    if (!dx && !dy) return; e.preventDefault(); set('x', +Math.min(1, Math.max(0, look().x + dx)).toFixed(3)); set('y', +Math.min(1, Math.max(0, look().y + dy)).toFixed(3)); sayFocus(); syncXY(); show();
  });
  void (async () => {
    if (item.kind === 'image') { const b = await itemFile(item); if (b && !gone) { picUrl = URL.createObjectURL(b); ownUrl = true; } }
    if (!picUrl && !gone) picUrl = await thumbUrl(item.id);
    if (!gone && picUrl) img.src = picUrl;
  })();
  let syncXY = (): void => undefined;
  const controls = h('div', { class: 'mix-controls' });
  const section = (key: string, title: string, ...kids: (Node | null)[]): HTMLElement => h('div', { class: 'mix-section', 'data-sec': key }, h('h4', null, title), ...kids);
  /** A group of the effects: its name, its own Reset, its controls. */
  const group = (key: string, title: string, reset: () => void, ...kids: (Node | null)[]): HTMLElement => h('div', { class: 'mix-section wfx-group', 'data-sec': key },
    h('div', { class: 'wfx-head' }, h('h4', null, title), h('button', { type: 'button', class: 'btn tonal small', 'data-bg-act': `reset-${key}`, 'aria-label': t('wfxResetGroup', { group: title }), title: t('wfxResetGroup', { group: title }), onclick: reset }, icon('refresh'), t('wallReset'))), ...kids);
  /** The look being edited saved as a preset of the reader's own (a small sheet with its name). */
  const savePresetSheet = (): void => {
    if (ownPresets().length >= PRESETS_MAX) { toast(t('wfxPresetFull', { n: localDigits(PRESETS_MAX) }), 'error', 6000); return; }
    const d = openSheet(t('wfxSavePreset'), t('close'), { stack: true });
    const input = h('input', { type: 'text', dir: 'auto', maxlength: '32', value: t('wfxPresetN', { n: localDigits(ownPresets().length + 1) }), 'aria-label': t('wfxPresetName'), 'data-bg': 'preset-name' }) as HTMLInputElement;
    const go = (): void => { const l = look(); const p = savePreset(input.value, { dim: l.dim, blur: l.blur, fx: l.fx }); if (!p) { input.focus(); return; } d.close(); if (!gone) build(); toast(t('wfxPresetSaved', { name: p.name })); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    d.body.append(h('label', { class: 'field' }, h('span', { class: 'label' }, t('wfxPresetName')), input));
    d.actions.classList.add('mix-actions');
    d.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, t('bgCancel')), h('button', { type: 'button', class: 'btn primary', 'data-bg-act': 'preset-ok', onclick: go }, icon('check'), t('wfxSavePreset')));
    queueMicrotask(() => { input.focus(); input.select(); });
  };
  const build = (): void => {
    controls.replaceChildren(); const l = look();
    const row = (label: string, control: Node) => h('div', { class: 'mix-row' }, h('span', { class: 'mix-label' }, label), control);
    // (Dark and light: one look for both, or a look of its own for light mode — the one being edited chosen here.)
    const modes = h('div', { class: 'mix-section wall-modes', 'data-sec': 'modes' },
      sw(t('wallOwnLight'), !!work.lt, (v) => { work.lt = v ? { ...lookOf(work, false) } : undefined; mode = v ? 'light' : 'dark'; build(); show(); showFx(); }, t('wallOwnLightHint'), 'own-light'),
      work.lt ? h('div', { class: 'segmented wall-mode-seg', role: 'radiogroup', 'aria-label': t('wallEditing') }, ...(['dark', 'light'] as const).map((m) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(mode === m), class: mode === m ? 'on' : '', 'data-wall-mode': m, onclick: () => { mode = m; build(); show(); showFx(); } }, t(m === 'dark' ? 'wallEditDark' : 'wallEditLight')))) : null);
    const fits: [Fit, string][] = [['cover', t('bgFitCover')], ['contain', t('bgFitContain')], ['fill', t('bgFitFill')], ['tile', t('wallFitTile')], ['center', t('bgFitCenter')]];
    const xs = slider(t('bgPosX'), RANGE.pos, 0.01, l.x, pct, (v) => { set('x', v); sayFocus(); show(); }, 'x');
    const ys = slider(t('bgPosY'), RANGE.pos, 0.01, l.y, pct, (v) => { set('y', v); sayFocus(); show(); }, 'y');
    syncXY = () => { for (const [el, v] of [[xs, look().x], [ys, look().y]] as const) { const i = el.querySelector('input')!; i.value = String(v); i.dispatchEvent(new Event('kt-sync')); } };
    // (Left is the picture's left in either direction, as on the focus pad: an Arabic page does not turn this slider.)
    xs.querySelector('input')!.dir = 'ltr';
    for (const el of [xs, ys]) { const i = el.querySelector('input')!; i.addEventListener('kt-sync', () => { el.querySelector('output')!.textContent = pct(Number(i.value)); i.style.setProperty('--p', `${Number(i.value) * 100}%`); }); }
    const layout = section('layout', t('wallLayout'),
      row(t('bgFit'), pickButton(t('bgFit'), fits, l.fit, (v) => { set('fit', v); build(); show(); }, t('close'))),
      slider(t('wallZoom'), RANGE.zoom, 0.05, l.zoom, (v) => t('wallTimes', { n: localDigits(v.toFixed(2)) }), (v) => { set('zoom', v); show(); }, 'zoom'),
      h('div', { class: 'wall-focus-wrap' }, h('span', { class: 'mix-label' }, t('wallFocus')), pad, h('small', { class: 'hint' }, t('wallFocusHint'))),
      h('div', { class: 'mix-pair' }, xs, ys));
    // (The tint: none, one of the picture's colours, or the reader's own — never yellow: moved as the accents are.)
    const tintRow = h('div', { class: 'bgl-sws', role: 'radiogroup', 'aria-label': t('wallTint') });
    const pickTint = (v: string): void => { const c = v ? hexOf(shiftHue(parseHex(v))) : ''; set('tint', c); if (c && !look().tintAmt) set('tintAmt', 0.3); build(); show(); };
    tintRow.append(h('button', { type: 'button', class: 'bgl-sw auto' + (!l.tint ? ' on' : ''), role: 'radio', 'aria-checked': String(!l.tint), 'data-sw': 'tint:none', style: { '--sw': 'transparent' }, onclick: () => pickTint('') }, t('wallTintNone')));
    work.pal.slice(0, 5).forEach((hex, i) => tintRow.append(h('button', { type: 'button', class: 'bgl-sw' + (l.tint === hex ? ' on' : ''), role: 'radio', 'aria-checked': String(l.tint === hex), 'data-sw': `tint:p${i}`, 'aria-label': t('bgColSwatch', { n: localDigits(i + 1) }), title: hex, style: { '--sw': hex }, onclick: () => pickTint(hex) })));
    const ownT = !!l.tint && !work.pal.slice(0, 5).includes(l.tint);
    tintRow.append(h('label', { class: 'bgl-sw own' + (ownT ? ' on' : ''), title: t('bgColCustom'), style: ownT ? { background: l.tint } : {} }, ownT ? null : icon('pen'), h('input', { type: 'color', value: ownT ? l.tint : '#6f8fd8', 'aria-label': t('bgColCustom'), 'data-sw': 'tint:own', onchange: (e: Event) => pickTint((e.target as HTMLInputElement).value.toLowerCase()) })));
    const px = (v: number): string => t('bgPx', { n: localDigits(Math.round(v)) });
    const setFx = (f: Fx): void => set('fx', f);
    const picFx = (k: 'op' | 'vig' | 'grain', v: number): void => { setFx({ ...look().fx, [k]: v }); show(); showFx(); };
    const tone = group('picture', t('wfxGroupPicture'), () => { Object.assign(look(), { dim: DEFAULTS.dim, blur: 0, bri: 1, con: 1, sat: 1, tint: '', tintAmt: 0, fx: { ...look().fx, op: 1, vig: 0, grain: 0 } }); build(); show(); showFx(); },
      h('div', { class: 'mix-pair' },
        slider(t('wfxOpacity'), FX_RANGE.op, 0.01, l.fx.op, pct, (v) => picFx('op', v), 'pic-op'),
        slider(t('bgBlur'), RANGE.blur, 1, l.blur, px, (v) => { set('blur', v); show(); }, 'blur'),
        slider(t('bgDim'), RANGE.dim, 0.01, l.dim, pct, (v) => { set('dim', v); show(); showFx(); }, 'dim'),
        slider(t('wfxVignette'), FX_RANGE.vig, 0.01, l.fx.vig, pct, (v) => picFx('vig', v), 'vig'),
        slider(t('wfxGrain'), FX_RANGE.grain, 0.01, l.fx.grain, pct, (v) => picFx('grain', v), 'grain'),
        slider(t('wallBright'), RANGE.bri, 0.01, l.bri, pct, (v) => { set('bri', v); show(); }, 'bri'),
        slider(t('wallContrast'), RANGE.con, 0.01, l.con, pct, (v) => { set('con', v); show(); }, 'con'),
        slider(t('wallSat'), RANGE.sat, 0.01, l.sat, pct, (v) => { set('sat', v); show(); }, 'sat'),
        l.tint ? slider(t('wallTintAmt'), RANGE.tintAmt, 0.01, l.tintAmt, pct, (v) => { set('tintAmt', v); show(); }, 'tintAmt') : null),
      h('div', { class: 'bgl-swrow' }, h('span', null, t('wallTint')), tintRow));
    const panels: [GlassLight, string][] = [['off', t('wallPanelsGlass')], ['on', t('wallPanelsSolid')], ['auto', t('bgLightAuto')]];
    const read = section('read', t('wallReadable'),
      sw(t('wallGuard'), l.guard, (v) => { set('guard', v); show(); }, t('wallGuardHint'), 'guard'),
      row(t('wallPanels'), pickButton(t('wallPanels'), panels, l.light, (v) => { set('light', v); showFx(); }, t('close'))),
      slider(t('wallPanelOpacity'), RANGE.veil, 0.01, l.veil, pct, (v) => { set('veil', v); }, 'veil'),
      h('p', { class: 'hint' }, t('wallReadHint')));
    // (The surfaces: each value unset is the theme's own — its slider says so until it is moved.)
    const fxSlider = (label: string, r: readonly [number, number], step: number, v: number | undefined, d: number, say: (x: number) => string, put: (x: number) => void, key: string): HTMLElement => {
      const el = slider(label, r, step, v ?? d, say, put, key); if (v === undefined) el.querySelector('output')!.textContent = t('wfxThemeOwn'); return el;
    };
    /** A surface changed (`patch`; a value undefined: back to the theme's): a bar — every bar while they are linked —,
     *  the panels or the sheets. */
    const setSurf = (key: BarKey | 'pan' | 'sht', patch: Surf): void => {
      const f = look().fx; const put = (s: Surf): Surf => { const o: Surf = { ...s, ...patch }; for (const k of Object.keys(o) as (keyof Surf)[]) if (o[k] === undefined) delete o[k]; return o; };
      if (key === 'pan' || key === 'sht') { setFx({ ...f, [key]: put(f[key]) }); showFx(key); return; }
      const bars = { ...f.bars }; for (const b of f.link ? BARS : [key]) bars[b] = put(bars[b]); setFx({ ...f, bars }); showFx('bars');
    };
    const pc = isPc();
    /** One surface's controls: opacity, the blur behind it, its colour (bars), a hairline, a shadow (panels). */
    const surfBlock = (key: BarKey | 'pan' | 'sht', title: string | null, dk: string): HTMLElement => {
      const f = look().fx; const s: Surf = key === 'pan' || key === 'sht' ? f[key] : f.bars[key]; const bar = key !== 'pan' && key !== 'sht';
      const kids: (Node | null)[] = [title ? h('h5', null, title) : null,
        h('div', { class: 'mix-pair' },
          fxSlider(t('wfxOpacity'), FX_RANGE.sop, 0.01, s.op, key === 'sht' ? 0.92 : 0.85, pct, (v) => setSurf(key, { op: v }), `${dk}-op`),
          fxSlider(t('wfxBlurBehind'), FX_RANGE.sblur, 1, s.blur, 0, px, (v) => setSurf(key, { blur: v }), `${dk}-blur`),
          key === 'pan' ? fxSlider(t('wfxShadow'), FX_RANGE.shadow, 0.01, s.shadow, 0.3, pct, (v) => setSurf(key, { shadow: v }), `${dk}-shadow`) : null)];
      if (bar) {
        // (Its colour: the theme's, the picture's, or the reader's own — never yellow, and drawn toward the ground as far
        //  as the text needs.)
        const row = h('div', { class: 'bgl-sws', role: 'radiogroup', 'aria-label': t('wallTint') });
        const pick = (v: string | undefined): void => { setSurf(key, { tint: v === undefined || v === 'pic' ? v : hexOf(shiftHue(parseHex(v))) }); build(); };
        const pic = coloursOf(work); const pc0 = pic?.tint ?? pic?.accent;
        const own = !!s.tint && s.tint !== 'pic';
        row.append(...[h('button', { type: 'button', class: 'bgl-sw auto' + (!s.tint ? ' on' : ''), role: 'radio', 'aria-checked': String(!s.tint), 'data-sw': `${dk}-tint:theme`, style: { '--sw': 'var(--wfx-bar-base, var(--md-surface))' }, onclick: () => pick(undefined) }, t('wfxTintTheme')),
          pc0 ? h('button', { type: 'button', class: 'bgl-sw auto' + (s.tint === 'pic' ? ' on' : ''), role: 'radio', 'aria-checked': String(s.tint === 'pic'), 'data-sw': `${dk}-tint:pic`, style: { '--sw': cssCol(pc0) }, onclick: () => pick('pic') }, t('wfxTintPic')) : null,
          h('label', { class: 'bgl-sw own' + (own ? ' on' : ''), title: t('bgColCustom'), style: own ? { background: s.tint } : {} }, own ? null : icon('pen'), h('input', { type: 'color', value: own ? s.tint : '#3d5a80', 'aria-label': t('bgColCustom'), 'data-sw': `${dk}-tint:own`, onchange: (e: Event) => pick((e.target as HTMLInputElement).value.toLowerCase()) }))].filter((x): x is NonNullable<typeof x> => !!x));
        kids.push(h('div', { class: 'bgl-swrow' }, h('span', null, t('wallTint')), row));
      }
      if (key !== 'sht') kids.push(sw(t('wfxLine'), s.line !== false, (v) => setSurf(key, { line: v }), t('wfxLineHint'), `${dk}-line`));
      return h('div', { class: 'wfx-surf', 'data-surf': dk }, ...kids);
    };
    const f = l.fx;
    // (The bars of this kind of device: a computer's sidebar, title bar and status bar; a phone's top and bottom bars.)
    const here: [BarKey, string][] = pc ? [['rail', t('wfxBarRail')], ['top', t('wfxBarTop')], ['status', t('wfxBarStatus')]] : [['top', t('wfxBarTop')], ['nav', t('wfxBarNav')]];
    const barsSec = group('bars', t('wfxGroupBars'), () => { setFx({ ...look().fx, link: true, bars: { ...FX_DEFAULTS.bars } }); build(); showFx('bars'); },
      sw(t('wfxLink'), f.link, (v) => {
        // (Linked again: every bar takes the first one's look.)
        const cur = look().fx; const first = cur.bars[here[0][0]]; setFx({ ...cur, link: v, bars: v ? { rail: { ...first }, top: { ...first }, nav: { ...first }, status: { ...first } } : cur.bars }); build(); showFx('bars');
      }, t('wfxLinkHint'), 'bars-link'),
      ...(f.link ? [surfBlock(here[0][0], null, 'bars')] : here.map(([k, name]) => surfBlock(k, name, k))),
      h('p', { class: 'hint' }, t('wfxBarsHint')));
    const panSec = group('pan', t('wfxGroupPanels'), () => { setFx({ ...look().fx, pan: {} }); build(); showFx('pan'); }, surfBlock('pan', null, 'pan'));
    const shtSec = group('sht', t('wfxGroupSheets'), () => { setFx({ ...look().fx, sht: {} }); build(); showFx('sht'); }, surfBlock('sht', null, 'sht'));
    // (Presets: one tap sets the groups; the reader's own saved and removed.)
    const cur: PresetLook = { dim: l.dim, blur: l.blur, fx: l.fx };
    const usePreset = (pl: PresetLook): void => { set('dim', pl.dim); set('blur', pl.blur); setFx(pl.fx); build(); show(); showFx(); };
    const chips = h('div', { class: 'wfx-chips', role: 'radiogroup', 'aria-label': t('wfxPresets') },
      ...PRESETS.map((p) => { const pl = p.make(look()); const on = samePreset(cur, pl); return h('button', { type: 'button', class: 'chip', role: 'radio', 'aria-checked': String(on), 'data-preset': p.id, onclick: () => usePreset(p.make(look())) }, tk(p.key)); }),
      ...ownPresets().map((p) => h('span', { class: 'wfx-own' },
        h('button', { type: 'button', class: 'chip', role: 'radio', 'aria-checked': String(samePreset(cur, p.look)), 'data-preset': `own:${p.id}`, dir: 'auto', onclick: () => usePreset(p.look) }, p.name),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('wfxPresetRemove', { name: p.name }), title: t('wfxPresetRemove', { name: p.name }), 'data-preset-rm': p.id, onclick: () => { const undo = removePreset(p.id); build(); toast(t('wfxPresetRemoved', { name: p.name }), 'info', 6000, { label: t('undo'), run: () => { undo(); if (!gone) build(); } }); } }, icon('close')))));
    const presets = h('div', { class: 'mix-section wfx-presets', 'data-sec': 'presets' }, h('div', { class: 'wfx-head' }, h('h4', null, t('wfxPresets')),
      h('button', { type: 'button', class: 'btn tonal small', 'data-bg-act': 'save-preset', onclick: () => savePresetSheet() }, icon('plus'), t('wfxSavePreset'))), chips, h('p', { class: 'hint' }, t('wfxPresetsHint')));
    controls.append(presets, modes, layout, tone, barsSec, panSec, shtSec, read);
    // (The app's colours from this background: the switch is the page's own («Match the app's colours to the
    //  background»); each colour Auto, one of the picture's, or the reader's own.)
    const sec = h('div', { class: 'mix-section', 'data-sec': 'colours' }, h('h4', null, t('bgColours')),
      sw(t('animBgTintRow'), getSettings().animBgTint === true, (v) => { updateSettings({ animBgTint: v }); }, t('bgColoursHint'), 'tint-on'));
    const auto = coloursOf({ pal: work.pal, col: { accent: 'auto', accent2: 'auto', tint: 'auto' } });
    for (const role of ['accent', 'accent2', 'tint'] as const) {
      const ch = work.col[role]; const wrap = h('div', { class: 'bgl-sws', role: 'radiogroup', 'aria-label': t(role === 'accent' ? 'bgAccent' : role === 'accent2' ? 'bgAccent2' : 'bgTint') });
      const pick = (v: string): void => { work.col[role] = v; build(); };
      const a = auto?.[role];
      wrap.append(h('button', { type: 'button', class: 'bgl-sw auto' + (ch === 'auto' ? ' on' : ''), role: 'radio', 'aria-checked': String(ch === 'auto'), 'data-sw': `${role}:auto`, style: { '--sw': a ? cssCol(a) : 'var(--md-primary)' }, onclick: () => pick('auto') }, t('bgColAuto')));
      work.pal.slice(0, 5).forEach((hex, i) => wrap.append(h('button', { type: 'button', class: 'bgl-sw' + (ch === `p${i}` ? ' on' : ''), role: 'radio', 'aria-checked': String(ch === `p${i}`), 'data-sw': `${role}:p${i}`, 'aria-label': t('bgColSwatch', { n: localDigits(i + 1) }), title: hex, style: { '--sw': hex }, onclick: () => pick(`p${i}`) })));
      const own = ch.startsWith('#'); const input = h('input', { type: 'color', value: own ? ch : '#6f8fd8', 'aria-label': t('bgColCustom'), 'data-sw': `${role}:own`, onchange: (e: Event) => pick((e.target as HTMLInputElement).value.toLowerCase()) });
      wrap.append(h('label', { class: 'bgl-sw own' + (own ? ' on' : ''), title: t('bgColCustom'), style: own ? { background: ch } : {} }, own ? null : icon('pen'), input));
      sec.append(h('div', { class: 'bgl-swrow' }, h('span', null, t(role === 'accent' ? 'bgAccent' : role === 'accent2' ? 'bgAccent2' : 'bgTint')), wrap));
    }
    sec.append(h('p', { class: 'hint' }, t('bgColNote')));
    controls.append(sec, h('div', { class: 'mix-row wall-reset' }, h('span', { class: 'mix-label' }, t('wallResetRow'), h('small', { class: 'hint' }, t('wallResetHint'))),
      h('button', { type: 'button', class: 'btn tonal small', 'data-bg-act': 'reset', onclick: () => { const d = { ...DEFAULTS }; if (mode === 'light' && work.lt) work.lt = d; else Object.assign(work, d); build(); show(); showFx(); } }, icon('refresh'), t('wallReset'))));
    sayFocus();
  };
  build();
  sh.body.append(previews, controls);
  sh.actions.classList.add('mix-actions');
  sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('bgCancel')),
    h('button', { type: 'button', class: 'btn primary', 'data-bg-act': 'save', onclick: () => { saveItem(work); sh.close(); void reload(); rerender(); toast(t('bgSaved', { name: work.name })); } }, icon('check'), t('bgSave')));
  show();
}

/* ---------- the Wallpaper Engine browser ---------- */
const TYPE_KEY: Record<WeType, string> = { video: 'weVideo', scene: 'weScene', web: 'weWeb', application: 'weApp', unknown: 'weUnknown' };
type Filter = 'all' | WeType;
/** The browser: what was found, the wallpapers in a windowed grid. */
export function openWe(rerender: () => void): void {
  css(); const b = weBridge(); if (!b) return;
  let gone = false; const cache = new Map<string, ImageBitmap | null>(); const queue: string[] = []; let loading = 0;
  let items: WeItem[] = []; let shown: WeItem[] = []; let filter: Filter = 'all'; let tag = ''; let sort: 'name' | 'new' = 'name'; let query = '';
  let ro: ResizeObserver | null = null; let raf = 0;
  const sh = openSheet(t('weTitle'), t('close'), { onClose: () => { gone = true; ro?.disconnect(); ro = null; cancelAnimationFrame(raf); raf = 0; sh.body.removeEventListener('scroll', onScroll); for (const x of cache.values()) x?.close(); cache.clear(); queue.length = 0; } });
  sh.el.classList.add('we-sheet');
  const status = h('p', { class: 'src we-status', 'aria-live': 'polite' }, t('weSearching'));
  const acts = h('div', { class: 'we-acts' },
    h('button', { type: 'button', class: 'btn tonal', 'data-we': 'rescan', onclick: () => void scan(null) }, icon('refresh'), t('weRescan')),
    h('button', { type: 'button', class: 'btn tonal', 'data-we': 'choose', onclick: () => void b.pickDir?.().then((p) => { if (p && !gone) void scan(p); }) }, icon('folder'), t('weChoose')));
  const search = h('input', { type: 'search', dir: 'auto', placeholder: t('weSearch'), 'aria-label': t('weSearch'), 'data-we': 'search' }) as HTMLInputElement;
  search.addEventListener('input', () => { query = search.value.trim().toLocaleLowerCase(); apply(); });
  const chips = h('div', { class: 'we-filters', role: 'radiogroup', 'aria-label': t('weType') });
  const picks = h('div', { class: 'we-picks' });
  const count = h('p', { class: 'src we-count', 'aria-live': 'polite' });
  const grid = h('div', { class: 'we-grid', role: 'list' });
  const note = h('p', { class: 'hint' }, t('weReadOnly'));
  sh.body.append(status, acts, h('label', { class: 'field we-search' }, search), chips, picks, count, grid, note);
  const tileW = 200, gap = 12; let cols = 1, tw = tileW, th = 150;
  const layout = (): void => { const W = grid.clientWidth || 800; cols = Math.max(1, Math.floor((W + gap) / (tileW + gap))); tw = (W - gap * (cols - 1)) / cols; th = tw * 9 / 16 + 8 + 30; grid.style.height = `${Math.ceil(shown.length / cols) * (th + gap)}px`; };
  /** Only the rows in view (and one each side) are on the page. */
  const draw = (): void => {
    raf = 0; if (gone) return;
    const top = sh.body.getBoundingClientRect().top - grid.getBoundingClientRect().top; const vh = sh.body.clientHeight || 600;
    const r0 = Math.max(0, Math.floor(top / (th + gap)) - 1), r1 = Math.ceil((top + vh) / (th + gap)) + 1;
    const want = new Set<string>(); const nodes: HTMLElement[] = [];
    for (let i = r0 * cols; i < Math.min(shown.length, r1 * cols); i++) {
      const it = shown[i]; want.add(it.key);
      const later = it.type !== 'video';
      const cv = h('canvas', { width: '320', height: '180', 'aria-hidden': 'true' }) as HTMLCanvasElement;
      const tile = h('button', { type: 'button', class: 'we-tile', role: 'listitem', 'data-we-key': it.key, 'data-we-type': it.type, title: it.title, style: { width: `${tw}px`, transform: `translate(${(document.documentElement.dir === 'rtl' ? cols - 1 - (i % cols) : i % cols) * (tw + gap)}px, ${Math.floor(i / cols) * (th + gap)}px)` }, onclick: () => detail(it) },
        cv, h('span', { class: 'we-type' }, t(TYPE_KEY[it.type] as 'weVideo')), later ? h('span', { class: 'we-later' }, t('weLater')) : null, h('span', { class: 'we-name', dir: 'auto', title: it.title }, it.title));
      nodes.push(tile); paint(it, cv);
    }
    grid.replaceChildren(...nodes);
    for (let i = queue.length - 1; i >= 0; i--) if (!want.has(queue[i])) queue.splice(i, 1);
  };
  const later = (): void => { if (!raf && !gone) raf = requestAnimationFrame(draw); };
  function onScroll(): void { later(); }
  sh.body.addEventListener('scroll', onScroll, { passive: true });
  ro = new ResizeObserver(() => { layout(); later(); }); ro.observe(grid);
  /** A tile's picture: from the cache, or read (four at a time) and drawn when it comes. */
  function paint(it: WeItem, cv: HTMLCanvasElement): void {
    const g = cv.getContext('2d'); if (!g) return;
    const have = cache.get(it.key);
    if (have) { g.drawImage(have, 0, 0); cv.dataset.drawn = 'picture'; return; }
    if (have === null || !it.preview) { g.clearRect(0, 0, 320, 180); cv.dataset.drawn = 'none'; return; }
    if (!queue.includes(it.key)) queue.push(it.key); pump();
  }
  function pump(): void {
    while (loading < 4 && queue.length && !gone) {
      const key = queue.shift()!; const it = items.find((x) => x.key === key); if (!it || cache.has(key)) continue;
      loading++;
      void previewBitmap(b!, it).then((bmp) => { if (gone) { bmp.close(); return; } cache.set(key, bmp); if (cache.size > 400) { const [k0, v0] = cache.entries().next().value as [string, ImageBitmap | null]; v0?.close(); cache.delete(k0); } }, () => { if (!gone) cache.set(key, null); })
        .finally(() => { loading--; if (gone) return; const cv = grid.querySelector<HTMLElement>(`[data-we-key="${CSS.escape(key)}"] canvas`) as HTMLCanvasElement | null; const it2 = items.find((x) => x.key === key); if (cv && it2) paint(it2, cv); pump(); });
    }
  }
  /** The filters, the search and the sort applied; the counts said. */
  function apply(): void {
    const byType = new Map<Filter, number>([['all', items.length]]); for (const x of items) byType.set(x.type, (byType.get(x.type) ?? 0) + 1);
    chips.replaceChildren(...(['all', 'video', 'scene', 'web', 'application', 'unknown'] as Filter[]).filter((f) => f === 'all' || byType.get(f)).map((f) => h('button', { type: 'button', class: 'chip' + (filter === f ? ' on' : ''), role: 'radio', 'aria-checked': String(filter === f), 'data-we-filter': f, onclick: () => { filter = f; apply(); } }, `${t(f === 'all' ? 'weAll' : TYPE_KEY[f] as 'weVideo')} · ${localDigits(byType.get(f) ?? 0)}`)));
    const tags = new Map<string, number>(); for (const x of items) for (const tg of x.tags) tags.set(tg, (tags.get(tg) ?? 0) + 1);
    const tagOpts: [string, string][] = [['', t('weTagAll')], ...[...tags].sort((a, z) => z[1] - a[1]).slice(0, 60).map(([k, n]): [string, string] => [`t:${k}`, `${k} · ${localDigits(n)}`])];
    picks.replaceChildren(
      h('div', { class: 'mix-row' }, h('span', { class: 'mix-label' }, t('weTag')), pickButton(t('weTag'), tagOpts, tag ? `t:${tag}` : '', (v) => { tag = v ? v.slice(2) : ''; apply(); }, t('close'))),
      h('div', { class: 'mix-row' }, h('span', { class: 'mix-label' }, t('weSort')), pickButton(t('weSort'), [['name', t('weSortName')], ['new', t('weSortNew')]], sort, (v) => { sort = v as 'name' | 'new'; apply(); }, t('close'))));
    shown = items.filter((x) => (filter === 'all' || x.type === filter) && (!tag || x.tags.includes(tag)) && (!query || x.title.toLocaleLowerCase().includes(query) || x.tags.some((g) => g.toLocaleLowerCase().includes(query))));
    shown.sort(sort === 'new' ? (a, z) => z.mtime - a.mtime || a.title.localeCompare(z.title) : (a, z) => a.title.localeCompare(z.title));
    count.textContent = t('weCount', { n: localDigits(shown.length) });
    layout(); draw();
  }
  /** Looked for (or a chosen folder read), then listed. */
  async function scan(chosen: string | null): Promise<void> {
    status.textContent = t('weSearching'); items = []; apply();
    let sources: WeSource[];
    try { sources = chosen ? await sourcesFromChosen(b!, chosen) : (await detect(b!)).sources; } catch { sources = []; }
    if (gone) return;
    if (!sources.length) { status.textContent = chosen ? t('weChooseNone') : t('weNone'); return; }
    const r = await listAll(b!, sources, (d, n) => { if (!gone) status.textContent = t('weReading', { n: localDigits(d), total: localDigits(n) }); }, () => gone);
    if (gone) return;
    items = r.items;
    status.textContent = t('weFound', { n: localDigits(sources.length) }) + (r.unreadable ? ' · ' + t('weUnreadable', { n: localDigits(r.unreadable) }) : '');
    if (chosen && !items.length) status.textContent = t('weChooseNone');
    apply();
  }
  /** One wallpaper: its picture, type, tags, what it can be used for. */
  function detail(it: WeItem): void {
    let closed = false;
    const d = openSheet(it.title, t('close'), { stack: true, onClose: () => { closed = true; } }); d.el.classList.add('we-detail');
    const cv = h('canvas', { width: '640', height: '360', 'aria-hidden': 'true' }) as HTMLCanvasElement;
    if (it.preview) void previewBitmap(b!, it, 640, 360).then((x) => { if (!closed && cv.isConnected) cv.getContext('2d')?.drawImage(x, 0, 0); x.close(); }, () => undefined);
    d.body.append(...[cv, h('p', null, h('b', null, t(TYPE_KEY[it.type] as 'weVideo'))),
      it.tags.length ? h('div', { class: 'we-tags' }, ...it.tags.map((x) => h('span', { dir: 'auto' }, x))) : null,
      it.type !== 'video' ? h('p', { class: 'hint' }, t('weLaterHint')) : null,
      it.refused.length ? h('p', { class: 'hint we-refused' }, t('weRefused', { what: it.refused.join(', ') })) : null].filter((x): x is NonNullable<typeof x> => !!x));
    d.actions.classList.add('mix-actions');
    const use = async (p: string | null, max: number): Promise<void> => {
      try {
        toast(t('weCopying', { name: it.title }), 'info', 60_000);
        const bytes = await readInside(b!, it, p, max);
        if (await addAndUse(new Blob([bytes as BlobPart]), cleanName(it.title) || 'Wallpaper', 'we', rerender)) { d.close(); sh.close(); }
      } catch (e) { toast(e instanceof WeError && e.fault === 'tooLarge' ? faultText('tooLarge') : faultText(e instanceof WeError ? e.fault : 'decode'), 'error', 7000); }
    };
    d.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, t('close')),
      it.type === 'video' && it.file ? h('button', { type: 'button', class: 'btn primary', 'data-we-use': 'video', onclick: () => void use(it.file, VID_MAX_IN) }, icon('check'), t('weUseVideo'))
        : h('button', { type: 'button', class: 'btn primary', 'data-we-use': 'picture', disabled: !it.preview, onclick: () => void use(it.preview, PIC_MAX_IN) }, icon('images'), t('weUsePicture')));
  }
  void scan(null);
}
export type { WeBridge };
