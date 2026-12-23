// Capture — the Editor (optional: only trimming and clipping need it). A computer: three columns — the episodes on the
// left, the viewer with its frame-step controls in the middle, the export panel on the right — and the timeline with
// the marked segments under the viewer. A phone: the viewer on top, the timeline, the segments, and the export panel
// in a bottom sheet. The web build: stills and grids only; the panel says what is missing.
// Viewer: play/pause, ±1 frame, ±1 s, ±10 s, the previous/next cut (from the scan), the time and frame number,
// «Pick frame» (a still added to the episode's results by the engine), the selected segment looped. Timeline: the scene
// map strip and a lane of segments — edges dragged (snapping to the cuts and to the subtitle lines' starts and ends),
// a segment dragged to move it, split at the playhead, deleted, renamed —, zoom, the keyboard on a computer. The
// segments are the ones the player's A|B marks (the same list, per file). GIF suggestions (the engine's smart GIF
// moments) appear in the lane as dashed segments to accept.
import { h, icon, iconButton, openSheet, toast, pickButton } from '../ui/dom';
import { t, formatBytes, getLang, countNum, countLabel, localDigits } from '../i18n';
import { captureIO, type ProbeInfo } from './io';
import { getLib, onLib, runEpisode, sectionRecipe, onRuns, jobOf, takeEditor, onEditorAsk } from './live';
import { findEp, episodesOnly, type LibEpisode } from './library';
import { fileSegs, setFileSegs, onSegs, segKey, splitSeg, deleteSeg, renameSeg, setEdge, moveSeg, replaceSeg, addSeg, snapTargets, neighbourCut, segTime, frameOf, segId, MIN_LEN, type Segment } from './segments';
import { gifControls, engineLine } from './gifControls';
import { DEFAULT_SPEC, specLook, fitSpec, outputsFor, subsFor, platform, probeOf, estimateFor, softNote, fastPossible, exportClips, keyframeFor, shaped, type ExportSpec, type ExportOutput } from './clipExport';
import { GIF_MAX, type ClipShape, type ClipRes, type ClipQuality, type ClipSubsMode } from './clipPlan';
import { timeLabel, type CaptureJob } from './job';
import { mpvOnly } from '../ui/videoStill';
import type { CueLite, GifMoment, ScanResult } from './types';

const isPc = () => document.documentElement.classList.contains('pc');
const num = (n: number): string => (getLang() === 'ar' ? countNum(n) : String(n));
const SPEC_KEY = 'kt.capture.edspec'; const EP_KEY = 'kt.capture.edep';
const loadSpec = (): ExportSpec => { try { return { ...DEFAULT_SPEC, ...(JSON.parse(localStorage.getItem(SPEC_KEY) || '{}') as Partial<ExportSpec>) }; } catch { return { ...DEFAULT_SPEC }; } };
const keepSpec = (s: ExportSpec) => { try { localStorage.setItem(SPEC_KEY, JSON.stringify(s)); } catch { /* private */ } };

export function editorPane(): HTMLElement & { dispose(): void } {
  const p = platform(); const pc = isPc(); const offs: (() => void)[] = [];
  let epId: string | null = takeEditor() ?? (() => { try { return localStorage.getItem(EP_KEY); } catch { return null; } })();
  if (epId && !findEp(getLib(), epId)) epId = null; if (epId && findEp(getLib(), epId)?.post) epId = null; if (!epId) epId = episodesOnly(getLib())[0]?.id ?? null;
  let probe: ProbeInfo | null = null; let scan: ScanResult | null = null; let cues: CueLite[] = []; let scanPct = -1;
  let segs: Segment[] = []; let sel: string | null = null; const chosen = new Set<string>(); let sugs: GifMoment[] = [];
  let tNow = 0; let zoom = 1; let loop = false; let frameMode = false; let spec = fitSpec(loadSpec(), p); let fastNote = '';
  // (GIF: the engine that makes it here, and the size measured on a sample by the encoder — when it can.)
  let gifEngineNow: 'addon' | 'builtin' | 'basic' = 'builtin'; let gifEst: { key: string; bytes: number | null } | null = null; let gifEstTimer = 0;
  void import('./gifAddon').then((m) => m.engineNow()).then((e) => { gifEngineNow = e; if (spec.output === 'gif') drawPanel(); }).catch(() => undefined);
  let gen = 0;
  const root = h('div', { class: `cap-ed ${pc ? 'pc' : 'phone'}`, 'data-platform': p }) as unknown as HTMLElement & { dispose(): void };

  /* ---- the viewer ---- */
  // (The picture: where video plays through mpv only (Android, Windows), mpv drawn in this box over the page
  // (player/mpvBox.ts: a view over the web view on Android, mpv's child window over WebView2 on Windows; nothing of the
  // page is drawn over the picture, the timeline and the tools are under it) — a stand-in until an episode is open, an
  // mpv element per episode —; the browser build's and the dev shell's <video> elsewhere; frames drawn by ffmpeg when
  // neither can play it.)
  const viaMpv = p === 'android' || mpvOnly();
  let video = (viaMpv ? Object.assign(h('div', { class: 'cap-ed-video', hidden: true }), { paused: true, currentTime: 0, duration: NaN, pause: () => undefined, play: () => Promise.resolve(), load: () => undefined })
    : h('video', { class: 'cap-ed-video', playsinline: true, preload: 'auto', muted: false, crossorigin: 'anonymous' })) as HTMLVideoElement;
  const still = h('img', { class: 'cap-ed-still', alt: '', hidden: true }) as HTMLImageElement;
  const empty = h('div', { class: 'cap-ed-noep empty' }, h('div', { class: 'glyph' }, icon('film')), h('p', null, t('capEdNoEpisode')));
  const screen = h('div', { class: 'cap-ed-screen' }, video, still, empty);
  const readout = h('span', { class: 'cap-ed-time', 'aria-live': 'off' });
  const fps = () => probe?.fps || 24; const dur = () => probe?.duration || video.duration || 0;
  const seek = (x: number) => { tNow = Math.max(0, Math.min(dur() || x, x)); if (!frameMode) { try { video.currentTime = tNow; } catch { /* not ready */ } } else void drawStill(); paintHead(); };
  let stillSeq = 0; let stillUrl = '';
  const drawStill = async () => { const ep = cur(); if (!ep) return; const my = ++stillSeq; const r = await captureIO().frame(ep.src, tNow, { width: 0, format: 'jpg', quality: 80, tile: 960 }, `caped-${my}`).catch(() => null); if (my !== stillSeq || !r?.tile) return; if (stillUrl) URL.revokeObjectURL(stillUrl); stillUrl = URL.createObjectURL(new Blob([r.tile as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' })); still.src = stillUrl; };
  const step = (d: number) => { if (!frameMode) video.pause(); seek(tNow + d); };
  const toggle = () => { if (frameMode) { toast(t('capEdFramesOnly')); return; } if (video.paused) void video.play().catch(() => undefined); else video.pause(); };
  const cutStep = (dir: -1 | 1) => { const c = neighbourCut((scan?.cuts ?? []).map((x) => x.at), tNow, dir); if (c !== null) step(c - tNow); else toast(t(scan ? 'capEdNoMoreCuts' : 'capEdScanFirst')); };
  const playBtn = h('button', { type: 'button', class: 'btn primary cap-ed-play', 'data-act': 'play', onclick: () => toggle() }, icon('play'), h('span', null, t('play')));
  const tb = (label: string, act: string, fn: () => void, title?: string) => h('button', { type: 'button', class: 'btn tonal cap-ed-step', 'data-act': act, title: title ?? label, 'aria-label': title ?? label, onclick: fn }, label);
  const transport = h('div', { class: 'cap-ed-transport', dir: 'ltr' },
    tb('−10s', 'b10', () => step(-10)), tb('−1s', 'b1', () => step(-1)), tb('−1f', 'bf', () => step(-1 / fps()), t('capEdFrameBack')), playBtn, tb('+1f', 'ff', () => step(1 / fps()), t('capEdFrameFwd')), tb('+1s', 'f1', () => step(1)), tb('+10s', 'f10', () => step(10)),
    iconButton('rewind', t('capEdPrevCut'), () => cutStep(-1)), iconButton('fastForward', t('capEdNextCut'), () => cutStep(1)));
  const loopBtn = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'loop', 'aria-pressed': 'false', onclick: () => { loop = !loop; loopBtn.setAttribute('aria-pressed', String(loop)); if (loop) { const s = selSeg(); if (s) seek(s.a); } } }, icon('repeat'), h('span', null, t('capEdLoop')));
  const pickBtn = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'pick-frame', onclick: () => void pickFrame() }, icon('aperture'), h('span', null, t('capEdPickFrame')));
  const markA = h('button', { type: 'button', class: 'btn tonal cap-ed-mark', 'data-act': 'mark-a', title: pc ? `${t('capEdMarkA')} (I)` : t('capEdMarkA'), onclick: () => markEdge('a') }, h('b', null, 'A'), h('span', null, t('capEdMarkA')));
  const markB = h('button', { type: 'button', class: 'btn tonal cap-ed-mark', 'data-act': 'mark-b', title: pc ? `${t('capEdMarkB')} (O)` : t('capEdMarkB'), onclick: () => markEdge('b') }, h('b', null, 'B'), h('span', null, t('capEdMarkB')));
  const tools = h('div', { class: 'cap-ed-tools' }, readout, markA, markB, pickBtn, loopBtn);

  /* ---- the timeline ---- */
  const strip = h('div', { class: 'cap-ed-strip', 'aria-hidden': 'true' });
  const lane = h('div', { class: 'cap-ed-lane', role: 'group', 'aria-label': t('capEdSegments') });
  const ruler = h('div', { class: 'cap-ed-ruler', 'aria-hidden': 'true' });
  const head = h('i', { class: 'cap-ed-head' });
  const inner = h('div', { class: 'cap-ed-inner' }, strip, lane, ruler, head);
  const tl = h('div', { class: 'cap-ed-tl', dir: 'ltr', tabindex: '0', 'aria-label': t('capEdTimeline') }, inner);
  const scanLine = h('small', { class: 'src cap-ed-scanline', 'aria-live': 'polite' });
  const tlTools = h('div', { class: 'cap-ed-tltools' },
    h('button', { type: 'button', class: 'btn tonal', 'data-act': 'split', onclick: () => splitAt() }, icon('scissors'), h('span', null, t('capEdSplit'))),
    h('button', { type: 'button', class: 'btn tonal', 'data-act': 'suggest', disabled: p === 'web', onclick: () => void suggest() }, icon('star'), h('span', null, t('capEdSuggestGifs'))),
    h('span', { class: 'grow' }),
    iconButton('zoomOut', t('capZoomOut'), () => setZoom(zoom / 2)), h('button', { type: 'button', class: 'btn tonal', 'data-act': 'fit', onclick: () => setZoom(1) }, t('capEdFit')), iconButton('zoomIn', t('capZoomIn'), () => setZoom(zoom * 2)));
  const setZoom = (z: number) => { zoom = Math.max(1, Math.min(64, z)); inner.style.width = `${zoom * 100}%`; drawLane(); paintHead(); const x = (tNow / Math.max(0.001, dur())) * inner.clientWidth - tl.clientWidth / 2; tl.scrollLeft = Math.max(0, x); };
  const pct = (x: number) => `${(Math.max(0, Math.min(dur() || 1, x)) / Math.max(0.001, dur() || 1)) * 100}%`;
  const timeAtX = (clientX: number) => { const r = inner.getBoundingClientRect(); return Math.max(0, Math.min(dur(), ((clientX - r.left) / Math.max(1, r.width)) * dur())); };
  const tolS = () => (8 / Math.max(1, inner.getBoundingClientRect().width)) * dur();
  const targets = () => snapTargets((scan?.cuts ?? []).map((c) => c.at), cues);
  const drawStrip = () => {
    strip.replaceChildren(); if (!scan) { strip.classList.add('empty'); return; } strip.classList.remove('empty');
    for (const s of scan.scenes) strip.append(h('i', { class: 'cap-ed-scene', style: { left: pct(s.start), width: `calc(${pct(s.end)} - ${pct(s.start)})`, background: `rgb(${s.color.join(',')})` } }));
    for (const r of scan.ranges) strip.append(h('i', { class: 'cap-ed-range', 'data-kind': r.kind, style: { left: pct(r.start), width: `calc(${pct(r.end)} - ${pct(r.start)})` } }));
  };
  const drawRuler = () => { ruler.replaceChildren(); const d = dur(); if (!d) return; const n = Math.max(4, Math.min(48, Math.round(8 * zoom))); for (let i = 0; i <= n; i++) { const x = (d * i) / n; ruler.append(h('span', { style: { left: pct(x) } }, timeLabel(x))); } };
  function drawLane(): void {
    lane.replaceChildren(...segs.map((s, i) => {
      const el = h('div', { class: 'cap-ed-seg' + (s.id === sel ? ' sel' : ''), 'data-id': s.id, role: 'button', tabindex: '0', 'aria-label': `${segName(s, i)} ${segTime(s.a)} – ${segTime(s.b)}`, style: { left: pct(s.a), width: `calc(${pct(s.b)} - ${pct(s.a)})` } },
        h('b', { class: 'cap-ed-h a', 'data-edge': 'a', 'aria-hidden': 'true' }), h('span', { class: 'cap-ed-seg-n' }, String(i + 1)), h('b', { class: 'cap-ed-h b', 'data-edge': 'b', 'aria-hidden': 'true' }));
      el.addEventListener('pointerdown', (e) => dragSeg(e, s.id)); return el;
    }), ...sugs.map((g, k) => h('button', { type: 'button', class: 'cap-ed-sug', 'data-sug': String(k), title: t('capEdAcceptGif'), 'aria-label': `${t('capEdAcceptGif')} ${segTime(g.start)}`, style: { left: pct(g.start), width: `calc(${pct(g.end)} - ${pct(g.start)})` }, onclick: () => acceptSug(k) }, 'GIF')));
    drawRuler(); drawStrip();
  }
  const paintHead = () => {
    head.style.left = pct(tNow); const f = frameOf(tNow, fps()); const sc = scan?.scenes.findIndex((x) => tNow >= x.start && tNow < x.end) ?? -1;
    // (Each part isolated: the time and the frame keep their order in a right-to-left page.)
    readout.replaceChildren(h('bdi', { dir: 'ltr' }, segTime(tNow)), ' · ', h('bdi', { dir: 'ltr' }, `f${f}`), ...(sc >= 0 ? [' · ', h('bdi', null, t('capEdScene', { n: String(sc + 1) }))] : []));
  };
  const dragSeg = (e: PointerEvent, id: string) => {
    e.preventDefault(); e.stopPropagation(); const el = e.currentTarget as HTMLElement; const edge = (e.target as HTMLElement).dataset.edge as 'a' | 'b' | undefined;
    const s0 = segs.find((x) => x.id === id); if (!s0) return; sel = id; const t0 = timeAtX(e.clientX); let moved = false; let next = s0;
    // (On the window: the lane is drawn again as the segment moves, its element replaced.)
    void el; const mv = (m: PointerEvent) => { const tm = timeAtX(m.clientX); if (!moved && Math.abs(tm - t0) < tolS() / 4) return; moved = true; next = edge ? setEdge(s0, edge, tm, dur(), targets(), tolS()) : moveSeg(s0, tm - t0, dur(), targets(), tolS()); segs = replaceSeg(segs, id, next); drawLane(); seek(edge === 'b' ? next.b : next.a); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (moved) save(); else { seek(s0.a); drawLane(); drawList(); } };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  tl.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('.cap-ed-seg, .cap-ed-sug')) return; if (!frameMode) video.pause(); seek(timeAtX(e.clientX)); });

  /* ---- segments ---- */
  const segName = (s: Segment, i: number) => s.name || t('capEdSegN', { n: String(i + 1) });
  const selSeg = () => segs.find((s) => s.id === sel) ?? null;
  const cur = (): LibEpisode | null => (epId ? findEp(getLib(), epId) ?? null : null);
  const save = () => { const ep = cur(); if (ep) setFileSegs(ep.src, segs); drawLane(); drawList(); drawPanel(); };
  let pendingA: number | null = null;
  const markEdge = (w: 'a' | 'b') => {
    if (!cur()) return;
    if (w === 'a') { pendingA = tNow; toast(t('capEdAStart', { time: segTime(tNow) })); markA.classList.add('on'); return; }
    const a = pendingA ?? Math.max(0, tNow - 5); if (tNow - a < MIN_LEN) { toast(t('capEdBBeforeA'), 'error'); return; }
    const s: Segment = { id: segId(), a, b: tNow, from: 'editor' }; segs = addSeg(segs, s); sel = s.id; chosen.add(s.id); pendingA = null; markA.classList.remove('on'); save();
  };
  const splitAt = () => { const s = segs.find((x) => tNow > x.a && tNow < x.b); if (!s) { toast(t('capEdSplitNone')); return; } const two = splitSeg(s, tNow); if (two.length < 2) { toast(t('capEdSplitNone')); return; } segs = replaceSeg(segs, s.id, two); if (chosen.has(s.id)) chosen.add(two[1].id); save(); };
  const remove = (id: string) => { segs = deleteSeg(segs, id); chosen.delete(id); if (sel === id) sel = null; save(); };
  const rename = (id: string) => {
    const s = segs.find((x) => x.id === id); if (!s) return; const sh = openSheet(t('capEdRename'), t('close'), { stack: true });
    const inp = h('input', { type: 'text', class: 'cap-text', dir: 'auto', value: s.name ?? '', 'aria-label': t('capEdRename'), placeholder: segName(s, segs.indexOf(s)) }) as HTMLInputElement;
    sh.body.append(inp); sh.actions.append(h('button', { type: 'button', class: 'btn primary', 'data-act': 'rename-ok', onclick: () => { segs = renameSeg(segs, id, inp.value); sh.close(); save(); } }, t('capSave'))); setTimeout(() => inp.focus(), 50);
  };
  const list = h('div', { class: 'cap-ed-list', role: 'list', 'aria-label': t('capEdSegments') });
  function drawList(): void {
    if (!segs.length) { list.replaceChildren(h('p', { class: 'hint cap-ed-nosegs' }, pc ? t('capEdNoSegsPc') : t('capEdNoSegsPhone'))); return; }
    list.replaceChildren(...segs.map((s, i) => {
      const on = chosen.has(s.id); const est = estimateFor(s, spec, probe, cur()?.size ?? 0);
      return h('div', { class: 'cap-ed-row' + (s.id === sel ? ' sel' : ''), role: 'listitem', 'data-id': s.id },
        h('button', { type: 'button', class: 'cap-ed-pick' + (on ? ' on' : ''), 'aria-pressed': String(on), 'aria-label': `${t('capEdExportThis')} — ${segName(s, i)}`, onclick: () => { if (on) chosen.delete(s.id); else chosen.add(s.id); drawList(); drawPanel(); } }, icon(on ? 'check' : 'circle')),
        h('button', { type: 'button', class: 'cap-ed-rowmain', onclick: () => { sel = s.id; seek(s.a); drawLane(); drawList(); } },
          h('b', { dir: 'auto' }, segName(s, i)), h('span', { class: 'src', dir: 'ltr' }, `${segTime(s.a)} → ${segTime(s.b)} · ${(s.b - s.a).toFixed(1)}s${est ? ` · ~${formatBytes(est)}` : ''}`)),
        iconButton('pen', t('capEdRename'), () => rename(s.id)), iconButton('trash', t('capEdDelete'), () => remove(s.id)));
    }));
  }
  const acceptSug = (k: number) => { const g = sugs[k]; if (!g) return; const s: Segment = { id: segId(), a: g.start, b: g.end, from: 'gif' }; sugs = sugs.filter((_, i) => i !== k); segs = addSeg(segs, s); chosen.add(s.id); sel = s.id; save(); toast(t('capEdGifAccepted')); };
  const suggest = async () => {
    const ep = cur(); if (!ep) return; const sc = scan ?? (await ensureScan()); if (!sc) return;
    const { pickGifMoments } = await import('./pick'); const { gifOptions } = await import('./job');
    sugs = pickGifMoments(sc, 4, gifOptions({ ...sectionRecipe() }, Date.now() >>> 0, cues)).filter((g) => !segs.some((s) => g.start < s.b && g.end > s.a));
    drawLane(); toast(sugs.length ? t('capEdGifSuggested', { n: countLabel(sugs.length) }) : t('capEdGifNone'));
  };
  const pickFrame = async () => {
    const ep = cur(); if (!ep) return; if (!frameMode) video.pause(); const at = tNow;
    const { addPick } = await import('./ops'); const hasBatch = ep.batches.some((b) => !b.all);
    if (hasBatch) { const it = await addPick(ep.id, { t: at }).catch(() => null); toast(it ? t('capEdPicked', { time: timeLabel(at) }) : t('capEdPickFailed'), it ? 'info' : 'error'); return; }
    const r = sectionRecipe(); const j = runEpisode(ep.id, { recipe: { ...r, mode: 'pick', stills: true, grid: false, gifs: false, count: 1 }, picks: [{ t: at, scene: -1, bucket: 0, reason: 'manual' }] });
    toast(j ? t('capEdPicked', { time: timeLabel(at) }) : t('capEdBusy'), j ? 'info' : 'error');
  };
  const ensureScan = async (): Promise<ScanResult | null> => {
    const ep = cur(); if (!ep || p === 'web' && !ep.src) return null; const my = gen;
    try { const { prepFor } = await import('./ops'); const pr = await prepFor(ep.id, (x) => { if (my === gen) { scanPct = x; scanLine.textContent = t('capEdScanning', { n: `${Math.round(x * 100)}%` }); } }); if (my !== gen) return null; scan = pr.scan; cues = pr.cues; scanLine.textContent = ''; drawLane(); paintHead(); return scan; }
    catch { if (my === gen) scanLine.textContent = t('capEdScanFailed'); return null; }
  };

  /* ---- the export panel ---- */
  const panel = h('div', { class: 'cap-ed-export cap-form' });
  const setSpec = (x: Partial<ExportSpec>) => { spec = fitSpec({ ...spec, ...x }, p); keepSpec(spec); fastNote = ''; drawPanel(); drawList(); if ('fast' in x && spec.fast) void noteKeyframe(); };
  const seg = <T extends string>(label: string, name: string, opts: [T, string][], v: T, fn: (x: T) => void) => h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, label), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': label, 'data-seg': name }, ...opts.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === v), 'data-v': k, onclick: () => fn(k) }, l))));
  const sw = (label: string, name: string, on: boolean, fn: (v: boolean) => void, hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', checked: on, 'data-sw': name, onchange: (e: Event) => fn((e.target as HTMLInputElement).checked) }));
  const noteKeyframe = async () => { const s = segs.find((x) => chosen.has(x.id)); const ep = cur(); if (!s || !ep) return; const kf = await keyframeFor(ep.src, s.a); fastNote = kf === null ? t('capEdFastUnknown') : s.a - kf < 0.02 ? t('capEdFastOnKey') : t('capEdFastEarlier', { s: (s.a - kf).toFixed(2) }); drawPanel(); };
  const chooseDir = async () => { const d = await captureIO().pickDir(); if (d) setSpec({ dest: d }); };
  const chooseSub = async () => { const { pickFiles } = await import('../archives'); const [f] = (await pickFiles(false).catch(() => [] as string[])).filter((x) => /\.(ass|ssa|srt|vtt)$/i.test(x)); if (f) setSpec({ subFile: f, subs: 'burn' }); };
  const queueLine = h('div', { class: 'cap-ed-queue', role: 'status', 'aria-live': 'polite', hidden: true });
  function drawPanel(): void {
    const picked = segs.filter((s) => chosen.has(s.id)); const total = picked.reduce((a, s) => a + (s.b - s.a), 0);
    const est = picked.reduce((a, s) => a + estimateFor(s, spec, probe, cur()?.size ?? 0), 0); const outs = outputsFor(p); const subs = subsFor(p, spec.output);
    const video0 = spec.output === 'mp4' || spec.output === 'mkv'; const gif = spec.output === 'gif'; const pics = spec.output === 'stills' || spec.output === 'grid';
    const sn = softNote(spec, probe); const tooLong = gif && picked.some((s) => s.b - s.a > GIF_MAX);
    const lbl: Record<ExportOutput, string> = { mp4: 'MP4', mkv: 'MKV', gif: 'GIF', stills: t('capStills'), grid: t('capGrid') };
    const sl: Record<ClipSubsMode, string> = { none: t('capEdSubsNone'), soft: t('capEdSubsSoft'), burn: t('capEdSubsBurn') };
    const portrait = (probe?.height ?? 0) > (probe?.width ?? 1);
    panel.replaceChildren(...[
      h('h3', { class: 'cap-ed-h3' }, t('capEdExport')),
      p === 'web' ? h('p', { class: 'hint cap-ed-webnote' }, t('capEdWebNote')) : null,
      seg(t('capEdOutput'), 'output', outs.map((o) => [o, lbl[o]] as [ExportOutput, string]), spec.output, (v) => setSpec({ output: v })),
      !pics && subs.length > 1 ? seg(t('capSubs'), 'subs', subs.map((s) => [s, sl[s]] as [ClipSubsMode, string]), spec.subs, (v) => setSpec({ subs: v })) : null,
      !pics && p === 'android' && !gif ? h('small', { class: 'src cap-ed-note' }, t('capEdNoBurnPhone')) : null,
      sn ? h('small', { class: 'src cap-ed-note', 'data-note': sn }, t(sn)) : null,
      spec.subs === 'burn' ? h('div', { class: 'row cap-subfile' }, h('span', { class: 'grow', dir: 'auto' }, spec.subFile ? t('capSubChosen', { name: spec.subFile.split(/[\\/]/).pop() ?? '' }) : (probe?.subs.length ? t('capEdBurnOwn') : t('capSubFileHint'))), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void chooseSub() }, t('capSubChoose')), spec.subFile ? iconButton('close', t('capSubClear'), () => setSpec({ subFile: undefined })) : null) : null,
      !pics ? seg(t('capEdShape'), 'shape', ([['original', t('capEdShapeOriginal')], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5']] as [ClipShape, string][]), spec.shape, (v) => setSpec({ shape: v })) : null,
      !pics && shaped(spec, probe) ? seg(t('capEdCropPos'), 'croppos', ([['0', portrait || spec.shape === '16:9' ? t('capEdTop') : t('capEdLeft')], ['0.5', t('capEdMiddle')], ['1', portrait || spec.shape === '16:9' ? t('capEdBottom') : t('capEdRight')]] as ['0' | '0.5' | '1', string][]), String(spec.cropPos) as '0' | '0.5' | '1', (v) => setSpec({ cropPos: Number(v) })) : null,
      video0 ? seg(t('resolution'), 'res', ([['keep', t('capEdResKeep')], ['1080', '1080p'], ['720', '720p'], ['480', '480p']] as [ClipRes, string][]), spec.res, (v) => setSpec({ res: v })) : null,
      video0 ? seg(t('quality'), 'quality', ([['small', t('capEdQSmall')], ['balanced', t('capEdQBalanced')], ['best', t('capEdQBest')]] as [ClipQuality, string][]), spec.quality, (v) => setSpec({ quality: v })) : null,
      video0 ? seg(t('capEdSound'), 'sound', ([['keep', t('capEdSoundKeep')], ['mute', t('capEdSoundMute')]] as ['keep' | 'mute', string][]), spec.mute ? 'mute' : 'keep', (v) => setSpec({ mute: v === 'mute' })) : null,
      ...(gif ? gifControls(specLook(spec), (l) => setSpec({ gifLook: l, gifFps: l.fps, gifWidth: l.width }), { srcW: probe?.width }) : []),
      gif && p !== 'web' ? engineLine(gifEngineNow) : null,
      gif && p !== 'web' && cur() ? h('button', { type: 'button', class: 'btn tonal cap-gif-edit', 'data-act': 'gif-edit', onclick: () => { const ep = cur(); if (!ep) return; const s = segs.find((x) => x.id === sel) ?? picked[0]; void import('../gif/open').then((m) => m.openGif({ files: [ep.src], name: ep.name, ...(s ? { a: s.a, b: s.b } : { a: video.currentTime || 0 }) }, t('gifMakeWhy'))); } }, icon('gif'), h('span', null, t('gifMakeHere'))) : null,
      tooLong ? h('small', { class: 'src cap-ed-note' }, t('capEdGifCap', { s: String(GIF_MAX) })) : null,
      pics ? h('div', { class: 'row cap-steprow', 'data-step': 'stills' }, h('span', null, t('capStills')), h('div', { class: 'cap-step', dir: 'ltr' }, h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capLess')} — ${t('capStills')}`, disabled: spec.stills <= 1, onclick: () => setSpec({ stills: spec.stills - 1 }) }, '−'), h('output', null, String(spec.stills)), h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capMore')} — ${t('capStills')}`, disabled: spec.stills >= 60, onclick: () => setSpec({ stills: spec.stills + 1 }) }, '+'))) : null,
      video0 && picked.length > 1 ? seg(t('capEdFiles'), 'join', ([['each', t('capEdEach')], ['join', t('capEdJoin')]] as ['each' | 'join', string][]), spec.join ? 'join' : 'each', (v) => setSpec({ join: v === 'join' })) : null,
      video0 && fastPossible(spec, probe) ? sw(t('capEdFast'), 'fast', spec.fast, (v) => setSpec({ fast: v }), fastNote || t('capEdFastHint')) : null,
      video0 && !fastPossible(spec, probe) && probe ? h('small', { class: 'src cap-ed-note', 'data-note': 'reencode' }, t('capEdReencode')) : null,
      p === 'web' ? null : pc
        ? h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capWhere')), h('div', { class: 'cap-path' }, h('input', { type: 'text', class: 'cap-text', dir: 'ltr', 'aria-label': t('capPath'), placeholder: t('capEdClipsDefault'), value: spec.dest, onchange: (e: Event) => setSpec({ dest: (e.target as HTMLInputElement).value.trim() }) }), h('button', { type: 'button', class: 'btn tonal', onclick: () => void chooseDir() }, t('capBrowse'))))
        : h('div', { class: 'row' }, h('span', { dir: 'auto', class: 'cap-dest grow' }, spec.dest ? spec.dest.split('/').slice(-2).join('/') : t('capEdClipsDefaultPhone')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void chooseDir() }, icon('folder'), h('span', null, t('capChooseFolder')))),
      h('p', { class: 'cap-ed-sum', 'data-sum': '', 'data-est': gif && gifEst?.key === gifKey(picked) && gifEst.bytes !== null ? 'sample' : 'formula' }, picked.length ? t('capEdSummary', { n: countLabel(picked.length), len: getLang() === 'ar' ? t('secShort', { n: localDigits(total.toFixed(1)) }) : `${total.toFixed(1)}s`, size: gif && gifEst?.key === gifKey(picked) && gifEst.bytes !== null ? formatBytes(gifEst.bytes) : est ? formatBytes(est) : '—' }) : t('capEdPickSegs')),
      pc ? queueLine : null,
      h('button', { type: 'button', class: 'btn primary cap-ed-go', 'data-act': 'export', disabled: !picked.length || !cur(), title: pc ? `${t('capEdExportGo')} (Ctrl+E)` : t('capEdExportGo'), onclick: () => go() }, icon('download'), h('span', null, t('capEdExportGo'))),
    ].filter((x): x is HTMLElement => !!x));
    if (gif && picked.length && gifEst?.key !== gifKey(picked)) sampleGif(picked);
  }
  // (The GIF's size measured on a sample — the first 1.5 s of each segment, made by the encoder in use — where the
  // encoder can; the formula's estimate until then and where it cannot.)
  const gifKey = (xs: Segment[]) => JSON.stringify([cur()?.id, xs.map((x) => [x.a, x.b]), specLook(spec), spec.shape, spec.cropPos, spec.subs]);
  function sampleGif(xs: Segment[]): void {
    window.clearTimeout(gifEstTimer); const key = gifKey(xs); const ep = cur(); if (!ep || p === 'web') return;
    gifEstTimer = window.setTimeout(async () => {
      try {
        const { currentGifEncoder } = await import('./job'); const { lookAsk } = await import('./gifLook'); const enc = currentGifEncoder(); if (!enc.estimate) { gifEst = { key, bytes: null }; return; }
        let sum = 0; for (const [i, s0] of xs.entries()) { const b = await enc.estimate({ src: ep.src, start: s0.a, end: Math.min(s0.b, s0.a + GIF_MAX), out: '', subs: null, id: `ed-est-${i}`, index: i, shape: spec.shape, cropPos: spec.cropPos, srcW: probe?.width, srcH: probe?.height, ...lookAsk(specLook(spec)) }, captureIO()); if (b === null) { sum = -1; break; } sum += b; }
        gifEst = { key, bytes: sum >= 0 ? sum : null }; if (gifKey(segs.filter((s) => chosen.has(s.id))) === key && spec.output === 'gif') drawPanel();
      } catch { gifEst = { key, bytes: null }; }
    }, 600);
  }
  let watching: CaptureJob | null = null;
  const drawQueue = () => {
    const j = watching; if (!j || ['done', 'failed', 'cancelled'].includes(j.state)) { if (j && j.state !== 'cancelled') { queueLine.hidden = false; queueLine.dataset.state = j.state; queueLine.replaceChildren(h('span', { dir: 'auto' }, j.state === 'done' ? t('capEdSaved', { n: countLabel(j.result?.count ?? 0) }) : t('capFailed', { why: (j.error ?? '').slice(0, 160) }))); } else queueLine.hidden = true; return; }
    queueLine.hidden = false; queueLine.dataset.state = j.state;
    queueLine.replaceChildren(h('span', { class: 'grow', dir: 'auto' }, j.state === 'queued' || j.state === 'waiting' ? t('capStQueued') : `${t(j.phase === 'clip' ? 'capPhaseClip' : j.phase === 'stills' ? 'capPhaseStills' : 'capPhaseFinish')} ${Math.round(j.progress * 100)}%`),
      h('div', { class: 'cap-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(j.progress * 100)) }, h('i', { style: { width: `${Math.round(j.progress * 100)}%` } })),
      h('div', { class: 'cap-ed-qacts' }, h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'pause', onclick: () => (j.state === 'paused' ? j.resume() : j.pause()) }, t(j.state === 'paused' ? 'capResume' : 'capPause')), h('button', { type: 'button', class: 'btn small', 'data-act': 'cancel-export', onclick: () => j.cancel() }, t('cancel'))));
  };
  offs.push(onRuns((id, j) => { if (j === watching || (id === epId && j.kind === 'clip')) { watching = j; drawQueue(); } }));
  const go = () => {
    const ep = cur(); const picked = segs.filter((s) => chosen.has(s.id)); if (!ep || !picked.length) return;
    if (jobOf(ep.id) && ['queued', 'running', 'paused', 'waiting'].includes(jobOf(ep.id)!.state)) { toast(t('capEdBusy'), 'error'); return; }
    const j = exportClips(ep.id, picked, spec); if (!j) { toast(t('capEdCannot'), 'error'); return; }
    watching = j; drawQueue(); toast(t('capEdQueued')); exportSheet?.close();
  };
  let exportSheet: { close(): void } | null = null;
  const openExport = () => { const sh = openSheet(t('capEdExport'), t('close'), { onClose: () => { exportSheet = null; side.append(panel); } }); sh.el.classList.add('cap-ed-sheet'); sh.body.append(panel); exportSheet = sh; drawPanel(); };

  /* ---- the episodes ---- */
  const eps = h('div', { class: 'cap-ed-eps', role: 'listbox', 'aria-label': t('capEpisodes') });
  const drawEps = () => {
    const xs = episodesOnly(getLib());
    if (!pc) { eps.replaceChildren(xs.length ? pickButton(t('capEpisodes'), xs.map((e) => [e.id, e.name] as [string, string]), epId ?? xs[0].id, (v) => select(v), t('close')) : h('p', { class: 'hint' }, t('capEdNoEpisodes'))); return; }
    eps.replaceChildren(h('h4', { class: 'cap-ed-h4' }, t('capEpisodes')), ...(xs.length ? xs.map((e) => { const n = fileSegs(e.src).length; return h('button', { type: 'button', role: 'option', class: 'cap-ed-ep' + (e.id === epId ? ' on' : ''), 'aria-selected': String(e.id === epId), 'data-id': e.id, onclick: () => select(e.id) }, h('b', { dir: 'auto' }, h('bdi', null, e.name)), h('small', { class: 'src' }, n ? t('capEdSegCount', { n: countLabel(n) }) : e.info ? timeLabel(e.info.duration) : '')); }) : [h('p', { class: 'hint' }, t('capEdNoEpisodes'))]));
  };
  async function select(id: string | null): Promise<void> {
    const my = ++gen; epId = id; try { if (id) localStorage.setItem(EP_KEY, id); } catch { /* private */ }
    probe = null; scan = null; cues = []; sugs = []; sel = null; chosen.clear(); scanPct = -1; frameMode = false; pendingA = null; tNow = 0; zoom = 1; inner.style.width = '100%';
    const ep = cur(); segs = ep ? fileSegs(ep.src) : []; for (const s of segs) chosen.add(s.id);
    empty.hidden = !!ep; video.hidden = !ep; still.hidden = true; drawEps(); drawLane(); drawList(); drawPanel(); paintHead();
    if (!ep) { video.removeAttribute('src'); return; }
    try { probe = await probeOf(ep.src); } catch { probe = null; } if (my !== gen) return;
    if (viaMpv) {
      // (mpv, opened paused in the box; mpv missing here: the frames only — never the web view's player.)
      const M = await import('../player/mpv'); const here = await M.mpvAvailable().catch(() => false); if (my !== gen) return;
      // (One mpv for both: the player going on small — its bar, the corner — gives it back first.)
      if (here) { document.querySelectorAll('.player-view.kt-mini').forEach((el) => el.dispatchEvent(new CustomEvent('kt-close', { detail: 'replaced' }))); const v = M.mpvVideo(ep.src, { box: true, paused: true }); v.classList.add('cap-ed-video'); video.removeAttribute('src'); video.replaceWith(v); video = v; wire(v); } else useFrames();
    } else {
      const u = p === 'web' ? ep.src : await (await import('../player/files')).localFileUrl(ep.src).catch(() => null); if (my !== gen) return;
      if (u) video.src = u; else useFrames();
    }
    drawLane(); drawList(); drawPanel(); paintHead();
    if (p !== 'web' || probe) void ensureScan();
  }
  const useFrames = () => { if (frameMode) return; frameMode = true; video.hidden = true; still.hidden = false; scanLine.textContent = t('capEdFramesOnly'); void drawStill(); };
  let raf = 0; const tick = () => { raf = 0; if (frameMode) return; tNow = video.currentTime; const s = selSeg(); if (loop && s && tNow >= s.b) { video.currentTime = s.a; tNow = s.a; } paintHead(); if (!video.paused) raf = requestAnimationFrame(tick); };
  function wire(v: HTMLVideoElement): void {
    v.addEventListener('error', () => { if (cur()) useFrames(); });
    // (The player took mpv — it opened over the editor —: the frames from here on.)
    v.addEventListener('kt-mpv-taken', () => { if (cur()) useFrames(); });
    v.addEventListener('loadedmetadata', () => { drawLane(); paintHead(); });
    v.addEventListener('play', () => { playBtn.replaceChildren(icon('pause'), h('span', null, t('pause'))); if (!raf) raf = requestAnimationFrame(tick); });
    v.addEventListener('pause', () => { playBtn.replaceChildren(icon('play'), h('span', null, t('play'))); tNow = video.currentTime; paintHead(); });
    v.addEventListener('seeked', () => { if (!frameMode) { tNow = video.currentTime; paintHead(); } });
  }
  if (!viaMpv) wire(video);
  offs.push(() => { if (raf) cancelAnimationFrame(raf); video.pause(); video.removeAttribute('src'); video.load(); if (stillUrl) URL.revokeObjectURL(stillUrl); });
  offs.push(onSegs((key) => { const ep = cur(); if (ep && segKey(ep.src) === key) { const before = new Set(segs.map((s) => s.id)); segs = fileSegs(ep.src); for (const s of segs) if (!before.has(s.id)) chosen.add(s.id); drawLane(); drawList(); drawPanel(); } }));
  offs.push(onEditorAsk(() => { const id = takeEditor(); if (id) void select(id); }));
  offs.push(onLib(() => { if (!root.isConnected) return; if (epId && !cur()) void select(episodesOnly(getLib())[0]?.id ?? null); else drawEps(); }));

  /* ---- the keyboard (a computer) ---- */
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected || !root.offsetParent || document.querySelector('.sheet, .cap-viewer')) return;
    const tg = e.target as HTMLElement | null; if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
    const k = e.key; let done = true;
    if ((e.ctrlKey || e.metaKey) && (k === 'e' || k === 'E')) go();
    else if (e.ctrlKey || e.metaKey || e.altKey) done = false;
    else if (k === ' ' || k === 'k' || k === 'K') toggle();
    else if (k === 'ArrowLeft') step(e.shiftKey ? -1 : -1 / fps()); else if (k === 'ArrowRight') step(e.shiftKey ? 1 : 1 / fps());
    else if (k === 'j' || k === 'J') step(-10); else if (k === 'l' || k === 'L') step(10);
    else if (k === 'i' || k === 'I') markEdge('a'); else if (k === 'o' || k === 'O') markEdge('b');
    else if (k === 's' || k === 'S') splitAt(); else if ((k === 'Delete' || k === 'Backspace') && sel) remove(sel);
    else if (k === '[') cutStep(-1); else if (k === ']') cutStep(1); else if (k === 'p' || k === 'P') void pickFrame();
    else if (k === 'r' || k === 'R') loopBtn.click(); else if (k === '+' || k === '=') setZoom(zoom * 2); else if (k === '-') setZoom(zoom / 2);
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  };
  if (pc) { window.addEventListener('keydown', onKey); offs.push(() => window.removeEventListener('keydown', onKey)); }

  /* ---- the layout ---- */
  const side = h('aside', { class: 'cap-ed-side' }, panel);
  const center = h('section', { class: 'cap-ed-center' }, screen, h('div', { class: 'cap-ed-controls' }, transport, tools), h('div', { class: 'cap-ed-tlbox' }, h('div', { class: 'cap-ed-tlhead' }, h('h4', { class: 'cap-ed-h4' }, t('capEdTimeline')), scanLine), tl, tlTools), h('h4', { class: 'cap-ed-h4' }, t('capEdSegments')), list);
  if (pc) root.append(h('div', { class: 'cap-ed-col cap-ed-left' }, eps), center, side);
  // (A phone: the episode and «Export» on one row at the top — nothing kept floating over the timeline; the export's
  // progress under it, the panel being in a sheet that closes when the export starts.)
  else root.append(h('div', { class: 'cap-ed-phonebar' }, eps, h('button', { type: 'button', class: 'btn primary', 'data-act': 'open-export', onclick: () => openExport() }, icon('download'), h('span', null, t('capEdExport')))), queueLine, center);
  root.dispose = () => { for (const f of offs) f(); exportSheet?.close(); };
  void select(epId);
  return root;
}
