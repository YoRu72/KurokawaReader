// (A computer's mpv) SVP motion smoothing — the rule alone, tested (tests/svp.cjs): whether it applies to this video
// (on, the script written, its scope: all, anime only, or films and series), mpv's options for it — the «vapoursynth»
// filter running the script the shell wrote (desktop-tauri svp.rs), the decoder copying frames back
// (hwdec=auto-copy, which the filter needs) and exact seeks without dropped frames —, and the log line saying the
// filter failed (it is then taken off and the video plays without smoothing).
import type { PlayerPrefs } from './prefs';

export const SVP_LABEL = 'kt-svp';
/** mpv's options for SVP on this video, or null. */
export function svpFor(P: Pick<PlayerPrefs, 'svp' | 'svpVpy' | 'svpScope'>, anime: boolean): { options: Record<string, string>; lines: string[] } | null {
  if (!P.svp || !P.svpVpy) return null;
  if ((P.svpScope === 'anime' && !anime) || (P.svpScope === 'non-anime' && anime)) return null;
  return { options: { vf: `@${SVP_LABEL}:vapoursynth=[${P.svpVpy.replace(/\\/g, '/')}]`, hwdec: 'auto-copy' }, lines: ['hr-seek-framedrop=no'] };
}
/** mpv's log line («prefix: text», its level) saying the vapoursynth filter could not start. */
export const svpFailed = (line: string, level?: string): boolean => /Creating filter 'vapoursynth' failed/.test(line) || (/^[^:]*vapoursynth[^:]*:/.test(line) && (level === 'fatal' || level === 'error'));
