// Which engine plays a source on Android when the engine setting is Automatic, and the engine chosen by hand for a
// title (kept, and used before the rule the next time that title plays). The rules, in order:
//   1. a container the web view cannot open (MKV, AVI, TS…) → mpv;
//   2. a codec the web view usually cannot play (HEVC, 10-bit, AC-3, E-AC-3, DTS, TrueHD, FLAC) named → mpv;
//   3. anime (an anime catalogue's id; the genre «anime»; «animation» from Japan) → mpv (styled subtitles);
//   4. by section: a file on the phone or a download → mpv; an online stream → the web view (its stream guard,
//      new addresses when one expires);
//   5. otherwise the web view.
export type EngineChoice = 'auto' | 'mpv' | 'web';
export type Engine = 'mpv' | 'web';
export type Section = 'files' | 'downloads' | 'anime' | 'online';
export interface EngineHints {
  /** The name, file name, address, stream title and description: all searched for the tokens. */
  texts: (string | undefined)[];
  videoId?: string; anilistId?: number; genres?: string[]; country?: string;
  section: Section;
}
export type EngineRule = 'container' | 'codec' | 'anime' | 'section' | 'default';

const NOT_WEB = /\.(mkv|avi|wmv|flv|ts|m2ts|mts|mpg|mpeg|ogv|rmvb|vob)(?:[?#]|$)/i;
const CODEC = /(?<![a-z0-9])(?:hevc|x265|h\.?265|10[\s._-]?bit|hi10p?|e-?ac-?3|ac-?3|ddp(?:5\.1)?|dts(?:-hd)?|truehd|flac)(?![a-z0-9])/i;
const tokens = (s: string | undefined): string[] => (s ?? '').toLowerCase().split(/[\s,;/|]+/).filter(Boolean);

export function autoEngine(x: EngineHints): { engine: Engine; rule: EngineRule } {
  const texts = x.texts.filter((s): s is string => !!s);
  const notWeb = texts.some((s) => NOT_WEB.test(s.trim()));
  if (notWeb) return { engine: 'mpv', rule: 'container' };
  if (texts.some((s) => CODEC.test(s))) return { engine: 'mpv', rule: 'codec' };
  const g = (x.genres ?? []).map((s) => s.toLowerCase());
  const anime = /^(kitsu|mal|anilist):/i.test(x.videoId ?? '') || !!x.anilistId || x.section === 'anime' || g.includes('anime')
    || (g.includes('animation') && tokens(x.country).some((c) => c === 'japan' || c === 'jp'));
  if (anime) return { engine: 'mpv', rule: 'anime' };
  if (x.section === 'files' || x.section === 'downloads') return { engine: 'mpv', rule: 'section' };
  return { engine: 'web', rule: 'default' };
}
/** The section a source comes from. */
export function sectionOf(o: { task?: unknown; localPath?: string; meta?: { anilistId?: number } }): Section {
  if (o.task) return 'downloads';
  if (o.meta?.anilistId) return 'anime';
  if (o.localPath) return 'files';
  return 'online';
}

// The engine chosen by hand per title (the show, or the file): kept in this device's storage, the newest 200.
const KEY = 'kt.player.engineFor';
const read = (): Record<string, { e: Engine; at: number }> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };
export function engineOverride(title: string): Engine | null { const e = read()[title]?.e; return e === 'mpv' || e === 'web' ? e : null; }
export function setEngineOverride(title: string, e: Engine | null): void {
  const all = read(); if (e) all[title] = { e, at: Date.now() }; else delete all[title];
  const keys = Object.keys(all); if (keys.length > 200) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 200)) delete all[k];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full */ }
}
/** The engine to use: the title's own choice, else the setting (Automatic: the rule). */
export function chooseEngine(setting: EngineChoice | undefined, title: string, hints: EngineHints): { engine: Engine; rule: EngineRule | 'override' | 'setting' } {
  const o = engineOverride(title); if (o) return { engine: o, rule: 'override' };
  const s = setting ?? 'auto';
  if (s !== 'auto') return { engine: s, rule: 'setting' };
  return autoEngine(hints);
}
/** A computer (Windows, mpv inside the window): for now mpv only when a hidden preference asks for it — `pcEngine:
 *  'mpv'` in the settings, or the key «kt.pcEngine» set to «mpv» (a settings backup carries either) — and the shell
 *  found libmpv-2.dll (the caller asks); otherwise the web view's own <video>, as before. */
export function pcEngineWanted(settings: { pcEngine?: unknown } | undefined): boolean {
  if (settings?.pcEngine === 'mpv') return true;
  try { return localStorage.getItem('kt.pcEngine') === 'mpv'; } catch { return false; }
}
/** The hints of a source as the player is given it (its name, address, file, the show's details). */
export function hintsOf(o: { url: string; name: string; localPath?: string; task?: { name?: string; meta?: { anilistId?: number; title?: string; filename?: string } }; meta?: { anilistId?: number; title?: string; filename?: string; provider?: string; genres?: string[]; country?: string } }): EngineHints {
  const m = o.task?.meta ?? o.meta; const g = o.meta as { genres?: string[]; country?: string; videoId?: string } | undefined;
  return { texts: [o.name, o.localPath, o.url.split(/[?#]/)[0], m?.filename, m?.title, o.task?.name], anilistId: m?.anilistId, genres: g?.genres, country: g?.country, videoId: g?.videoId, section: sectionOf({ task: o.task, localPath: o.localPath, meta: m }) };
}
