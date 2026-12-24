// What a followed channel's new videos are fetched as: as every video (the kept choice), a height, the sound alone, or a
// preset. Kept as one short word with the follow, so a preset changed later is meant as it is then; one deleted falls
// back to the kept choice.
import { t, localDigits } from '../i18n';
import type { AddOptions } from '../engine/types';
import { normaliseOptions, type VideoOptions } from '../downloads/videoArgs';
import { audioName, build, BUILT_IN, defaultOptions, ffmpegHere, gateFfmpeg, presetsList } from './choice';
import { videoDevice } from './device';
import type { Follow, Waiting } from './follow';

const HEIGHTS = [2160, 1440, 1080, 720, 480];
/** Every choice there is, with its words. */
export function qualities(): [string, string, string?][] {
  return [['', t('fvAsUsual')], ...HEIGHTS.map((x): [string, string] => [`h:${x}`, t('fvUpTo', { q: `${localDigits(x)}p` })]), ['audio', t('videoAudioOnly')], ...BUILT_IN.map((b): [string, string, string] => [`b:${b.id}`, t(b.label), t('fvPreset')]), ...presetsList().map((p): [string, string, string] => [`p:${p.name}`, p.name, t('fvPreset')])];
}
export function optionsOf(q: string | undefined): VideoOptions {
  const d = defaultOptions(); const h = /^h:(\d+)$/.exec(q ?? ''); if (h) return normaliseOptions({ ...d, mode: 'video', least: false, height: Number(h[1]) });
  if (q === 'audio') return normaliseOptions({ ...d, mode: 'audio' }); if (q?.startsWith('b:')) return normaliseOptions({ ...d, least: false, ...(BUILT_IN.find((b) => b.id === q.slice(2))?.opts ?? {}) });
  return (q?.startsWith('p:') && presetsList().find((p) => p.name === q.slice(2))?.opts) || d;
}
/** One new video of a follow, ready for the engine. */
export async function videoFor(f: Follow, w: Waiting, dir?: string): Promise<NonNullable<AddOptions['video']>> {
  const o = { ...optionsOf(f.q), playlist: 'one' as const }; await videoDevice(); const ctx = { channel: f.title, site: w.site, item: w.item }; if (!(await gateFfmpeg(build(o, false, ctx).needs))) throw new Error(t('vcNeedsFfmpeg'));
  const audio = o.mode === 'audio'; return { args: build(o, await ffmpegHere(), ctx, dir).args, audioFmt: audioName(o), audioOnly: audio, container: audio ? undefined : o.container, site: w.site, label: audio ? t('videoAudioOnly') : o.height ? `${localDigits(o.height)}p` : t('videoBest') };
}
