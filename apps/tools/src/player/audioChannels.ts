// The sound's channels, as mpv takes them (no page in here; tested alone): every channel the file has — 5.1 or 7.1 out
// to a receiver over HDMI or a USB DAC —, as many as the output safely takes (the default), mono, stereo, and stereo
// with left and right swapped (a headset worn the wrong way round, a cable or a speaker wired so) — a pan filter on
// top of stereo. Chosen in Settings and live in the player's audio menu.
export type AudioChannels = 'all' | 'auto' | 'mono' | 'stereo' | 'swap';
export const AUDIO_CHANNELS: AudioChannels[] = ['auto', 'all', 'stereo', 'mono', 'swap'];
export const channelsOf = (v: unknown): AudioChannels => (AUDIO_CHANNELS as unknown[]).includes(v) ? v as AudioChannels : 'auto';
/** mpv's audio-channels for a choice. */
export function mpvChannels(v: unknown): string {
  const c = channelsOf(v); return c === 'all' ? 'auto' : c === 'auto' ? 'auto-safe' : c === 'swap' ? 'stereo' : c;
}
/** The swap's filter, a part of the player's one lavfi graph (audioPreset.ts mpvAudio); '' for the others. */
export const swapFilter = (v: unknown): string => (channelsOf(v) === 'swap' ? 'pan=stereo|c0=c1|c1=c0' : '');
/** The choice's words' keys (i18n). */
export const channelLabel = (c: AudioChannels): 'audioChannelsAuto' | 'audioChannelsAll' | 'audioChannelsStereo' | 'audioChannelsMono' | 'audioChannelsSwap' =>
  c === 'all' ? 'audioChannelsAll' : c === 'stereo' ? 'audioChannelsStereo' : c === 'mono' ? 'audioChannelsMono' : c === 'swap' ? 'audioChannelsSwap' : 'audioChannelsAuto';
