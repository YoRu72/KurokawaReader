// The subtitle file's frame rate (mpv's sub-fps): none (mpv's own: the video's), the video's rate as read, a preset or a
// rate of one's own (1–240). Text subtitles only; the setting is where each play starts, the player's row changes this play.
export const SUBTITLE_FPS_PRESETS: { label: string; value: number }[] = [
  { label: '23.976', value: 24_000 / 1_001 },
  { label: '24', value: 24 },
  { label: '25', value: 25 },
  { label: '29.97', value: 30_000 / 1_001 },
  { label: '30', value: 30 },
  { label: '50', value: 50 },
  { label: '59.94', value: 60_000 / 1_001 },
  { label: '60', value: 60 },
];
export const MIN_SUBTITLE_FPS = 1;
export const MAX_SUBTITLE_FPS = 240;
/** 'default' (no correction), 'auto' (the video's rate), or a rate as text ('23.976', '12.5'). */
export type SubFpsChoice = string;

export function validateSubtitleFps(input: unknown): number | null {
  if (typeof input !== 'number' && typeof input !== 'string') return null;
  if (typeof input === 'string' && input.trim() === '') return null;
  const preset = typeof input === 'string' ? SUBTITLE_FPS_PRESETS.find((p) => p.label === input.trim()) : undefined;
  const value = preset ? preset.value : typeof input === 'number' ? input : Number(input);
  return Number.isFinite(value) && value >= MIN_SUBTITLE_FPS && value <= MAX_SUBTITLE_FPS ? value : null;
}
/** As mpv's sub-fps: 0 is mpv's own (the video's rate). */
export function subtitleFpsToMpvValue(choice: SubFpsChoice, videoFps: number | null): number {
  if (!choice || choice === 'default') return 0;
  if (choice === 'auto') return videoFps != null && videoFps > 0 ? videoFps : 0;
  return validateSubtitleFps(choice) ?? 0;
}
export function matchingSubtitleFpsPreset(value: number | null): string | null {
  if (value == null) return null;
  return SUBTITLE_FPS_PRESETS.find((p) => Math.abs(p.value - value) < 0.001)?.label ?? null;
}
export function formatSubtitleFps(value: number | null | undefined, digits = 3): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return '-';
  const preset = matchingSubtitleFpsPreset(value);
  if (preset) return preset;
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(digits).replace(/\.?0+$/, '');
}
/** A stored choice made safe: unknown → 'default'. */
export const cleanSubFps = (c: unknown): SubFpsChoice => (c === 'auto' ? 'auto' : typeof c === 'string' && validateSubtitleFps(c) != null ? c.trim() : 'default');
/** The choices of a picker: none, the video's (with its rate when known), the presets, and «custom» for a rate of one's own. */
export function subFpsOptions(labels: { none: string; auto: string; custom?: string }, videoFps: number | null): [string, string][] {
  return [['default', labels.none], ['auto', videoFps ? `${labels.auto} · ${formatSubtitleFps(videoFps, 6)}` : labels.auto], ...SUBTITLE_FPS_PRESETS.map((p) => [p.label, p.label] as [string, string]), ...(labels.custom ? [['custom', labels.custom] as [string, string]] : [])];
}
