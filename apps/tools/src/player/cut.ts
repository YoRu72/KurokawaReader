// A/B → a clip: fast (stream copy from the keyframe before A) or exact (re-encoded); the subtitles left out, burnt
// in — the loaded track written out shifted to the clip's start, the video's own fonts dumped beside it, and
// ffmpeg's `subtitles=` filter (libass) drawing them — or kept as a track of their own in an MKV, their fonts attached;
// the result lands in Movies/KUROKAWACLIPS on a phone, the download folder on a computer. The argument lists are
// built by clipArgs (pure, checked by the tests).
import { h, toast, pickButton, icon } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { ktPlugin, nativePlatform } from '../native';
import { getPrefs, updatePrefs } from './prefs';
import { getSettings } from '../settings';
import { cuesToSrt, parseCues, type Cue } from './subs';
import type { PlayerSource } from './player';
import { clipArgs, clipOutExt, pictureSub, cuesToStyledAss, clipStreams, decideClip, keyframeArgs, keyframeAt as keyframeAtCrc, keyframeFromCrc, subTrackArgs, subMovArgs, escFilterPath, probeFromFfmpegLog, clipAss, clipCues, clipSubText, assFontsUsed, pickFonts, assInStyle, type ClipPlan, type ClipBox, type ClipTarget, type SubStyle, type SecondLook } from './clipArgs';
import { openMenu } from './menu/host';
import { zoomWindow, fracOf, timeAt, thumbTimes, openingEnding, fillThumbs, type ThumbAt, type Win } from './cutTimeline';
import { keptLength } from './clipArgs';

export interface CutJob { src: PlayerSource; a: number; b: number; /** «Clip the last seconds»: made at once with these choices (the sheet shows its progress). */ auto?: { burn: boolean }; /** Opened for a GIF (Ctrl+Shift+G, another player's GIF key). */ kind?: 'gif'; /** This file's segments (the A|B marker's): picked here, and the one being trimmed kept up to date. */ segments?: { id: string; a: number; b: number; name?: string }[]; segId?: string; saveSeg?(id: string, a: number, b: number): void; duration: number; /** The sound track being listened to (its number among the file's sound tracks). */ audioIndex?: number; subtitle?: { name: string; lang?: string; ass?: string; cues: Cue[]; delay: number; /** How the player draws it (player.ts subLookNow): the viewer's whole subtitle style; and the page's second line shown with it. */ style?: SubStyle; second?: SecondLook }; video: HTMLVideoElement; fps?: number; setRange?(a: number, b: number): void; /** «A/B trimming»: the sheet closed, the player's floating A/B shown (its A and B kept). */ abTrim?(): void; /** The file's own subtitle track shown by mpv (its number among the file's subtitle streams), kept as a track when asked. */ embeddedSub?: { index: number; name: string; codec?: string }; /** The style mpv draws that track in (burnt in as seen). */ ownStyle?: SubStyle; /** This file's skip parts (the Opening and Ending buttons). */ skips?: { kind: string; a: number; b: number }[]; /** The seek bar's preview pictures, when made. */ thumbAt?: ThumbAt }
type FfProgress = { id: string; time: number; size?: number; speed?: number; done?: boolean; error?: string };
type Bridge = { ffmpeg(o: { id: string; args: string[]; cwd?: string }): Promise<{ code: number; log: string }>; ffmpegCancel(id: string): Promise<void>; ffprobe(path: string): Promise<unknown>; writeTemp(name: string, text: string): Promise<string>; writeTempBytes?(o: { name: string; b64: string; sub?: string }): Promise<string>; onFfmpegProgress(cb: (p: FfProgress) => void): () => void; ffmpegAvailable(): Promise<{ ok: boolean; path?: string; why?: string }> };
type Plugin = { ffmpeg(o: { id: string; args: string[] }): Promise<{ code: number; log: string }>; ffmpegCancel(o: { id: string }): Promise<void>; ffprobe(o: { path: string }): Promise<{ json: string }>; writeTemp(o: { name: string; text: string }): Promise<{ path: string }>; writeTempBytes?(o: { name: string; b64: string; sub?: string }): Promise<{ path: string }>; clipsDir(): Promise<{ dir: string }>; addListener(ev: 'ffmpegProgress', fn: (p: FfProgress) => void): Promise<{ remove(): void }> };
const desk = (): Bridge | null => { const d = window.kurokawaTools as unknown as Bridge | undefined; return d?.ffmpeg ? d : null; };
const plug = (): Plugin | null => { const p = ktPlugin() as unknown as Plugin | null; return p?.ffmpeg ? p : null; };
export const canCut = (): boolean => !!(desk() || plug());
const fmt = (s: number) => { const h0 = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return `${String(h0).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.toFixed(3).padStart(6, '0')}`; };

export async function cutClipSheet(job: CutJob): Promise<void> {
  const sh = openMenu(t('cutClip'));
  if (!canCut()) { sh.body.append(h('p', { class: 'hint' }, t('cutUnavailable'))); return; }
  const input = job.src.localPath ?? job.src.url; const isLocal = !!job.src.localPath || /^https?:\/\/127\.0\.0\.1/.test(job.src.url);
  if (!isLocal) sh.body.append(h('p', { class: 'hint' }, t('cutRemoteNote')));
  let a = job.a, b = job.b; let mode: 'fast' | 'exact' = 'fast'; /* (CUT1: burnt — the A/B strip's «Clips: with subtitles» and this sheet's own switch, remembered — whenever a subtitle can be burnt: a loaded one, or the file's own text track shown by mpv.) */ const canBurn = !!job.subtitle || (!!job.embeddedSub && !pictureSub(job.embeddedSub.codec)); let burn = (job.auto ? job.auto.burn : !!getPrefs().clipSubs) && canBurn; let keepTrack = false; if (burn) mode = 'exact'; const hasSubs = !!job.subtitle || !!job.embeddedSub; let res: '' | '1080' | '720' | '480' = ''; let codec: 'h264' | 'hevc' = 'h264'; let quality = 23;
  // another player's clip sheet: what comes out (a video, its sound, a GIF), the sound kept or not.
  let kind: 'video' | 'audio' | 'gif' = job.kind ?? 'video'; /* (CHAP1: the part kept, or the video kept without it — or without both its Opening and Ending.) */ let outcome: 'keep' | 'remove' | 'both' = 'keep'; let mute = false; let gifWidth = 480; let gifFps = 12;
  const D = job.duration || job.video.duration || Math.max(b, 1); const frame = 1 / (job.fps || 30);
  let segId = job.segId;
  const clamp = () => { a = Math.max(0, Math.min(a, D)); b = Math.max(0, Math.min(b, D)); if (b - a < 0.1) b = Math.min(D, a + 0.1); job.setRange?.(a, b); if (segId) job.saveSeg?.(segId, a, b); };
  const parse = (v: string) => { const s2 = v.trim().split(':').map(Number); return s2.length === 3 ? s2[0] * 3600 + s2[1] * 60 + s2[2] : s2.length === 2 ? s2[0] * 60 + s2[1] : Number(s2[0]) || 0; };
  // The range on a strip of its own: A and B dragged, the stretch between them coloured, its length in a badge.
  const thumbs = h('div', { class: 'cut-thumbs', 'aria-hidden': 'true' });
  const track = h('div', { class: 'cut-track cut-tl', dir: 'ltr' }, thumbs, h('i', { class: 'cut-range' }), h('b', { class: 'cut-h a', tabindex: '0', 'aria-label': 'A' }, 'A'), h('b', { class: 'cut-h b', tabindex: '0', 'aria-label': 'B' }, 'B'));
  const badge = h('span', { class: 'cut-badge', dir: 'ltr' });
  const aIn = h('input', { type: 'text', dir: 'ltr', class: 'cut-time', onchange: () => { a = parse(aIn.value); clamp(); rezoom(); paint(); show(a); } }) as HTMLInputElement;
  const bIn = h('input', { type: 'text', dir: 'ltr', class: 'cut-time', onchange: () => { b = parse(bIn.value); clamp(); rezoom(); paint(); show(b); } }) as HTMLInputElement;
  // (CHAP1: the timeline zoomed around A and B — or the whole video —, the video's pictures along it; the window
  // follows A and B when they leave it, never while a handle is held.)
  let whole = false; let win: Win = zoomWindow(a, b, D); let stopThumbs = () => {}; let holding = false;
  const winL = h('span', { class: 'cut-win-t', dir: 'ltr' }); const winR = h('span', { class: 'cut-win-t', dir: 'ltr' });
  const rezoom = () => {
    win = zoomWindow(a, b, D, whole); stopThumbs(); const n = Math.max(4, Math.min(12, Math.round((track.clientWidth || 360) / 64)));
    const cells = Array.from({ length: n }, () => h('i', { class: 'cut-thumb' })); thumbs.replaceChildren(...cells);
    stopThumbs = fillThumbs(cells, thumbTimes(win, n), { at: job.thumbAt, src: nativePlatform() === 'android' ? undefined : job.video.currentSrc || undefined }); // (Android: mpv alone decodes — the preview sheets' pictures or none)
    winL.textContent = fmt(win.w0).replace(/^00:/, ''); winR.textContent = fmt(win.w1).replace(/^00:/, '');
  };
  const paint = () => { if (!holding && (a < win.w0 || b > win.w1)) rezoom(); const pa = fracOf(a, win) * 100, pb = fracOf(b, win) * 100; (track.querySelector('.cut-range') as HTMLElement).style.cssText = `left:${pa}%;width:${Math.max(0, pb - pa)}%`; (track.querySelector('.cut-h.a') as HTMLElement).style.left = `${pa}%`; (track.querySelector('.cut-h.b') as HTMLElement).style.left = `${pb}%`; aIn.value = fmt(a); bIn.value = fmt(b); badge.textContent = `${fmt(b - a).replace(/^00:/, '')}`; };
  /** The player behind the sheet shows the frame at a time (paused there). */
  const show = (tm: number) => { try { job.video.pause(); job.video.currentTime = tm; } catch { /* not seekable */ } };
  for (const which of ['a', 'b'] as const) {
    const el = track.querySelector(`.cut-h.${which}`) as HTMLElement;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); const r = track.getBoundingClientRect();
      const mv = (ev: PointerEvent) => { const v = timeAt((ev.clientX - r.left) / r.width, win); holding = true; if (which === 'a') a = Math.min(v, b - 0.1); else b = Math.max(v, a + 0.1); clamp(); paint(); show(which === 'a' ? a : b); };
      const up = () => { holding = false; rezoom(); paint(); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); });
    el.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); nudge(which, d * (e.shiftKey ? 1 : frame)); });
  }
  const nudge = (which: 'a' | 'b', d: number) => { if (which === 'a') a += d; else b += d; clamp(); paint(); show(which === 'a' ? a : b); };
  const endRow = (which: 'a' | 'b', input: HTMLInputElement) => h('div', { class: 'cut-end' }, h('b', { class: `cut-tag ${which}` }, which.toUpperCase()), input,
    h('div', { class: 'cut-nudges', dir: 'ltr' }, ...([[-1, '−1s'], [-frame, '−1f'], [frame, '+1f'], [1, '+1s']] as [number, string][]).map(([d, l]) => h('button', { type: 'button', class: 'chip small', onclick: () => nudge(which, d) }, l)),
      h('button', { type: 'button', class: 'chip small', dir: 'auto', title: t('cutSetNow'), onclick: () => { const now = job.video.currentTime; if (which === 'a') a = now; else b = now; clamp(); paint(); } }, which === 'a' ? t('framePointA') : t('framePointB')),
      h('button', { type: 'button', class: 'chip small', title: t('cutShow'), onclick: () => show(which === 'a' ? a : b) }, '▶')));
  const preview = h('button', { type: 'button', class: 'btn tonal small', onclick: () => { job.setRange?.(a, b); show(a); void job.video.play().catch(() => undefined); sh.close(); toast(t('cutPreviewing')); } }, icon('play'), t('cutPreview'));
  // (The file's segments as chips: one tapped is the range trimmed — and kept trimmed in the list.)
  const segRow = job.segments?.length ? h('div', { class: 'chips cut-segs', role: 'group', 'aria-label': t('abSegments') }, ...job.segments.map((sg, i) => h('button', { type: 'button', class: 'chip' + (sg.id === segId ? ' on' : ''), 'aria-pressed': String(sg.id === segId), 'data-seg': sg.id, onclick: (e: Event) => { segId = sg.id; a = sg.a; b = sg.b; job.setRange?.(a, b); paint(); show(a); (e.currentTarget as HTMLElement).parentElement!.querySelectorAll('.chip').forEach((c) => { c.classList.toggle('on', c === e.currentTarget); c.setAttribute('aria-pressed', String(c === e.currentTarget)); }); } }, sg.name || t('abSegN', { n: localDigits(i + 1) })))) : null;
  const oe = openingEnding(job.skips);
  const setRange = (r: [number, number]) => { a = r[0]; b = r[1]; clamp(); rezoom(); paint(); show(a); };
  const oeBtn = (r: [number, number] | undefined, label: string, none: string, act: string) => h('button', { type: 'button', class: 'chip', 'data-act': act, disabled: !r, title: r ? `${fmt(r[0])} – ${fmt(r[1])}` : none, onclick: () => r && setRange(r) }, icon(act === 'op' ? 'skipFwd' : 'chapters'), label);
  const zoomChip = h('button', { type: 'button', class: 'chip small', 'data-act': 'whole', 'aria-pressed': 'false', onclick: () => { whole = !whole; zoomChip.setAttribute('aria-pressed', String(whole)); zoomChip.classList.toggle('on', whole); rezoom(); paint(); } }, t('cutWhole'));
  const oeRow = h('div', { class: 'chips cut-oe', role: 'group' }, oeBtn(oe.op, t('cutOpening'), t('cutNoOpening'), 'op'), oeBtn(oe.ed, t('cutEnding'), t('cutNoEnding'), 'ed'), h('span', { class: 'grow' }), zoomChip);
  if (segRow) sh.body.append(segRow);
  sh.body.append(oeRow, h('div', { class: 'cut-head' }, track, h('div', { class: 'cut-win', dir: 'ltr' }, winL, winR), h('div', { class: 'row' }, h('span', null, t('cutLength')), badge)), endRow('a', aIn), endRow('b', bIn), h('div', { class: 'row-actions' }, preview),
    ...(job.abTrim ? [h('button', { type: 'button', class: 'btn tonal cut-abtrim', 'data-act': 'ab-trim', onclick: () => { sh.close(); job.abTrim!(); } }, icon('frameAb'), t('cutAbTrim'))] : []));
  const modePick = pickButton(t('cutMode'), [['fast', t('cutFast')], ['exact', t('cutExact')]], mode, (v) => { mode = v; if (v === 'fast' && burn) setBurn(false); draw(); }, t('close'));
  // What the clip is for: to share — an MP4 that plays in any app (H.264 and AAC; another format converted, said so) —,
  // or the video's own format (MP4, or MKV; every sound track when asked; the subtitle kept as a track).
  let target: ClipTarget = getPrefs().clipTarget === 'original' ? 'original' : 'share'; let box: ClipBox = 'mp4'; let keepAll = false;
  const targetPick = pickButton(t('cutTarget'), [['share', t('cutTargetShare')], ['original', t('cutTargetOriginal')]], target, (v) => { target = v; updatePrefs({ clipTarget: v }); draw(); }, t('close'));
  const picOnly = !job.subtitle && pictureSub(job.embeddedSub?.codec);
  const boxPick = pickButton(t('cutSubsBox'), [['mp4', 'MP4'], ['mkv', 'MKV']], box, (v) => { box = v; draw(); }, t('close'));
  // Burn subtitles: a switch of its own on the sheet. On → the words are drawn into the picture (exact mode, said so);
  // with no subtitle shown in the player it says to choose one.
  const burnBox = h('input', { type: 'checkbox', role: 'switch', checked: burn, disabled: !canBurn, 'aria-describedby': 'cut-burn-hint', onchange: () => setBurn(burnBox.checked) }) as HTMLInputElement;
  function setBurn(on: boolean) { burn = on && canBurn; burnBox.checked = burn; updatePrefs({ clipSubs: burn }); window.dispatchEvent(new Event('kt-subsprefs')); if (burn && mode !== 'exact') { mode = 'exact'; modePick.setValue('exact'); } draw(); }
  const burnHint = () => !hasSubs ? t('cutNoSubtitle') : !canBurn ? t('cutSubsPictureMkv') : burn ? t('cutBurnOn', { name: job.subtitle?.name ?? job.embeddedSub?.name ?? '' }) : t('cutBurnOff');
  // (The player's own look — its font, size, colours and outline — kept on a plain subtitle, with that font's file carried along.)
  let styled = true; const styledBox = h('input', { type: 'checkbox', checked: true, disabled: !job.subtitle, onchange: () => { styled = styledBox.checked; } }) as HTMLInputElement;
  const opts = h('div', { class: 'cut-opts' });
  const burnRow = h('label', { class: 'row switch-row cut-burn' }, h('span', null, h('b', null, t('cutBurnSubs')), h('small', { class: 'src', id: 'cut-burn-hint', dir: 'auto' })), burnBox);
  const draw = () => {
    (burnRow.querySelector('small') as HTMLElement).textContent = burnHint(); burnRow.classList.toggle('disabled', !canBurn || kind !== 'video'); burnBox.disabled = !canBurn || kind !== 'video';
    opts.replaceChildren(
      h('div', { class: 'row' }, h('span', null, t('cutKind')), pickButton(t('cutKind'), [['video', t('cutKindVideo')], ['audio', t('cutKindAudio')], ['gif', 'GIF']], kind, (v) => { kind = v; draw(); }, t('close'))),
      ...(kind === 'video' ? [
        h('div', { class: 'row' }, h('span', null, t('cutTarget'), h('small', { class: 'src' }, target === 'share' ? t('cutTargetShareHint') : t('cutTargetOriginalHint'))), targetPick),
        h('div', { class: 'row cut-outcome' }, h('span', null, t('cutOutcome'), h('small', { class: 'src' }, outcome === 'keep' ? '' : t('cutOutHint'))), pickButton(t('cutOutcome'), [['keep', t('cutOutKeep')], ['remove', t('cutOutRemove')], ...(oe.op && oe.ed ? [['both', t('cutOutBoth')] as ['both', string]] : [])] as ['keep' | 'remove' | 'both', string][], outcome, (v) => { outcome = v; draw(); }, t('close'))),
        ...(outcome === 'keep' ? [h('div', { class: 'row' }, h('span', null, t('cutMode'), h('small', { class: 'src' }, burn ? t('cutBurnExact') : mode === 'fast' ? t('cutFastHint') : t('cutExactHint'))), modePick)] : []),
        ...(target === 'original' ? [
          h('div', { class: 'row' }, h('span', null, t('cutSubsBox')), boxPick),
          h('label', { class: 'row switch-row' }, h('span', null, t('cutKeepAll')), h('input', { type: 'checkbox', checked: keepAll, onchange: (e: Event) => { keepAll = (e.target as HTMLInputElement).checked; } })),
          ...(hasSubs && !burn && outcome === 'keep' ? [h('label', { class: 'row switch-row' }, h('span', null, t('cutSubsSoft'), h('small', { class: 'src', dir: 'auto' }, picOnly ? t('cutSubsPictureMkv') : box === 'mp4' ? t('cutSubsSoftMp4Hint') : t('cutSubsSoftHint'))), h('input', { type: 'checkbox', checked: keepTrack, onchange: (e: Event) => { keepTrack = (e.target as HTMLInputElement).checked; } }))] : [])] : []),
        ...(burn && job.subtitle && !job.subtitle.ass ? [h('label', { class: 'row switch-row' }, h('span', null, t('cutBurnStyled'), h('small', { class: 'src' }, t('cutBurnStyledHint'))), styledBox)] : []),
        h('label', { class: 'row switch-row' }, h('span', null, t('cutMute')), h('input', { type: 'checkbox', checked: mute, onchange: (e: Event) => { mute = (e.target as HTMLInputElement).checked; } })),
        ...(mode === 'exact' || outcome !== 'keep' ? [h('div', { class: 'row' }, h('span', null, t('resolution')), pickButton(t('resolution'), [['', t('cutSourceRes')], ['1080', '1080p'], ['720', '720p'], ['480', '480p']], res, (v) => { res = v; }, t('close'))), ...(target === 'original' ? [h('div', { class: 'row' }, h('span', null, t('codec')), pickButton(t('codec'), [['h264', 'H.264'], ['hevc', 'HEVC']], codec, (v) => { codec = v; }, t('close')))] : []), h('div', { class: 'row' }, h('span', null, t('quality'), h('small', { class: 'src' }, t('qualityHint'))), h('input', { type: 'range', min: '16', max: '32', step: '1', value: String(quality), oninput: (e: Event) => { quality = Number((e.target as HTMLInputElement).value); } }))] : [])] : []),
      ...(kind === 'audio' ? [h('p', { class: 'hint' }, t('cutAudioHint'))] : []),
      ...(kind === 'gif' ? [h('div', { class: 'row' }, h('span', null, t('cutGifWidth')), pickButton(t('cutGifWidth'), [['320', '320'], ['480', '480'], ['640', '640'], ['800', '800']], String(gifWidth), (v) => { gifWidth = Number(v); }, t('close'))), h('div', { class: 'row' }, h('span', null, t('cutGifFps')), pickButton(t('cutGifFps'), [['8', '8'], ['12', '12'], ['15', '15'], ['24', '24']], String(gifFps), (v) => { gifFps = Number(v); }, t('close'))), h('p', { class: 'hint' }, t('cutGifHint'))] : []));
  };
  rezoom(); paint(); requestAnimationFrame(() => { if (track.isConnected) { rezoom(); paint(); } });
  draw(); sh.body.append(opts);
  const go = h('button', { type: 'button', class: 'btn primary', onclick: () => void run() }, icon('scroll'), t('cutExport')); sh.actions.append(burnRow, go); // (Burn subtitles: first-level, right above the cut button.)
  // (A computer's keys: Enter cuts — unless typing a time or on a button —; Escape closes, as every sheet.)
  sh.el.addEventListener('keydown', (e) => { const tg = e.target as HTMLElement; if (e.key === 'Enter' && !go.disabled && !(tg instanceof HTMLButtonElement) && !(tg instanceof HTMLInputElement && tg.type === 'text') && !(tg instanceof HTMLSelectElement)) { e.preventDefault(); go.click(); } });
  if (job.auto) queueMicrotask(() => void run());
  async function run() {
    if (!(b > a)) { toast(t('cutBadRange'), 'error'); return; }
    // (Removing: the whole video, re-encoded, with those stretches left out — clipArgs `remove`.)
    const cutOut: [number, number][] = kind === 'video' && outcome !== 'keep' ? (outcome === 'both' && oe.op && oe.ed ? [oe.op, oe.ed] : [[a, b]]) : [];
    const outName = cutOut.length ? ` cut ${cutOut.map(([x, y]) => `${fmt(x)}-${fmt(y)}`.replace(/[:.]/g, '')).join(' ')}` : '';
    if (!(await (await import('../packs')).ensurePacks(['ffmpeg'], t('packWhyClip')))) return;
    // (Only now: a declined pack prompt leaves the sheet with the range the user marked.)
    if (cutOut.length) { a = 0; b = D; }
    go.disabled = true; const bar = h('div', { class: 'task-bar big' }, h('i', { style: { width: '0%' } })); const line = h('p', { class: 'src', dir: 'auto' }, t('cutPreparing'));
    sh.body.replaceChildren(h('div', { class: 'extract-progress' }, h('span', null, t('cutExporting')), bar, line));
    // (Cancel while preparing stops the step in flight — each has its own id — and nothing after it starts.)
    const id = `cut-${Date.now()}`; let cancelled = false; let step = id;
    const live = () => { if (cancelled) throw new Error('cancelled'); };
    sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', onclick: () => { cancelled = true; for (const x of new Set([step, id])) void (desk() ? desk()!.ffmpegCancel(x) : plug()!.ffmpegCancel({ id: x })).catch(() => undefined); } }, t('cancel')));
    try {
      const d = desk(); const p = plug(); const android = !d;
      const outDir = d ? `${(getSettings().downloadDir || (await window.kurokawaTools!.defaultDir())).replace(/[\\/]$/, '')}` : (await p!.clipsDir()).dir;
      const base = job.src.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim();
      const ff = async (args: string[], sub: string) => { live(); step = `${id}-${sub}`; const r = await (d ? d.ffmpeg({ id: step, args }) : p!.ffmpeg({ id: step, args })); live(); return r; };
      const writeText = async (name: string, text: string) => (d ? await d.writeTemp(name, text) : (await p!.writeTemp({ name, text })).path);
      // The source's streams (a stream with headers cannot be probed: its choices are then tried in turn).
      let probe: unknown = (isLocal || !job.src.headers) ? await (d ? d.ffprobe(input).catch(() => null) : p!.ffprobe({ path: input }).then((r) => JSON.parse(r.json) as unknown).catch(() => null)) : null;
      // (No ffprobe — the computer's pack has none — or a stream with headers: ffmpeg's own words on the source.)
      if (!(probe as { streams?: unknown[] } | null)?.streams?.length) { const hd: string[] = []; if (job.src.headers) for (const [k, v] of Object.entries(job.src.headers)) hd.push('-headers', `${k}: ${v}\r\n`); probe = probeFromFfmpegLog((await ff(['-hide_banner', '-nostdin', ...hd, '-i', input], 'probe').catch(() => ({ code: -1, log: '' }))).log); }
      live(); const streams = probe ? clipStreams(probe) : undefined; const start0 = Number((probe as { format?: { start_time?: string } } | null)?.format?.start_time) || 0;
      if (kind === 'audio' && streams && !streams.some((s) => s.type === 'audio')) throw new Error(t('cutNoAudio'));
      const sub0 = burn ? (job.subtitle ? null : job.embeddedSub ?? null) : null;
      const soft = kind === 'video' && !burn && target === 'original' && keepTrack && hasSubs && !cutOut.length;
      // (A fast cut begins on the keyframe at or before A; the planner decides the rest — exact when that keyframe is
      // unknown or far, or the picture does not play everywhere; MKV when MP4 cannot hold the original streams.)
      let kf: { pts: number; dts: number } | null = null;
      if (kind === 'video' && mode === 'fast' && !burn && !cutOut.length) { step = `kf-${id}`; kf = await keyframeAt(input, a, job.src.headers, start0, step).catch(() => null); live(); }
      const audioTrack = job.audioIndex ?? 0;
      const dd = decideClip({ kind, mode: (burn && kind === 'video') || cutOut.length ? 'exact' : mode, box, a, b, keyframe: kf?.pts ?? null, streams, mute, picSub: soft && picOnly, target, audioTrack, keepAll, res });
      const from = dd.from; const len = b - from;
      const outExt = clipOutExt(kind, dd.box);
      const out = `${outDir}/${base}${outName || ` ${fmt(a).replace(/[:.]/g, '')}-${fmt(b).replace(/[:.]/g, '')}`}${burn && kind === 'video' ? ' sub' : soft ? ' subs' : ''}.${outExt}`;
      const plan: ClipPlan = { input, a, b, from, fromDts: dd.mode === 'fast' ? kf?.dts : undefined, out, kind, mode: dd.mode, subs: kind !== 'video' ? 'none' : burn ? 'burn' : soft ? 'soft' : 'none', mute, res, codec, quality, gifWidth, gifFps, android, headers: job.src.headers, box: dd.box, streams, target, audioTrack, keepAll, ...(cutOut.length ? { remove: cutOut } : {}) };
      /** Font files written beside the subtitle (in «fonts»), each with its path and type, for libass or to attach. */
      const writeFonts = async (fams: string[]): Promise<{ path: string; mime: string }[]> => {
        const outF: { path: string; mime: string }[] = []; if (!fams.length) return outF;
        const F = await import('./fonts'); const files = await F.fontFiles(fams); const { fontFileName } = await import('./fontFileName');
        for (const [fam, bytes] of Object.entries(files)) {
          let b64 = ''; for (let i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); b64 = btoa(b64);
          const otf = bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f; const name = `${fontFileName(fam)}.${otf ? 'otf' : 'ttf'}`;
          const path = d?.writeTempBytes ? await d.writeTempBytes({ name, b64, sub: 'fonts' }) : p?.writeTempBytes ? (await p.writeTempBytes({ name, b64, sub: 'fonts' })).path : '';
          if (path) outF.push({ path, mime: otf ? 'application/vnd.ms-opentype' : 'application/x-truetype-font' });
        }
        return outF;
      };
      const h0 = job.video.videoHeight || 720;
      if (kind === 'video' && (burn || soft)) {
        // The words for the clip: the loaded subtitle (on the player's clock), or the file's own text track read from a
        // minute before the clip to its end (subTrackArgs) — either cut to the clip, so nothing outlasts the picture.
        let text = ''; let isAss = false; let shift = 0;
        const own = !job.subtitle && job.embeddedSub && !pictureSub(job.embeddedSub.codec) ? job.embeddedSub : sub0;
        if (job.subtitle) { isAss = !!job.subtitle.ass; shift = -from + job.subtitle.delay; text = job.subtitle.ass ?? ''; }
        else if (own) {
          const codec0 = own.codec ?? streams?.filter((s) => s.type === 'subtitle')[own.index]?.codec ?? 'subrip'; isAss = /^(ass|ssa)$/.test(codec0);
          const f = await writeText(`clip-own.${isAss ? 'ass' : 'srt'}`, ''); line.textContent = t('cutPreparing');
          const r = await ff(subTrackArgs(input, own.index, codec0, from, b, f, job.src.headers), 'sub'); if (r.code !== 0) throw new Error(ffmpegReasonOf(r.log));
          const { readLocal } = await import('./files'); text = new TextDecoder().decode((await readLocal(f)) ?? new Uint8Array(0)); shift = -(from + start0);
        }
        const clipCuesNow = () => clipCues(job.subtitle && !isAss ? job.subtitle.cues : parseCues(text, isAss ? 'ass' : 'srt'), shift, len);
        // (Burnt in, as the viewer sees it: a loaded subtitle in the page's look with its second line, the file's own in
        // mpv's; a styled one as the ASS mode takes it. Kept as a track, a plain one in the look only in MKV.)
        const look = job.subtitle ? job.subtitle.style : job.ownStyle;
        const lookOn = !!look && (burn ? !job.subtitle || styled : soft && box === 'mkv' && !!job.subtitle && styled);
        const second = burn && lookOn && job.subtitle?.second ? { ...job.subtitle.second, cues: clipCues(job.subtitle.second.cues, shift, len) } : undefined;
        let assText = isAss ? (burn && look ? assInStyle(clipAss(text, shift, len), look) : clipAss(text, shift, len)) : cuesToStyledAss(clipCuesNow(), lookOn && look ? look : { font: '', size: 100, color: '#ffffff', outline: '#000000', outlineWidth: 2, bold: false, italic: false, pos: 100, background: 'none' }, h0, { w0: job.video.videoWidth || undefined, second });
        // The video's own fonts, dumped beside the subtitle; only those the clip's lines use are carried or handed to libass.
        const probe0 = await writeText('clip-probe.txt', ''); const fontsDir = probe0.replace(/[\\/][^\\/]*$/, '/fonts');
        const atts = (streams ?? []).filter((s) => s.type === 'attachment' && s.filename);
        const F = await import('./fonts'); const { readLocal } = await import('./files');
        const used = assFontsUsed(assText); const fileFams: { index: number; filename?: string; families?: string[] }[] = [];
        if (atts.length && isLocal) {
          const dumpArgs = ['-y', '-hide_banner', '-nostdin']; atts.forEach((s, i) => dumpArgs.push(`-dump_attachment:${s.index}`, `${fontsDir}/${s.filename!.replace(/[\\/]/g, '_') || `font${i}`}`)); dumpArgs.push('-i', input);
          line.textContent = t('cutDumpingFonts'); await ff(dumpArgs, 'fonts').catch(() => undefined); live();
          for (const s of atts) fileFams.push({ index: s.index, filename: s.filename, families: F.familyNames((await readLocal(`${fontsDir}/${s.filename!.replace(/[\\/]/g, '_')}`).catch(() => null)) ?? new Uint8Array(0)) });
        }
        const keep = pickFonts(used, fileFams); const have = new Set(fileFams.filter((f) => keep.includes(f.index)).flatMap((f) => f.families ?? []).map((x) => x.toLowerCase()));
        const wrote = await writeFonts(used.filter((u) => !have.has(u.toLowerCase())).concat(!isAss && lookOn && look?.font ? [look.font] : [])).catch(() => []);
        if (burn) {
          // (Always ASS for libass's `ass=` filter with complex shaping: with `subtitles=` and its simple shaping an
          // isolated alef or a final ba vanished. Any line whose font is not there drawn in the default font, Uthman
          // Taha Naskh — Latin lines too (PERF1).)
          try {
            for (const w of wrote) for (const f of F.familyNames((await readLocal(w.path).catch(() => null)) ?? new Uint8Array(0))) have.add(f);
            for (const f of fileFams) for (const x of f.families ?? []) have.add(x);
            // (One face per script — subFallback.ts: each line whose font is missing begun with its own, the rest in the
            // face of most lines; never a system font.)
            const SB = await import('./subFallback'); const st = SB.scriptTexts(assText);
            const arF = await SB.fallbackFile(st.ar || '\u0639\u0631\u0628\u064a'); const otF = await SB.fallbackFile(st.other || 'Latin'); const fb = st.ar.length > st.other.length ? arF : otF;
            const miss = used.filter((u) => ![...have].some((x) => x.toLowerCase() === u.toLowerCase()));
            const { assDefaultFont } = await import('../capture/clipPlan'); const fixed = assDefaultFont(SB.lineFaces(assText, miss, (a) => (a ? arF : otF).family), [...have, arF.family, otF.family], fb.family);
            if (fixed.changed.length || miss.length) {
              const FS = await import('./fontSources');
              for (const [name, bytes] of [[arF.name, arF.bytes], [otF.name, otF.bytes], [FS.LATIN_FILE, await FS.latinFileBytes()]].filter((x, i, l) => l.findIndex((y) => y[0] === x[0]) === i) as [string, Uint8Array][]) { let b64 = ''; for (let i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); if (d?.writeTempBytes) await d.writeTempBytes({ name, b64: btoa(b64), sub: 'fonts' }); else if (p?.writeTempBytes) await p.writeTempBytes({ name, b64: btoa(b64), sub: 'fonts' }); }
              assText = fixed.ass;
            }
          } catch { /* the fonts as they are then */ }
          const subPath = await writeText('clip.ass', (await import('./runAss')).autoBaseDir(assText));
          plan.burnFilter = `ass='${escFilterPath(subPath)}':fontsdir='${escFilterPath(fontsDir)}':shaping=complex`;
        } else if (picOnly && job.embeddedSub) { plan.softTrack = job.embeddedSub.index; plan.softTitle = job.embeddedSub.name; }
        else {
          // Kept as a track: the clip's own file (MP4: its text track made first, then copied with the picture).
          const w = clipSubText(isAss ? text : cuesToSrt(clipCuesNow().map((c) => ({ ...c, start: c.start - shift, end: c.end - shift }))), isAss, shift, len, dd.box);
          const f = await writeText(`clip-track.${w.ext}`, w.text);
          if (dd.box === 'mp4') { const m = f.replace(/\.[^.\\/]+$/, '-mov.mp4'); const r = await ff(subMovArgs(f, m), 'mov'); if (r.code !== 0) throw new Error(ffmpegReasonOf(r.log)); plan.softFile = m; } else plan.softFile = f;
          plan.softTitle = job.subtitle?.name ?? job.embeddedSub?.name; plan.softLang = job.subtitle?.lang;
          if (dd.box === 'mkv') { plan.keepFonts = keep; plan.attach = wrote; }
        }
      }
      const attempts = clipArgs(plan);
      // (A GIF on a computer whose shell has the app's own encoder: made by it — frames from ffmpeg, then the GIF —;
      // a stream with headers, and every other case, keep ffmpeg's palette path.)
      const ownGif = kind === 'gif' && d && typeof (window.kurokawaTools as unknown as { gif?: unknown } | undefined)?.gif === 'function' && !job.src.headers
        ? { input, out, a, b, gifFps, gifWidth, quality: 'balanced', loop: 0, subs: 'none', shape: 'original', srcW: job.video.videoWidth || 0, srcH: job.video.videoHeight || 0 } : undefined;
      // (From here the clip is cut in the background: the sheet closes, the progress is in a card and the
      // notifications, and it goes on wherever you go; a pop-up says when it is done — or why it is not.)
      const mime = kind === 'audio' ? 'audio/*' : kind === 'gif' ? 'image/gif' : 'video/*';
      const why = dd.why.includes('shareConvert') ? t('clipWhyShare') : dd.why.some((x) => x === 'keyUnknown' || x === 'keyFar') ? t('clipWhyKey') : dd.why.includes('mkvStreams') ? t('clipWhyMkv') : undefined;
      const { runClip } = await import('./clipJob');
      live(); sh.close();
      void runClip({ id, title: out.split(/[\\/]/).pop()!, out, mime, total: cutOut.length ? keptLength(b, cutOut) : len, attempts, from: dd.mode === 'fast' && from < a - 0.05 ? from : undefined, srcName: job.src.name, gif: ownGif, why, verify: { kind, len: cutOut.length ? keptLength(b, cutOut) : kind === 'video' ? len : b - a }, stream: !isLocal || /^https?:/i.test(input) });
      return;
    } catch (e) { const m = String((e as Error).message ?? e); sh.body.replaceChildren(h('p', { class: 'empty small' }, /cancel|stopped|255/i.test(m) ? t('cancelled') : m)); sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); void cutClipSheet(job); } }, t('back'))); }
  }
}
const ffmpegReasonOf = (log: string) => log.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(-2).join(' — ').slice(0, 300);


/** The last keyframe at or before `t` seconds (where a fast cut can begin), by ffmpeg copying the twelve seconds
 *  before it and listing its packets (framecrc: a packet with no «F=» flags is a keyframe). Null when unknown. */
export async function keyframeBefore(input: string, t: number, headers?: Record<string, string>, start0 = 0): Promise<number | null> { return (await keyframeAt(input, t, headers, start0))?.pts ?? null; }
/** …with its decoding time (the output-side start of a copy). */
export async function keyframeAt(input: string, t: number, headers?: Record<string, string>, start0 = 0, jobId = `kf-${Date.now()}`): Promise<{ pts: number; dts: number } | null> {
  const d = desk(); const p = plug(); if (!d && !p) return null;
  const name = `kf-${Date.now()}.txt`;
  const tmp = d ? await d.writeTemp(name, '') : (await p!.writeTemp({ name, text: '' })).path;
  const args = keyframeArgs(input, t, tmp, headers, start0);
  const r = d ? await d.ffmpeg({ id: jobId, args }) : await p!.ffmpeg({ id: jobId, args });
  if (r.code !== 0) return null;
  const { readLocal } = await import('./files'); const b = await readLocal(tmp); if (!b) return null;
  return keyframeAtCrc(new TextDecoder().decode(b), t, start0);
}
export { keyframeFromCrc };
