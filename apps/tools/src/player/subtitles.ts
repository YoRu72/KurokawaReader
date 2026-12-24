// The player's subtitles: the tracks (the file's own, beside it, the add-on's search, a show's pack, those found by
// themselves, those translated), how they are drawn and styled, their delay and sync, and the subtitles sheet.
import { applyLook } from './look';
import { DEFAULT_SUB_FONT, UTHMAN_SUB_FONT, PLACEHOLDER_AR } from './fontResolve';
import { scriptRuns } from './scriptRuns';
import { cssFamily, cueFamily, faceStack, isPreset, presetFaces } from './subFace';
import { getSettings } from '../settings';
import { h, icon, iconButton, toast, pickButton, pickSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { whileAlive } from '../ui/liveEvents';
import { getPrefs, updatePrefs, remember, memoryOf, timingTrackOf, sameSubTrack, type PlayerPrefs, type VideoMemory } from './prefs';
import { parseCues, cuesAt, sniffFormat, decodeSubtitleDetailed, createAssRenderer, langOfTrack, cuesToSrt, type Cue, type AssRenderer } from './subs';
import { request } from '../http';
import { ktPlugin } from '../native';
import { siblingFiles, readLocal } from './files';
import { normLang } from './langPrefs';
import { ISO3, nativePlatformIs, phoneStyleRows } from './engine';
import { styleWrites, confStyleRows, uprightBoost } from './subStyle';
import { pickSubtitle, pickForced, langsFor, subsOffFor, shouldSwitch, langScore, isForcedTrack, type SubCand } from './subPick';
import { readShow, writeShow, type ShowSubMem } from './showMem';
import { initialToggle, pressT, arrived, matchDescs, descScore, carryOff, carriedOff, dropCarry, type ToggleState, type SubDesc } from './subToggle';
import { subPrefs, setSubPrefs } from './subPrefs';
import { outlineRing, rgbA, textOpacity, blockWords } from './subLook';
import { sdhFilterAllowed, stripSdhCue, isSdhTrack } from './sdh';
import { SUB_LIMITS } from './subPack';
import { cleanSubFps, subtitleFpsToMpvValue, validateSubtitleFps, formatSubtitleFps, subFpsOptions, SUBTITLE_FPS_PRESETS, type SubFpsChoice } from './subFps';
import type { MpvControl } from './mpv';
import { sameSlot, type Slot } from './subSelect';
import { computeAssBaseFactor, scaleForSize } from './assHeader';
import { classLabels } from '../subs/releaseMatch';
import { wantedSecond, secondRows, isPictureCodec, type SecondChoice, type SecondCand } from './secondSub';
import type { PlayerSource } from './source';
import { openMenu } from './menu/host';
import { holdRepeat } from './hold';

export interface SubTrack { id: string; name: string; lang?: string; cues: Cue[]; ass?: string; fmt: string; /** Its file on the device, when it is one (fonts beside it are looked for there). */ path?: string;
  /** The file's (or source's) default and forced flags. */ default?: boolean; forced?: boolean; /** Read out of the video file itself. */ embedded?: boolean; /** Taken by itself only when nothing else is (a lone file beside the video). */ lastResort?: boolean;
  /** The file's bytes, read again when another encoding is picked. */ raw?: Uint8Array }
/** What the subtitles need of the player around them. */
export interface SubsCtx {
  P: PlayerPrefs; src: PlayerSource; video: HTMLVideoElement; mpv: MpvControl | null; root: HTMLElement; title: HTMLElement;
  subBox: HTMLElement; subTop: HTMLElement; assCanvas: HTMLCanvasElement; key: string; mem: VideoMemory | undefined;
  firstFrame: Promise<void>; gone(): boolean; flashText(s: string, long?: boolean): void; seekTo(s: number): void; drawCustom(): void;
  /** A computer's player: its API and the subtitles button (the panel opens beside it). */ api?: import('./core').PlayerApi; anchor?(): HTMLElement | null;
}
export type Subtitles = ReturnType<typeof subtitlesPart>;
/** The styled renderer could not load (its files missing, no WebAssembly): styled subtitles drawn as plain lines — said
 *  once per app run. */
let assPlainNoted = false;
/** The main Arabic font fetched ahead once a run (the first player open). */
let phAhead = false;
function noteAssPlain(): void { if (assPlainNoted) return; assPlainNoted = true; toast(t('subAssPlain'), 'info', 7000); }
type SubTab = 'tracks' | 'type' | 'colours' | 'misc' | 'delay' | 'looks';
/** A #rrggbb colour's red, green and blue (white when it is none). */
const rgbOf = (hex: string): [number, number, number] => { const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** The colour as CSS with its opacity (0–255; solid as it is). */
const withAlpha = (hex: string, a = 255): string => (a >= 255 ? hex : `rgb(${rgbOf(hex).join(' ')} / ${Math.round((Math.max(0, a) / 255) * 1000) / 1000})`);
/** The Subtitles menu's tab open now (a phone; it opens on the tracks). */
let lastTab: SubTab = 'tracks';
export function subtitlesPart(c: SubsCtx) {
  const { P, src, video, mpv, root, title, subBox, subTop, assCanvas, key, mem, firstFrame, flashText, seekTo, drawCustom } = c;
  let tracks: SubTrack[] = []; let previewCues: Cue[] | null = null; let current: SubTrack | null = null; let secondary: SubTrack | null = null; let subDelay = P.subDelay; let ass: AssRenderer | null = null;
  /** The scale «Sync to speech» set for this video (1: none — the Subtitle speed setting then). */
  let subScale = 1;
  let translating: string | null = null;
  const speedNow = () => (subScale !== 1 ? subScale : getPrefs().subSpeed || 1);
  const subTime = (c: number) => (c - subDelay) / speedNow();
  /** The delay (±60 s) and scale put where they are drawn: the page's lines, the styled renderer's offset, and mpv's
   *  own (sub-delay, sub-speed: the subtitles it draws itself — the file's own, the styled ones handed to it). */
  const clampDelay = (v: number) => Math.round(Math.max(-60, Math.min(60, v)) * 100) / 100;
  // (This video's remembered delay and scale belong to the subtitle they were set on: put back only when that one — or a
  // file of the same name — is chosen again; another subtitle starts from the usual delay.)
  const saved = mem && (mem.subDelay || (mem.subScale && mem.subScale !== 1)) ? { d: mem.subDelay ?? 0, k: mem.subScale ?? 1, on: timingTrackOf(mem) } : null;
  let savedOn = false;
  /** The subtitle the delay is set on now: the page's track, mpv's own inner one, or '' (none). */
  function timingKey(): string { if (current) return current.id; const m = mpv?.tracks().find((x) => x.type === 'sub' && x.selected); return m ? `mpv:${m.id}` : ''; }
  /** The remembered timing for `tr` (the one just chosen): put back when it is its own, taken away when it is another's. */
  function timingFor(tr: SubTrack | null): void {
    if (!saved) return;
    // (An older memory that names no subtitle, or mpv's own inner one, which the page cannot tell apart: as before.)
    const loose = saved.on === undefined || saved.on.startsWith('mpv:');
    const mine = loose || sameSubTrack(saved.on!, tr);
    if (mine && !savedOn) { savedOn = true; subDelay = clampDelay(saved.d); subScale = saved.k; }
    else if (!mine && savedOn) { savedOn = false; subDelay = P.subDelay; subScale = 1; }
    else return;
    const box = document.querySelector<HTMLInputElement>('.kt-delay-box'); if (box) box.value = subDelay.toFixed(2);
  }
  // (The second subtitle moves with the main one — mpv 0.38+ has a delay of its own for it, at 0 unless set; the page's
  // second line already takes subDelay.)
  function applyTiming() { ass?.setOffset(-subDelay); if (mpv) { mpv.set('sub-delay', subDelay); mpv.set('secondary-sub-delay', subDelay); mpv.set('sub-speed', speedNow()); } delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); document.querySelectorAll('.kt-delay-val').forEach((e) => { e.textContent = fmtDelay(subDelay); }); }
  /** (subFps.ts) The subtitle file's frame rate for this play — the setting is where it starts —, mpv only; «auto» set
   *  to the video's rate once mpv knows it. */
  let subFps: SubFpsChoice = cleanSubFps(P.subFps); let videoFps: number | null = null;
  async function readVideoFps(): Promise<number | null> { if (!mpv) return null; const n = Number(await mpv.get('container-fps').catch(() => null)); if (Number.isFinite(n) && n > 0) videoFps = n; return videoFps; }
  async function setSubFps(ch: SubFpsChoice): Promise<void> { subFps = cleanSubFps(ch); if (!mpv) return; mpv.set('sub-fps', subtitleFpsToMpvValue(subFps, subFps === 'auto' ? await readVideoFps() : videoFps)); }
  if (mpv) { let once = false; mpv.onTracks(() => { if (once) return; once = true; void readVideoFps().then(() => { if (subFps === 'auto') void setSubFps('auto'); }); }); }
  /** The rate's row: none, the video's, the presets, a rate of one's own (1–240). */
  function subFpsRow(): HTMLElement {
    const known = (ch: string) => ch === 'default' || ch === 'auto' || SUBTITLE_FPS_PRESETS.some((x) => x.label === ch);
    const cur = known(subFps) ? subFps : 'custom';
    const own = h('input', { type: 'number', class: 'kt-subfps-num', inputmode: 'decimal', dir: 'ltr', min: '1', max: '240', step: '0.001', value: cur === 'custom' ? subFps : '', hidden: cur !== 'custom', 'aria-label': t('subFpsCustom'),
      onchange: () => { const v = validateSubtitleFps(own.value); if (v == null) { own.setAttribute('aria-invalid', 'true'); toast(t('subFpsRange'), 'error'); return; } own.removeAttribute('aria-invalid'); own.value = formatSubtitleFps(v, 6); void setSubFps(own.value); } }) as HTMLInputElement;
    const pick = pickButton(t('subFps'), subFpsOptions({ none: t('subFpsNone'), auto: t('subFpsAuto'), custom: t('subFpsCustom') }, videoFps), cur, (v) => { own.hidden = v !== 'custom'; if (v === 'custom') { own.value = formatSubtitleFps(videoFps ?? 25, 6); own.focus(); return; } void setSubFps(v); }, t('close'));
    return h('div', { class: 'row kt-subfps' }, h('span', null, t('subFps'), h('small', { class: 'src' }, t('subFpsHint'))), h('div', { class: 'row-actions' }, own, pick));
  }
  /** (0.26.7) The delay as shown beside its label: signed seconds, «+0.3 s» (two decimals only for the 0.05 steps). */
  const fmtDelay = (v: number): string => { const a = Math.abs(v) < 0.005 ? 0 : Math.abs(v); return `${a && v > 0 ? '+' : a && v < 0 ? '−' : ''}${localDigits(a ? String(Number(a.toFixed(2))) : '0')} s`; };
  function drawSubs(c: number) {
    const tm = subTime(c);
    const lines = (tr: SubTrack | null, topOnly: boolean | null): string[] => {
      if (!tr || (tr.ass && tr === current && (ass || mpv))) return [];
      // (S3: the sound descriptions taken out when asked — never on signs or a non-Latin language.)
      const sdh = subPrefs().hideSdh && sdhFilterAllowed({ forced: tr.forced, lang: langOfTrack(tr) });
      // (S6b: live sync's preview of a section fixed — its lines in shown time, the player's timing then none.)
      return cuesAt(tr === current && previewCues ? previewCues : tr.cues, tr === current && previewCues ? c : tm).filter((x) => topOnly === null || !!x.top === topOnly).map((x) => (sdh ? stripSdhCue(x.text) : x.text)).filter(Boolean);
    };
    // (Each script run in its own font: a Latin run — its digits and punctuation too — in the Latin font, never the Arabic one.)
    const runs = (l: string): (Node | string)[] => scriptRuns(l).map(([sc, x]) => (sc === 'lat' ? h('span', { class: 'kt-lat' }, x) : x));
    const put = (box: HTMLElement, parts: [string[], boolean][]) => {
      const key = parts.map(([tx, two]) => (two ? '2:' : '1:') + tx.join('\n')).join('\u0001'); if (box.dataset.last === key) return; box.dataset.last = key;
      box.replaceChildren(...parts.flatMap(([texts, two]) => texts.map((tx) => h('span', { class: two ? 'kt-cue kt-cue2' : 'kt-cue', dir: getPrefs().subForceLtr ? 'ltr' : 'auto' }, ...tx.split('\n').flatMap((l, i) => (i ? [h('br'), ...runs(l)] : runs(l)))))));
    };
    // (S9: the second subtitle at the top, or just above the main line — in the main box, before it.)
    const main = lines(current, secondary ? null : false); const top = secondary ? lines(secondary, null) : lines(current, true);
    if (secondary && subPrefs().second.place === 'above') { put(subBox, [[top, true], [main, false]]); put(subTop, []); }
    else { put(subBox, [[main, false]]); put(subTop, [[top, !!secondary]]); }
    root.classList.toggle('has-sub2', !!secondary);
  }
  function applySubStyle() {
    const p = getPrefs(); const st = root.style;
    // (A Latin run's font: the reader's own font when it is not one of the app's Arabic ones, then Inter.)
    { const f = p.subFont; st.setProperty('--sub-font-lat', f && ![UTHMAN_SUB_FONT, ...PLACEHOLDER_AR].some((x) => x.toLowerCase() === f.toLowerCase()) ? cssFamily(f, p.subNoSystemFonts !== true) : "'Inter'"); }
    st.setProperty('--sub-size', String(p.subSize)); st.setProperty('--sub-color', withAlpha(p.subColor, p.subColorAlpha)); st.setProperty('--sub-lift', String(Math.max(0, 100 - p.subPos) / 100)); if (mpv && !phoneMpv) { mpv.set('sub-pos', Math.max(0, Math.min(150, Math.round(p.subPos)))); mpv.set('sub-codepage', (p.subCodepage || '').trim() || 'auto'); } { const fam = p.subFont || DEFAULT_SUB_FONT; st.setProperty('--sub-font', isPreset(fam) ? `${faceStack(fam)}, ` : `"${fam}", `); presetFaces(fam); void import('./subFont').then((m) => m.ensureFace(fam)); }
    st.setProperty('--sub-outline', withAlpha(p.subOutline, p.subOutlineAlpha)); st.setProperty('--sub-outline-w', `${p.subOutlineWidth}px`); st.setProperty('--sub-bg-a', String(p.subBgOpacity / 100)); st.setProperty('--sub-box-bg', rgbA(p.subBoxColor, p.subBgOpacity / 100)); st.setProperty('--sub-op', String(textOpacity(p.subOpacity)));
    { const ring = outlineRing(p.subOutline, p.subOutlineWidth); st.setProperty('--sub-ring', ring || 'none'); root.dataset.subRing = ring || !(p.subOutlineWidth > 0) ? 'ring' : 'wide'; }
    root.classList.toggle('no-subdot', p.subIndicator === false); st.setProperty('--sub2-scale', String(subPrefs().second.scale)); root.dataset.sub2 = subPrefs().second.place;
    // (REX: the shadow's offset — 1.4 drew 2 px —, the lines' justification, the second line's own place.)
    st.setProperty('--sub-shadow', `${Math.round((p.subShadow ?? 1.4) * 1.43 * 10) / 10}px`); root.dataset.subJustify = subPrefs().justify ?? 'auto'; st.setProperty('--sub2-pos', String(Math.min(0.95, Math.max(0, (subPrefs().second.pos ?? 10) / 100))));
    root.classList.toggle('sub-bold', p.subBold); root.classList.toggle('sub-italic', p.subItalic); root.dataset.subBg = p.subBackground;
    root.dataset.subAlign = subPrefs().align; st.setProperty('--sub-spacing', `${subPrefs().spacing}px`);
    // (Appearance: the accent, the seek bar, the shade, the title, the marks, the size — another player's page.)
    if (p.accent) st.setProperty('--kt-accent', p.accent); else st.removeProperty('--kt-accent');
    st.setProperty('--kt-dim', String(p.controlsDim / 100)); root.dataset.seek = p.seekStyle; root.dataset.size = p.controlSize; applyLook(root, p);
    title.hidden = !p.showTitle; root.classList.toggle('no-chapter-marks', !p.chapterMarks);
    // (The seek bar's bounce and frosted track, the loading circle hidden: another player's choices.)
    root.classList.toggle('kt-bounce', !!p.seekBounce && !p.reduceMotion); root.classList.toggle('kt-seekglass', !!p.seekGlass); root.classList.toggle('kt-noring', p.loadingCircle === false);
    // (A: the same style reaches what is not drawn by the page's CSS — mpv's own options, the styled renderer's
    // dialogue styles — at once, nothing reopened.)
    if (phoneMpv) sendPhoneStyle();
    else if (mpv) void import('./assStyle').then((A) => { for (const [n, v] of [...A.mpvSubProps(readerStyle(), subPrefs().assMode, { sdh: subPrefs().hideSdh && mpvSdhAllowed(), assScale: assScaleNow() }), ...secondRows(subPrefs().second, p.subPos, p.subSize, !root.classList.contains('kt-subpopped'))]) mpv.set(n, v as string); });
    void applyAssStyle(); void refreshNorm();
  }
  /* ---------- S10: «Normalize embedded subtitle size» — the styled track mpv draws read for its dialogue's size (assHeader.ts) ---------- */
  let assFactor: number | null = null; let normFor = '';
  const assScaleNow = (): number | null => (normFor && assFactor != null ? scaleForSize(assFactor, getPrefs().subSize) : null);
  async function refreshNorm(): Promise<void> {
    const sp = subPrefs(); let k = ''; let text: string | null = null; let inner = -1;
    if (mpv && sp.assNormalize && sp.assMode !== 'force') {
      if (current?.ass) { k = `page:${current.id}`; text = current.ass; }
      else if (!current) { const sid = mpv.sid(); const subs = mpv.tracks().filter((x) => x.type === 'sub' && !x.external); const tr = subs.find((x) => x.id === sid); if (tr && /^(ass|ssa)$/i.test(tr.codec ?? '')) { k = `mpv:${sid}`; inner = subs.indexOf(tr); } }
    }
    if (k === normFor) return; normFor = k; assFactor = null;
    if (k && !text && inner >= 0) { try { const ctx = await fontCtx(null); text = ctx.videoPath ? await (await import('./embedded')).assHead(ctx.videoPath, inner) : null; } catch { text = null; } }
    if (normFor !== k || c.gone()) return; assFactor = text ? computeAssBaseFactor(text) : null; applySubStyle();
  }
  mpv?.onTracks(() => void refreshNorm());
  /** (A1) The phone's mpv: every style row whose value changed written at once (the reader's mpv.conf «sub-*» lines
   *  last), all of them again when a file is loaded; right-to-left handling read again with the track. */
  const phoneMpv = !!mpv && nativePlatformIs('android'); const styleSent = new Map<string, string>();
  function sendPhoneStyle(): void {
    if (!mpv) return; const P = getPrefs();
    const rows = [...phoneStyleRows(P, { sdh: subPrefs().hideSdh && mpvSdhAllowed(), assScale: assScaleNow() }), ...confStyleRows(P.mpvConf)];
    // (0.27.3: a plain line a little larger on an upright phone, subStyle.ts uprightBoost; a styled track keeps its own sizes.)
    const boost = styledNow() ? 1 : uprightBoost(window.innerWidth, window.innerHeight, video.videoWidth, video.videoHeight);
    if (boost !== 1) for (const r of rows) if ((r[0] === 'sub-scale' || r[0] === 'secondary-sub-scale') && Number.isFinite(Number(r[1]))) r[1] = Math.round(Math.min(4, Number(r[1]) * boost) * 1000) / 1000;
    // (0.27.1: the line stays at the saved place whatever shows over it — no lift for the controls, a menu or a pause.)
    const { writes, reload } = styleWrites(rows, styleSent);
    for (const [n, v] of writes) mpv.set(n, v); if (reload) mpv.command('sub-reload');
  }
  if (phoneMpv) {
    video.addEventListener('loadedmetadata', () => { styleSent.clear(); sendPhoneStyle(); });
    // (The phone turned, or the picture's size known: the upright size worked out again; gone with the player.)
    const onSize = (): void => { if (c.gone()) { window.removeEventListener('resize', onSize); return; } sendPhoneStyle(); };
    window.addEventListener('resize', onSize); video.addEventListener('resize', onSize); mpv?.onTracks(() => sendPhoneStyle());
  }
  /** The reader's subtitle style, as assStyle.ts takes it (the font left to «In styled subtitles too»). */
  function readerStyle(): import('./assStyle').ReaderStyle { const p = getPrefs(); return { size: p.subSize, pos: p.subPos, color: p.subColor, outline: p.subOutline, outlineWidth: p.subOutlineWidth, background: p.subBackground, bgOpacity: p.subBgOpacity / 100, bold: p.subBold, italic: p.subItalic, font: '', align: subPrefs().align, opacity: (p.subOpacity ?? 100) / 100, boxColor: p.subBoxColor, colorAlpha: (p.subColorAlpha ?? 255) / 255, outlineAlpha: (p.subOutlineAlpha ?? 255) / 255, shadow: p.subShadow, justify: subPrefs().justify, scaleByWindow: subPrefs().scaleByWindow }; }
  /** mpv's sub-filter-sdh only where it is safe: the track on is not forced and in a Latin-script language. */
  function mpvSdhAllowed(): boolean { const sid = mpv?.sid() ?? 0; const tr = mpv?.tracks().find((x) => x.type === 'sub' && x.id === sid); return sdhFilterAllowed(tr ? { forced: /\bforced\b/i.test(tr.title ?? ''), lang: tr.lang } : current ? { forced: current.forced, lang: langOfTrack(current) } : null); }
  /* ---------- A/C: the styled renderer's dialogue styles follow the reader's style (assStyle.ts), live ---------- */
  let assHead: { tr: SubTrack; head: import('./assStyle').AssHead } | null = null;
  let assBase: { idx: number; name: string; base: Record<string, unknown> }[] | null = null; const assSent = new Map<number, string>();
  const STYLE_KEYS = ['FontName', 'FontSize', 'PrimaryColour', 'OutlineColour', 'BackColour', 'Bold', 'Italic', 'BorderStyle', 'Outline', 'Shadow', 'MarginV', 'Alignment'];
  let assApplying: Promise<void> | null = null; let assAgain = false;
  async function applyAssStyle(): Promise<void> {
    if (assApplying) { assAgain = true; return assApplying; }
    assApplying = (async () => {
      do {
        assAgain = false; const r = ass; const tr = current; if (!r || !tr?.ass) return;
        const A = await import('./assStyle'); if (assHead?.tr !== tr) assHead = { tr, head: A.readAssHead(tr.ass) };
        if (!assBase) { const st = await r.styles(); if (r !== ass) continue; assBase = st.map((x, idx) => ({ idx, name: String(x.Name ?? ''), base: Object.fromEntries(STYLE_KEYS.map((k) => [k, x[k]])) })); }
        // (0.27.1: the dialogue is never lifted over the controls — signs and karaoke stay where the file puts them. 0: tests read it.)
        root.dataset.assClear = '0';
        const patches = A.stylePatches(assHead.head, readerStyle(), subPrefs().assMode, 0, parseFloat(root.style.getPropertyValue('--vr-h')) || 0, assFaces);
        for (const b of assBase) { const want = { ...b.base, ...(patches[b.name] ?? {}) }; const k = JSON.stringify(want); if (assSent.get(b.idx) === k) continue; assSent.set(b.idx, k); r.setStyle(b.idx, want); }
      } while (assAgain);
    })().finally(() => { assApplying = null; });
    return assApplying;
  }
  // (The picture resized — the dialogue's size follows it, with override on only. The controls showing or hiding move
  // nothing: 0.27.1.)
  let liftKey = ''; let liftRaf = 0;
  const liftWatch = new MutationObserver(() => { if (liftRaf) return; liftRaf = requestAnimationFrame(() => { liftRaf = 0; const k = root.style.getPropertyValue('--vr-h'); if (k === liftKey) return; liftKey = k; if (ass && subPrefs().assMode === 'force') void applyAssStyle(); }); });
  liftWatch.observe(root, { attributes: true, attributeFilter: ['style'] });
  applySubStyle(); drawCustom();
  /** (S7) The delay said by the sync pill (pc/offsetPill.ts), a computer's and a phone's alike: «Subtitle sync | +300 ms»
   *  where and how big the settings say. */
  const sayDelay = () => { void import('./pc/offsetPill').then((m) => m.showOffsetPill(root, subDelay)); };
  const nudgeSub = (d: number) => { subDelay = clampDelay(subDelay + d); applyTiming(); remember(key, { subDelay, subTimingTrack: timingKey() }); sayDelay(); };
  /** The subtitle before the one on (Shift+V; V goes forward). */
  function prevSub() { byHand(); if (!tracks.length) { void subsSheet(); return; } const i = current ? tracks.indexOf(current) : tracks.length; const nx = i > 0 ? tracks[i - 1] : null; void useTrack(nx); if (nx) { showChose(nx); flashText(nx.name); } }
  /** The line before or after the one on screen (another player's subtitle seek; mpv's Ctrl+arrows). */
  function subLine(dir: number) {
    const tr = current ?? secondary; if (!tr?.cues.length) { if ((mpv?.sid() ?? 0) > 0) mpv!.command('sub-seek', String(dir)); return; }   // (PLY2b: no «no subtitles» words; mpv's own track: its sub-seek)
    const tm = subTime(video.currentTime); const sp = speedNow();
    const c = dir > 0 ? tr.cues.find((x) => x.start > tm + 0.05) : [...tr.cues].reverse().find((x) => x.start < tm - 0.6);
    if (!c) return; seekTo(c.start * sp + subDelay); flashText(c.text.split('\n')[0].slice(0, 60), true);
  }
  /* ---------- subtitles translated (Google, DeepL or an AI model: the translator of Translate on screen) ---------- */
  const plain = (s: string) => s.replace(/<\/?(b|i|u)>/gi, '');
  /** The track translated into `target` as a new track, shown at once — the lines from here on first, then the rest
   *  — with the original kept above it when asked. */
  async function translateTrack(src: SubTrack, target: string, keepOriginal: boolean, status: HTMLElement): Promise<void> {
    const { loadScreen, SCREEN_LANGS, engineReady } = await import('../screen/config'); const { translateTexts } = await import('../screen/translate');
    const cfg = loadScreen(); cfg.target = target; if (!engineReady(cfg)) cfg.engine = 'google';
    const id = `${src.id}→${target}`; if (translating === id) return; translating = id;
    const label = SCREEN_LANGS.find(([c]) => c === target)?.[1] ?? target;
    let tr = tracks.find((x) => x.id === id);
    if (!tr) { tr = { id, name: `${src.name} → ${label}`, lang: target, cues: src.cues.map((c) => ({ ...c, text: '' })), fmt: 'srt' }; tracks = [...tracks, tr]; }
    // (What was translated before — of this very subtitle — is kept on the device and taken up where it stopped.)
    const { loadSaved, saveTranslation } = await import('./subtr'); const saved = await loadSaved(src, target); if (saved) saved.forEach((tx, i) => { if (tx && tr!.cues[i] && !tr!.cues[i].text) tr!.cues[i].text = tx; });
    byHand(); secondary = keepOriginal ? src : null; secondChoice = keepOriginal ? `page:${src.id}` : null; await useTrack(tr);
    const now = video.currentTime; const order = src.cues.map((_, i) => i).filter((i) => !tr!.cues[i].text).sort((a, b) => { const fa = src.cues[a].end >= now, fb = src.cues[b].end >= now; return fa === fb ? src.cues[a].start - src.cues[b].start : fa ? -1 : 1; });
    let done = src.cues.length - order.length;
    try {
      for (let k = 0; k < order.length && !c.gone() && translating === id; k += 30) {
        const part = order.slice(k, k + 30); const out = await translateTexts(part.map((i) => plain(src.cues[i].text)), cfg);
        part.forEach((i, j) => { tr!.cues[i].text = out[j] ?? ''; }); done += part.length; void saveTranslation(src, target, tr!.cues.map((c) => c.text));
        status.textContent = t('subTrProgress', { n: localDigits(done), total: localDigits(src.cues.length) }); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime);
      }
      if (!c.gone()) { status.textContent = t('subTrDone', { lang: label }); flashText(t('subTrDone', { lang: label })); void saveTranslation(src, target, tr.cues.map((c) => c.text)); }
    } catch (e) { status.textContent = /deeplKey/.test(String((e as Error).message)) ? t('scrNeedEngine') : String((e as Error).message ?? e); }
    finally { if (translating === id) translating = null; }
  }
  /** (undo-redo) The subtitle delay set outright (an Undo, the «0»), the sheet's box told when it is open. */
  function setSubDelay(v: number) { subDelay = clampDelay(v); applyTiming(); remember(key, { subDelay, subTimingTrack: timingKey() }); const box = document.querySelector<HTMLInputElement>('.kt-delay-box'); if (box) box.value = subDelay.toFixed(2); sayDelay(); }
  /** Where the fonts of this video's subtitles are looked for (fontSources.ts): its attachments, the font files that
   *  came with it (a pack's, the torrent's «Fonts» folder once on the disk) and the folders beside it. */
  let torrentFonts: { ref: string; bytes: Uint8Array }[] | null = null;
  async function fontCtx(tr: SubTrack | null): Promise<import('./fontSources').FontContext> {
    const E = await import('./embedded').catch(() => null);
    const videoPath = E?.canReadEmbedded() && (src.localPath || /^https?:\/\/(127\.0\.0\.1|localhost)/.test(src.url)) ? src.localPath ?? src.url : undefined;
    const tk = src.task;
    if (tk && !torrentFonts) { torrentFonts = []; const { localPathOf } = await import('../engine/localPath'); for (const f of tk.files.filter((g) => /\.(ttf|otf|ttc|woff2?)$/i.test(g.path) && g.size > 0 && g.done >= g.size).slice(0, 80)) { const lp = localPathOf(tk, f.index); const b = lp ? await readLocal(lp).catch(() => null) : null; if (b) { const u = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>])); if (torrentFonts) torrentFonts.push({ ref: `url:${u}`, bytes: b }); else URL.revokeObjectURL(u); } } }
    return { videoPath, subPath: tr?.path, beside: [...packFonts.map((u) => ({ ref: `url:${u}`, names: packFontNames.get(u) ?? [] })), ...(torrentFonts ?? [])] };
  }
  // (The reader's font folder read again in the background when it changed — once per app start.)
  void import('./fontDir').then((D) => D.autoRescan()).catch(() => undefined);
  /** The last styled subtitle's fonts: where each came from, and the names found nowhere (drawn in the default). */
  let fontReport: import('./fontResolve').FontReport | null = null; let fallbackNow = ''; let assFaces: Record<string, string> = {};
  /** (S13, Harbor's) The subtitles button's green dot while a subtitle is on; «Subtitle indicator dot» off hides it (applySubStyle). */
  function paintOn(): void { root.classList.toggle('kt-sub-on', slotsNow().length > 0); }
  mpv?.onTracks(paintOn);
  async function useTrack(tr: SubTrack | null) {
    current = tr; previewCues = null; paintOn(); timingFor(tr); ass?.free(); ass = null; assBase = null; assSent.clear(); delete root.dataset.assClear; dropFontUrls(); subBox.replaceChildren(); subTop.replaceChildren(); delete subBox.dataset.last; delete subTop.dataset.last;
    const SF = await import('./subFont'); const styled0 = tr?.ass ? SF.styledText(tr.ass) : '';
    // (A scale from «Sync to speech»: mpv takes it as sub-speed; the page's styled renderer has none, so its times are scaled.)
    const styled = styled0 && !mpv && speedNow() !== 1 ? (await import('./subsync')).scaleAssTimes(styled0, speedNow()) : styled0;
    // (PLY2: mpv has its fonts folder and family from the open — subFont.ts mpvOpenFonts —; nothing font-related here.)
    if (mpv) { mpv.setTrack('sub', 'no'); applyTiming(); if (tr?.ass) { mpv.addSub(styled, tr.name, true, tr.lang); assCanvas.hidden = true; remember(key, { sub: tr.id, extSubOn: undefined }); void reportFonts(tr, styled); wantPlaceholder(); queueSecond(); return; } }
    // (Start first: the styled-subtitle renderer, its fonts and the fonts in the video wait for the first frame.)
    if (tr?.ass && !mpv) { await firstFrame; if (current !== tr || c.gone()) return; }
    if (tr?.ass) {
      // (One resolver for every drawer — fontSources.ts: each named font from the video, beside it, the reader's
      // folder, the computer, the app; the default — Bahij Nassim, Uthman Taha Naskh meanwhile — for a name found nowhere, never the
      // renderer's own Latin-only face. The addresses made here are let go with the renderer.)
      const FS = await import('./fontSources'); const made: string[] = [];
      const rf = await FS.rendererFonts(styled, await fontCtx(tr), made).catch(() => null); if (c.gone()) { for (const u of made) URL.revokeObjectURL(u); return; } trackFonts.push(...made);
      fontReport = rf?.report ?? null; fallbackNow = rf?.fallback.family ?? ''; assFaces = rf?.faces ?? {}; window.dispatchEvent(new CustomEvent('kt-fontreport')); wantOnline();
      if (current !== tr || c.gone()) { dropFontUrls(); return; }
      const fallback = rf?.fallback ?? { name: 'kt uthman', url: new URL((await import('../assets/fonts/UthmanTN1.woff2')).default, new URL('assets/', document.baseURI)).href };
      const r = await createAssRenderer(video, assCanvas, styled, rf?.urls ?? [], {}, fallback); if (current !== tr || c.gone()) { r?.free(); return; }
      ass = r; if (ass) { ass.setOffset(-subDelay); assCanvas.hidden = false; void applyAssStyle(); } else { assCanvas.hidden = true; noteAssPlain(); } } else { assCanvas.hidden = true; fontReport = null; }
    remember(key, { sub: tr?.id, ...(tr ? { extSubOn: undefined } : {}) }); if (tr) wantPlaceholder(); // (a page track on: an added mpv-only file no longer the one on)
    // (Chosen while paused: the line of this moment shown now, not at the next play or seek.)
    drawSubs(video.currentTime); queueSecond(); if (tr) maybeAutoSync(tr);
  }
  /** mpv draws the styled subtitle itself: the report still made, for the subtitle sheet's line. */
  async function reportFonts(tr: SubTrack, styled: string) { try { const FS = await import('./fontSources'); const r = await FS.resolveFor(styled, await fontCtx(tr)); if (current === tr) { fontReport = r.report; window.dispatchEvent(new CustomEvent('kt-fontreport')); void putForMpv(r.report); wantOnline(); } } catch { /* none */ } }
  /** (0.26.7) mpv's libass reads fonts only from its fonts folder and the video's attachments: the fonts this subtitle
   *  names that were found elsewhere (a pack's, a torrent's, the fonts added to the app, the attachments read by
   *  ffmpeg for a subtitle mpv took as its own track) are put in that folder, then the renderer is rebuilt once. */
  async function putForMpv(r: import('./fontResolve').FontReport): Promise<void> {
    if (!mpv || c.gone()) return; const SF = await import('./subFont'); const FS = await import('./fontSources'); const dir = (SF.mpvFontsDirNow() ?? '').replace(/\/+$/, '');
    const need: { ref: string; at: string; name: string; bytes: () => Promise<Uint8Array | null> }[] = [];
    // (A phone's font folder is copied into mpv's own folder — fontDir.ts —: those files are there already.)
    const lib = phoneMpv ? (getSettings().playerFontsDir ?? '').replace(/\/+$/, '') : '';
    for (const pick of FS.picksOf(r)) {
      if ((pick.kind === 'computer' || pick.kind === 'bundled') && !pick.other) continue; const k = pick.asked.toLowerCase();
      for (const [i, ref] of pick.refs.entries()) {
        if ((ref === FS.BUNDLED_REF && !pick.other) || ref.startsWith('assfont:')) continue; const at = `${ref}#${k}`; if (SF.mpvHas(at)) continue;
        // (Under the name asked: a file mpv's libass would not find by it gets a renamed copy, the ones already in its folder too.)
        const d = await FS.drawnBytes(ref, pick.asked).catch(() => null); const there = (!!dir && ref.startsWith(`path:${dir}/`)) || (!!lib && ref.startsWith(`path:${lib}/`));
        if (!d) continue; if (!d.renamed && there) { SF.mpvThere(at); continue; }
        // (A name with other letters gets the marked file name: two Arabic names would both be «sub-_», one over the other.)
        const name = /^[\x20-\x7e]+$/.test(k) ? `sub-${k.replace(/[^a-z0-9]+/g, '_').slice(0, 40)}-${i}.ttf` : SF.aliasFile(k, i); need.push({ ref: d.renamed || pick.other ? at : ref, at, name: d.renamed || pick.other ? SF.aliasFile(k, i) : name, bytes: () => Promise.resolve(d.bytes) });
      }
    }
    if (c.gone()) return;
    const set = (n: string, v: string) => mpv.set(n, v);
    if (need.length) await SF.mpvPutNeeded(need, set);
  }
  /** (0.26.7) A styled track mpv draws itself (one inside the video): its head read by ffmpeg (only the file's start),
   *  so the fonts line and «Details» say which fonts it uses and where they are — and those found elsewhere put in
   *  mpv's folder. Once per track. */
  let inFileFor = 0;
  async function inFileReport(): Promise<void> {
    if (!mpv || current || c.gone()) return; const sid = mpv.sid(); if (sid === inFileFor) return; inFileFor = sid;
    const subs = mpv.tracks().filter((x) => x.type === 'sub' && !x.external); const tr = subs.find((x) => x.id === sid);
    if (!tr || !/^(ass|ssa)$/i.test(tr.codec ?? '')) { if (fontReport) { fontReport = null; window.dispatchEvent(new CustomEvent('kt-fontreport')); } return; }
    try {
      const ctx = await fontCtx(null); if (!ctx.videoPath) return;
      const head = await (await import('./embedded')).assHead(ctx.videoPath, subs.indexOf(tr)); if (!head || c.gone() || current || mpv.sid() !== sid) return;
      const r = await (await import('./fontSources')).resolveFor(head, ctx); if (c.gone() || current || mpv.sid() !== sid) return;
      fontReport = r.report; window.dispatchEvent(new CustomEvent('kt-fontreport')); await putForMpv(r.report); wantOnline();
    } catch { /* no report */ }
  }
  mpv?.onTracks(() => void inFileReport());
  /** (0.26.7) An Arabic subtitle: the main Arabic font (Bahij Nassim) fetched in the background when it is not on the
   *  device (placeholderFont.ts) — the default face, and the fallback of a chosen font without Arabic letters. */
  function wantPlaceholder(): void {
    const P = getPrefs(); if (P.subFontAutoGet === false) return;
    let arabic = false;
    if (current) arabic = /^ar/i.test(current.lang ?? '') || current.cues.slice(0, 40).some((x) => /[\u0600-\u06FF]{3}/.test(x.text));
    else if (mpv) { const sid = mpv.sid(); const tr = sid ? mpv.tracks().find((x) => x.type === 'sub' && x.id === sid) : undefined; arabic = !!tr && /^(ar|ara)$/i.test(tr.lang ?? ''); }
    if (!arabic) return;
    void import('./placeholderFont').then((m) => m.ensurePlaceholder()).catch(() => undefined);
  }
  mpv?.onTracks(() => wantPlaceholder());
  /** (Online fonts) The fonts this styled subtitle names that were found nowhere: fetched in the background
   *  (fontNet/), never awaited; held (kept in the cache) while this player shows them. Not when the user's own font
   *  replaces every style's. */
  let releaseOnline: (() => void) | null = null; let stopRetry: (() => void) | null = null;
  function wantOnline(): void {
    // (Those drawn in a look-alike too: the font itself is still searched for.)
    // (The names not found written down for the Fonts page's «Needed», with the show that asked; never in incognito.)
    const seen = fontReport; if (seen && !getSettings().incognito) void Promise.all([import('../fonts/asked'), showMeta()]).then(([A, m]) => A.noteAsked(seen, { title: m.title || src.name, path: src.localPath, episode: m.episode })).catch(() => undefined);
    const r = fontReport; if (!r || getSettings().onlineFonts?.enabled === false || subPrefs().assMode === 'force' || c.gone()) return;
    void import('./fontNet/choices').then(async (C) => { const miss = C.stillWanted(r); if (!miss.length) return; const m = await import('./fontNet'); if (c.gone()) return; releaseOnline?.(); releaseOnline = m.holdFonts(miss); stopRetry ??= m.retryWhenOnline(); void m.ensureFonts(miss, { text: current?.ass }); }).catch(() => undefined);
  }
  /** Whether the subtitle on now is a styled one (the page's ASS, or mpv's own ASS track). */
  function styledNow(): boolean { if (current) return !!current.ass; if (!mpv) return false; const sid = mpv.sid(); const tr = sid ? mpv.tracks().find((x) => x.type === 'sub' && x.id === sid) : undefined; return !!tr && /^(ass|ssa)$/i.test(tr.codec ?? ''); }
  // (0.26.7) New fonts arrived in the fonts folder (the folder copied after the player opened, a font fetched): mpv
  // rebuilds its renderer once — the track stays on —; the page's styled renderer is built again.
  const onFontsReady = (e: Event) => { if (c.gone()) { window.removeEventListener('kt-fonts-ready', onFontsReady); return; } if ((e as CustomEvent<{ placeholder?: boolean }>).detail?.placeholder && !getPrefs().subFont) { applySubStyle(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); fontChanged(); return; } if (mpv && (e as CustomEvent<{ online?: boolean }>).detail?.online) { if (current?.ass) { const tr = current; void import('./subFont').then((SF) => reportFonts(tr, SF.styledText(tr.ass!))); } else { inFileFor = 0; void inFileReport(); } } else if (mpv) { void import('./subFont').then((SF) => SF.mpvFontsReady((n, v) => mpv.set(n, v))); inFileFor = 0; void inFileReport(); } else if (current?.ass) void useTrack(current); };
  window.addEventListener('kt-fonts-ready', onFontsReady);
  // (The main Arabic font: which face is here read at once — the plain lines follow —, and fetched ahead in the
  // background at the first player open, never blocking playback.)
  void import('./subFont').then((SF) => SF.refreshPlaceholder()).then(() => { if (!c.gone() && !getPrefs().subFont) { applySubStyle(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); } }).catch(() => undefined);
  let seasonTimer = 0;
  // (The next episode's fonts, a while into this one: read and fetched in the background, never over mobile data.)
  if (src.localPath || src.task) seasonTimer = window.setTimeout(() => { if (c.gone() || getSettings().onlineFonts?.enabled === false || subPrefs().assMode === 'force') return; const l = src.playlist ?? []; const i = l.findIndex((x) => x.url === src.url); void import('./fontNet/season').then((m) => m.fontsAhead({ path: src.localPath, name: src.name, next: i >= 0 ? l[i + 1]?.localPath : undefined, task: src.task }, { gone: c.gone })).catch(() => undefined); }, 20000);
  if (!phAhead && getPrefs().subFontAutoGet !== false) { phAhead = true; window.setTimeout(() => { if (getPrefs().subFontAutoGet !== false) void import('./placeholderFont').then((m) => m.ensurePlaceholder({ ahead: true })).catch(() => undefined); }, 1500); }
  function cycleSub() { byHand(); if (!tracks.length) { void subsSheet(); return; } const i = current ? tracks.indexOf(current) : -1; const nx = tracks[i + 1] ?? null; void useTrack(nx); if (nx) { showChose(nx); flashText(nx.name); } }
  /* ---------- S1: which subtitle comes on by itself (subPick.ts), the show's memory (showMem.ts) ---------- */
  // (Nothing is turned on by itself once a subtitle was chosen by hand — the menu, a file, a search, T —, or this
  // video's own choice was remembered.)
  let chosenByHand = false;
  /** The video's own subtitles (inside the file, or the ones its source came with), by track id. */
  const ownTracks = new Set<string>();
  /** The page's tracks the automatic pick may choose among (the video's own, beside it, its source's). */
  const offered = new Set<string>();
  /** The slot the automatic pick turned on ('page:<id>' / 'mpv:<n>'). */
  let autoId: string | null = null;
  /** T's state (subToggle.ts) and the descriptions it waits for (a T-off carried from the previous episode). */
  let toggle: ToggleState = initialToggle(); let waitingDescs: SubDesc[] = [];
  /** The show this video is an episode of, and what it remembers (read once its key is known). */
  let showKey: string | undefined; let show: ShowSubMem | null = null; let showReady: Promise<void> = Promise.resolve();
  /** Off at the open: this video was left off, the show was turned off in the menu, or «Start with subtitles off». */
  const offAtOpen = (): boolean => !!src.picked?.off || !!mem?.subsHidden || subsOffFor(show, subPrefs().startOff) || waitingDescs.length > 0;
  /** Nothing on now, and nothing should come on by itself. */
  const offNow = (): boolean => !slotsNow().length && (!!toggle.stash || (!chosenByHand && offAtOpen()));
  /** A choice by hand: the automatic pick and T's moment let go. */
  function byHand(): void { chosenByHand = true; toggle = initialToggle(); waitingDescs = []; dropCarry(); }
  /** The show remembers the language chosen by hand (and that its subtitles are on). */
  function showChose(tr: { lang?: string } | null, off = false): void { if (off) writeShow(showKey, { subsOff: true }); else { const l = normLang(tr?.lang); writeShow(showKey, { subsOff: false, ...(l ? { subLang: l } : {}) }); } show = readShow(showKey); }
  type Cand = SubCand & { slot: Slot };
  const pageCand = (tr: SubTrack): Cand => ({ id: `page:${tr.id}`, slot: { k: 'page', id: tr.id }, lang: langOfTrack(tr), name: tr.name, default: tr.default, forced: tr.forced, styled: !!tr.ass, external: !ownTracks.has(tr.id), cues: tr.cues.length, lastResort: tr.lastResort });
  const mpvCands = (): Cand[] => (mpv ? mpv.tracks().filter((x) => x.type === 'sub').map((x) => ({ id: `mpv:${x.id}`, slot: { k: 'mpv', id: x.id } as Slot, lang: x.lang, title: x.title, default: x.default, forced: isForcedTrack({ id: '', title: x.title, forced: x.forced }), styled: /^(ass|ssa)$/i.test(x.codec ?? ''), external: !!x.external })) : []);
  /** The audio's language now (mpv's track, or the page's when the browser lists them). */
  function audioLang(): string | undefined {
    if (mpv) return mpv.tracks().find((x) => x.type === 'audio' && x.selected)?.lang;
    const a = (video as HTMLVideoElement & { audioTracks?: ArrayLike<{ enabled: boolean; language: string }> }).audioTracks; if (!a) return undefined;
    for (let i = 0; i < a.length; i++) if (a[i].enabled) return a[i].language || undefined; return undefined;
  }
  /** The track the rules pick now (subPick.ts), among mpv's and the page's offered ones. */
  function autoPick(): Cand | null {
    const langs = langsFor(getSettings().subLangs ?? [], show?.subLang); const all = [...mpvCands(), ...tracks.filter((x) => offered.has(x.id)).map(pageCand)];
    // (REX's pass 0: the track chosen by hand on the video before, by its title and language — loaded with the player.)
    if (carryMod) { const hit = carryMod.matchCarry(all, carryMod.carryNow(), (x) => (x.slot.k === 'mpv' ? (x.external ? '' : x.title) : tracks.find((y) => y.id === x.slot.id)?.embedded ? x.name : ''), (x) => x.lang); if (hit) return hit; }
    if (subPrefs().forcedWhenNativeAudio) { const a = audioLang(); if (a && langScore(a, langs) >= 0) return pickForced(all, langs); }
    return pickSubtitle(all, langs, { preferEmbedded: subPrefs().preferEmbedded, block: blockWords(getPrefs().trackBlockWords) });
  }
  let carryMod: typeof import('./subTap') | null = null; void import('./subTap').then((m) => { carryMod = m; });
  const slotKey = (s: Slot | undefined): string | null => (s ? `${s.k}:${s.id}` : null);
  let repickTimer = 0; let repickExternal = false;
  /** The pick made again after a track arrived (a moment later, so a file's tracks read one by one decide together). */
  function scheduleRepick(external: boolean): void { repickExternal ||= external; window.clearTimeout(repickTimer); repickTimer = window.setTimeout(() => { const ext = repickExternal; repickExternal = false; void repick(ext); }, 150); }
  async function repick(arrivedExternal: boolean): Promise<void> {
    await showReady; if (c.gone() || chosenByHand || toggle.stash || offAtOpen()) return;
    // (This video's own choice, remembered: it wins, as one made by hand.)
    const mine = mem?.sub ? tracks.find((x) => x.id === mem.sub && offered.has(x.id)) : undefined; if (mine) { chosenByHand = true; await useTrack(mine); return; }
    const cur = slotKey(slotsNow()[0]); if (cur?.startsWith('mpv:') && autoId === null) autoId = cur;   // (mpv's own first guess, slang, is automatic too)
    const want = autoPick();
    if (!shouldSwitch({ userPicked: chosenByHand, off: false, currentId: cur, autoId, pickId: want?.id ?? null, arrivedExternal, upgrade: subPrefs().autoUpgrade }) || !want) return;
    autoId = want.id;
    if (want.slot.k === 'page') { const tr = tracks.find((x) => x.id === want.slot.id); if (tr) await useTrack(tr); }
    else { if (current) await useTrack(null); mpv?.setTrack('sub', want.slot.id as number); }
  }
  /** A track the automatic pick may choose: offered, and the pick made again. */
  function offer(tr: SubTrack, external = false): void {
    offered.add(tr.id); scheduleRepick(external);
  }
  // (A plain subtitle mpv draws itself — an SRT inside the file —: the font set ordered for its language's script, so its
  // digits are drawn in the font of its letters. Styled ones keep their own fonts.)
  let scriptSid = -1;
  mpv?.onTracks(() => { const sid = mpv.sid(); if (sid === scriptSid) return; const tr = mpv.tracks().find((x) => x.type === 'sub' && x.id === sid); if (!tr) return; scriptSid = sid;
    if (!/^(ass|ssa)$/i.test(tr.codec ?? '')) void import('./subFont').then((F) => F.mpvFontScript(tr.lang, (n, v) => mpv.set(n, v), (n) => mpv.get(n))); });
  // (A plain track mpv draws whose lines mix Arabic and Latin: drawn per run instead — mpvRuns.ts.)
  if (mpv) { let runs: (() => void) | null = null; mpv.onTracks(() => { if (runs) { runs(); return; } void import('./mpvRuns').then((R) => { runs ??= R.watchRuns(mpv, async () => (await fontCtx(null)).videoPath); runs(); }); }); }
  mpv?.onTracks(() => { offAtStart(); for (const x of mpv.tracks()) if (x.type === 'sub') noteArrival({ k: 'mpv', id: x.id }); scheduleRepick(false); queueSecond(); });
  // (The sheet's list of tracks, the one opened last: what mpv is given here it keeps for the whole playing.)
  let listShown: (() => void) | null = null; mpv?.onTracks(() => listShown?.());
  /** mpv picks a track by itself at the open (slang): taken away again when this video, or the show, starts off. */
  function offAtStart(): void { if (mpv && !chosenByHand && (offAtOpen() || toggle.stash) && mpv.sid() > 0 && !current) mpv.setTrack('sub', 'no'); }
  /** A track loaded: T brings it on when it is one it waits for (subToggle.ts), or one that fits what was on before. */
  function noteArrival(s: Slot): void {
    if (waitingDescs.length && descsWanted) {
      const d = descOf(s); const i = d ? waitingDescs.findIndex((w) => descScore(w, d) >= 0) : -1;
      if (i >= 0) { waitingDescs = waitingDescs.filter((_, j) => j !== i); toggle = { ...toggle, waiting: [...toggle.waiting, s] }; }
    }
    const r = arrived(toggle, s, slotsNow()); if (!r) return; toggle = r.state; void applySlots(slotsNow(), r.apply, 't');
  }
  async function addTrackFromBytes(name: string, bytes: Uint8Array, lang?: string): Promise<SubTrack | null> {
    // (Packed — a site's .zip, a .gz —: every subtitle in it a track, this episode's the one given back.)
    const P = await import('./subPack');
    if (P.isZip(bytes) || P.isGzip(bytes)) {
      let files: import('./subPack').SubFile[] = [];
      try { const { parseFilename } = await import('../anime/anitomy'); files = await P.unpackSubtitle(name, bytes, (src.task?.meta ?? src.meta)?.episode ?? parseFilename(src.name).episode); } catch { files = []; }
      if (!files.length) { toast(t('subsPackEmpty', { name }), 'error'); return null; }
      let first: SubTrack | null = null; for (const f of files) { const tr = await addTrackFromBytes(f.name, f.bytes, lang); first ??= tr; }
      return first;
    }
    // (S2: the language helps read a legacy code page; one that still reads badly is said, with where to pick one.)
    const dec = decodeSubtitleDetailed(bytes, getPrefs().subCodepage || undefined, lang ?? langOfTrack({ name })); const text = dec.text; const fmt = sniffFormat(name, text);
    if (!dec.healthy && !getPrefs().subCodepage && fmt !== 'unknown') toast(t('subEncodingDoubt', { name }), 'info', 7000);
    if (fmt === 'unknown') { toast(t('subsUnknownFormat', { name }), 'error'); return null; }
    const tr: SubTrack = { id: `${name}:${bytes.length}`, name, lang, cues: parseCues(text, fmt), fmt, ass: fmt === 'ass' ? text : undefined, raw: bytes };
    tracks = [...tracks.filter((x) => x.id !== tr.id), tr]; noteArrival({ k: 'page', id: tr.id }); queueSecond();
    // (Its translations made before, kept on the device: tracks of their own, there without a connection.)
    void import('./subtr').then(async ({ savedTargets, loadSaved }) => { const { SCREEN_LANGS } = await import('../screen/config'); for (const target of await savedTargets(tr)) { const texts = await loadSaved(tr, target); if (!texts || tracks.some((x) => x.id === `${tr.id}→${target}`)) continue; const label = SCREEN_LANGS.find(([c]) => c === target)?.[1] ?? target; tracks = [...tracks, { id: `${tr.id}→${target}`, name: `${tr.name} → ${label}`, lang: target, cues: tr.cues.map((c, i) => ({ ...c, text: texts[i] ?? '' })), fmt: 'srt' }]; } });
    return tr;
  }
  /** The encoding the page's tracks were read with; another picked (the phone's row, the computer's panel through
   *  restyle): each read again from its bytes, the one on shown again — the line on screen is what the pick is for. */
  let readWith = getPrefs().subCodepage || '';
  function redecode(): void {
    readWith = getPrefs().subCodepage || '';
    for (const tr of tracks) {
      if (!tr.raw) continue; const text = decodeSubtitleDetailed(tr.raw, readWith || undefined, tr.lang ?? langOfTrack({ name: tr.name })).text; const fmt = sniffFormat(tr.name, text); if (fmt === 'unknown') continue;
      tr.cues = parseCues(text, fmt); tr.fmt = fmt; tr.ass = fmt === 'ass' ? text : undefined;
    }
    if (current?.raw) void useTrack(current); else { delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); }
  }
  async function loadSubtitleUrl(url: string, name: string, lang?: string) { try { const r = await request(url, { binary: true }); if (r.status >= 400) throw new Error(`HTTP ${r.status}`); const bytes = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)); if (bytes.length > SUB_LIMITS.networkBytes) throw new Error(t('subTooLarge', { name })); const tr = await addTrackFromBytes(name, bytes, lang); if (tr) { byHand(); showChose(tr); await useTrack(tr); toast(t('subsLoaded', { name })); } } catch (e) { toast(String((e as Error).message ?? e), 'error'); } }
  // (S6b) Subtitles live sync saved for this video before (syncedKeep.ts): tracks again, there to be chosen.
  void import('./syncedKeep').then(async (K) => { for (const k of await K.keptFor(key)) { if (c.gone()) return; const kt = await addTrackFromBytes(k.name, new TextEncoder().encode(k.text), k.lang); if (kt) autoSynced.add(kt.id); } }).catch(() => undefined);
  // The one chosen before the start (views/subsBefore.ts): on, as if chosen here by hand (not again when the player reopens after a fault).
  if (src.picked?.file && !src.retries) { const f = src.picked.file; byHand(); void addTrackFromBytes(f.name, f.bytes, f.lang).then(async (tr) => { if (c.gone()) return; if (tr) await useTrack(tr); else chosenByHand = false; }).catch(() => { chosenByHand = false; }); }
  // Subtitles that came with an online source: the default one (or the only one) turned on.
  void (async () => { const subs = src.subtitles ?? []; for (const sb of subs.slice(0, 12)) { try { const r = await request(sb.url, { binary: true }); if (r.status >= 400) continue; const b = Uint8Array.from(atob(r.body), (c) => c.charCodeAt(0)); if (b.length > SUB_LIMITS.networkBytes) continue; const tr = await addTrackFromBytes(sb.name, b, sb.lang); if (tr) { ownTracks.add(tr.id); tr.default = !!sb.isDefault; tr.lastResort = subs.length === 1; offer(tr); } } catch { /* one missing */ } } })();
  // The subtitles inside the file itself (a Matroska's SRT/ASS tracks), read out by ffmpeg for the page's player.
  void (async () => { if (mpv || !src.localPath) return; const { canReadEmbedded, embeddedSubs } = await import('./embedded'); if (!canReadEmbedded()) return; await embeddedSubs(src.localPath, (e) => { void addTrackFromBytes(e.name, e.bytes, e.lang).then((tr) => { if (tr && !c.gone()) { ownTracks.add(tr.id); tr.default = e.isDefault; tr.forced = e.forced; tr.embedded = true; offer(tr); } }); }); })();
  // A subtitle file (or a site's .zip) dropped onto the player, on a computer: loaded and turned on.
  root.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; root.classList.add('kt-drop'); } });
  root.addEventListener('dragleave', (e) => { if (e.target === root || !root.contains(e.relatedTarget as Node)) root.classList.remove('kt-drop'); });
  root.addEventListener('drop', (e) => {
    root.classList.remove('kt-drop'); const fs = [...(e.dataTransfer?.files ?? [])].filter((f) => /\.(srt|ass|ssa|vtt|sub|zip|gz)$/i.test(f.name)); if (!fs.length) return; e.preventDefault();
    void (async () => { let last: SubTrack | null = null; for (const f of fs.slice(0, 8)) { const b = new Uint8Array(await f.arrayBuffer()); const tr = await addTrackFromBytes(f.name, b); if (tr) keepPicked(f.name, b); last = tr ?? last; } if (last) { byHand(); showChose(last); await useTrack(last); toast(t('subsLoaded', { name: last.name })); } })();
  });
  // The torrent's own subtitle files, for a video watched while it comes (torrentplayer's matching): the same name
  // (Show.mkv → Show.en.srt), a «Subs»/«Subtitles» folder beside it, or any when the torrent has a single video —
  // read through the stream, so they come before the rest of the torrent.
  void (async () => {
    const tk = src.task; if (!tk || tk.kind !== 'torrent' || src.localPath || tk.files.length < 2) return;
    const me = tk.files.find((f) => f.index === (src.fileIndex ?? 0)); if (!me) return;
    const stem = (p0: string) => (p0.split('/').pop() ?? p0).replace(/\.[^.]+$/, '').toLowerCase(); const dirOf = (p0: string) => (p0.includes('/') ? p0.slice(0, p0.lastIndexOf('/')) : '');
    const vids = tk.files.filter((f) => /\.(mkv|mp4|m4v|webm|avi|mov|ts)$/i.test(f.path)).length; const myStem = stem(me.path); const myDir = dirOf(me.path);
    const subs = tk.files.filter((f) => /\.(srt|ass|ssa|vtt)$/i.test(f.path)).filter((f) => { const n = stem(f.path); const d = dirOf(f.path); const inSubs = /(^|\/)(subs?|subtitles?|subz)(\/|$)/i.test(d.slice(myDir.length)) && d.startsWith(myDir); return n === myStem || n.startsWith(`${myStem}.`) || (inSubs && (n.includes(myStem) || vids === 1 || d.toLowerCase().endsWith(myStem))) || (vids === 1 && (d === myDir || inSubs)); }).slice(0, 8);
    if (!subs.length) return;
    const { getEngine } = await import('../engine'); const eng = getEngine(); if (!eng.streamUrl) return;
    for (const f of subs) {
      if (c.gone()) return;
      try { const u = await eng.streamUrl(tk.id, f.index); const r = await fetch(u, { signal: AbortSignal.timeout(60000) }); if (!r.ok) continue; const b = new Uint8Array(await r.arrayBuffer()); const tr = await addTrackFromBytes(f.path.split('/').pop()!, b); if (tr) { tr.lastResort = subs.length === 1; offer(tr); } } catch { /* the next */ }
    }
  })();
  // Subtitles beside a local file (same base name) are offered first: the text ones read here; with mpv, every other
  // subtitle file REX loads (Blu-ray .sup, DVD .idx/.sub, TTML, SAMI, LRC… — sidecarSubs.ts) handed to it by its path.
  // (Each file once: one fetched from a network storage may be both found at the start and told of as it arrives.)
  const sideSeen = new Set<string>();
  async function sideLoad(paths: string[], late = false): Promise<void> {
    if (!src.localPath || c.gone()) return; const fresh = paths.filter((x) => !sideSeen.has(x)); fresh.forEach((x) => sideSeen.add(x)); if (!fresh.length) return;
    const SC = await import('./sidecarSubs'); const plan = SC.sidecarPlan(src.localPath, fresh, !!mpv);
    // (A computer's mpv finds the files in the video's own folder itself — sub-auto «all», mpvwin/imp.rs —: only those
    // elsewhere, the show's Subtitles folder, handed to it there; a phone's finds none, sub-auto «no». One arriving
    // after the start is handed to it either way: mpv looked before it was there.)
    const vdir = src.localPath.replace(/[\\/][^\\/]*$/, '');
    for (const f of plan.mpv.filter((x) => late || phoneMpv || x.replace(/[\\/][^\\/]*$/, '') !== vdir)) { if (c.gone()) return; const nm = f.split(/[\\/]/).pop()!; const lg = langOfTrack({ name: nm }); mpv!.command('sub-add', f, 'auto', nm, ...(lg ? [lg] : [])); }
    const list = plan.page; for (const f of list) { const b = await readLocal(f); if (b) { const tr = await addTrackFromBytes(f.split(/[\\/]/).pop()!, b); if (tr) { tr.path = f; tr.lastResort = !late && list.length === 1; offer(tr); } } }
  }
  // (A network video's subtitle file that came after it opened — views/files.ts remoteSidecars —: taken now.)
  const onFetchedSubs = (e: Event) => { const d = (e as CustomEvent<{ video: string; subs: string[] }>).detail; if (d && d.video === src.localPath) void sideLoad(d.subs, true); };
  window.addEventListener('kt-fetched-subs', onFetchedSubs);
  void (async () => { if (src.localPath) await sideLoad(await siblingFiles(src.localPath)); })();
  // (REX) A video played from a direct web address (not a site's page, a playlist or a nameless stream): the usual
  // subtitle names tried at the same address — sidecarSubs.ts networkSidecars —, each loaded when it is there.
  void (async () => {
    if (src.localPath || src.task || src.subtitles?.length || /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(src.url)) return;
    const SC = await import('./sidecarSubs'); const urls = SC.networkSidecars(src.url, src.name, !!mpv); if (!urls.length) return;
    await firstFrame.catch(() => undefined);
    for (const x of urls) {
      if (c.gone()) return;
      if (x.mpvOnly) { mpv?.command('sub-add', x.url, 'auto', x.name); continue; }
      try { const r = await request(x.url, { binary: true, headers: src.headers }); if (r.status >= 400) continue; const b = Uint8Array.from(atob(r.body), (ch) => ch.charCodeAt(0)); if (!b.length || b.length > SUB_LIMITS.networkBytes || /^\s*</.test(new TextDecoder().decode(b.slice(0, 64)))) continue; const tr = await addTrackFromBytes(x.name, b); if (tr) offer(tr); } catch { /* not there */ }
    }
  })();
  // (REX) The subtitle files picked by hand for this video before (addedSubs.ts): added again quietly; the one that was
  // on comes on again.
  void (async () => {
    const A = await import('./addedSubs'); const kept = await A.addedFor(key); if (!kept.length || c.gone()) return;
    for (const f of kept) {
      // (A file only mpv reads — a .sup, an .idx —: turned on again when it was the one on, else added quietly.)
      if (f.path && !/\.(srt|ass|ssa|vtt|zip|gz)$/i.test(f.name)) { if (mpv) { const on = mem?.extSubOn === f.path && !chosenByHand && !offAtOpen(); if (on) { chosenByHand = true; if (current) await useTrack(null); } mpv.command('sub-add', f.path, on ? 'select' : 'auto', f.name); } continue; }
      const tr = await addTrackFromBytes(f.name, f.bytes, f.lang); if (!tr || c.gone()) continue; if (f.path) tr.path = f.path;
      if (mem?.sub === tr.id && !chosenByHand && !offAtOpen()) { chosenByHand = true; await useTrack(tr); }
    }
  })();

  // The show's subtitle pack (./subPacks): this episode's file loaded by itself — the one chosen by hand for it, else
  // the match — before the online search, which then leaves it be; every candidate a track to switch to.
  let trackFonts: string[] = []; const dropFontUrls = () => { for (const u of trackFonts) URL.revokeObjectURL(u); trackFonts = []; };
  let packFonts: string[] = []; const packFontNames = new Map<string, string[]>(); let packInfo: { key: string; want: import('./subMatch').Want; scan: import('./subPacks').PackScan; file?: import('./subPacks').PackFile; cands: import('./subPacks').PackFile[]; manual: boolean; ranked: import('./subPacks').PickResult['ranked']; guess: boolean } | null = null;
  const packTracks = new Map<string, import('./subPacks').PackFile>();
  /** The cue spans read of the pack's files loaded so far (by ./subPacks packFileId), for the tie-break by length. */
  const packSpans = new Map<string, { first: number; last: number }>();
  const showMeta = async () => { const { parseFilename } = await import('../anime/anitomy'); const m = src.task?.meta ?? src.meta; const parsed = parseFilename(src.name); return { key: (await import('./subPacks')).showKey(m ?? { title: parsed.title }), episode: m?.episode ?? parsed.episode, season: m?.season ?? parsed.season, title: m?.title ?? parsed.title }; };
  // (S1: the show's memory read; a T-off from the episode before kept — this one starts off, T brings their like back.)
  showReady = (async () => {
    try { showKey = (await showMeta()).key || undefined; } catch { showKey = undefined; }
    show = readShow(showKey); const carry = carriedOff(showKey);
    if (carry && !chosenByHand) { waitingDescs = carry.descs; toggle = { stash: { slots: [], delay: carry.delay, delay2: carry.delay }, waiting: [] }; }
    offAtStart();
  })();
  const pickExtra = (title?: string): import('./subPacks').PickExtra => ({ videoName: (src.localPath ?? src.name).split(/[\\/]/).pop(), duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined, titles: title ? [title] : undefined, spans: packSpans });
  async function packFile(f: import('./subPacks').PackFile, also: import('./subPacks').PackFile[] = []): Promise<SubTrack | null> {
    const PK = await import('./subPacks'); let mine: SubTrack | null = null;
    if (/\.(ass|ssa)$/i.test(f.path) && !packFonts.length && packInfo) for (const ft of packInfo.scan.fonts.slice(0, 80)) { const b = await PK.readPackFile(ft).catch(() => null); if (b) { const u = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>])); packFonts.push(u); packFontNames.set(u, (await import('./fonts')).familyNames(b)); } }
    for (const c of [f, ...also.filter((x) => x !== f)].slice(0, 12)) { const b = await PK.readPackFile(c).catch(() => null); if (!b) continue; const tr = await addTrackFromBytes(c.path.split('/').pop() ?? c.path, b); if (tr) { packTracks.set(tr.id, c); if (tr.cues.length) packSpans.set(PK.packFileId(c), { first: tr.cues[0].start, last: Math.max(...tr.cues.map((x) => x.end)) }); if (c === f) mine = tr; } }
    return mine;
  }
  const trackOfPack = (f: import('./subPacks').PackFile): SubTrack | null => { for (const [id, pf] of packTracks) if (pf === f) return tracks.find((x) => x.id === id) ?? null; return null; };
  async function packSubs(): Promise<void> {
    const PK = await import('./subPacks'); const s = await showMeta(); const p = PK.packOf(s.key); if (!s.key || !p?.on || (s.episode === undefined && !p.movie)) return;
    // (A film's pack: no episode — its best file by title, year and language, the others beside it as languages.)
    const want = p.movie ? { episode: 0 } : PK.wantFor(p, s.season, s.episode!); let scan: import('./subPacks').PackScan;
    try { scan = await PK.scanPack(p); } catch (e) { toast(t('packUnreadable', { name: String((e as Error).message ?? e) }), 'error'); return; }
    const langs = getSettings().subLangs;
    let r: Omit<NonNullable<typeof packInfo>, 'key' | 'want' | 'scan'> = p.movie ? { ...PK.movieFileFor(p, scan, (src.task?.meta ?? src.meta)?.title ?? p.title ?? '', undefined, langs), ranked: [], guess: false } : PK.fileFor(p, scan, want, langs, pickExtra(s.title ?? p.title));
    packInfo = { key: s.key, want, scan, ...r };
    if (!r.file) { if (s.episode !== undefined) toast(t('packNoEpisode', { n: localDigits(s.episode) })); return; }
    let tr = await packFile(r.file, r.cands); if (c.gone()) return;
    // (The candidates read: their cue spans against the video's length break a tie.)
    if (!p.movie && !r.manual && r.cands.length > 1) {
      if (!(video.duration > 0)) await new Promise<void>((ok) => { const done = () => { video.removeEventListener('loadedmetadata', done); window.clearTimeout(tm); ok(); }; const tm = window.setTimeout(done, 4000); video.addEventListener('loadedmetadata', done); });
      const r2 = PK.fileFor(p, scan, want, langs, pickExtra(s.title ?? p.title)); if (r2.file && r2.file !== r.file) { r = r2; tr = trackOfPack(r2.file) ?? (await packFile(r2.file)); } else r = { ...r, ranked: r2.ranked, guess: r2.guess };
      packInfo = { key: s.key, want, scan, ...r };
    }
    if (!tr || c.gone()) return;
    // (The show's pack wins over the automatic pick — but never turns on subtitles that are off: T brings it.)
    if (offNow()) return;
    chosenByHand = true; await useTrack(tr);
    if (r.guess) toast(t('packGuess'), 'info', 8000, { label: t('packGuessChange'), run: () => void subsSheet().then(() => document.querySelector('.sheet .kt-pack')?.scrollIntoView({ block: 'start' })) });
  }
  const packRun: Promise<void> | null = packSubs().catch(() => undefined);
  /** A pack file chosen in the subtitles sheet (or null: back to automatic): kept for this episode, what it teaches
   *  kept for the next ones, and loaded at once (with the pack's fonts). */
  async function packChose(f: import('./subPacks').PackFile | null): Promise<void> {
    if (!packInfo) return; const PK = await import('./subPacks'); const { pickedByHand } = await import('../views/subPackSheet');
    const asked = pickedByHand(packInfo.key, packInfo.want, f); const p = PK.packOf(packInfo.key); if (!p) return;
    const s = await showMeta(); const r = PK.fileFor(p, packInfo.scan, PK.wantFor(p, packInfo.want.season, packInfo.want.episode), getSettings().subLangs, pickExtra(s.title ?? p.title)); packInfo = { ...packInfo, ...r };
    if (!r.file) return; const tr = trackOfPack(r.file) ?? (await packFile(r.file)); if (tr) { byHand(); showChose(tr); await useTrack(tr); if (!asked) toast(t('subsLoaded', { name: tr.name })); } // (the learned shift's toast left on screen)
  }
  /** The pack section of the subtitles list: every file of the show's sources, grouped by source, this episode's pick
   *  marked with why, the episodes near this one first, a filter past twelve; one tap loads a file (a correction). */
  async function packRows(close: () => void): Promise<HTMLElement | null> {
    const PK = await import('./subPacks'); const SM = await import('../views/subPackSheet'); const s = await showMeta(); const p = PK.packOf(s.key);
    const box = h('div', { class: 'kt-pack' }, h('h4', null, t('packPlayerFiles')));
    const reload = async () => { close(); packInfo = null; chosenByHand = false; await packSubs(); };
    const addRow = h('div', { class: 'row-actions wrap' },
      h('button', { type: 'button', class: 'btn tonal small pack-pick-folder', onclick: async () => { if (s.key && (await SM.addSource(s.key, s.title ?? '', 'folder'))) await reload(); } }, icon('folder'), p ? t('packAddFolder') : t('packFolder')),
      h('button', { type: 'button', class: 'btn tonal small pack-pick-archive', onclick: async () => { if (s.key && (await SM.addSource(s.key, s.title ?? '', 'archive'))) await reload(); } }, icon('archive'), p ? t('packAddArchive') : t('packArchive')));
    // (PLY2b: no pack yet — nothing here; the add row of the sheet offers a folder or an archive, its «i» says what a pack is.)
    if (!p || !s.key) return null;
    if (!packInfo) { try { await packRun; } catch { /* */ } }
    const pi = packInfo; let scan: import('./subPacks').PackScan | null = pi?.scan ?? null;
    if (!scan) { try { scan = await PK.scanPack(p); } catch { box.append(h('p', { class: 'src' }, t('packUnreadable', { name: p.path })), addRow); return box; } }
    const E = pi?.want.episode; const rankOf = (f: import('./subPacks').PackFile) => pi?.ranked.find((x) => x.file === f);
    const epText = (f: import('./subPacks').PackFile) => (f.episode !== undefined && !f.batch && !f.special ? (f.season !== undefined ? `S${localDigits(String(f.season).padStart(2, '0'))}E${localDigits(String(f.episode).padStart(2, '0'))}` : localDigits(f.episode)) : '');
    if (pi?.file) box.append(h('div', { class: 'dest-row pack-picked on' }, icon('subtitles'), h('span', { class: 'grow' }, h('b', null, t('packPicked')), h('span', { class: 'name', dir: 'auto' }, pi.file.path.split('/').pop() ?? pi.file.path), h('small', { class: 'src pack-why' }, SM.reasonText(rankOf(pi.file), pi.manual))), pi.manual ? h('button', { type: 'button', class: 'btn text small pack-auto', onclick: () => { close(); void packChose(null); } }, icon('undo'), t('packAuto')) : null));
    else if (pi && !p.movie) box.append(h('p', { class: 'src pack-this' }, t('packNoEpisode', { n: localDigits(E ?? 0) })));
    const list = h('div', { class: 'dest-list pack-files' }); const q = h('input', { type: 'search', class: 'search-input pack-filter', dir: 'auto', placeholder: t('packFilter'), 'aria-label': t('packFilter'), oninput: () => draw() }) as HTMLInputElement;
    const srcs = PK.sourcesOf(p); const files = scan.files;
    const near = (f: import('./subPacks').PackFile) => (E !== undefined && f.episode !== undefined && !f.batch && !f.special ? Math.abs(f.episode - E) : 1e6);
    const row = (f: import('./subPacks').PackFile) => h('button', { type: 'button', class: 'dest-row pack-file' + (f === pi?.file ? ' on' : ''), dataset: { path: f.path }, onclick: () => { close(); void packChose(f); } }, icon(rankOf(f) ? 'subtitles' : 'file'), h('span', { class: 'grow' }, h('span', { class: 'name', dir: 'auto' }, f.path.split('/').pop() ?? f.path), f === pi?.file ? h('small', { class: 'src' }, t('packPicked')) : f.path.includes('/') ? h('small', { class: 'src', dir: 'auto' }, f.path.replace(/\/[^/]*$/, '')) : null), epText(f) ? h('span', { class: 'chip small' + (near(f) === 0 ? ' on' : '') }, epText(f)) : null);
    const draw = () => {
      const w = q.value.trim().toLowerCase(); const out: HTMLElement[] = [];
      for (const src0 of srcs) {
        const mine = files.filter((f) => f.src.path === src0.path && (!w || f.path.toLowerCase().includes(w)));
        if (!mine.length) continue;
        const byNear = [...mine].sort((a, b) => Math.min(near(a), 3) - Math.min(near(b), 3) || a.path.localeCompare(b.path, undefined, { numeric: true }));
        const close2 = byNear.filter((f) => near(f) <= 2); const rest = byNear.filter((f) => near(f) > 2);
        if (srcs.length > 1) out.push(h('h5', { class: 'pack-src-head', dir: 'auto' }, SM.sourceName(src0)));
        if (close2.length && rest.length) out.push(h('small', { class: 'src pack-near-head' }, t('packNearby')));
        out.push(...close2.slice(0, 200).map(row)); if (rest.length && close2.length) out.push(h('small', { class: 'src pack-near-head' }, t('packOtherEps')));
        out.push(...rest.slice(0, 300).map(row));
      }
      list.replaceChildren(...(out.length ? out : [h('p', { class: 'empty small' }, t('noResults'))]));
    };
    box.append(...(files.length > 12 ? [q] : []), list, addRow); draw();
    return box;
  }

  /** A button that repeats while held (after 0.4 s, every 70 ms); a tap is one step. */
  function holdButton(name: string, label: string, fn: () => void): HTMLElement {
    // (As the computer's panel: it ends once the button has left the page too — Back, a redraw —, or the delay ran on by itself.)
    return holdRepeat(iconButton(name, label, () => undefined) as HTMLButtonElement, fn);
  }
  /* ---------- «Sync to speech» (subsync.ts, subsyncRun.ts): the delay (and scale) that lines the subtitle up with the voices ---------- */
  type SyncState = { kind: 'idle' | 'insync' | 'fail' | 'picture' | 'wrong' | 'error' /** (A stream: the server said no; its line, or the picture's, too slow.) */ | 'refused' | 'slow' } | { kind: 'working'; done: number; of: number; /** Not reading yet: more of the video is to load first. */ wait?: boolean } | { kind: 'moved'; by: number; scaled: boolean; was: [number, number]; now: [number, number] }
    /** (A computer: a peak only a little above the next — offered, not applied.) */ | { kind: 'offer'; by: number; scaled: boolean; was: [number, number]; now: [number, number]; /** The subtitle it was worked out for (timingKey). */ slot?: string };
  let syncState: SyncState = { kind: 'idle' }; let syncPaint: (() => void) | null = null; let syncFor = '';
  /** The delay and scale set outright (a sync, its Undo, the video's memory), the sheet's box told. */
  function setTiming(d: number, k: number, keep = true, track?: string) {
    const scaleChanged = k !== subScale; subDelay = clampDelay(d); subScale = k; applyTiming();
    if (scaleChanged && !mpv && current?.ass) void useTrack(current);
    if (keep) remember(key, { subDelay, subScale, subSyncTrack: track ?? syncFor, subTimingTrack: timingKey() });
    const box = document.querySelector<HTMLInputElement>('.kt-delay-box'); if (box) box.value = subDelay.toFixed(2);
  }
  /** The subtitle on screen as mpv shows it (none when the page draws it). */
  const mpvSub = () => (mpv && !current ? mpv.tracks().find((x) => x.type === 'sub' && x.selected) ?? null : null);
  const isPicture = (codec?: string) => /pgs|dvd_?sub|dvb_?sub|xsub|vobsub|hdmv/i.test(codec ?? '');
  /** (A stream — streamSoundRun.ts —: what it asks of the player. Its first length kept: one that goes on growing is live.) */
  let len0 = 0; if (!src.localPath) video.addEventListener('durationchange', () => { if (!len0 && video.duration > 0) len0 = video.duration; });
  const linkHost = (): import('./streamSoundRun').LinkHost => ({ src, key, video, mpv, grew: () => len0 > 0 && video.duration > len0 * 1.02 + 5 });
  const ownOn = () => !current || !!current.embedded || ownTracks.has(current.id.split('→')[0]);
  const noSync = async (): Promise<import('./streamSound').WhyNot | null> => (src.localPath ? ((await import('./subsyncRun')).canSyncSpeech(src.localPath) ? null : 'link') : (await import('./streamSoundRun')).whyNotNow(linkHost(), ownOn()));
  /** Whether the row is shown: a subtitle on, and the file on this device with ffmpeg's route to it — or a stream whose sound can be read by its link, under a subtitle from outside. */
  const canSync = async () => !!(current || mpvSub()) && !(await noSync());
  /** (S8) «Auto-sync subtitles»: a subtitle found elsewhere (a file, a search, a pack — never the video's own, whose
   *  timing is kept) synced once when it comes on, the safety gate deciding (syncGate.ts). */
  const autoSynced = new Set<string>();
  function maybeAutoSync(tr: SubTrack): void {
    if (!subPrefs().autoSync || tr.embedded || ownTracks.has(tr.id) || tr.id.includes('→') || autoSynced.has(tr.id)) return; autoSynced.add(tr.id);
    void (async () => {
      await firstFrame;
      // (Another subtitle's run still going — its result then dropped, being for another track —: this one's after it.)
      while (syncState.kind === 'working' && !c.gone() && current === tr) await new Promise((ok) => window.setTimeout(ok, 500));
      if (c.gone() || current !== tr) return;
      if (src.localPath && (await canSync())) { await syncToSpeech(true); return; }
      // (A stream: once it plays, by its sound — quietly, and only where that may run by itself —; with nothing sure, or
      // no sound to read (S12), lined up by structure with the subtitle the video came with, when it has one.)
      if (!src.localPath) { const L = await import('./streamSoundRun'); const off = () => c.gone() || current !== tr; if ((await L.whenLong(linkHost(), off)) && !off() && !(await noSync()) && (await L.autoTurn(linkHost(), tr.id, savedOn)) && !off()) await syncToSpeech(true); if (off() || speechSure) return; }
      const pv = matchCandidates().find((x) => ownTracks.has(x.id) || x.embedded); if (pv) await syncToTrack(pv, true);
    })();
  }
  /** The offer taken (the panel's «Sync», the phone's «Apply», the toast's). */
  function applyOffer(): void {
    const st = syncState; if (st.kind !== 'offer') return;
    if (st.slot !== undefined && st.slot !== timingKey()) { syncState = { kind: 'idle' }; syncPaint?.(); return; }   // (worked out for a subtitle no longer on)
    setTiming(st.now[0], st.now[1]); syncState = { ...st, kind: 'moved' }; syncPaint?.(); sayDelay(); verdict(null);
    offerUndo(t('subSyncMoved', { s: (subsyncSigned ?? String)(st.by) }), () => { setTiming(st.was[0], st.was[1]); syncState = { kind: 'idle' }; syncPaint?.(); }, () => { setTiming(st.now[0], st.now[1]); syncState = { ...st, kind: 'moved' }; syncPaint?.(); }, { scope: 'player' });
  }
  let speechSure = false; let asking = false;   // (the last sync by the sound came to a result: moved, offered, in sync; one is on — pressed twice, it is still one reading)
  async function syncToSpeech(auto = false): Promise<void> { if (asking || syncState.kind === 'working') return; asking = true; speechSure = false; try { await speechSync(auto); } finally { asking = false; } }
  async function speechSync(auto: boolean): Promise<void> {
    if (!src.localPath && (await noSync())) return; const link = src.localPath ? null : await import('./streamSoundRun');
    const R = await import('./subsyncRun'); const S = await import('./subsync');
    const ms = mpvSub(); if (ms && isPicture(ms.codec)) { syncState = { kind: 'picture' }; syncPaint?.(); return; }
    // (An automatic run never asks to fetch the sound pack: only when ffmpeg is here already.)
    if (auto) { const st = await (await import('../packs')).status().catch(() => null) as { ffmpeg?: { version: string | null } } | null; if (st && !st.ffmpeg?.version) return; }
    if (!(await R.readyToSync(t('subSyncPackWhy')))) return;
    // (An automatic run says nothing when it changes nothing — no failure shown for a sync nobody asked for.)
    // (A stream's reading cut short by the server or a slow line: with nothing sure in what came before, that is what is said.)
    let cut: 'refused' | 'slow' | null = null;
    const paint = (x: SyncState) => { if (cut && x.kind === 'fail') x = { kind: cut }; speechSure = x.kind === 'moved' || x.kind === 'offer' || x.kind === 'insync'; syncState = auto && !speechSure && x.kind !== 'working' ? { kind: 'idle' } : x; syncPaint?.(); if (link && !auto) tellAway(); if (auto && x.kind !== 'working' && x.kind !== 'moved' && x.kind !== 'offer') verdict(null); };
    paint({ kind: 'working', done: 0, of: 3 }); if (auto && !link) verdict('analyzing');   // (a stream's own takes a while: nothing said until there is something to say)
    try {
      let lines: { start: number; end: number; text: string }[]; let assText: string | undefined;
      if (current) { lines = current.cues; assText = current.ass; syncFor = current.id; }
      else if (ms) {
        const order = mpv!.tracks().filter((x) => x.type === 'sub' && !x.external).findIndex((x) => x.id === ms.id);
        const got = order >= 0 && src.localPath ? await R.innerSubtitle(src.localPath, order) : null;
        if (got === 'picture') { paint({ kind: 'picture' }); return; } if (!got) { paint({ kind: 'fail' }); return; }
        lines = got.cues; assText = got.ass; syncFor = `mpv:${ms.id}`;
      } else { paint({ kind: 'idle' }); return; }
      // (The subtitle switched while the voices are read: the result is for the one it was worked out on, not set on another.)
      const slot = timingKey(); const moved = () => timingKey() !== slot;
      const sp = S.dialogueSpans(lines, assText);
      const at = mpv ? mpv.tracks().filter((x) => x.type === 'audio').findIndex((x) => x.selected) : (() => { const a = (video as HTMLVideoElement & { audioTracks?: ArrayLike<{ enabled: boolean }> }).audioTracks; if (!a) return 0; for (let i = 0; i < a.length; i++) if (a[i].enabled) return i; return 0; })();
      const got = link ? await link.readStreamSpeech(linkHost(), sp, Math.max(0, at), { auto, gone: () => c.gone() || moved(), step: (done, of, wait) => paint({ kind: 'working', done, of, wait }) }) : null;
      const ws = got ? got.ws : await R.readSpeech(src.localPath!, video.duration, sp, Math.max(0, at), (done, of) => paint({ kind: 'working', done, of }), c.gone);
      if (c.gone()) return; if (moved()) { paint({ kind: 'idle' }); return; }
      if (got?.end === 'refused' || got?.end === 'slow') { cut = got.end; if (!ws.length) { paint({ kind: cut }); return; } }
      await new Promise((ok) => window.setTimeout(ok, 30));
      // (S22: the episode's runtime against the video's length — a PAL speed-up favours its rate.)
      const prior = await (await import('./runtimePrior')).priorFor(video.duration, (src.task?.meta ?? src.meta)?.anilistId).catch(() => null);
      const r = ws.length ? S.alignSpeech(ws, sp, prior?.ratio ?? null, prior?.cap ?? null) : ({ ok: false, why: 'no-speech' } as const);
      const now = { delay: subDelay, scale: speedNow() }; const fitNow = ws.length && r.ok ? S.fitOf(ws, sp, now.scale, now.delay) : 0; const v = S.verdictOf(r, now, fitNow);
      // (Nothing sure on a subtitle of another release: «Different subtitle version».)
      if (v.kind === 'fail') { paint({ kind: (await mismatchNow()) && r.ok === false && r.why === 'unsure' ? 'wrong' : 'fail' }); return; }
      if (v.kind === 'insync' || !r.ok) { paint({ kind: 'insync' }); return; }
      // (S8: the safety gate — syncGate.ts — on every result, a computer's and a phone's: the two signals and the other
      // subtitles of this language (the consensus) for agreement, the fit before and after, the lines on speech.)
      const G = await import('./syncGate'); const sig = S.signalsAt(ws, sp, v.scale, v.delay);
      const lang = normLang(current ? langOfTrack(current) : ms?.lang); const others = current ? tracks.filter((x) => x !== current && x.cues.length >= S.MIN_LINES && normLang(langOfTrack(x)) === lang && !x.id.includes('→')).slice(0, 4) : [];
      const agree = others.map((x) => S.alignSpeech(ws, S.dialogueSpans(x.cues, x.ass))).filter((x): x is Extract<typeof x, { ok: true }> => x.ok).map((x) => ({ shift: x.shift, ratio: x.scale }));
      const both = sig.lvl >= 0.15 && sig.ons >= 0.15 ? 2 : 1; const conflict = Math.max(0, Math.min(1, -Math.min(sig.lvl, sig.ons) * 2));
      const gate = G.evaluateGate({ offsetSec: v.delay - now.delay, ratio: v.scale, score: r.score, second: r.second, ok: true, agreeing: both + G.consensusOf(v.delay, v.scale, agree), conflict, fitBefore: fitNow, fitAfter: r.score, coverage: S.coverageOf(ws, sp, v.scale, v.delay), format: assText ? 'ass' : 'srt', applyAuto: !auto || subPrefs().autoSyncApply });
      const scaled = Math.abs(v.scale - 1) > 1e-4; const was: [number, number] = [subDelay, subScale]; const to: [number, number] = [v.delay, v.scale];
      if (moved()) { paint({ kind: 'idle' }); return; }
      if (gate.decision === 'refuse') { paint({ kind: gate.rule === 'already-good' || gate.rule === 'never-worse' ? 'insync' : (await mismatchNow()) ? 'wrong' : 'fail' }); return; }
      if (gate.decision === 'offer') { paint({ kind: 'offer', by: v.by, scaled, was, now: to, slot }); if (auto) verdict('offer', v.by); return; }
      setTiming(to[0], to[1]); paint({ kind: 'moved', by: v.by, scaled, was, now: to }); if (auto) { sayDelay(); verdict('synced', v.by); return; }
      offerUndo(t('subSyncMoved', { s: S.signed(v.by) }), () => { setTiming(was[0], was[1]); paint({ kind: 'idle' }); }, () => { setTiming(to[0], to[1]); paint({ kind: 'moved', by: v.by, scaled, was, now: to }); }, { scope: 'player' });
    } catch { paint({ kind: pc() ? 'error' : 'fail' }); }
  }
  /** (A stream takes a minute or two: the menu closed meanwhile, how it ended is said over the picture.) */
  function tellAway(): void {
    const k = syncState.kind; if (k === 'idle' || k === 'working' || k === 'moved' || document.querySelector('.sheet .kt-sync, .pcx-sp-verdict')) return;
    if (k === 'insync' || k === 'refused' || k === 'slow') toast(t(k === 'insync' ? 'subSyncInSync' : k === 'refused' ? 'subSyncRefused' : 'subSyncSlow')); else if (syncState.kind === 'offer') verdict('offer', syncState.by); else if (k === 'fail' || k === 'wrong') verdict(k === 'fail' ? 'declined' : 'wrong');
  }
  /** (S23) The verdict over the player (syncPop.ts) after a sync nobody asked for in the panel; null takes it away. */
  function verdict(phase: import('./syncBarMath').VerdictPhase | null, by?: number, matched?: string, retry: () => void = () => void syncToSpeech()): void {
    void import('./syncPop').then((V) => {
      if (!phase || c.gone()) { V.hideVerdict(); return; }
      const st = syncState;
      V.showVerdict(root, phase, { by, matched, applyOffer, retry, manual: () => void manualBar(),
        undo: () => { const s0 = syncState; if (s0.kind === 'moved') setTiming(s0.was[0], s0.was[1]); else if (st.kind === 'moved') setTiming(st.was[0], st.was[1]); syncState = { kind: 'idle' }; syncPaint?.(); sayDelay(); },
        feedback: (up) => { if (up && (syncState.kind === 'wrong' || syncState.kind === 'insync')) syncState = { kind: 'idle' }; },
        findMore: pc() ? () => void pcPanel() : () => void subsSheet() });
    }).catch(() => undefined);
  }
  /** (S19) The manual offset bar over the picture (syncBar.ts). */
  async function manualBar(): Promise<void> {
    const B = await import('./syncBar'); if (c.gone()) return;
    B.openSyncBar(root, { delay: () => subDelay, setDelay: (v) => setSubDelay(v), liveSync: current?.cues.length && c.api ? () => void liveKey('open') : undefined, hold: c.api ? (on) => c.api!.holdChrome(on, 'panel') : undefined });
  }
  /** (S12) The subtitles this one can be lined up with: the others with lines enough (no translation of it), the
   *  video's own first, then those inside the file, the same language, the longest. */
  function matchCandidates(): SubTrack[] {
    if (!current?.cues.length) return [];
    const lang = normLang(langOfTrack(current)); const score = (x: SubTrack) => (ownTracks.has(x.id) ? 4 : 0) + (x.embedded ? 2 : 0) + (normLang(langOfTrack(x)) === lang ? 1 : 0);
    return tracks.filter((x) => x !== current && x.cues.length >= 12 && !x.id.includes('→') && !current!.id.startsWith(x.id + '→') && !x.id.startsWith(current!.id + '→')).sort((a, b) => score(b) - score(a) || b.cues.length - a.cues.length);
  }
  /** (S12) The subtitle on lined up with `pivot` by structure (structSync.ts): applied, offered or refused by its gate —
   *  an automatic one only offered (no sound checked it). */
  async function syncToTrack(pivot: SubTrack, auto = false): Promise<void> {
    const tr = current; if (!tr?.cues.length || syncState.kind === 'working') return;
    const M = await import('./structSync'); if (c.gone() || current !== tr) return;
    syncFor = tr.id; const slot = timingKey(); verdict('analyzing');
    await new Promise((ok) => window.setTimeout(ok, 30));
    // (No further than the player's delay goes, ±60 s: one past it would be applied cut short and called lined up.)
    const r = M.structuralSync(tr.cues, pivot.cues, { offsetOnly: !!tr.ass, maxDelay: 60 });
    if (c.gone() || current !== tr) { verdict(null); return; }
    const was: [number, number] = [subDelay, subScale]; const to: [number, number] = [clampDelay(r.delay), r.rate]; const by = to[0] - subDelay; const scaled = Math.abs(r.rate - 1) > 1e-4;
    const again = () => void syncToTrack(pivot);
    if (r.decision === 'refuse') { syncState = auto ? { kind: 'idle' } : { kind: 'fail' }; syncPaint?.(); verdict(auto ? null : 'declined', undefined, undefined, again); return; }
    if (Math.abs(by) < 0.05 && Math.abs(r.rate - speedNow()) < 1e-4) { syncState = { kind: 'insync' }; syncPaint?.(); verdict(auto ? null : 'synced', 0, pivot.name, again); return; }
    // (Harbor applies a line-up only once the sound has backed it; with no sound read here, an automatic one is offered.)
    if (r.decision === 'offer' || auto) { syncState = { kind: 'offer', by, scaled, was, now: to, slot }; syncPaint?.(); verdict('offer', by, undefined, again); return; }
    setTiming(to[0], to[1]); syncState = { kind: 'moved', by, scaled, was, now: to }; syncPaint?.(); sayDelay(); verdict('synced', by, pivot.name, again);
  }
  /** The subtitle on is of another release than the video (S4: its name judged incompatible). */
  async function mismatchNow(): Promise<boolean> {
    if (!current || ownTracks.has(current.id)) return false; const R = await import('../subs/releaseMatch');
    const tags = R.streamTags({ release: (src.localPath ?? src.name).split(/[\\/]/).pop(), season: (src.task?.meta ?? src.meta)?.season, episode: (src.task?.meta ?? src.meta)?.episode });
    return R.releaseAffinity(tags, current.name).confidence === 'incompatible';
  }
  /** The sheet's «Sync to speech» row: the button, the progress (the app's bar), the result line and its Undo. */
  function speechRow(delayBox: HTMLInputElement): HTMLElement[] {
    const btn = h('button', { type: 'button', class: 'btn tonal kt-sync-speech', onclick: () => void syncToSpeech() }) as HTMLButtonElement;
    const bar = h('div', { class: 'task-bar kt-sync-bar', hidden: true }, h('i', { style: { width: '0%' } }));
    const line = h('p', { class: 'src kt-sync-line', 'aria-live': 'polite' });
    const undoBtn = h('button', { type: 'button', class: 'btn text small kt-sync-undo', hidden: true, onclick: () => { const st = syncState; if (st.kind !== 'moved') return; setTiming(st.was[0], st.was[1]); syncState = { kind: 'idle' }; paint(); } }, icon('undo'), t('undo'));
    // (S8: a result the gate only offers — the best guess, applied with one tap.)
    const offerBtn = h('button', { type: 'button', class: 'btn tonal small kt-sync-apply', hidden: true, onclick: () => applyOffer() }, icon('check'), t('psSync'));
    const row = h('div', { class: 'kt-sync', hidden: true }, h('div', { class: 'row' }, h('span', null, t('subSyncSpeech'), h('small', { class: 'src' }, t(src.localPath ? 'subSyncSpeechHint' : 'subSyncStreamHint'))), btn), bar, h('div', { class: 'kt-sync-result' }, line, offerBtn, undoBtn));
    const paint = () => {
      if (!row.isConnected && syncPaint === paint && row.dataset.drawn) { syncPaint = null; return; } if (row.isConnected) row.dataset.drawn = '1';   // (drawn: seen in the sheet once — a paint while the tab is still being built does not count)
      const st = syncState; const ms = mpvSub(); const pic = st.kind === 'picture' || (!!ms && isPicture(ms.codec));
      row.dataset.state = pic ? 'picture' : st.kind;
      btn.replaceChildren(icon('speak'), h('span', null, st.kind === 'working' ? t('subSyncWorking') : t('subSyncSpeech'))); btn.disabled = st.kind === 'working' || st.kind === 'refused' || pic;
      bar.hidden = st.kind !== 'working'; (bar.firstChild as HTMLElement).style.width = st.kind === 'working' ? `${Math.round(((st.done + 0.15) / st.of) * 100)}%` : '0%';
      line.textContent = pic ? t('subSyncPicture') : st.kind === 'working' ? st.wait ? t('subSyncWait') : t('subSyncStep', { n: localDigits(Math.min(st.of, st.done + 1)), total: localDigits(st.of) }) : st.kind === 'moved' ? (st.scaled ? t('subSyncMovedScaled', { s: (subsyncSigned ?? String)(st.by) }) : t('subSyncMoved', { s: (subsyncSigned ?? String)(st.by) })) : st.kind === 'insync' ? t('subSyncInSync') : st.kind === 'offer' ? `${t('psMaybeOff')} · ${t('psBestGuess')} ${(subsyncSigned ?? String)(st.by)} s` : st.kind === 'wrong' ? t('psWrongVersion') : st.kind === 'refused' ? t('subSyncRefused') : st.kind === 'slow' ? t('subSyncSlow') : st.kind === 'fail' || st.kind === 'error' ? t('subSyncFailed') : '';
      line.hidden = !line.textContent; undoBtn.hidden = st.kind !== 'moved'; offerBtn.hidden = st.kind !== 'offer'; delayBox.value = subDelay.toFixed(2);
    };
    syncPaint = paint; void import('./subsync').then((m) => { subsyncSigned = m.signed; paint(); });
    // (A refusal said once stands for as long as that server is not asked again — streamSoundRun.ts —, then the button is free.)
    void canSync().then(async (yes) => { row.hidden = !yes; paint(); if (syncState.kind === 'refused' && !(await import('./streamSoundRun')).linkRefused(linkHost())) { syncState = { kind: 'idle' }; paint(); } });
    return [row];
  }
  let subsyncSigned: ((v: number) => string) | null = null;
  /** The subtitle sheet's fonts line (PL1): «Fonts: 6 from the file · 1 from your folder · 1 missing (Name) →
   *  default», and for a missing font the hint to put it in the font folder (no folder yet: «Add a fonts folder»).
   *  Never silent: told again when the report changes while the sheet is open. */
  function fontsLine(closeSheet: () => void): HTMLElement {
    const box = h('div', { class: 'kt-fonts-line', 'aria-live': 'polite' });
    const draw = () => {
      const r = fontReport; if (!r || !styledNow()) { box.hidden = true; box.replaceChildren(); return; } box.hidden = false;
      const words: Record<string, string> = { file: 'fontsFromFile', beside: 'fontsFromBeside', folder: 'fontsFromFolder', computer: 'fontsFromComputer', bundled: 'fontsFromBundled' };
      const parts: string[] = []; for (const k of ['file', 'beside', 'folder', 'computer', 'bundled'] as const) if (r.counts[k]) parts.push(t(words[k] as 'fontsFromFile', { n: localDigits(r.counts[k]) }));
      const miss = r.missing.length ? t('fontsMissing', { n: localDigits(r.missing.length), names: r.missing.slice(0, 3).join(', ') + (r.missing.length > 3 ? '…' : '') }) : '';
      box.replaceChildren(h('span', { class: 'kt-fonts-text' }, icon('type'), h('span', null, h('b', null, t('fontsLine')), ' ', [...parts, miss].filter(Boolean).join(' · ') || '—')));
      if (r.missing.length) {
        const hasFolder = !!(getSettings().playerFontsDir || getSettings().playerFontsTree);
        box.append(h('small', { class: 'hint' }, t('fontsFindHint')), ...(hasFolder ? [] : [h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'add-font-folder', onclick: () => { void import('./fontDir').then(async (D) => { const r2 = await D.chooseFolder().catch(() => null); if (r2) { closeSheet(); void useTrack(current); } }); } }, icon('folder'), t('fontsAddFolder'))]));
      }
    };
    draw(); whileAlive(box, ['kt-fontreport'], draw);
    return box;
  }
  /** (PLY2) The subtitles on now, as the engine has them: the first slot (the page's track, else mpv's sid) and the
   *  second (the page's second line, else mpv's secondary-sid). */
  function slotsNow(): Slot[] {
    const out: Slot[] = []; const ms = mpv?.sid() ?? 0; const mss = mpv?.secondarySid() ?? 0;
    if (current) out.push({ k: 'page', id: current.id }); else if (ms > 0) out.push({ k: 'mpv', id: ms });
    if (secondary) out.push({ k: 'page', id: secondary.id }); else if (mss > 0 && mss !== ms) out.push({ k: 'mpv', id: mss });
    return out;
  }
  /** A track chosen as the main subtitle (null: off) — the second kept unless it is this one; a style or font change
   *  never comes here, so it never re-selects a track. */
  async function pickMain(slot: Slot | null): Promise<void> { const was = slotsNow(); await applySlots(was, slot ? [slot, ...(was[1] && !sameSlot(was[1], slot) ? [was[1]] : [])] : [], 'menu'); }
  /** (S9) A row's «2nd»: this track as the second subtitle for this video (null: none); with nothing on, the main. */
  async function pickSecond(slot: Slot | null): Promise<void> {
    const was = slotsNow(); if (slot && !was[0]) { await applySlots(was, [slot], 'menu'); return; }
    secondChoice = slot ? slotId(slot) : null; await applySlots(was, [was[0], ...(slot ? [slot] : [])].filter(Boolean) as Slot[], 'menu');
  }
  /** (REX) A track's switch in the phone's list: subTap.ts tapPlan — stacked as the second, the second promoted, off. */
  async function tapPick(slot: Slot, picture: boolean): Promise<void> {
    const T = await import('./subTap'); const was = slotsNow(); const next = T.tapPlan(was, slot, !picture);
    if (next[1] && !sameSlot(next[1], was[1])) secondChoice = slotId(next[1]); else if (!next[1] && was[1]) secondChoice = null;
    await applySlots(was, next, 'menu');
  }
  /** (REX) An added track taken out of the list: turned off first when it is on, not offered again by itself, and not
   *  added again the next time this video opens. */
  async function removeTrack(tr: SubTrack): Promise<void> {
    const was = slotsNow(); const mine = (x: Slot | undefined) => !!x && x.k === 'page' && x.id === tr.id;
    // (Not a choice of «off»: the show's and this video's off-memory are left alone; a second on takes the main's place.)
    if (mine(was[0]) || mine(was[1])) { const next = was.filter((x) => !mine(x)); if (mine(was[1])) secondChoice = null; if (next.length) await applySlots(was, next, 'second'); else await useTrack(null); }
    tracks = tracks.filter((x) => x !== tr); offered.delete(tr.id); autoSynced.delete(tr.id);
    if (memoryOf(key)?.sub === tr.id) remember(key, { sub: undefined });
    void import('./addedSubs').then((A) => A.dropAdded(key, tr.name)); toast(t('subRemoved', { name: tr.name }));
    window.dispatchEvent(new CustomEvent('kt-subslots'));
  }
  /** A file mpv was handed by its path, taken out of mpv's list (sub-remove). */
  function removeMpv(id: number, name: string): void {
    const was = slotsNow(); if (sameSlot(was[1], { k: 'mpv', id })) { mpv?.set('secondary-sid', 'no'); secondChoice = null; }
    const f = mpv?.tracks().find((x) => x.id === id && x.type === 'sub')?.file; mpv?.command('sub-remove', String(id)); if (f) void import('./addedSubs').then((A) => A.dropAdded(key, f.split(/[\\/]/).pop() ?? f));
    toast(t('subRemoved', { name: name || `#${localDigits(id)}` }));
  }
  /* ---------- S9: the second subtitle (secondSub.ts) — «auto», the second language's best track, until a «2nd» sets one or none ---------- */
  let secondChoice: SecondChoice = 'auto'; let autoSecondId: string | null = null; let secondTimer = 0; let secondBusy = false;
  const slotId = (x: Slot): string => `${x.k}:${x.id}`;
  const slotOf = (id: string): Slot => { const i = id.indexOf(':'); const k = id.slice(0, i) as Slot['k']; return { k, id: k === 'mpv' ? Number(id.slice(i + 1)) : id.slice(i + 1) }; };
  function secondCands(): SecondCand[] {
    const m = mpv ? mpv.tracks().filter((x) => x.type === 'sub').map((x): SecondCand => ({ id: `mpv:${x.id}`, lang: x.lang, title: x.title, default: x.default, forced: isForcedTrack({ id: '', title: x.title, forced: x.forced }), styled: /^(ass|ssa)$/i.test(x.codec ?? ''), external: !!x.external, codec: x.codec })) : [];
    return [...m, ...tracks.map((x): SecondCand => ({ id: `page:${x.id}`, lang: langOfTrack(x), name: x.name, default: x.default, forced: x.forced, styled: !!x.ass, external: !ownTracks.has(x.id), cues: x.cues.length }))];
  }
  /** The second put where the choice wants it — a second set by anything else (T bringing back what was on, this
   *  video's memory) is left alone while the choice is «auto». */
  async function autoSecond(): Promise<void> {
    if (secondBusy || c.gone()) return; const now = slotsNow(); if (!now[0]) return;
    const want = wantedSecond(secondCands(), secondChoice, subPrefs().second.lang, slotId(now[0]), blockWords(getPrefs().trackBlockWords)); const have = now[1] ? slotId(now[1]) : null;
    if (want === have) { if (secondChoice === 'auto') autoSecondId = want; return; }
    if (secondChoice === 'auto' && have && have !== autoSecondId) return;
    secondBusy = true; try { autoSecondId = secondChoice === 'auto' ? want : null; await applySlots(now, [now[0], ...(want ? [slotOf(want)] : [])], 'second'); } finally { secondBusy = false; }
  }
  function queueSecond(): void { window.clearTimeout(secondTimer); secondTimer = window.setTimeout(() => void autoSecond(), 200); }
  // (S10: «Use my style» turned on or off — the font forced on styled tracks or let go: mpv's overrides and renderer.)
  let forceWas = subPrefs().assMode === 'force';
  const onSubsPrefs = () => { if (c.gone()) return; applySubStyle(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); queueSecond(); const f = subPrefs().assMode === 'force'; if (f !== forceWas) { forceWas = f; fontChanged(); } };
  window.addEventListener('kt-subsprefs', onSubsPrefs);
  /** The description of a slot's track (to find its like in the next episode). */
  function descOf(x: Slot): SubDesc | null {
    if (x.k === 'page') { const tr = tracks.find((y) => y.id === x.id); return tr ? { lang: normLang(langOfTrack(tr)), styled: !!tr.ass, forced: !!tr.forced || isForcedTrack({ id: '', name: tr.name }), title: tr.name } : null; }
    const m = mpv?.tracks().find((y) => y.type === 'sub' && y.id === x.id); return m ? { lang: normLang(m.lang), styled: /^(ass|ssa)$/i.test(m.codec ?? ''), forced: isForcedTrack({ id: '', title: m.title, forced: m.forced }), title: m.title } : null;
  }
  /** A slot's own title (an inner track's; a file's name is not one) and its language, for carrying to the next video. */
  function carryOf(x: Slot): { title?: string; lang?: string } | null {
    if (x.k === 'page') { const tr = tracks.find((y) => y.id === x.id); return tr ? { title: tr.embedded ? tr.name : '', lang: langOfTrack(tr) } : null; }
    const m = mpv?.tracks().find((y) => y.type === 'sub' && y.id === x.id); return m ? { title: m.external ? '' : m.title, lang: m.lang } : null;
  }
  const allSlots = (): Slot[] => [...(mpv ? mpv.tracks().filter((x) => x.type === 'sub').map((x) => ({ k: 'mpv', id: x.id }) as Slot) : []), ...tracks.map((x) => ({ k: 'page', id: x.id }) as Slot)];
  /** The words said on T: «Subtitles off», «Subtitles: English» (and the second). */
  function sayOn(slots: Slot[]): void { const n = slots.map((x) => { const d = descOf(x); return (d?.lang ? langName(d.lang) : '') || d?.title || ''; }).filter(Boolean); flashText(n.length ? t('subsOnNamed', { name: n.join(' + ') }) : t('subsOnNow'), true); }
  /** (B) T: subtitles off — what was on (the first and the second, their delay) kept —, or on again: exactly those,
   *  any not loaded yet when it arrives; nothing kept: those last used on this video, else the automatic pick. A
   *  moment's toggle: the show's «off» is not written, and nothing comes on by itself afterwards. */
  async function toggleSubs(): Promise<void> {
    const now = slotsNow();
    // (T again while what it brings back has not arrived yet: the wait called off.)
    if (!now.length && (toggle.waiting.length || (descsWanted && waitingDescs.length))) { toggle = { ...toggle, waiting: [] }; descsWanted = false; flashText(t('subsOffNow'), true); return; }
    // (Off since the episode before — a T-off carried —: its tracks found again by language and kind.)
    if (!now.length && waitingDescs.length && !toggle.stash?.slots.length) {
      const cands = allSlots(); const idx = matchDescs(waitingDescs, cands.map((x) => descOf(x)!).filter(Boolean)); const slots = idx.filter((i) => i >= 0).map((i) => cands[i]);
      toggle = { stash: { slots, delay: toggle.stash?.delay ?? subDelay, delay2: toggle.stash?.delay2 ?? subDelay }, waiting: [] }; waitingDescs = waitingDescs.filter((_, i) => idx[i] < 0); descsWanted = true;
      if (!slots.length) { chosenByHand = true; dropCarry(); flashText(t('subsOnNow'), true); return; }
    }
    const r = pressT(toggle, { slots: now, delay: subDelay, delay2: subDelay }, (x) => allSlots().some((y) => sameSlot(x, y)), ((memoryOf(key)?.subsOn ?? []) as Slot[]), () => {
      const pf = packInfo?.file ? trackOfPack(packInfo.file) : null; if (pf) return [{ k: 'page', id: pf.id }];
      const a = autoPick(); return a ? [a.slot] : [];
    });
    toggle = r.state; chosenByHand = true;
    if (r.say === 'off') { carryOff(showKey, now.map(descOf).filter((d): d is SubDesc => !!d), subDelay); await applySlots(now, [], 't'); flashText(t('subsOffNow'), true); return; }
    dropCarry();
    if (r.apply.length) await applySlots([], r.apply, 't');
    if (r.delay !== undefined && Math.abs(r.delay - subDelay) > 1e-6) { subDelay = clampDelay(r.delay); applyTiming(); remember(key, { subDelay, subTimingTrack: timingKey() }); }
    if (mpv && r.delay2 !== undefined && slotsNow()[1]?.k === 'mpv') mpv.set('secondary-sub-delay', r.delay2);
    if (r.say === 'on') sayOn(r.apply); else if (r.say === 'waiting' || descsWanted) flashText(t('subsOnNow'), true);
  }
  /** A subtitle chosen from elsewhere (the Jellyfin cast target: its stream's language and titles) — the track here
   *  most like it, as the menu would choose it; null: off. → whether one was found. */
  async function pickLike(want: { lang?: string; titles?: string[] } | null): Promise<boolean> {
    const now = slotsNow();
    if (!want) { await applySlots(now, [], 'menu'); return true; }
    const lang = want.lang ? normLang(want.lang) : ''; const titles = (want.titles ?? []).map((x) => x.toLowerCase());
    let best: Slot | null = null, top = 0;
    for (const x of allSlots()) { const d = descOf(x); if (!d) continue; const s = (lang && d.lang === lang ? 2 : 0) + (d.title && titles.includes(d.title.toLowerCase()) ? 3 : 0); if (s > top) { top = s; best = x; } }
    if (!best) return false;
    if (!sameSlot(now[0], best)) await applySlots(now, [best], 'menu');
    return true;
  }
  /** T was pressed to bring back the tracks of the episode before: those not loaded yet come on as they arrive. */
  let descsWanted = false;
  /** The slots changed from `was` to `next` only where they differ; this video's memory told (what is on, or off);
   *  the menu's choice is the show's too (its language, or off). */
  async function applySlots(was: Slot[], next: Slot[], by: 'menu' | 't' | 'second'): Promise<void> {
    if (by !== 'second') chosenByHand = true; if (by === 'menu') { toggle = initialToggle(); waitingDescs = []; descsWanted = false; dropCarry(); }
    remember(key, next.length ? { subsOn: next, subsHidden: false } : { subsHidden: true, ...(was.length ? { subsOn: was } : {}) });
    if (by === 'menu') showChose(next[0] ? descOf(next[0]) : null, !next.length);
    // (REX: the track chosen by hand carried to the next video by its title and language — subTap.ts.)
    if (by === 'menu' && next[0]) { const c = carryOf(next[0]); if (c) void import('./subTap').then((T) => T.carryPick(c.title, c.lang)); }
    const pageOf = (x: Slot) => tracks.find((y) => y.id === x.id) ?? null;
    // (The second let go first: mpv will not show one track in both slots.)
    if (!sameSlot(was[1], next[1]) && was[1]) { if (was[1].k === 'mpv') mpv?.set('secondary-sid', 'no'); else secondary = null; }
    if (!sameSlot(was[0], next[0])) {
      const n0 = next[0]; if (memoryOf(key)?.extSubOn) remember(key, { extSubOn: undefined }); // (another main one: the added mpv file no longer the one on)
      if (!n0) { if (current) await useTrack(null); else mpv?.setTrack('sub', 'no'); }
      else if (n0.k === 'page') { const tr = pageOf(n0); await useTrack(tr); const pf = tr ? packTracks.get(tr.id) : undefined; if (pf && packInfo && pf !== packInfo.file) void packChose(pf); }
      else { if (current) await useTrack(null); mpv?.setTrack('sub', n0.id as number); }
    }
    if (!sameSlot(was[1], next[1]) && next[1]) {
      const n1 = next[1];
      if (n1.k === 'mpv') { mpv?.set('secondary-sub-ass-override', 'force'); mpv?.set('secondary-sid', n1.id as number); }
      else secondary = pageOf(n1);
    }
    // (S9: mpv shows its second only while asked to — the place and size with it.)
    if (mpv && next[1]?.k === 'mpv') for (const [n, v] of secondRows(subPrefs().second, getPrefs().subPos, getPrefs().subSize, !root.classList.contains('kt-subpopped'))) mpv.set(n, v);
    delete subTop.dataset.last; delete subBox.dataset.last; drawSubs(video.currentTime);
    paintOn(); window.dispatchEvent(new CustomEvent('kt-subslots'));
    if (by !== 'second') queueSecond();
  }
  /** (PLY2) The font (or «in styled subtitles too») changed: mpv writes the family and rebuilds its renderer — the
   *  track on screen is never switched off, re-selected or re-added —; the page's styled renderer is built again. */
  function fontChanged(): void {
    if (mpv) { void import('./subFont').then((SF) => SF.mpvFontChanged((n, v) => mpv.set(n, v))); return; }
    if (current?.ass) void useTrack(current);
  }
  /** The language of a track in the reader's own language («Arabic», «العربية»), from its code; '' when none. */
  const langName = (code?: string): string => {
    const l = (code ?? '').toLowerCase(); if (!l || l === 'und') return '';
    const two = Object.entries(ISO3).find(([k, v]) => k === l || v.split(',').includes(l))?.[0] ?? (l.length === 2 ? l : '');
    try { return two ? new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' }).of(two) ?? '' : ''; } catch { return ''; }
  };
  const pc = () => document.documentElement.classList.contains('pc');
  /* ---------- a computer's subtitle panel (pc/subPanel.ts), the appearance bar, live sync ---------- */
  const syncView = (): import('./pc/subPanel').SyncView => {
    const s0 = syncState;
    switch (s0.kind) {
      case 'idle': return { phase: 'idle' }; case 'working': return { phase: 'working', done: s0.done, of: s0.of, wait: s0.wait };
      case 'moved': return { phase: 'synced', by: s0.by, scaled: s0.scaled }; case 'insync': return { phase: 'synced' };
      case 'offer': return { phase: 'offer', by: s0.by, scaled: s0.scaled }; case 'fail': return { phase: 'declined' };
      default: return { phase: s0.kind };
    }
  };
  const restyle = () => { if ((getPrefs().subCodepage || '') !== readWith) redecode(); applySubStyle(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); };
  const liveHost = (): import('./pc/liveSync').LiveSyncHost => ({ cues: () => (current?.cues.length ? current.cues : null), timing: () => ({ delay: subDelay, rate: speedNow() }), setTiming: (d, k, keep) => { setTiming(d, k, keep); sayDelay(); },
    preview: (cues) => { previewCues = cues as Cue[] | null; delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); },
    styled: () => !!current?.ass, save: (map, shown) => saveSynced(map, shown as Cue[]), toast: (m) => toast(m) });
  /** (S6b) Live sync's result kept as a track of its own — «Synced (SRT) · name» (a styled one stays styled, re-timed) —,
   *  chosen with no delay, and kept on the device for this video (syncedKeep.ts). */
  async function saveSynced(map: (t: number) => number, shown: Cue[]): Promise<string | null> {
    const tr = current; if (!tr?.cues.length) return null;
    const styled = !!tr.ass; const base = tr.name.replace(/\.(srt|ass|ssa|vtt|sub|txt)$/i, '');
    const name = `${t('lsSyncedName', { fmt: styled ? 'ASS' : 'SRT', name: base })}.${styled ? 'ass' : 'srt'}`;
    const text = styled ? (await import('./textSync')).retimeAss(tr.ass!, map) : cuesToSrt(shown);
    previewCues = null; const nt = await addTrackFromBytes(name, new TextEncoder().encode(text), tr.lang); if (!nt || c.gone()) return null;
    autoSynced.add(nt.id); byHand(); await useTrack(nt); setTiming(0, 1, true, nt.id); sayDelay();
    void import('./syncedKeep').then((K) => K.keepSynced(key, { name, text, lang: tr.lang })).catch(() => undefined);
    return name;
  }
  /** Shift+H (a line heard now) and Shift+J (the guided card) on a computer. */
  async function liveKey(which: 'heard' | 'open'): Promise<void> { if (!c.api || c.gone()) return; const L = await import('./pc/liveSync'); if (which === 'heard') L.heardNow(c.api, liveHost()); else L.openLiveSync(c.api, liveHost()); }
  /** «A file»: picked by its place where the build can (the phone's picker, a computer's), loaded, and remembered for
   *  this video so it comes back by itself next time (extTracks.ts); else the page's own file box. */
  const pickSubFile = async (fallback: () => void, done?: () => void): Promise<void> => {
    const ET = await import('./extTracks'); const got = await ET.pickAndRead();
    if (got === undefined) { fallback(); return; } if (!got) return;
    if (await loadPicked([{ name: got.name, bytes: got.bytes }])) { ET.rememberExt(key, 'sub', got.place); done?.(); }
  };
  // (Files added by hand before, by their place: read and loaded again; the one that was chosen chosen again.)
  if (mem?.extSubs?.length) void import('./extTracks').then(async (ET) => {
    for (const place of mem.extSubs ?? []) { if (c.gone()) return; const b = await ET.readPlace(place); if (!b) continue; const tr = await addTrackFromBytes(ET.placeName(place), b); if (tr) { offer(tr, true); if (mem.sub === tr.id && !chosenByHand) { chosenByHand = true; await useTrack(tr); } } }
  });
  const loadPicked = async (files: { name: string; bytes: Uint8Array }[], lang?: string, exact = false): Promise<boolean> => { let first: SubTrack | null = null; for (const f of files.slice(0, 40)) { const tr = await addTrackFromBytes(f.name, f.bytes, lang); first ??= tr; if (exact && tr) autoSynced.add(tr.id); } if (!first) return false; byHand(); showChose(first); await useTrack(first); toast(t('subsLoaded', { name: first.name })); return true; };
  /** (REX) A file chosen in the phone's own picker: a text one read and turned on; any other (a .sup, an .idx…) handed to
   *  mpv by its path. Kept for this video either way. */
  async function pickPath(path: string, name: string, sh: { close(): void }): Promise<boolean> {
    if (/\.(srt|ass|ssa|vtt|zip|gz)$/i.test(name)) { const b = await readLocal(path); if (!b) { toast(t('subsCantRead'), 'error'); return false; } const ok = await loadPicked([{ name, bytes: b }]); if (ok) { keepPicked(name, b, path); sh.close(); } return ok; }
    if (!mpv) { toast(t('subPickNeedsMpv'), 'error'); return false; }
    if (current) await useTrack(null); byHand(); mpv.command('sub-add', path, 'select', name); remember(key, { extSubOn: path }); keepPicked(name, new Uint8Array(0), path); toast(t('subsLoaded', { name })); sh.close(); return true;
  }
  /** (REX) A file picked by hand kept for this video (addedSubs.ts): added again the next time it opens. */
  const keepPicked = (name: string, bytes: Uint8Array, path?: string): void => { void import('./addedSubs').then((A) => A.keepAdded(key, { name, bytes, path })); };
  /** (S5) What the search inside the subtitles panel and the phone's menu asks of the player (pc/subSearch.ts). */
  const videoNameNow = () => (src.localPath ?? src.name).split(/[\\/]/).pop();
  /** What plays, for its fingerprint (../subs/fileHash.ts). */
  const fileNow = (): import('../subs/fileHash').HashFile => ({ url: src.url, localPath: src.localPath, headers: src.headers, task: src.task, fileIndex: src.fileIndex, meta: src.meta });
  async function searchAskNow(): Promise<import('./pc/subPanel').SearchAsk> { const meta = src.task?.meta ?? src.meta; const { parseFilename } = await import('../anime/anitomy'); const parsed = parseFilename(src.name); const s0 = await showMeta(); const pk = (await import('./subPacks')).packOf(s0.key); return { title: meta?.title ?? pk?.title ?? (parsed.title ? (await import('../subs/lookup')).fileTitle(parsed.title, parsed.year) : ''), year: meta?.title ? undefined : parsed.year, anilistId: meta?.anilistId, imdbId: meta?.imdbId, season: meta?.season ?? parsed.season, episode: meta?.episode ?? parsed.episode, videoName: videoNameNow(), file: fileNow(), showKey: s0.key, series: (meta?.season ?? parsed.season) !== undefined }; }
  async function streamNow(): Promise<() => import('../subs/releaseMatch').ReleaseTags> { const R = await import('../subs/releaseMatch'); const meta = src.task?.meta ?? src.meta; return () => R.streamTags({ release: videoNameNow(), season: meta?.season, episode: meta?.episode }); }
  async function pcPanel(): Promise<void> {
    const api = c.api; if (!api) return; const [P0, R, SB] = await Promise.all([import('./pc/subPanel'), import('../subs/releaseMatch'), import('./pc/subStyleBar')]); if (c.gone()) return;
    const meta = src.task?.meta ?? src.meta; const videoName = (src.localPath ?? src.name).split(/[\\/]/).pop();
    const row = (tr: SubTrack): import('./pc/subPanel').PanelRow => ({ id: `page:${tr.id}`, slot: { k: 'page', id: tr.id }, name: tr.name, lang: tr.lang ?? langOfTrack(tr), fmt: tr.fmt, external: !tr.embedded, imported: !offered.has(tr.id) && !packTracks.has(tr.id) && !tr.id.includes('→'), forced: !!tr.forced || isForcedTrack({ id: '', name: tr.name }), sdh: isSdhTrack(tr), isDefault: !!tr.default, machine: tr.id.includes('→'), synced: syncFor === tr.id && syncState.kind === 'moved', on: current === tr, second: secondary === tr, removable: !tr.embedded });
    const mpvRow = (x: ReturnType<NonNullable<typeof mpv>['tracks']>[number]): import('./pc/subPanel').PanelRow => { const on = slotsNow(); return { id: `mpv:${x.id}`, slot: { k: 'mpv', id: x.id }, name: x.title || langName(x.lang) || `#${localDigits(x.id)}`, lang: x.lang, fmt: x.codec ?? '', external: !!x.external, imported: false, forced: /\bforced\b/i.test(x.title ?? ''), sdh: isSdhTrack(x), isDefault: !!x.default, machine: false, synced: false, on: sameSlot(on[0], { k: 'mpv', id: x.id }), second: sameSlot(on[1], { k: 'mpv', id: x.id }), removable: !!x.external && !String(x.file ?? '').startsWith('memory://') }; };
    const fileIn = h('input', { type: 'file', accept: '.srt,.ass,.ssa,.vtt,.sub,.txt,.zip,.gz', hidden: true, onchange: async () => { const f = fileIn.files?.[0]; if (!f) return; const bytes = new Uint8Array(await f.arrayBuffer()); if (await loadPicked([{ name: f.name, bytes }])) { keepPicked(f.name, bytes); void offerFrom(f, bytes); } fileIn.value = ''; } }) as HTMLInputElement;
    const host: import('./pc/subPanel').SubPanelHost = {
      rows: () => [...(mpv ? mpv.tracks().filter((x) => x.type === 'sub').map(mpvRow) : []), ...tracks.map(row)], langName,
      pick: pickMain, second: pickSecond,
      delay: () => subDelay, setDelay: (v) => setSubDelay(v),
      defaultDelay: () => defDelay(), setDefaultDelay: () => { updatePrefs({ subDelay }); toast(t('subDelayDefaultSet', { s: fmtDelay(subDelay) })); },
      remove: (slot) => { if (slot.k === 'page') { const tr = tracks.find((x) => x.id === slot.id); if (tr) void removeTrack(tr); } else removeMpv(slot.id as number, mpv?.tracks().find((x) => x.id === slot.id)?.title ?? ''); },
      subFps: () => (mpv ? subFps : null), setSubFps: (v) => void setSubFps(v), videoFps: () => videoFps,
      stream: () => R.streamTags({ release: videoName, season: meta?.season, episode: meta?.episode }),
      sync: syncView, runSync: () => void syncToSpeech(), noSync,
      applyOffer,
      undoSync: () => { const st = syncState; if (st.kind === 'moved') setTiming(st.was[0], st.was[1]); syncState = { kind: 'idle' }; sayDelay(); },
      thumb: (up) => { if (up && (syncState.kind === 'wrong' || syncState.kind === 'insync')) syncState = { kind: 'idle' }; },
      liveSync: () => void liveKey('open'), manualOffset: () => void manualBar(),
      matchCandidates: () => matchCandidates().map((x) => ({ id: x.id, name: x.name, lang: x.lang ?? langOfTrack(x) })), matchTrack: (id) => { const pv = tracks.find((x) => x.id === id); if (pv) void syncToTrack(pv); },
      openStyleBar: () => SB.openStyleBar(api, { restyle, fontChanged, fontsList: () => void fontDetailsSheet(fontReport!) }), restyle,
      addFile: () => void pickSubFile(() => { if (!fileIn.isConnected) api.root.append(fileIn); fileIn.click(); }), voice: () => void voiceSheet(),
      addPack: (kind) => void (async () => { const s0 = await showMeta(); const SM = await import('../views/subPackSheet'); if (s0.key && (await SM.addSource(s0.key, s0.title ?? '', kind))) { packInfo = null; chosenByHand = false; await packSubs(); } })(),
      hasShow: async () => !!(await showMeta()).key,
      packRows: (close) => packRows(close), foundRows: (close) => autoRows(close),
      auto: () => ({ state: autoState?.state ?? 'none', n: autoState?.res?.cands.length ?? 0 }), autoAgain: () => { autoState = null; void runAuto(false); },
      canTranslate: () => !!current?.cues.length,
      translate: (target, keep, status) => { const s0 = current; if (!s0) return; void translateTrack(s0.id.includes('→') ? (tracks.find((x) => s0.id.startsWith(x.id + '→')) ?? s0) : s0, target, keep, status); },
      exportSrt: () => void (async () => { const cur = current; if (!cur?.cues.length) return; const { saveText } = await import('../native'); const nm = `${cur.name.replace(/\.(srt|ass|ssa|vtt)$/i, '')}.srt`; await saveText(nm, cuesToSrt(cur.cues), 'application/x-subrip'); toast(t('subSaved', { name: nm })); })(),
      searchAsk: searchAskNow,
      loadFiles: loadPicked, fontsLine: (close) => fontsLine(close),
      canPop: () => !!(window as unknown as { kurokawaTools?: { subpopOpen?: unknown } }).kurokawaTools?.subpopOpen, popOpen: () => !!pop?.open(), togglePop: () => togglePop(),
    };
    P0.openSubPanel(api, host, c.anchor?.() ?? null);
  }
  /** «Pop out subtitles» (pc/subPop.ts): the line now — mpv's own when mpv draws it, else the page's track — in the
   *  shell's window; the subtitles in the picture hidden meanwhile. Made on first use. */
  let pop: import('./pc/subPop').SubPop | null = null;
  async function togglePop(): Promise<boolean> {
    if (!pop) { const P = await import('./pc/subPop'); if (c.gone()) return false;
      pop = P.subPop(() => {
        const s0 = slotsNow()[0]; const mpvOn = !!mpv && s0?.k === 'mpv';
        const text = mpvOn ? P.cueText(mpv!.subText()) : current ? cuesAt(current.cues, subTime(video.currentTime)).map((x) => P.cueText(x.text)).filter(Boolean).join('\n') : '';
        const lang = mpvOn ? mpv!.tracks().find((x) => x.type === 'sub' && x.id === s0!.id)?.lang ?? null : current ? current.lang ?? langOfTrack(current) ?? null : null;
        const fam = getPrefs().subFont || DEFAULT_SUB_FONT; return { text, lang: lang || null, paused: video.paused, face: fam, font: cueFamily(fam, getPrefs().subNoSystemFonts !== true) };
      }, (on) => { root.classList.toggle('kt-subpopped', on); if (mpv) { mpv.set('sub-visibility', on ? 'no' : 'yes'); mpv.set('secondary-sub-visibility', on ? 'no' : 'yes'); } }, () => window.dispatchEvent(new CustomEvent('kt-subpop')));
    }
    return pop.toggle();
  }
  /** (A7) A phone's Subtitles menu, as another player's: tabs — the tracks, the type, the colours, the rest, the timing
   *  and the looks —, each tab's rows live (subStyle.ts / assStyle.ts carry them to mpv at once). It opens on the
   *  tracks. A computer: the subtitle panel (pc/subPanel.ts) instead. */
  async function subsSheet(_at?: Event, tab: SubTab = 'tracks') {
    if (c.gone()) return;   // (UIHUNT2: asked late — a toast's «Change», a search that ended — after the player closed: never over the page)
    if (pc() && c.api) { await pcPanel(); return; }
    const sh = openMenu(t('navSubs'), { id: 'subs', size: 'tall' }); sh.el.classList.add('kt-subsheet');
    const tabs = h('div', { class: 'kt-subtabs', role: 'tablist', 'aria-label': t('navSubs') });
    const keys: [SubTab, string][] = [['tracks', t('subTabTracks')], ['type', t('subTabType')], ['colours', t('subTabColours')], ['misc', t('subTabMisc')], ['delay', t('subTabDelay')], ['looks', t('subTabLooks')]];
    let seq = 0;
    const show = async (k: SubTab): Promise<void> => {
      lastTab = k; const my = ++seq;
      for (const b of tabs.children) { const on = (b as HTMLElement).dataset.tab === k; b.setAttribute('aria-selected', String(on)); (b as HTMLElement).tabIndex = on ? 0 : -1; }
      const nodes = k === 'tracks' ? await tracksTab(sh) : await settingsTab(sh, k); if (my !== seq || !sh.el.isConnected) return;
      sh.el.classList.toggle('kt-subprefs', k !== 'tracks'); sh.body.replaceChildren(...nodes); sh.body.scrollTop = 0;
      // (Whole and with its neighbour in sight, also when the sheet was still sliding in at the first ask.)
      const reveal = () => (tabs.querySelector('[aria-selected="true"]') as HTMLElement | null)?.scrollIntoView({ block: 'nearest', inline: 'center' });
      reveal(); requestAnimationFrame(reveal);
    };
    tabs.append(...keys.map(([k, label]) => h('button', { type: 'button', role: 'tab', class: 'kt-subtab', 'data-tab': k, 'aria-selected': 'false', onclick: () => void show(k) }, label)));
    tabs.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const i = keys.findIndex(([k]) => k === lastTab); const rtl = getComputedStyle(tabs).direction === 'rtl'; const d = (e.key === 'ArrowRight') !== rtl ? 1 : -1; const n = keys[(i + d + keys.length) % keys.length][0]; e.preventDefault(); void show(n).then(() => (tabs.querySelector(`[data-tab="${n}"]`) as HTMLElement | null)?.focus()); });
    sh.el.insertBefore(tabs, sh.body);
    await show(tab);
  }
  /** The Tracks tab: those inside the video and those added (files, a pack, a search, the voice), each a card with its
   *  marks and a switch; the ways to add one under them. */
  async function tracksTab(sh: { close(): void; body: HTMLElement }): Promise<Node[]> {
    // (The list mirrors the engine — mpv's sid / secondary-sid, the page's own track and second line —; no «off» row
    // and no «off» words: a switch turned off says it.)
    const list = h('div', { class: 'dest-list kt-sublist' }); const matchBox = h('div', { class: 'kt-submatch' });
    const [TM, streamF] = await Promise.all([import('./trackMatch'), streamNow()]);
    // (S9, as Harbor's rows: the switch makes a track the main subtitle — off turns them off —; «2nd» on any other text
    // track shows it as the second for this video.)
    // (REX: a switch turned on while a main subtitle is on stacks the track as the second; the main one turned off hands
    // its place to the second — subTap.ts. An added file has an «×» that takes it out of the list.)
    const subRow = (slot: Slot, name: string, meta: string, marks: string[] = [], picture = false, remove?: () => void) => {
      const now = slotsNow(); const on = sameSlot(now[0], slot); const two = sameSlot(now[1], slot);
      if (on && now[1]) marks = [t('subMarkMain'), ...marks];
      const box = h('input', { type: 'checkbox', role: 'switch', class: 'kt-subsw', checked: on || two, 'aria-checked': String(on || two), 'aria-label': name, onchange: () => void tapPick(slot, picture) }) as HTMLInputElement;
      const rm = remove ? h('button', { type: 'button', class: 'kt-subrm', 'aria-label': `${t('subRemove')}: ${name}`, title: t('subRemove'), onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); remove(); } }, icon('close')) : null;
      const sec = !on && !picture ? h('button', { type: 'button', class: 'kt-sub2nd' + (two ? ' on' : ''), 'aria-pressed': String(two), 'aria-label': `${two ? t('psStop2nd') : t('psShow2nd')}: ${name}`, title: two ? t('psStop2nd') : t('psShow2nd'), onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); void pickSecond(two ? null : slot); } }, icon('translate'), h('span', null, t('ps2nd'))) : null;
      return h('label', { class: 'dest-row switch-row kt-subrow' + (on ? ' on' : '') + (two ? ' second' : ''), dataset: { slot: `${slot.k}:${slot.id}` } }, h('span', { class: 'grow' }, h('span', { class: 'name', dir: 'auto' }, name), h('span', { class: 'kt-submarks' }, ...(two ? [h('span', { class: 'chip small kt-submark kt-submark2' }, t('ps2nd'))] : []), ...marks.map((m) => h('span', { class: 'chip small kt-submark' }, m)), meta ? h('small', { class: 'src kt-submeta', dir: 'auto' }, meta) : null)), sec, rm, box);
    };
    const drawList = () => {
      const rows: HTMLElement[] = [];
      // (mpv: the subtitles inside the file — every one it carries, text or picture.)
      const inFile = mpv ? mpv.tracks().filter((x) => x.type === 'sub' && !x.external) : [];
      // (Each row's marks: the file's default and forced flags, a track for the hard of hearing — S1/S3.)
      // (S4: the classification labels — releaseMatch.ts classLabels, Harbor's —, after the file's default flag.)
      const marks = (o: { default?: boolean; forced?: boolean; name?: string; title?: string; id?: string | number }) => [o.default ? t('subMarkDefault') : '', ...classLabels({ hearingImpaired: isSdhTrack(o), forced: !!o.forced || isForcedTrack({ ...o, id: '' }), machineTranslated: String(o.id ?? '').includes('→') }, t, 'compact').map((x) => x.label)].filter(Boolean);
      // (S4b: each row kept with what trackMatch.ts judges and filters it by)
      const items: import('./trackMatch').TrackItem[] = []; const now = slotsNow();
      const item = (el: HTMLElement, slot: Slot, text: string, external: boolean, o: { forced?: boolean; name?: string; title?: string }) => { items.push({ el, slot, text, external, forced: !!o.forced || isForcedTrack({ ...o, id: '' }), sdh: isSdhTrack(o), on: sameSlot(now[0], slot) }); return el; };
      if (inFile.length) rows.push(h('h4', { class: 'kt-subhead' }, t('subsInVideo')), ...inFile.map((x) => { const ln = langName(x.lang); const slot: Slot = { k: 'mpv', id: x.id }; return item(subRow(slot, ln || x.title || `#${localDigits(x.id)}`, [(x.codec ?? '').toUpperCase(), (x.lang ?? '').toLowerCase(), ln ? x.title : ''].filter(Boolean).join(' · '), marks(x), isPictureCodec(x.codec)), slot, x.title ?? '', false, x); }));
      if (tracks.length) rows.push(h('h4', { class: 'kt-subhead' }, t('subsAdded')), ...tracks.map((tr) => { const lg = tr.lang ?? langOfTrack(tr); const ln = langName(lg); const slot: Slot = { k: 'page', id: tr.id }; return item(subRow(slot, ln || tr.name, [tr.fmt.toUpperCase(), (lg ?? '').toLowerCase(), ln ? tr.name : ''].filter(Boolean).join(' · '), marks(tr), false, tr.embedded ? undefined : () => void removeTrack(tr)), slot, tr.name, true, tr); }));
      // (Files handed to mpv by their path — a .sup or .idx beside the video, a file picked here —: added, with their «×».)
      const outer = mpv ? mpv.tracks().filter((x) => x.type === 'sub' && x.external && !String(x.file ?? '').startsWith('memory://')) : [];
      if (outer.length) { if (!tracks.length) rows.push(h('h4', { class: 'kt-subhead' }, t('subsAdded'))); rows.push(...outer.map((x) => { const ln = langName(x.lang); const slot: Slot = { k: 'mpv', id: x.id }; return item(subRow(slot, ln || x.title || `#${localDigits(x.id)}`, [(x.codec ?? '').toUpperCase(), (x.lang ?? '').toLowerCase(), ln ? x.title : ''].filter(Boolean).join(' · '), [...marks(x), t('subMarkExternal')], isPictureCodec(x.codec), () => removeMpv(x.id, x.title ?? '')), slot, x.title ?? '', true, x); })); }
      list.replaceChildren(...rows); hint.hidden = !!rows.length && !hintOpen;
      matchBox.replaceChildren(...TM.decorate(items, streamF(), (slot) => void pickMain(slot), drawList));
    };
    const fileIn = h('input', { type: 'file', ...(ktPlugin() ? {} : { accept: '.srt,.ass,.ssa,.vtt,.sub,.txt,.zip,.gz' }), hidden: true, onchange: async () => { const f = fileIn.files?.[0]; if (!f) return; const bytes = new Uint8Array(await f.arrayBuffer()); if (await loadPicked([{ name: f.name, bytes }])) { sh.close(); keepPicked(f.name, bytes); } void offerFrom(f, bytes); fileIn.value = ''; } }) as HTMLInputElement;   // (chosen by hand, like every other way in: a pack arriving later keeps off it, the show remembers it)
    // (The ways to add one: one compact row of equal buttons — a file, a search, the phone's own files, the voice, a
    // show's pack as a folder or an archive —; what a pack is, behind the info button, or shown when the list is empty.)
    let hintOpen = false; const hint = h('p', { class: 'hint kt-subadd-hint' }, t('packNone'));
    const addBtn = (ic: string, label: string, act: string, fn: () => void) => h('button', { type: 'button', class: 'btn tonal small kt-subadd', 'data-act': act, onclick: fn }, icon(ic), h('span', null, label));
    const showKey = async () => (await showMeta()).key;
    const packAdd = async (kind: 'folder' | 'archive') => { const s0 = await showMeta(); const SM = await import('../views/subPackSheet'); if (s0.key && (await SM.addSource(s0.key, s0.title ?? '', kind))) { sh.close(); packInfo = null; chosenByHand = false; await packSubs(); } };
    const adds = h('div', { class: 'kt-sub-adds' },
      // (REX: on a phone, the app's own picker — at the video's folder, its matching names first —; the system's as its fallback.)
      addBtn('upload', t('subsAddFile'), 'file', () => { if (!(ktPlugin() as unknown as { filesList?: unknown } | null)?.filesList) { void pickSubFile(() => fileIn.click(), () => sh.close()); return; } void import('./subPicker').then((SP) => SP.openSubPicker({ videoPath: src.localPath, pick: (path, name) => pickPath(path, name, sh), system: () => void pickSubFile(() => fileIn.click(), () => sh.close()) })); }),
      addBtn('search', t('subsAddFind'), 'find', () => void findInMenu(sh)),
      ...(ktPlugin() ? [addBtn('folder', t('subsAddPhone'), 'phone', () => { sh.close(); void localSubs(); })] : []),
      addBtn('mic', t('subsAddVoice'), 'voice', () => { sh.close(); void voiceSheet(); }),
      // (A show's pack: a folder or an archive of its episodes' subtitles — one button, the choice after it.)
      ...((await showKey()) ? [addBtn('library', t('subsAddPack'), 'pack', () => pickSheet(t('packPlayerFiles'), [['folder', t('packFolder')], ['archive', t('packArchive')]], 'folder' as 'folder' | 'archive', (v: 'folder' | 'archive') => void packAdd(v), t('close')))] : []));
    const info = iconButton('info', t('subsAddAbout'), () => { hintOpen = !hintOpen; hint.hidden = !hintOpen; info.setAttribute('aria-expanded', String(hintOpen)); }); info.classList.add('kt-subadd-info');
    const addHead = h('div', { class: 'kt-subadd-head' }, h('h4', { class: 'kt-subhead' }, t('subsAddTitle')), info);
    // (It is made before it stands on the page: what the player tells meanwhile belongs in it too.)
    let stood = false; drawList(); listShown = () => { if (list.isConnected) stood = true; else if (stood) { listShown = null; return; } drawList(); };
    whileAlive(list, ['kt-subslots'], () => drawList());
    const packBox = await packRows(() => sh.close()); const autoBox = autoRows(() => sh.close()); const autoGetBox = h('div', { class: 'dest-list' });
    if (ownLangs().count && autoState?.state !== 'looking') autoGetBox.append(h('button', { type: 'button', class: 'dest-row kt-auto-get', onclick: () => { sh.close(); void runAuto(false).then(() => { if (!c.gone()) void subsSheet().then(() => document.querySelector('.sheet .kt-auto')?.scrollIntoView({ block: 'start' })); }); } }, icon('search'), h('span', { class: 'name' }, t('subGetOther'))));
    // («Find subtitles automatically» here, under the ways to add one — where it is looked for —, as well as in Settings.)
    const autoSw = h('label', { class: 'dest-row switch-row kt-auto-switch' }, h('span', { class: 'grow' }, h('span', { class: 'name' }, t('subAutoOn')), h('small', { class: 'src' }, t('subAutoMenuHint'))),
      h('input', { type: 'checkbox', role: 'switch', class: 'kt-auto-sw', checked: !!getPrefs().autoSubs, 'aria-label': t('subAutoOn'), onchange: (e: Event) => void setAuto((e.target as HTMLInputElement).checked) }));
    return [matchBox, list, ...(autoGetBox.firstChild ? [autoGetBox] : []), fontsLine(sh.close), ...(autoBox ? [autoBox] : []), ...(packBox ? [packBox] : []), addHead, hint, adds, autoSw, fileIn];
  }
  /** The settings tabs: the type (font, size, weight, outline, background), the colours (swatches and R/G/B), the
   *  rest (place, the second subtitle, how styled subtitles take the style, the encoding, how a track is chosen, the
   *  translation and the export), the timing (delay, speech sync, speed, frame rate) and the looks. */
  async function settingsTab(sh: { close(): void }, tab: Exclude<SubTab, 'tracks'>): Promise<Node[]> {
    let refreshWhy = (): void => undefined;
    const subFontRows = (await import('./subFont')).fontRows(() => { applySubStyle(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); fontChanged(); refreshWhy(); });
    // (0.26.7) Why a new font shows no change on a styled track (its own fonts are kept unless «Use my style»
    // is on), and «Fonts for this subtitle: N found of M used» with «Details»: each font it asks for and where it was
    // found — in the video, with the subtitle, added to the app, the fonts folder — or missing (the default drawn).
    const why = h('p', { class: 'hint kt-font-why' }, t('assFontWhy'));
    const diag = h('div', { class: 'row kt-fontdiag', 'aria-live': 'polite' });
    refreshWhy = () => { why.hidden = !(styledNow() && subPrefs().assMode !== 'force'); };
    const drawDiag = async () => {
      const R = await import('./fontResolve'); const r = fontReport; if (!r || !styledNow()) { diag.hidden = true; diag.replaceChildren(); return; }
      const { found, used } = R.foundOf(r); diag.hidden = false;
      diag.replaceChildren(h('span', { class: 'kt-fontdiag-text' }, t('fontsForSub', { n: localDigits(found), m: localDigits(used) })), h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'font-details', onclick: () => fontDetailsSheet(r) }, icon('list'), t('fontsDetails')));
    };
    refreshWhy(); void drawDiag(); whileAlive(diag, ['kt-fontreport'], () => { refreshWhy(); void drawDiag(); });
    const p = getPrefs();
    const delay = h('input', { type: 'number', class: 'kt-delay-box', step: '0.05', min: '-60', max: '60', dir: 'ltr', value: subDelay.toFixed(2), style: { width: '6em' }, onchange: () => { subDelay = clampDelay(Number(delay.value) || 0); delay.value = subDelay.toFixed(2); applyTiming(); remember(key, { subDelay, subTimingTrack: timingKey() }); } }) as HTMLInputElement;
    const nudge = (d: number) => { nudgeSub(d); delay.value = subDelay.toFixed(2); };
    // (0.26.7) Each slider with its value beside its label, live while dragging; a tap on the size types it; reset when changed.
    const VS = await import('../ui/valueSlider'); const D = (await import('./prefs')).DEFAULT_PREFS;
    const size = VS.valueSlider({ label: t('subSize'), min: 40, max: 250, step: 5, value: p.subSize, def: D.subSize, format: VS.fmt.pct, typed: true, cls: 'kt-vs-subsize', onInput: (v) => { updatePrefs({ subSize: v }); applySubStyle(); } });
    // (A1: the ranges mpv allows — the place up to 150, below the picture's bottom; the outline up to 20.)
    const SR = (await import('./subStyle')).SUB_RANGES;
    const vs = (label: string, k: 'subPos' | 'subOutlineWidth' | 'subBgOpacity' | 'subOpacity' | 'subShadow', min: number, max: number, step: number, format: (v: number) => string) => VS.valueSlider({ label, min, max, step, value: p[k], def: D[k], format, typed: true, cls: `kt-vs-${k.toLowerCase()}`, onInput: (v) => { updatePrefs({ [k]: v }); applySubStyle(); } });
    // (REX: while a second subtitle is on, the place is the main one's, and the second has a place of its own beside it.)
    const twoOn = !!slotsNow()[1];
    const pos = vs(twoOn ? t('subPosPrimary') : t('subPosition'), 'subPos', SR.subPos[0], SR.subPos[1], 1, VS.fmt.pct);
    const s2 = subPrefs().second; const pos2 = twoOn ? VS.valueSlider({ label: t('subPosSecond'), hint: t('subPosSecondHint'), min: 0, max: 150, step: 1, value: typeof s2.pos === 'number' ? s2.pos : s2.place === 'pos' ? 10 : s2.place === 'top' ? 0 : Math.max(0, getPrefs().subPos - 8), def: 10, format: VS.fmt.pct, typed: true, cls: 'kt-vs-sub2pos', onInput: (v) => { setSubPrefs({ second: { ...subPrefs().second, place: 'pos', pos: v } }); window.dispatchEvent(new Event('kt-subsprefs')); } }) : null;
    const outlineW = vs(t('subOutlineWidth'), 'subOutlineWidth', SR.subOutlineWidth[0], SR.subOutlineWidth[1], 0.5, VS.fmt.px); const bgA = vs(t('subBgOpacity'), 'subBgOpacity', 0, 100, 5, VS.fmt.pct); const textA = vs(t('subOpacity'), 'subOpacity', 20, 100, 5, VS.fmt.pct);
    // (REX: the drop shadow's offset, mpv's sub-shadow-offset — with the shadow background.)
    const shadow = vs(t('subShadowOffset'), 'subShadow', 0, 20, 0.5, VS.fmt.px);
    const delayVal = h('output', { class: 'kt-vs-val kt-delay-val', dir: 'ltr' }, fmtDelay(subDelay));
    // (Another player's colour card: swatches — no yellow, amber or orange — and the colour's red, green and blue, each
    // live; REX's: its opacity too (0–255), and «Reset» back to the default colour and opacity. The box's opacity is the
    // Background opacity setting, shown here on the same 0–255 scale.)
    const colourCard = (label: string, k: 'subColor' | 'subOutline' | 'subBoxColor', ak: 'subColorAlpha' | 'subOutlineAlpha' | 'subBgOpacity', swatches: string[]): HTMLElement => {
      const hex = (c3: number[]): string => `#${c3.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
      const colNow = (): string => getPrefs()[k] || D[k];
      const aNow = (): number => (ak === 'subBgOpacity' ? Math.round(getPrefs().subBgOpacity * 2.55) : getPrefs()[ak] ?? 255);
      const setA = (v: number): void => { updatePrefs(ak === 'subBgOpacity' ? { subBgOpacity: Math.round(v / 2.55) } : { [ak]: v }); applySubStyle(); paintChip(); };
      const chip = h('i', { class: 'kt-colr-now', 'aria-hidden': 'true' });
      const paintChip = (): void => { const [r, g, b] = rgbOf(colNow()); chip.style.background = `rgb(${r} ${g} ${b} / ${aNow() / 255})`; };
      const set = (v: string, from?: number): void => { updatePrefs({ [k]: v }); applySubStyle(); paintChip(); sws.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === v.toLowerCase()))); const c3 = rgbOf(v); chans.forEach((s, i) => { if (i !== from) s.set(c3[i]); }); };
      const sws = swatches.map((c3) => h('button', { type: 'button', class: 'kt-swatch', 'data-c': c3, 'aria-label': c3, 'aria-pressed': String(colNow().toLowerCase() === c3), style: { background: c3 }, onclick: () => set(c3) }));
      const chans = ([t('colRed'), t('colGreen'), t('colBlue')]).map((name, i) => VS.valueSlider({ label: name, min: 0, max: 255, step: 1, value: rgbOf(colNow())[i], typed: true, cls: `kt-vs-${k.toLowerCase()}-${'rgb'[i]}`, onInput: (v) => { const c3 = rgbOf(colNow()); c3[i] = v; set(hex(c3), i); } }));
      const alpha = VS.valueSlider({ label: t('colAlpha'), min: 0, max: 255, step: 1, value: aNow(), typed: true, cls: `kt-vs-${k.toLowerCase()}-a`, onInput: (v) => setA(v) });
      const reset = h('button', { type: 'button', class: 'btn text small kt-colr-reset', onclick: () => { set(D[k]); const a0 = ak === 'subBgOpacity' ? Math.round(D.subBgOpacity * 2.55) : D[ak]; alpha.set(a0); setA(a0); } }, icon('undo'), t('colReset'));
      paintChip();
      return h('div', { class: `kt-colr kt-colr-${k.toLowerCase()}` }, h('div', { class: 'row' }, h('span', null, label), h('span', { class: 'kt-colr-end' }, reset, chip)), h('div', { class: 'kt-swatches' }, ...sws), ...chans.map((s) => s.el), alpha.el);
    };
    const sw = (label: string, k: 'subBold' | 'subItalic' | 'subForceLtr', after?: () => void) => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', role: 'switch', checked: p[k], onchange: (e: Event) => { updatePrefs({ [k]: (e.target as HTMLInputElement).checked }); applySubStyle(); after?.(); } }));
    // (The track as a file of its own — a translation kept, or a file's inner subtitle taken out —, and the
    // translation shown with its original or by itself, or the original alone, in one tap.)
    const exportRow = current?.cues.length ? h('div', { class: 'row-actions wrap' },
      h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const { saveText } = await import('../native'); const nm = `${current!.name.replace(/\.(srt|ass|ssa|vtt)$/i, '')}.srt`; await saveText(nm, cuesToSrt(current!.cues), 'application/x-subrip'); toast(t('subSaved', { name: nm })); } }, icon('download'), t('subExport')),
      ...(current!.id.includes('→') ? [h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const orig = tracks.find((x) => current!.id.startsWith(x.id + '→')); if (!orig) return; if (secondary === orig) { secondary = null; secondChoice = null; } else { secondary = orig; secondChoice = `page:${orig.id}`; } delete subTop.dataset.last; delete subBox.dataset.last; drawSubs(video.currentTime); sh.close(); } }, icon('subtitles'), secondary && current!.id.startsWith(secondary.id + '→') ? t('subTrOnlyTranslation') : t('subTrWithOriginal')),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const orig = tracks.find((x) => current!.id.startsWith(x.id + '→')); if (orig) { byHand(); secondary = null; secondChoice = null; void useTrack(orig); sh.close(); } } }, icon('undo'), t('subTrShowOriginal'))] : [])) : null;
    const trBox = h('div', { class: 'sub-tr' });
    if (current?.cues.length) void (async () => {
      const { loadScreen, saveScreen, SCREEN_LANGS } = await import('../screen/config'); const cfg = loadScreen(); const status = h('small', { class: 'src sub-tr-status', 'aria-live': 'polite' });
      let target = cfg.target; let keep = true; const src = current!;
      trBox.append(h('h4', null, t('subTr')), h('p', { class: 'hint' }, t('subTrHint', { engine: cfg.engine === 'deepl' ? 'DeepL' : cfg.engine === 'ai' ? t('scrEngineAi') : 'Google' }), ' ', t('subTrSavedNote')),
        h('div', { class: 'row' }, h('span', null, t('scrTo')), pickButton(t('scrTo'), SCREEN_LANGS, target, (v) => { target = v; const c = loadScreen(); c.target = v; saveScreen(c); }, t('close'))),
        h('label', { class: 'row switch-row' }, h('span', null, t('subTrKeep')), h('input', { type: 'checkbox', role: 'switch', checked: true, onchange: (e: Event) => { keep = (e.target as HTMLInputElement).checked; } })),
        h('button', { type: 'button', class: 'btn tonal', onclick: () => void translateTrack(src.id.includes('→') ? (tracks.find((x) => src.id.startsWith(x.id + '→')) ?? src) : src, target, keep, status) }, icon('translate'), t('subTrGo')), status);
    })();
    const dual = tab === 'misc' ? (await import('./dualRows')).dualRows() : null; const assRows = tab === 'misc' ? (await import('./assModeRows')).assModeRows({ normalize: !!mpv }) : null;
    // (Another player's delay chips: half a second and a tenth either way, and none.)
    const delayChips = h('div', { class: 'chips kt-delay-chips', dir: 'ltr' }, ...[-0.5, -0.1, 0, 0.1, 0.5].map((d) => h('button', { type: 'button', class: 'chip', onclick: () => { if (d === 0) setSubDelay(0); else nudge(d); delay.value = subDelay.toFixed(2); } }, d === 0 ? localDigits(0) : `${d > 0 ? '+' : '−'}${localDigits(Math.abs(d))} s`)));
    const fontBox = h('div', { class: 'kt-subfonts' }, ...subFontRows, why, diag);
    switch (tab) {
      case 'type': return [fontBox, size.el, sw(t('subBold'), 'subBold'), sw(t('subItalic'), 'subItalic'), outlineW.el,
      h('div', { class: 'row' }, h('span', null, t('subBackground')), pickButton(t('subBackground'), [['none', t('psOutline')], ['shadow', t('subBgShadow')], ['box', t('subBgBox')]], p.subBackground, (v) => { updatePrefs({ subBackground: v }); applySubStyle(); }, t('close'))), bgA.el,
        shadow.el, alignRow(), justifyRow(), spacingSlider(VS)];
      case 'colours': return [colourCard(t('subColor'), 'subColor', 'subColorAlpha', ['#ffffff', '#e0e0e0', '#80deea', '#a5d6a7', '#f48fb1', '#b39ddb']), textA.el, colourCard(t('subOutlineColor'), 'subOutline', 'subOutlineAlpha', ['#000000', '#212121', '#37474f', '#1a237e', '#4a148c', '#004d40']),
        // (Harbor's box colour: dark ones first, then the text colours' deep tones.)
        colourCard(t('subBoxColor'), 'subBoxColor', 'subBgOpacity', ['#000000', '#212121', '#263238', '#1a237e', '#4a148c', '#004d40'])];
      case 'misc': return [pos.el, ...(pos2 ? [pos2.el] : []), dual!,
        // (A: «Use the file's own styling» / «Override with my style» — live, the track not reopened; S3: sound descriptions.)
      assRows!,
      subSwitch(t('subHideSdh'), t('subHideSdhHint'), subPrefs().hideSdh, (on) => { setSubPrefs({ hideSdh: on }); applySubStyle(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); }, 'kt-sdh'),
        sw(t('subForceLtr'), 'subForceLtr', () => { delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); }),
      // (REX: «Scale by window» — the lines may sit in the black bars, sized by the window; mpv only.)
      ...(mpv ? [subSwitch(t('subScaleWindow'), t('subScaleWindowHint'), subPrefs().scaleByWindow, (on) => { setSubPrefs({ scaleByWindow: on }); applySubStyle(); }, 'kt-scalewin')] : []),
      h('div', { class: 'row' }, h('span', null, t('subCodepage')), pickButton(t('subCodepage'), (await import('./subEncodings')).encodingOptions((k) => t(k), p.subCodepage), p.subCodepage, (v) => { updatePrefs({ subCodepage: v }); applySubStyle(); redecode(); }, t('close'))),
        ...(exportRow ? [exportRow] : []), trBox,
        // (S1: how a track is chosen by itself.)
        h('h4', null, t('subChoosing')),
      subSwitch(t('subPreferEmbedded'), t('subPreferEmbeddedHint'), subPrefs().preferEmbedded, (on) => setSubPrefs({ preferEmbedded: on }), 'kt-pref-embedded'),
      subSwitch(t('subForcedNative'), t('subForcedNativeHint'), subPrefs().forcedWhenNativeAudio, (on) => setSubPrefs({ forcedWhenNativeAudio: on }), 'kt-pref-forced'),
      subSwitch(t('subAutoUpgrade'), t('subAutoUpgradeHint'), subPrefs().autoUpgrade, (on) => setSubPrefs({ autoUpgrade: on }), 'kt-pref-upgrade'),
      subSwitch(t('subStartOff'), t('subStartOffHint'), subPrefs().startOff, (on) => setSubPrefs({ startOff: on }), 'kt-pref-startoff'),
      ];
      case 'delay': return [
      h('div', { class: 'row' }, h('span', { class: 'kt-vs-head' }, h('span', { class: 'kt-vs-label' }, t('subDelay'), h('small', { class: 'src' }, t('subDelayHint'))), delayVal), h('div', { class: 'kt-delay-ctl' }, delayChips, h('div', { class: 'progress-ctl' }, holdButton('minus', t('less'), () => nudge(-0.05)), delay, holdButton('plus', t('more'), () => nudge(0.05))),
        // (undo-redo) Back to no delay in one tap, and Undo for it — beside the stepper, named, never a second «0» inside it (UIHUNT2).
        // (REX: «Reset» goes back to the default delay — none until one is set —, and «Set as default» makes the delay now
        // every video's starting delay.)
        h('button', { type: 'button', class: 'btn tonal small kt-delay-zero', title: defDelay() ? t('subDelayToDefault', { s: fmtDelay(defDelay()) }) : t('subDelayZero'), onclick: () => { const was = subDelay; const to = defDelay(); if (Math.abs(was - to) < 0.005) return; setSubDelay(to); offerUndo(to ? t('subDelayReset', { s: fmtDelay(to) }) : t('subDelayZeroed'), () => setSubDelay(was), () => setSubDelay(to), { scope: 'player' }); } }, icon('undo'), defDelay() ? t('subDelayReset0') : t('subDelayZero')),
        h('button', { type: 'button', class: 'btn tonal small kt-delay-default', title: t('subDelayDefaultHint'), onclick: () => { updatePrefs({ subDelay }); toast(t('subDelayDefaultSet', { s: fmtDelay(subDelay) })); const z = document.querySelector<HTMLElement>('.sheet .kt-delay-zero'); if (z) { const d = defDelay(); z.title = d ? t('subDelayToDefault', { s: fmtDelay(d) }) : t('subDelayZero'); z.replaceChildren(icon('undo'), d ? t('subDelayReset0') : t('subDelayZero')); } } }, icon('check'), t('subDelayDefault')))),
      // (S6: guided live sync — the lines around now, «Heard now» on the one just heard; two far apart fix a drift.)
      h('div', { class: 'row kt-livesync-row' }, h('span', null, t('psLiveSync'), h('small', { class: 'src' }, t('liveSyncHint'))), h('button', { type: 'button', class: 'btn tonal small kt-livesync', onclick: () => { sh.close(); void liveKey('open'); } }, icon('speak'), t('psGuided'))),
      // (S19: the offset bar over the picture while it plays; S12: lined up with another subtitle by structure.)
      h('div', { class: 'row kt-syncbar-row' }, h('span', null, t('sbOpen'), h('small', { class: 'src' }, t('sbOpenHint'))), h('button', { type: 'button', class: 'btn tonal small kt-syncbar-open', onclick: () => { sh.close(); void manualBar(); } }, icon('timer'), t('psManualOffset'))),
      ...(() => { const cands = matchCandidates(); if (!cands.length) return []; const pb = pickButton(t('subMatchRow'), [['', t('psMatchTrack')], ...cands.map((x): [string, string] => [x.id, x.name])], '', (v) => { pb.setValue(''); const pv = tracks.find((x) => x.id === v); if (!pv) return; sh.close(); void syncToTrack(pv); }, t('close'));
        return [h('div', { class: 'row kt-match-row' }, h('span', null, t('subMatchRow'), h('small', { class: 'src' }, t('subMatchHint'))), pb)]; })(),
      h('div', { class: 'row' }, h('span', null, t('subLineSeek')), h('div', { class: 'row-actions' }, iconButton('chevronLeft', t('subPrevLine'), () => subLine(-1)), iconButton('chevronRight', t('subNextLine'), () => subLine(1)))),
      // (REX: the speed free, 0.1–10×; the frame-rate pairs kept as presets beside it.)
      speedRow(VS, p.subSpeed),
        ...speechRow(delay), (await import('./autoSyncRows')).autoSyncRows(), ...(mpv ? [subFpsRow()] : [])];
      default: return looksTab(sh);
    }
  }
  /** The lines' alignment (mpv's sub-align-x), as three chips. */
  function alignRow(): HTMLElement {
    const box = h('div', { class: 'chips kt-align-chips' });
    const draw = () => box.replaceChildren(...([['left', t('psLeft')], ['center', t('psCenter')], ['right', t('psRight')]] as const).map(([v, label]) => h('button', { type: 'button', class: 'chip' + (subPrefs().align === v ? ' on' : ''), 'aria-pressed': String(subPrefs().align === v), onclick: () => { setSubPrefs({ align: v }); applySubStyle(); draw(); } }, label)));
    draw(); return h('div', { class: 'row kt-subalign' }, h('span', null, t('psAlign')), box);
  }
  /** (REX) How the lines of a cue line up with each other (mpv's sub-justify; styled tracks too while a side is chosen,
   *  sub-ass-justify): automatic, left, centre, right — the block itself stays where the alignment puts it. */
  function justifyRow(): HTMLElement {
    const box = h('div', { class: 'chips kt-justify-chips' });
    const draw = () => box.replaceChildren(...([['auto', t('subJustifyAuto')], ['left', t('psLeft')], ['center', t('psCenter')], ['right', t('psRight')]] as const).map(([v, label]) => h('button', { type: 'button', class: 'chip' + (subPrefs().justify === v ? ' on' : ''), 'aria-pressed': String(subPrefs().justify === v), 'data-v': v, onclick: () => { setSubPrefs({ justify: v }); applySubStyle(); draw(); } }, label)));
    draw(); return h('div', { class: 'row kt-subjustify' }, h('span', null, t('subJustify'), h('small', { class: 'src' }, t('subJustifyHint'))), box);
  }
  /** The default delay (Set as default): where Reset goes back to. */
  function defDelay(): number { return clampDelay(getPrefs().subDelay || 0); }
  /** The subtitle speed: a free slider (REX's 0.1–10×; typed exactly) and the frame-rate pairs as presets. */
  function speedRow(VS: typeof import('../ui/valueSlider'), now: number): HTMLElement {
    const setSpeed = (v: number) => { updatePrefs({ subSpeed: Math.round(Math.max(0.1, Math.min(10, v)) * 1000) / 1000 }); applyTiming(); };
    const sl = VS.valueSlider({ label: t('subSpeed'), hint: t('subSpeedHint'), min: 0.1, max: 10, step: 0.001, value: now || 1, def: 1, typed: true, format: (v) => `${localDigits(String(Number(v.toFixed(3))))}×`, cls: 'kt-vs-subspeed', onInput: setSpeed });
    const presets = pickButton(t('subSpeedPresets'), [['1', '1×'], ['0.959', '25 → 23.976'], ['1.043', '23.976 → 25'], ['0.96', '25 → 24'], ['1.042', '24 → 25'], ['0.999', '24 → 23.976'], ['1.001', '23.976 → 24']], String(now), (v) => { setSpeed(Number(v)); sl.set(Number(v)); }, t('close'));
    return h('div', { class: 'kt-subspeed' }, sl.el, h('div', { class: 'row kt-subspeed-presets' }, h('span', null, t('subSpeedPresets')), presets));
  }
  /** The room between lines (mpv's sub-spacing). */
  function spacingSlider(VS: typeof import('../ui/valueSlider')): HTMLElement {
    return VS.valueSlider({ label: t('psSpacing'), min: -10, max: 10, step: 0.5, value: subPrefs().spacing, def: 0, format: VS.fmt.plain, cls: 'kt-vs-spacing', onInput: (v) => { setSubPrefs({ spacing: v }); applySubStyle(); } }).el;
  }
  /** The Looks tab: the saved looks (subPresets.ts — the same as a computer's appearance bar), a tap puts one on; the
   *  style now saved as a new look. */
  async function looksTab(_sh: { close(): void }): Promise<Node[]> {
    const L = await import('./subPresets');
    const list = h('div', { class: 'dest-list kt-looks' }); const looks = () => subPrefs().looks ?? L.SEED_LOOKS;
    const nameOf = (l: import('./subPresets').SubLook) => (l.seed ? t(`psLook_${l.seed}` as 'psLook_english') : l.name);
    const draw = () => { const now = L.snapshot(getPrefs(), subPrefs()); list.replaceChildren(...looks().map((l) => { const on = L.matches(l, now);
      return h('button', { type: 'button', class: 'dest-row kt-look' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { const pa = L.patchOf(l.values); updatePrefs(pa.prefs); setSubPrefs(pa.sub); applySubStyle(); fontChanged(); delete subBox.dataset.last; delete subTop.dataset.last; drawSubs(video.currentTime); draw(); } },
        h('span', { class: 'kt-look-swatch', 'aria-hidden': 'true', style: { color: l.values.color, background: l.values.background === 'box' ? 'rgb(0 0 0 / .7)' : 'rgb(60 64 72)', textShadow: l.values.background === 'none' ? 'none' : `0 0 ${Math.max(1, l.values.outlineWidth)}px ${l.values.outline}` } }, 'Aa'),
        h('span', { class: 'grow name', dir: 'auto' }, nameOf(l)), on ? icon('check') : null); })); };
    const name = h('input', { type: 'text', class: 'kt-look-name', dir: 'auto', placeholder: t('psNewLookName'), 'aria-label': t('psNameLook') }) as HTMLInputElement;
    const save = h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const n = name.value.trim(); if (!n) { name.focus(); return; } const r = L.addLook(looks(), n, L.snapshot(getPrefs(), subPrefs())); setSubPrefs({ looks: r.list }); name.value = ''; draw(); } }, icon('plus'), t('psSaveLook'));
    draw(); return [list, h('div', { class: 'row kt-look-save' }, name, save)];
  }
  /** A switch row (role="switch"): its label, its hint, live on change. */
  function subSwitch(label: string, hint: string, on: boolean, set: (on: boolean) => void, cls: string): HTMLElement {
    const box = h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-checked': String(on), onchange: (e: Event) => { const v = (e.target as HTMLInputElement).checked; box.setAttribute('aria-checked', String(v)); set(v); } }) as HTMLInputElement;
    return h('label', { class: `row switch-row ${cls}` }, h('span', null, label, h('small', { class: 'src' }, hint)), box);
  }
  /** (0.26.7) «Details», now the Fonts list (fontNet/ui.ts): each font the subtitle asks for, where it was found or what
   *  the online search made of it, live; «Find missing fonts online» on top. */
  async function fontDetailsSheet(_r: import('./fontResolve').FontReport): Promise<void> {
    const [UI, SF] = await Promise.all([import('./fontNet/ui'), import('./subFont')]); if (c.gone()) return;
    UI.fontsListSheet({ report: () => fontReport, fallback: () => fallbackNow || SF.effectiveFont(), want: () => wantOnline(), text: () => current?.ass,
      // (The Fonts page: a phone's video goes on in the mini bar, a computer's player closes.)
      page: c.api ? (path) => { if (pc()) c.api!.close(); else c.api!.mini(); void import('../router').then((m) => m.navigate(path)); } : undefined });
  }
  /** A subtitle loaded «From a file» that is one of a show's set — a .zip of several episodes, or (on a computer, where
   *  the file's place is known) a file beside other numbered ones —: offered as the show's pack, in a toast. */
  async function offerFrom(f: File, bytes: Uint8Array): Promise<void> {
    const s = await showMeta(); if (!s.key) return; const { offerPack, saveToShow } = await import('../views/subPackSheet');
    const where = (f as File & { path?: string }).path || (window.kurokawaTools as unknown as { pathForFile?(f: File): string } | undefined)?.pathForFile?.(f);
    if (where) { void offerPack(s.key, /\.(zip|7z|rar)$/i.test(f.name) ? { path: where, kind: 'archive' } : { path: where.replace(/[\\/][^\\/]*$/, ''), kind: 'folder' }, s.title); return; }
    const P = await import('./subPack'); if (!P.isZip(bytes)) return;
    const files = await P.unpackSubtitle(f.name, bytes).catch(() => []); const M = await import('./subMatch'); const n = M.covered(M.packItems(files.map((x) => x.name))).length; if (n < 2) return;
    // (No place to point at — a phone's picked file —: its subtitles are kept in the show's own folder, which becomes the pack.)
    toast(t('packOffer', { n: localDigits(n) }), 'info', 9000, { label: t('packOfferYes'), run: () => void saveToShow(s.key!, s.title || f.name, files).then((dir) => toast(t('savedTo', { path: dir }))).catch((e) => toast(String((e as Error).message ?? e), 'error')) });
  }
  /** Subtitle files already on the phone for this series — beside the video, in Downloads, in any folder searched
   *  by the series' name, and inside subtitle packs (.zip) — ranked by the episode, loaded in one tap. */
  async function localSubs() {
    const pl = ktPlugin() as unknown as { filesRoots(): Promise<{ roots: { path: string; readable: boolean }[] }>; filesSearch(o: { path: string; q: string; hidden?: boolean }): Promise<{ entries: { name: string; path: string; dir: boolean; size: number; mtime: number }[] }>; filesList(o: { path: string }): Promise<{ entries: { name: string; path: string; dir: boolean; size: number; mtime: number }[] }> } | null; if (!pl) return;
    const { parseFilename } = await import('../anime/anitomy'); const m = src.task?.meta ?? src.meta; const parsed = parseFilename(src.name); const ep = m?.episode ?? parsed.episode; const title = (m?.title ?? parsed.title ?? '').trim();
    const sh = openMenu(t('subsOnPhone')); const q = h('input', { type: 'search', value: title, dir: 'auto', placeholder: t('subsOnPhoneHint') }) as HTMLInputElement; const list = h('div', { class: 'sub-list' }); const status = h('p', { class: 'src' });
    sh.body.append(h('div', { class: 'row' }, q, h('button', { type: 'button', class: 'btn tonal small', onclick: () => void run() }, icon('search'), t('search'))), status, list);
    const isSub = (n: string) => /\.(ass|ssa|srt|vtt|sub)$/i.test(n); const isPack = (n: string) => /\.(zip|7z|rar)$/i.test(n);
    const epOf = (n: string) => parseFilename(n).episode; const words = (x: string) => x.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
    type Hit = { name: string; path: string; inside?: string; score: number; mtime: number };
    const score = (name: string, path: string): number => { const w = words(q.value); const hay = (path + '/' + name).toLowerCase(); let sc = w.filter((x) => hay.includes(x)).length * 2; if (ep !== undefined && epOf(name) === ep) sc += 10; if (src.localPath && path.startsWith(src.localPath.replace(/\/[^/]*$/, ''))) sc += 3; if (/\.ass$/i.test(name)) sc += 1; return sc; };
    const run = async () => {
      status.textContent = t('loading'); list.replaceChildren(); const hits: Hit[] = []; const seen = new Set<string>();
      try {
        const roots = (await pl.filesRoots()).roots.filter((r) => r.readable); const dirs = new Set<string>(); if (src.localPath) dirs.add(src.localPath.replace(/\/[^/]*$/, ''));
        for (const r of roots) { dirs.add(r.path); }
        // (The video's own folder first, whole; then every root searched by each word of the name and by the subtitle extensions.)
        if (src.localPath) { try { for (const e of (await pl.filesList({ path: src.localPath.replace(/\/[^/]*$/, '') })).entries) if (!e.dir && (isSub(e.name) || isPack(e.name)) && seen.add(e.path)) hits.push({ name: e.name, path: e.path, score: score(e.name, e.path) + 2, mtime: e.mtime }); } catch { /* none */ } }
        const needles = [...new Set([...words(q.value).slice(0, 3), '.ass', '.srt'])];
        for (const r of roots) for (const n of needles) { try { for (const e of (await pl.filesSearch({ path: r.path, q: n })).entries) if (!e.dir && (isSub(e.name) || (isPack(e.name) && /sub|ass|srt/i.test(e.name))) && seen.add(e.path)) hits.push({ name: e.name, path: e.path, score: score(e.name, e.path), mtime: e.mtime }); } catch { /* a root we cannot read */ } }
        // (Subtitle packs opened: their files listed as hits too, each taken out when chosen.)
        const { listArchive } = await import('../archives');
        for (const hmm of hits.filter((x) => isPack(x.name)).slice(0, 8)) { try { const info = await listArchive(hmm.path); for (const e of info.entries) if (!e.dir && isSub(e.path)) hits.push({ name: e.path.split('/').pop() ?? e.path, path: hmm.path, inside: e.path, score: score(e.path, hmm.path), mtime: hmm.mtime }); } catch { /* not readable */ } }
        const shown = hits.filter((x) => !isPack(x.name) || x.inside).sort((a, b) => b.score - a.score || b.mtime - a.mtime).slice(0, 80);
        status.textContent = shown.length ? '' : t('noResults');
        list.replaceChildren(...shown.map((x) => h('button', { type: 'button', class: 'result-row sub-row', onclick: async () => {
          try {
            let bytes: Uint8Array | null;
            if (x.inside) { const { extractArchiveJob } = await import('../archives'); const job = extractArchiveJob({ path: x.path, dest: 'cache:', only: [x.inside], replace: 'replace' }); const r = await job.done; bytes = await readLocal(`${r.dest.replace(/[\\/]$/, '')}/${x.inside}`); }
            else bytes = await readLocal(x.path);
            if (!bytes) throw new Error(t('subsCantRead')); const tr = await addTrackFromBytes(x.name, bytes); if (tr) { byHand(); showChose(tr); await useTrack(tr); sh.close(); toast(t('subsLoaded', { name: x.name })); }
            const s = await showMeta(); const { offerPack } = await import('../views/subPackSheet'); void offerPack(s.key, x.inside ? { path: x.path, kind: 'archive' } : { path: x.path.replace(/\/[^/]*$/, ''), kind: 'folder' }, s.title);
          } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
        } }, icon(x.inside ? 'archive' : 'subtitles'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, x.name), h('small', { class: 'src', dir: 'ltr' }, (x.inside ? `${x.path.split('/').pop()} › ` : '') + x.path.replace(/\/[^/]*$/, ''))), epOf(x.name) !== undefined ? h('span', { class: 'chip small' + (epOf(x.name) === ep ? ' on' : '') }, t('episodeN', { n: epOf(x.name)! })) : null)));
      } catch (e) { status.textContent = String((e as Error).message ?? e); }
    };
    void run();
  }
  /** Subtitles for this very episode through the Subtitles add-on, loaded straight into the player — searched by the
   *  show's name as read from the file, or by your own words. */
  /** Subtitles from the voice (Whisper through Groq, OpenAI or another such service): the sound sent in parts, the
   *  lines shown as they come back, then translated into the reader's language if asked; saved as ASS or SRT. */
  let voiceRun: { stop: boolean } | null = null;
  async function voiceSheet() {
    const V = await import('./voiceSubs'); const { SCREEN_LANGS } = await import('../screen/config');
    const sh = openMenu(t('voiceSubs')); const cfg = { ...getPrefs().voice };
    const save = () => updatePrefs({ voice: { ...cfg } });
    const P = () => V.VOICE_PRESETS[cfg.provider];
    const label = (l: string) => (l.startsWith('voice') ? t(l as 'voiceLocal') : l);
    const prov = h('select', { class: 'select', onchange: (e: Event) => { cfg.provider = (e.target as HTMLSelectElement).value as typeof cfg.provider; cfg.model = ''; cfg.base = ''; save(); drawService(); } }, ...(Object.keys(V.VOICE_PRESETS) as (keyof typeof V.VOICE_PRESETS)[]).map((k) => h('option', { value: k, selected: cfg.provider === k }, label(V.VOICE_PRESETS[k].label))));
    const keyLink = h('a', { target: '_blank', rel: 'noopener' }, t('getKey')) as HTMLAnchorElement;
    const key = h('input', { class: 'input', type: 'password', value: cfg.key, placeholder: t('apiKey'), autocomplete: 'off', onchange: (e: Event) => { cfg.key = (e.target as HTMLInputElement).value.trim(); save(); } });
    const keyRow = h('div', { class: 'row' }, h('span', null, t('apiKey'), h('small', { class: 'src' }, keyLink)), key);
    const base = h('input', { class: 'input', type: 'url', dir: 'ltr', onchange: (e: Event) => { cfg.base = (e.target as HTMLInputElement).value.trim(); save(); } }) as HTMLInputElement;
    const baseRow = h('div', { class: 'row' }, h('span', null, t('apiBase')), base);
    // (The models the service offers, each with what it gives and what it needs — the reader's own machine's memory for
    // a local server —, so the best one that fits is chosen; any other model by its name.)
    const models = h('div', { class: 'voice-models' }); const own = h('input', { class: 'input', type: 'text', dir: 'ltr', placeholder: t('voiceOwnModel'), onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) { cfg.model = v; save(); drawModels(); } } }) as HTMLInputElement;
    const dots = (n: number) => h('span', { class: 'voice-dots', 'aria-label': `${n}/5` }, ...[1, 2, 3, 4, 5].map((k) => h('i', { class: k <= n ? 'on' : '' })));
    const drawModels = () => {
      const p = P(); const cur = cfg.model || p.model; const guide = cfg.provider === 'whispercpp';
      models.replaceChildren(...p.models.map((m) => h(guide ? 'div' : 'label', { class: 'voice-model' + (!guide && cur === m.id ? ' on' : '') },
        guide ? null : h('input', { type: 'radio', name: 'kt-voice-model', checked: cur === m.id, onchange: () => { cfg.model = m.id; save(); drawModels(); } }),
        h('span', { class: 'grow' }, h('b', { dir: 'ltr' }, m.id), h('span', { class: 'voice-meta' }, h('span', null, t('voiceQuality')), dots(m.quality), h('span', null, t('voiceSpeed')), dots(m.speed)),
          h('small', { class: 'src' }, [m.need ? t('voiceNeeds', { mem: m.need }) : '', m.size ? t('voiceFile', { size: m.size }) : '', m.langs === 'en' ? t('voiceEnglishOnly') : '', m.note ? t(m.note as 'voiceNoteBest') : ''].filter(Boolean).join(' · '))))));
      own.value = cur && !p.models.some((m) => m.id === cur) ? cur : '';
    };
    const drawService = () => {
      const p = P(); keyLink.href = p.keyUrl; keyLink.hidden = !p.keyUrl; key.placeholder = p.keyless ? t('voiceKeyOptional') : t('apiKey');
      base.value = cfg.base; base.placeholder = p.base || 'https://…/v1'; baseRow.hidden = !(cfg.provider === 'custom' || cfg.provider === 'local' || cfg.provider === 'whispercpp');
      localHint.hidden = !(cfg.provider === 'local' || cfg.provider === 'whispercpp'); localHint.textContent = cfg.provider === 'whispercpp' ? t('voiceCppHint') : t('voiceLocalHint');
      ownRow.hidden = cfg.provider === 'whispercpp'; drawModels();
    };
    const localHint = h('p', { class: 'hint' }); const ownRow = h('div', { class: 'row' }, h('span', null, t('voiceOtherModel')), own);
    const langSel = (val: string, none: string, f: (v: string) => void) => h('select', { class: 'select', onchange: (e: Event) => f((e.target as HTMLSelectElement).value) }, h('option', { value: none === 'auto' ? 'auto' : '', selected: !val || val === 'auto' }, none === 'auto' ? t('scr_detect') : t('voiceNoTranslate')), ...SCREEN_LANGS.map(([c, l]) => h('option', { value: c, selected: val === c }, l)));
    const status = h('p', { class: 'hint', dir: 'auto' }); const bar = h('div', { class: 'task-bar thin', hidden: true }, h('i', { style: { width: '0%' } }));
    const go = h('button', { type: 'button', class: 'btn primary' }, icon('mic'), t('voiceStart')) as HTMLButtonElement;
    const outs = h('div', { class: 'row-actions wrap' });
    sh.body.append(h('p', { class: 'hint' }, t('voiceHint')),
      h('div', { class: 'row' }, h('span', null, t('voiceService')), prov), localHint, baseRow, keyRow, h('h4', null, t('voiceModel')), models, ownRow,
      h('div', { class: 'row' }, h('span', null, t('voiceSpoken')), langSel(cfg.lang, 'auto', (v) => { cfg.lang = v; save(); })),
      h('div', { class: 'row' }, h('span', null, t('voiceTranslate')), langSel(getPrefs().voiceTo, '', (v) => updatePrefs({ voiceTo: v }))),
      bar, status, outs);
    drawService(); sh.actions.append(go);
    go.onclick = async () => {
      if (voiceRun) { voiceRun.stop = true; return; }
      if (!cfg.key && !V.VOICE_PRESETS[cfg.provider].keyless) { status.textContent = t('voiceNeedKey'); key.focus(); return; }
      const packs = await import('../packs'); if (packs.packsHere() && !(await packs.ensurePacks(['ffmpeg'], t('packWhyVoice')))) return;
      const run = { stop: false }; voiceRun = run; go.replaceChildren(icon('close'), t('cancel')); bar.hidden = false; outs.replaceChildren();
      const id = 'voice'; const name = t('voiceTrackName');
      const tr: SubTrack = { id, name, lang: cfg.lang !== 'auto' ? cfg.lang : undefined, cues: [], fmt: 'srt' }; const prev = tracks.find((x) => x.id === id); tracks = [...tracks.filter((x) => x.id !== id), tr];
      // (A run that does not finish: its empty track taken away again, an earlier finished one put back.)
      const undo = () => { if (current === tr) return; tracks = [...tracks.filter((x) => x !== tr), ...(prev ? [prev] : [])]; window.dispatchEvent(new CustomEvent('kt-subslots')); };
      try {
        const source = src.localPath ?? src.url; const dur = Number.isFinite(video.duration) ? video.duration : 0; if (!dur) throw new Error(t('voiceNoLength'));
        const cues = await V.transcribe(source, dur, cfg, (done, total, phase) => { (bar.firstChild as HTMLElement).style.width = `${Math.round((done / total) * 100)}%`; status.textContent = t(phase === 'audio' ? 'voiceAudio' : 'voiceListening', { n: localDigits(Math.min(total, done + 1)), total: localDigits(total) }); }, () => run.stop || c.gone());
        if (run.stop) { status.textContent = t('cancelled'); undo(); return; }
        tr.cues = cues; byHand(); await useTrack(tr);
        status.textContent = t('voiceDone', { n: localDigits(cues.length) }); flashText(t('voiceDone', { n: localDigits(cues.length) }));
        const rtl = /^(ar|fa|ur|he)/.test(cfg.lang) || cues.some((c) => /[\u0600-\u06FF]/.test(c.text));
        const { saveText } = await import('../native'); const stem = src.name.replace(/\.[^.]+$/, '');
        outs.append(h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const pth = await saveText(`${stem}.ass`, V.toAss(tr.cues, stem, rtl)); if (pth) toast(t('savedTo', { path: pth })); } }, icon('download'), t('voiceSaveAss')),
          h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const pth = await saveText(`${stem}.srt`, V.toSrt(tr.cues)); if (pth) toast(t('savedTo', { path: pth })); } }, icon('download'), t('voiceSaveSrt')));
        const to = getPrefs().voiceTo; if (to && cues.length) { const st2 = h('p', { class: 'hint', dir: 'auto' }); outs.after(st2); await translateTrack(tr, to, false, st2); }
      } catch (e) { undo(); const m = String((e as Error).message ?? e); status.textContent = m === 'voice-key' ? t('voiceBadKey') : m === 'ffmpeg-missing' ? t('voiceNoFfmpeg') : m; }
      finally { voiceRun = null; go.replaceChildren(icon('mic'), t('voiceStart')); bar.hidden = true; }
    };
  }
  /** (S5) A phone's «Find subtitles»: the search inside the Subtitles menu (pc/subSearch.ts, the computer panel's own) —
   *  the show's title, season and episode, every source at once, the results ranked with their match to this video —,
   *  a tap loads one; «Back» returns to the tracks. */
  async function findInMenu(sh: { close(): void; body: HTMLElement }): Promise<void> {
    const [SS, stream] = await Promise.all([import('./pc/subSearch'), streamNow()]); if (c.gone() || !sh.body.isConnected) return;
    const host = { searchAsk: searchAskNow, stream, loadFiles: async (files: { name: string; bytes: Uint8Array }[], lang?: string, exact?: boolean) => { const ok = await loadPicked(files, lang, exact); if (ok) sh.close(); return ok; } } as unknown as import('./pc/subPanel').SubPanelHost;
    const back = h('button', { type: 'button', class: 'btn text small kt-find-back', onclick: () => { void subsSheet(); } }, icon('chevronLeft'), t('subTabTracks'));
    sh.body.replaceChildren(h('div', { class: 'kt-find' }, h('div', { class: 'kt-find-head' }, back, h('h4', { class: 'kt-subhead' }, t('subsAddFind'))), SS.searchSection(host))); sh.body.scrollTop = 0;
    sh.body.querySelector<HTMLInputElement>('.pcx-pop-search-in')?.focus({ preventScroll: true });
  }


  /** «Find subtitles automatically» (../subs/auto; off unless turned on): when the video has none of its own in the
   *  user's languages after a few seconds and the pack gave none, the installed sources asked in the background; the
   *  best applied only when confident (a toast says so, with «Change»), else the subtitles button shows how many were
   *  found; never over a subtitle the user chose; nothing applied once the player has closed. */
  let autoState: { state: 'looking' | 'done' | 'failed'; res?: import('../subs/auto').AutoResult } | null = null;
  const subsBtn = () => root.querySelector<HTMLElement>('.kt-top button[data-icon="subtitles"]');
  async function autoSubs(again = false) {
    await packRun?.catch(() => undefined); // (the show's subtitle pack first: what it loaded is not replaced)
    const A = await import('../subs/auto'); if (!A.autoOn() || c.gone() || packInfo?.file || (autoState?.state === 'looking')) return;
    const langs = getSettings().subLangs ?? []; const mine = () => chosenByHand || offNow() || (!!current && !ownTracks.has(current.id));
    // (The video has subtitles of its own: nothing searched by itself — the list offers «Get other subtitles», and when
    // none of them is in the user's languages, one quiet question, unless declined for this show.)
    const own = ownLangs();
    if (own.count) { if (!own.langs.some((l) => langs.includes(l)) && !again) void askOther(); return; }
    if (mine()) return;
    if (!(await A.networkAllows())) return;
    await runAuto(true);
  }
  /** The languages of the video's own subtitles (mpv's tracks in the file, or the ones read here). */
  function ownLangs(): { count: number; langs: string[] } {
    const inFile = mpv ? mpv.tracks().filter((x) => x.type === 'sub' && !x.external) : [];
    const mine = tracks.filter((x) => ownTracks.has(x.id));
    const fromMpv = inFile.map((x) => { const l = (x.lang ?? '').toLowerCase(); return Object.entries(ISO3).find(([k, v]) => k === l || v.split(',').includes(l))?.[0] ?? l.slice(0, 2); });
    return { count: inFile.length + mine.length, langs: [...fromMpv, ...mine.map((x) => langOfTrack(x) ?? '')].filter(Boolean) };
  }
  /** The search itself (by itself, or asked for): `apply` — the best applied when confident. */
  async function runAuto(apply: boolean): Promise<void> {
    const A = await import('../subs/auto'); const mine = () => chosenByHand || offNow() || (!!current && !ownTracks.has(current.id));
    const { parseFilename } = await import('../anime/anitomy'); const m = src.task?.meta ?? src.meta; const parsed = parseFilename(src.name);
    autoState = { state: 'looking' }; refreshAuto();
    const res = await A.autoFind({ title: m?.title ?? parsed.title ?? '', year: m?.title ? undefined : parsed.year, anilistId: m?.anilistId, imdbId: m?.imdbId, season: m?.season ?? parsed.season, episode: m?.episode ?? parsed.episode, videoName: (m as { filename?: string } | undefined)?.filename ?? (src.localPath ?? src.name).split(/[\\/]/).pop(), videoSize: (m as { videoSize?: number } | undefined)?.videoSize, duration: video.duration > 0 ? video.duration : undefined, file: fileNow(), stop: () => c.gone() || (apply && mine()) });
    if (c.gone()) return;
    autoState = { state: !res.cands.length && res.errors.length && res.errors.length >= res.sources ? 'failed' : 'done', res }; refreshAuto();
    if (apply && !res.applied && !mine()) autoNotice(res);
    if (!apply || !res.applied || mine()) return;
    const tr = await addTrackFromBytes(res.applied.file.name, res.applied.file.bytes, res.applied.r.language); if (!tr || c.gone() || mine()) return;
    if (res.applied.r.exact) autoSynced.add(tr.id);   // (made for this very file: its times are right as they are)
    await useTrack(tr); autoTrack = tr.id;
    const s = await showMeta(); if (s.key) (await import('../subs/search')).rememberApplied(s.key, m?.season ?? parsed.season, m?.episode ?? parsed.episode, res.applied.r);
    // (Which one, briefly: its language and its source — «Change» shows the others found.)
    if (document.querySelector('.kt-cast-find')) return;   // (a television is being picked: it would lie over the list)
    const L = res.applied.r.language; toast(t('subAutoFrom', { lang: langName(L) || (L ?? '?').toUpperCase(), site: res.applied.r.site }), 'info', 8000, { label: t('packGuessChange'), run: () => void subsSheet().then(() => document.querySelector('.sheet .kt-auto')?.scrollIntoView({ block: 'start' })) });
  }
  /** Said once per video when the search by itself applied nothing: no source installed (with «Get them»), every source
   *  failed (why, in plain words), nothing found, or nothing sure among what was found (with «Show»). */
  function autoNotice(res: import('../subs/auto').AutoResult): void {
    const SAID = 'kt.tmp.subAutoSaid'; const id = (src.localPath ?? src.url ?? src.name).slice(-300); let said: string[] = [];
    try { said = JSON.parse(sessionStorage.getItem(SAID) ?? '[]') as string[]; if (said.includes(id)) return; sessionStorage.setItem(SAID, JSON.stringify([...said, id].slice(-200))); } catch { /* */ }
    const show = { label: t('subAutoShow'), run: () => void subsSheet().then(() => document.querySelector('.sheet .kt-auto')?.scrollIntoView({ block: 'start' })) };
    if (!res.sources) toast(t('subAutoNoSourceNote'), 'info', 9000, { label: t('subAutoGetSources'), run: () => void import('../addons/need').then((N) => N.needAddon('subtitles', t('subAutoHint'), { start: true })) });
    else if (!res.cands.length && res.errors.length && res.errors.length >= res.sources) toast(t('subAutoFailed', { why: res.errors.slice(0, 2).join(' · ') }), 'error', 9000, show);
    else if (!res.cands.length) toast(t('subAutoNoneFound'), 'info', 6000);
    else toast(t('subAutoNoneSure', { n: localDigits(res.cands.length) }), 'info', 9000, show);
  }
  /** «No subtitle in your language — look for one?» on the subtitles button: once per episode; «Don't ask for this
   *  show» kept. */
  async function askOther(): Promise<void> {
    const s = await showMeta(); const NO = 'kt.subAutoNoAsk'; let no: string[] = []; try { no = JSON.parse(localStorage.getItem(NO) ?? '[]'); } catch { /* */ }
    if (c.gone() || (s.key && no.includes(s.key)) || root.querySelector('.kt-sub-offer')) return;
    const el = h('div', { class: 'kt-sub-offer', role: 'status' }, h('span', { class: 'grow' }, t('subAskOther')),
      h('button', { type: 'button', class: 'btn tonal small kt-offer-yes', onclick: () => { el.remove(); void runAuto(true).then(() => { if (!current || ownTracks.has(current.id)) void subsSheet().then(() => document.querySelector('.sheet .kt-auto')?.scrollIntoView({ block: 'start' })); }); } }, t('subAskYes')),
      h('button', { type: 'button', class: 'btn text small kt-offer-never', onclick: () => { el.remove(); if (s.key) { try { localStorage.setItem(NO, JSON.stringify([...no, s.key].slice(-300))); } catch { /* */ } } } }, t('subAskNever')),
      iconButton('close', t('close'), () => el.remove()));
    root.append(el); window.setTimeout(() => el.remove(), 20000);
  }
  let autoTrack = '';
  /** The switch turned on in the player: with no source installed the Subtitles add-on offered first; then this video
   *  searched at once when it has nothing of its own. */
  async function setAuto(on: boolean): Promise<void> {
    updatePrefs({ autoSubs: on }); if (!on) return;
    const S = await import('../subs/search');
    if (!(await S.subtitleSources()).length && !(await (await import('../addons/need')).needAddon('subtitles', t('subAutoHint')))) return;
    if (!c.gone() && !autoState) void autoSubs();
  }
  const onAutoOn = () => { if (!c.gone() && !autoState) void autoSubs(); }; window.addEventListener('kt-subauto', onAutoOn);
  /** The subtitles button's dot: how many were found when none was applied. */
  function refreshAuto(): void {
    const b = subsBtn(); if (!b) return; b.querySelector('.kt-dot')?.remove();
    const n = autoState?.state === 'done' && !autoState.res?.applied ? autoState.res?.cands.length ?? 0 : 0;
    if (n) b.append(h('span', { class: 'kt-dot', 'aria-label': t('subAutoN', { n: localDigits(n) }) }, localDigits(Math.min(n, 99))));
  }
  /** The subtitles list's «Found automatically» part: the wait, a plain failure with «Try again», and every candidate
   *  from every source (marked by source); one tap applies it (the user's choice). */
  function autoRows(close: () => void): HTMLElement | null {
    if (!autoState) return null; const box = h('div', { class: 'kt-auto' }, h('h4', null, t('subAutoTitle')));
    // (The sources that did not answer, each by name and why in plain words, with what it asks — a key, the site's check.)
    const failed = autoState.state !== 'looking' ? autoState.res?.failed ?? [] : [];
    if (failed.length) { const fx = h('div', { class: 'kt-auto-fails' }); void import('../subs/why').then((W) => fx.replaceChildren(...failed.map(({ a, e }) => { const fix = W.fixFor(e, a, () => { close(); autoState = null; void autoSubs(true); }); return h('div', { class: 'kt-auto-fail row', dataset: { id: a.id } }, h('small', { class: 'src grow', dir: 'auto' }, W.plainWhy(e, a.name)), fix ? h('button', { type: 'button', class: 'btn text small kt-auto-fix', onclick: () => { close(); fix.run(); } }, fix.label) : null); }))); queueMicrotask(() => box.append(fx)); }
    if (autoState.state === 'looking') box.append(h('p', { class: 'src kt-auto-wait' }, h('span', { class: 'spinner tiny' }), ' ', t('subAutoLooking')));
    else if (autoState.state === 'failed') box.append(h('p', { class: 'src kt-auto-fail' }, t('subAutoFailed', { why: autoState.res?.errors.join(' · ') ?? '' })), h('button', { type: 'button', class: 'btn tonal small kt-auto-retry', onclick: () => { close(); autoState = null; void autoSubs(true); } }, icon('refresh'), t('subsTryAgain')));
    else {
      const res = autoState.res!; if (!res.cands.length) { box.append(h('p', { class: 'src' }, t('noResults'))); return box; }
      box.append(...res.cands.slice(0, 30).map((x) => h('button', { type: 'button', class: 'dest-row kt-auto-row' + (res.applied?.r === x.r ? ' on' : ''), onclick: async () => {
        close(); try { const { fetchResult } = await import('../subs/findSheet'); const fs = await fetchResult(x.r, res.query!); const f = fs[0]; if (!f) return; const tr = await addTrackFromBytes(f.name, f.bytes, x.r.language); if (tr) { if (x.r.exact) autoSynced.add(tr.id); byHand(); showChose(tr); await useTrack(tr); toast(t('subsLoaded', { name: tr.name })); } } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
      } }, h('span', { class: 'lang-badge' }, (x.r.language ?? '?').toUpperCase()), h('span', { class: 'grow' }, h('span', { class: 'name', dir: 'auto' }, x.r.title), h('small', { class: 'src' }, ...(x.r.exact ? [h('span', { class: 'kt-exact exact' }, t('subsExactFile'))] : []), [x.r.site, x.pack ? t('subsBadgeSeason') : '', res.applied?.r === x.r ? t('subAutoApplied') : ''].filter(Boolean).join(' · '))))));
    }
    return box;
  }
  return {
    /** (0.26.7) The window listeners let go when the player closes (a closed player is never kept alive by them). */
    dispose(): void { window.removeEventListener('kt-fetched-subs', onFetchedSubs); window.removeEventListener('kt-subsprefs', onSubsPrefs); window.removeEventListener('kt-subauto', onAutoOn); window.clearTimeout(secondTimer); window.clearTimeout(seasonTimer); pop?.dispose(); pop = null; liftWatch.disconnect(); window.removeEventListener('kt-fonts-ready', onFontsReady); releaseOnline?.(); releaseOnline = null; stopRetry?.(); stopRetry = null; },
    get tracks() { return tracks; }, get current() { return current; }, get secondary() { return secondary; }, get ass() { return ass; }, get packFonts() { return packFonts; }, get fontReport() { return fontReport; }, fontCtx: () => fontCtx(current),
    get subDelay() { return subDelay; }, set subDelay(v: number) { subDelay = v; }, get subScale() { return subScale; }, speedNow, setTiming,
    /** The remembered timing at the start: put back at once only when it names no subtitle (an older memory). */
    restoreTiming() { if (saved && (saved.on === undefined || saved.on.startsWith('mpv:') || sameSubTrack(saved.on, current))) { timingFor(current); applyTiming(); } else if (mpv && subDelay) applyTiming(); },
    /** A subtitle is on (the page's lines, or mpv's own track). */
    subOn: (): boolean => !!(current ?? secondary)?.cues.length || (mpv?.sid() ?? 0) > 0,
    drawSubs, applySubStyle, nudgeSub, subLine, plain, cycleSub, prevSub, liveKey, toggleSubs, subsSheet, autoSubs, dropFontUrls, pickLike,
    /** Everything the subtitles hold let go (the player's close). */
    free() { ass?.free(); dropFontUrls(); if (packInfo || packTracks.size) void import('./subPacks').then((m) => m.forgetZips()).catch(() => undefined); for (const u of packFonts) URL.revokeObjectURL(u); packFonts = []; for (const x of torrentFonts ?? []) URL.revokeObjectURL(x.ref.slice(4)); torrentFonts = null; void import('./embedded').then((E) => E.dropAttached(src.localPath ?? src.url)); },
  };
}
