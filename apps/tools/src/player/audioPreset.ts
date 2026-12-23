// The player's sound presets (Normal, Voice boost, Night, Bass) and the volume boost past 100 %, with no page in
// them (tested alone): each preset's shape — filters, a compressor, a makeup gain — for the in-app <video>'s audio
// graph (audio.ts), the same preset as mpv's audio filter and volume (the Android engine), whether the graph is
// needed at all (Normal at ≤ 100 % with nothing else asked: the sound goes straight out), and the audio track and
// delay remembered per title (the show, or the file).
export type AudioPreset = 'normal' | 'voice' | 'night' | 'bass' | 'lessBass';
export const AUDIO_PRESETS: AudioPreset[] = ['normal', 'voice', 'night', 'bass', 'lessBass'];
/** The volume's ceiling: 200 % (the web view's graph, the phone's mpv); a computer's mpv: 600 %, mpv's own ceiling there. */
export const BOOST_MAX = 2;
export const BOOST_MAX_PC_MPV = 6;
/** The phone's mpv: up to 300 % (Settings' boost, 0…200 above 100 %, is its volume-max). */
export const BOOST_MAX_PHONE_MPV = 3;
/** The phone's mpv's volume-max (%) for the boost setting: 100 + the boost, 100…300. */
export const phoneVolumeMax = (boost: number): number => 100 + Math.max(0, Math.min(200, Math.round(isFinite(boost) ? boost : 100)));

export interface PresetFilter { type: 'highpass' | 'lowshelf' | 'peaking' | 'highshelf'; f: number; q: number; g: number }
export interface PresetComp { threshold: number; knee: number; ratio: number; attack: number; release: number }
export interface PresetShape { filters: PresetFilter[]; comp?: PresetComp; /** dB after the chain. */ makeup: number }

export const PRESET_SHAPES: Record<AudioPreset, PresetShape> = {
  normal: { filters: [], makeup: 0 },
  // (Speech forward: the boom lowered 3 dB at 300 Hz, the presence raised 5 dB at 2.8 kHz.)
  voice: { filters: [{ type: 'peaking', f: 300, q: 1, g: -3 }, { type: 'peaking', f: 2800, q: 1, g: 5 }], makeup: 0 },
  // (Night: loud and quiet brought together — a compressor, ratio 3 from -20 dB, 20 ms / 300 ms, and 4 dB of makeup.)
  night: { filters: [], comp: { threshold: -20, knee: 9.03, ratio: 3, attack: 0.02, release: 0.3 }, makeup: 4 },
  // (Bass: a low shelf at 110 Hz raised 7 dB.)
  bass: { filters: [{ type: 'lowshelf', f: 110, q: 0.6, g: 7 }], makeup: 0 },
  // (Less bass: the same shelf lowered 8 dB — thin speakers, neighbours.)
  lessBass: { filters: [{ type: 'lowshelf', f: 110, q: 0.6, g: -8 }], makeup: 0 },
};
export const isPreset = (v: unknown): v is AudioPreset => typeof v === 'string' && (AUDIO_PRESETS as string[]).includes(v);
export const clampBoost = (v: number, max = BOOST_MAX): number => (isFinite(v) ? Math.max(0, Math.min(max, v)) : 1);
/** The audio graph needed: a preset other than Normal, the volume past 100 %, or one of the other sound choices. */
export const graphNeeded = (o: { preset: AudioPreset; gain: number; others: boolean }): boolean => o.preset !== 'normal' || o.gain > 1.001 || o.others;

const n = (x: number): string => String(Math.round(x * 1000) / 1000);
/** The equaliser's bands (Hz) as audio.ts has them: the first a low shelf, the last a high shelf. */
const EQ_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
/** The level measured for «Skip silences» on a stream (silence.ts): the loudest sample of the last 0.1–0.2 s, by a
 *  filter of its own under a name mpv can be asked by. The frames are cut to one length first: «Even out the loudness»
 *  gives half-second ones, whose peak would stay for seconds. Last, after the effects: that one also holds nearly 4 s of
 *  sound back, and a level taken before it is that much ahead of what is heard. */
const LEVEL = '@ktlevel:lavfi=[asetnsamples=n=4096:p=0,astats=metadata=1:reset=2:measure_perchannel=none:measure_overall=Peak_level]';
/** What mpv is asked for: that filter's metadata whole — never one name inside it (af-metadata/ktlevel/…), which ends mpv 0.37 itself. */
export const LEVEL_PROP = 'af-metadata/ktlevel';
/** A preset, and the player's other sound choices — the equaliser, loudness evened out, mono, the balance —, as mpv's
 *  `af` (one lavfi graph, a limiter last; '' when nothing is asked) and its volume (0…200). */
export function mpvAudio(o: { preset: AudioPreset; volume: number; eq?: { on: boolean; bands: number[]; pre: number }; normalize?: boolean; mono?: boolean; balance?: number; /** Left and right swapped (audioChannels.ts swapFilter). */ swap?: boolean; /** The sound's level measured too (LEVEL). */ level?: boolean }): { af: string; volume: number } {
  const s = PRESET_SHAPES[o.preset] ?? PRESET_SHAPES.normal; const parts: string[] = [];
  if (o.eq?.on) {
    if (o.eq.pre) parts.push(`volume=${n(o.eq.pre)}dB`);
    o.eq.bands.forEach((g, i) => { if (!g || i >= EQ_HZ.length) return; const f = EQ_HZ[i]; parts.push(i === 0 ? `bass=g=${n(g)}:f=${f}` : i === EQ_HZ.length - 1 ? `treble=g=${n(g)}:f=${f}` : `equalizer=f=${f}:t=q:w=1.1:g=${n(g)}`); });
  }
  for (const f of s.filters) {
    if (f.type === 'highpass') parts.push(`highpass=f=${n(f.f)}`);
    else if (f.type === 'lowshelf') parts.push(`bass=g=${n(f.g)}:f=${n(f.f)}:w=${n(f.q)}`);
    else if (f.type === 'highshelf') parts.push(`treble=g=${n(f.g)}:f=${n(f.f)}`);
    else parts.push(`equalizer=f=${n(f.f)}:t=q:w=${n(f.q)}:g=${n(f.g)}`);
  }
  if (s.comp) parts.push(`acompressor=threshold=${n(Math.pow(10, s.comp.threshold / 20))}:ratio=${n(s.comp.ratio)}:attack=${n(s.comp.attack * 1000)}:release=${n(s.comp.release * 1000)}:makeup=${n(Math.max(1, Math.pow(10, Math.max(0, s.makeup) / 20)))}`);
  else if (s.makeup) parts.push(`volume=${n(s.makeup)}dB`);
  // (Frame length × window size is the look-ahead the sound waits on at each start and seek: 250 ms × 15.)
  if (o.normalize) parts.push('dynaudnorm=f=250:g=15:p=0.9:m=4:b=1');
  if (o.mono) parts.push('aformat=channel_layouts=mono');
  else if (o.swap) parts.push('pan=stereo|c0=c1|c1=c0');
  const bal = Math.max(-100, Math.min(100, o.balance ?? 0)); if (bal) parts.push(`stereotools=balance_out=${n(bal / 100)}`);
  if (parts.length) parts.push('alimiter=limit=0.97');
  return { af: [...(parts.length ? [`lavfi=[${parts.join(',')}]`] : []), ...(o.level ? [LEVEL] : [])].join(','), volume: Math.round(clampBoost(o.volume) * 100) };
}

// ---- the audio track and delay per title (the show, or the file): this device's storage, the newest 200
export interface TitleAudio { /** The track: its language and name, and its place among the audio tracks. */ track?: { lang: string; label: string; i: number }; delay?: number; at: number }
const KEY = 'kt.player.audioFor';
const read = (): Record<string, TitleAudio> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };
export const titleAudio = (title: string): TitleAudio | undefined => read()[title];
export function rememberTitleAudio(title: string, o: { track?: TitleAudio['track']; delay?: number }): void {
  const all = read(); const prev = all[title] ?? { at: 0 }; all[title] = { ...prev, ...o, at: Date.now() };
  if (all[title].delay === 0) delete all[title].delay;
  const keys = Object.keys(all); if (keys.length > 200) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 200)) delete all[k];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full */ }
}
/** The remembered track among those listed now: the same language and name, else the same language, else the same place. */
export function matchTrack(want: TitleAudio['track'], list: { lang: string; label: string }[]): number {
  if (!want || !list.length) return -1;
  let i = list.findIndex((x) => x.lang === want.lang && x.label === want.label); if (i >= 0) return i;
  if (want.lang) { i = list.findIndex((x) => x.lang === want.lang); if (i >= 0) return i; }
  return want.i >= 0 && want.i < list.length ? want.i : -1;
}
