// The big choices of the video sheet: Best, 4K, 1440p, 1080p, 720p, a small file, the sound alone — each with its size and
// whether this device plays it well —, the sound's formats under it, and what stands under «More» (the file's type, the
// codec, the cover and tags, presets).
import { h, icon, toast } from '../ui/dom';
import { t, formatBytes, getLang, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import { nativePlatform } from '../native';
import { getSettings, updateSettings } from '../settings';
import { buildVideoArgs, HEIGHTS, normaliseOptions, type AudioFormat, type VideoOptions } from '../downloads/videoArgs';
import { exactOf, type DeviceVideo } from '../downloads/formatPick';
import { bigPicks, isHdr, matching, soundPicks, type Big, type BigPicks } from '../video/bigPicks';
import { deletePreset, presetsList, savePreset } from '../video/choice';
import type { VideoInfo } from '../video/ytdlp';
import { block, chip, chips, kids, note, sizeWords, sw, videoOf, type VideoState } from './videoBits';

const plain = (key: Big['key'], height: number, bytes?: number): Big => ({ key, std: height, height, label: height ? `${height}p` : '', dims: '', codec: '', hdr: false, plays: true, picked: { height }, size: bytes ? { bytes, about: true } : null });
/** The choices of a page that told no streams (another shell's answer): the sizes it named. */
export function picksOf(i: VideoInfo, o: VideoOptions, device: DeviceVideo | null): BigPicks {
  if (i.streams?.length) return bigPicks(i, o, device);
  const seen = new Map<number, number | undefined>(); for (const c of i.choices) if ((c.height ?? 0) >= 144 && !((seen.get(c.height!) ?? -1) >= (c.size ?? 0))) seen.set(c.height!, c.size);
  const sizes = [...seen].sort((a, b) => b[0] - a[0]); const has = i.choices.length > 0; const rows = sizes.slice(1).map(([x, n]) => plain('h', x, n)); const top = plain('best', 0, sizes[0]?.[1] ?? i.choices[0]?.size); if (sizes[0]) top.label = `${sizes[0][0]}p`;
  return { front: [...(has ? [top] : []), ...rows.filter((b) => b.std >= 720), ...(i.audio.length || !has ? [plain('audio', 0, i.audio[0]?.size)] : [])], more: rows.filter((b) => b.std < 720) };
}
/** A list's: the same names, nothing known of each video yet. */
export const listPicks = (): BigPicks => ({ front: [plain('best', 0), ...HEIGHTS.filter((x) => x >= 720).map((x) => plain('h', x)), plain('least', 480), plain('audio', 0)], more: [] });
/** A choice made: kept in the options by the usual size, so the next video takes its own nearest. */
/** Subtitles are for a picture: with the sound alone they rest (their files would lie beside every song, and need ffmpeg), and
    they are back with the picture. Turned on by hand under «Audio only», they stay. */
const resting = new WeakSet<VideoOptions>();
export const restSubs = (o: VideoOptions): void => { if (o.mode === 'audio' && o.subs.on) { o.subs.on = false; resting.add(o); } };
/** The subtitle choice to remember: a resting one is still wanted. */
export const subsWanted = (o: VideoOptions): VideoOptions['subs'] => (resting.has(o) && o.mode === 'audio' ? { ...o.subs, on: true } : o.subs);
export function take(o: VideoOptions, b: Big): void {
  const was = o.mode; o.mode = b.key === 'audio' ? 'audio' : 'video';
  if (o.mode !== was) { if (o.mode === 'audio') restSubs(o); else if (resting.delete(o)) o.subs.on = o.subs.langs.length > 0; }
  if (b.key === 'audio') return; o.least = b.key === 'least'; o.height = b.key === 'best' ? 0 : b.std; }
/** The options as they are run: the page's own height, and the very streams asked for first. */
export function runOf(o: VideoOptions, b: Big | null): { o: VideoOptions; exact?: string } {
  if (!b) return { o };
  const run: VideoOptions = b.key === 'audio' ? { ...o, mode: 'audio' } : b.key === 'best' ? { ...o, mode: 'video', least: false, height: 0 } : b.key === 'least' ? { ...o, mode: 'video', least: true, fps60: false, height: b.height } : { ...o, mode: 'video', least: false, height: b.height };
  return { o: run, exact: exactOf(b.picked) || undefined };
}
export const matchPick = (p: BigPicks, o: VideoOptions): Big | null => (p.front.some((b) => b.picked.video) || !p.front.length ? matching(p, o) : (o.mode === 'audio' ? p.front.find((b) => b.key === 'audio') : o.least ? p.front.find((b) => b.key === 'least') : o.height ? [...p.front, ...p.more].find((b) => b.key === 'h' && b.std <= o.height) : null) ?? p.front[0] ?? null);

const bigName = (b: Big): string => (b.key === 'best' ? t('videoBest') : b.key === 'least' ? t('vpLeast') : b.key === 'audio' ? t('videoAudioOnly') : b.std === 2160 ? '4K' : b.std === 4320 ? '8K' : `${localDigits(b.std)}p`);
export const soundName = (f: AudioFormat): string => (f === 'original' ? t('vpOriginal') : f === 'opus' ? 'Opus' : f.toUpperCase());
/** «1080p · MP4», «Sound only · MP3 320». */
export function qualityWords(o: VideoOptions, b: Big | null): string {
  if (o.mode === 'audio') return [t('videoAudioOnly'), o.audio === 'mp3' ? `MP3 ${o.mp3Rate === 'vbr' ? 'VBR' : localDigits(o.mp3Rate)}` : soundName(o.audio)].join(' · ');
  return [b ? (b.key === 'best' && b.label ? `${bigName(b)} · ${localDigits(b.label)}` : bigName(b)) : o.least ? t('vpLeast') : o.height ? `${localDigits(o.height)}p` : t('videoBest'), o.container === 'webm' ? 'WebM' : o.container.toUpperCase()].join(' · ');
}
/** The small print under a choice: what it really is, and how this device takes it. */
function print(b: Big, o: VideoOptions, sheet: VideoState): string {
  if (b.key === 'audio') return sheet.pick?.key === 'audio' ? '' : soundName(o.audio);
  const phone = nativePlatform() === 'android'; const known = !!b.picked.video; const big = b.std > 1080 || Number.parseInt(b.label, 10) > 1080;
  const plays = !known ? '' : !b.plays ? t(phone ? 'vpHeavyPhone' : 'vpHeavyPc') : big ? t(phone ? 'vpPlaysPhone' : 'vpPlaysPc') : b.codec === 'H.264' && o.container === 'mp4' ? t('vcEverywhere') : '';
  // («1080p» is said once: its small print has only what the name leaves out. Each piece keeps its own direction in Arabic: «60 fps» came apart.)
  const same = b.key === 'h' && b.std < 2160 && b.label.startsWith(`${b.std}p`); const fps = same ? b.label.slice(`${b.std}p`.length) : '';
  return [same ? (fps ? `${localDigits(fps)} fps` : '') : localDigits(b.label), b.hdr ? 'HDR' : '', b.codec, plays].filter(Boolean).map((x) => (getLang() === 'ar' ? `\u2068${x}\u2069` : x)).join(' · ');
}
let others = false;
/** The rows themselves: one of them chosen, the sound's formats folded open under «Sound only». */
export function rows(s: VideoState): Node[] {
  const p = s.big ?? listPicks(); const now = s.pick; const o = s.o;
  const row = (b: Big): HTMLElement => { const on = b === now; const small = print(b, o, s); return h('button', { type: 'button', class: `vp-row${on ? ' on' : ''}${b.plays ? '' : ' heavy'}`, role: 'radio', 'aria-checked': String(on), 'data-k': `q:${b.key}${b.std}`, onclick: () => { take(o, b); s.change(); s.redraw(); } },
    h('span', { class: 'vp-dot', 'aria-hidden': 'true' }), h('span', { class: 'vp-row-text' }, h('b', null, bigName(b)), small ? h('small', null, small) : null), b.size && !videoOf(s)?.live ? h('span', { class: 'vp-size', dir: 'auto' }, sizeWords(b.size)) : null); };
  const showMore = p.more.length && (others || p.more.includes(now!));
  return kids([h('div', { class: 'vp-rows', role: 'radiogroup', 'aria-label': t('videoQuality') }, ...p.front.filter((b) => b.key !== 'audio').map(row), ...(showMore ? p.more.map(row) : []),
    ...p.front.filter((b) => b.key === 'audio').map(row)), o.mode === 'audio' ? soundRow(s) : null,
  p.more.length && !showMore ? h('button', { type: 'button', class: 'btn text small vp-others', 'data-k': 'others', onclick: () => { others = true; s.redraw(); } }, icon('chevronDown'), t('vpOther', { n: localDigits(p.more.length) })) : null]);
}
const SOUND_HINT: Record<AudioFormat, 'vpHintOriginal' | 'vcHintMp3' | 'vcHintM4a' | 'vcHintOpus' | 'vpHintFlac' | 'vcHintWav'> = { original: 'vpHintOriginal', mp3: 'vcHintMp3', m4a: 'vcHintM4a', opus: 'vcHintOpus', flac: 'vpHintFlac', wav: 'vcHintWav' };
function soundRow(s: VideoState): HTMLElement {
  const o = s.o; const v = videoOf(s); const set = (f: AudioFormat) => () => { o.audio = f; s.change(); s.redraw(); };
  const all = soundPicks(v ?? ({ streams: [] } as unknown as VideoInfo), o).filter((x) => x.format !== 'wav' || o.audio === 'wav');
  return h('div', { class: 'vp-sound' }, chips(t('vcAudioFormat'), ...all.map((x) => chip(soundName(x.format), o.audio === x.format, set(x.format), { k: `snd:${x.format}`, sub: x.size ? formatBytes(x.size.bytes) : undefined }))),
    o.audio === 'mp3' ? chips(t('vcMp3Rate'), ...(['320', '256', '192', '128', 'vbr'] as const).map((r) => chip(r === 'vbr' ? 'VBR' : `${localDigits(r)}`, o.mp3Rate === r, () => { o.mp3Rate = r; s.change(); s.redraw(); }, { k: `rate:${r}`, cls: 'small' }))) : null, note(t(SOUND_HINT[o.audio])));
}

/** The reader's own presets, a tap each. */
export function presetChips(s: VideoState): HTMLElement | null {
  const mine = presetsList(); if (!mine.length) return null; const same = (p: VideoOptions) => JSON.stringify({ ...p, playlist: 0, range: 0 }) === JSON.stringify({ ...s.o, playlist: 0, range: 0 });
  return chips(t('vcPresets'), ...mine.map((p) => chip(p.name, same(p.opts), () => { resting.delete(s.o); Object.assign(s.o, normaliseOptions({ ...p.opts, playlist: s.o.playlist, range: s.o.range })); s.change(); s.redraw(); }, { k: `preset:${p.name}`, ic: 'bookmark' })));
}
/** «More»: what most never need to touch. `slot`: what the sheet itself has to say (Wi-Fi only, paused, the address…). */
export function moreBody(s: VideoState, slot: HTMLElement, extra: (Node | null)[]): (Node | null)[] {
  const o = s.o; const v = videoOf(s); const audio = o.mode === 'audio'; const set = (fn: () => void) => () => { fn(); s.change(); s.redraw(); }; const flip = (fn: (x: boolean) => void) => (x: boolean) => { fn(x); s.change(); };
  const name = h('input', { class: 'field', type: 'text', maxlength: '40', dir: 'auto', placeholder: t('vcPresetName'), 'aria-label': t('vcPresetName'), 'data-k': 'preset-name' }) as HTMLInputElement;
  const keep = () => { const n = name.value.trim(); if (!n) { name.focus(); return; } savePreset(n, o); toast(t('vpPresetKept', { name: n })); s.redraw(); };
  const drop = (n: string) => { const was = [...(getSettings().videoPresets ?? [])]; deletePreset(n); s.redraw(); offerUndo(t('presetRemoved', { name: n }), () => { updateSettings({ videoPresets: was }); s.redraw(); }, () => { deletePreset(n); s.redraw(); }); };
  const mine = presetsList();
  return [
    !audio ? block(t('videoContainer'), chips(t('videoContainer'), ...(['mp4', 'mkv', 'webm'] as const).map((k) => chip(k === 'webm' ? 'WebM' : k.toUpperCase(), o.container === k, set(() => { o.container = k; }), { k: `box:${k}` }))), note(t(o.container === 'mp4' ? 'vcHintMp4' : o.container === 'mkv' ? 'vcHintMkv' : 'vcHintWebm'))) : null,
    !audio ? block(t('vcCodec'), chips(t('vcCodec'), chip(t('vcCodecCompat'), o.codec === 'compat', set(() => { o.codec = 'compat'; }), { k: 'codec:c' }), chip(t('vcCodecSmall'), o.codec === 'small', set(() => { o.codec = 'small'; }), { k: 'codec:s' }))) : null,
    !audio ? sw(t('vcFps60'), o.fps60, (x) => { o.fps60 = x; s.change(); s.redraw(); }, undefined, 'fps') : null,
    !audio && (!v || v.streams?.some(isHdr)) ? sw(t('vpHdr'), o.hdr, (x) => { o.hdr = x; s.change(); s.redraw(); }, t('vpHdrHint'), 'hdr') : null,
    sw(t('vcEmbedCover'), o.embedThumb, flip((x) => { o.embedThumb = x; }), audio && o.audio === 'wav' ? t('vcNoCoverWav') : undefined, 'cover'), sw(t('vcEmbedMeta'), o.embedMeta, flip((x) => { o.embedMeta = x; }), undefined, 'tags'),
    audio && s.list ? sw(t('vcTrackNo'), o.trackNo, flip((x) => { o.trackNo = x; }), undefined, 'track') : null,
    sw(t('videoChapters'), o.chapters !== 'off', flip((x) => { o.chapters = x ? 'embed' : 'off'; }), undefined, 'marks'), sw(t('vcThumbFile'), o.thumbFile, flip((x) => { o.thumbFile = x; }), undefined, 'thumb'),
    ...extra, slot,
    sw(t('vcAlwaysAsk'), getSettings().videoAsk !== false, (x) => updateSettings({ videoAsk: x }), t('vcAlwaysAskHint'), 'ask'),
    block(t('vcPresets'), note(t('vpPresetHint')), h('form', { class: 'vp-preset-new', onsubmit: (e: Event) => { e.preventDefault(); keep(); } }, name, h('button', { type: 'submit', class: 'btn tonal' }, t('save'))),
      mine.length ? h('ul', { class: 'vp-presets' }, ...mine.map((p) => h('li', null, icon('bookmark'), h('span', { dir: 'auto' }, p.name), h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('remove')}: ${p.name}`, title: t('remove'), onclick: () => drop(p.name) }, icon('trash'))))) : null),
  ];
}
/** What is lost or asked for without ffmpeg. */
export function packNote(s: VideoState): HTMLElement | null {
  if (s.ff) return null; const p = buildVideoArgs(runOf(s.o, s.pick).o, { ffmpeg: false }); const key = p.needs.length ? 'vcNeedsFfmpegNote' as const : p.dropped.length ? 'vcDroppedNote' as const : null;
  return key ? h('p', { class: 'vp-note video-ffmpeg', dir: getLang() === 'ar' ? 'rtl' : 'auto' }, icon('info'), ' ', t(key)) : null;
}
