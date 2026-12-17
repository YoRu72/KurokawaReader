// mpv's options that are set once a file has loaded, and again live from the player's menus (the open's own options —
// engine.ts, mpvOptions.ts — are the ones mpv must have before): debanding (none, the CPU filter or the GPU's, with
// its strength), and on the phone — its mpv takes only a fixed list at open — Anime4K and hdr-toys from the shaders
// pack, the HDR curve, the reader's mpv.conf lines past that list, and the reader's Lua scripts. A computer's shell
// sets its shaders at open; here they are only changed live. Loaded with the player's first file.
import { getPrefs, type PlayerPrefs } from './prefs';
import { DEBAND_CPU_VF, MPV_OPEN_KEYS } from './mpvOptions';
import type { MpvControl } from './mpv';

export type Debanding = 'none' | 'cpu' | 'gpu';
/** The strength's settings, their ends and defaults (mpv's deband-* properties). */
export const DEBAND_SETTINGS = [
  { key: 'debandIterations', prop: 'deband-iterations', min: 0, max: 16, def: 1 },
  { key: 'debandThreshold', prop: 'deband-threshold', min: 0, max: 200, def: 48 },
  { key: 'debandRange', prop: 'deband-range', min: 1, max: 64, def: 16 },
  { key: 'debandGrain', prop: 'deband-grain', min: 0, max: 200, def: 32 },
] as const;
export type DebandKey = typeof DEBAND_SETTINGS[number]['key'];
/** The debanding chosen: the newer setting, else the older GPU switch. */
export const debandOf = (P: Partial<Pick<PlayerPrefs, 'debanding' | 'deband'>>): Debanding => (P.debanding === 'cpu' || P.debanding === 'gpu' || P.debanding === 'none' ? P.debanding : P.deband ? 'gpu' : 'none');
export const debandValue = (P: Partial<PlayerPrefs>, k: DebandKey): number => { const s = DEBAND_SETTINGS.find((x) => x.key === k)!; const v = Number(P[k]); return Number.isFinite(v) ? Math.max(s.min, Math.min(s.max, Math.round(v))) : s.def; };
/** What a choice sets: mpv's GPU switch and strength, the CPU filter added or taken out. The prefs change kept with it
 *  (the GPU switch the decoding settings read follows). */
export function debandPlan(P: Partial<PlayerPrefs>): { props: [string, string][]; vf: 'add' | 'remove' } {
  const m = debandOf(P); return { props: [['deband', m === 'gpu' ? 'yes' : 'no'], ...DEBAND_SETTINGS.map((s) => [s.prop, String(debandValue(P, s.key))] as [string, string])], vf: m === 'cpu' ? 'add' : 'remove' };
}
export function applyDeband(mpv: MpvControl, P: Partial<PlayerPrefs> = getPrefs()): void {
  const p = debandPlan(P); for (const [k, v] of p.props) mpv.set(k, v);
  mpv.command('vf', 'remove', '@deband'); if (p.vf === 'add') mpv.command('vf', 'add', DEBAND_CPU_VF);
}

/** Anime4K is not run on 4K or larger pictures (it would only slow them). */
export const tooBigForAnime4k = (w: number, h: number): boolean => w >= 3840 || h >= 2160;
/** mpv's list separator for paths: «;» on Windows, «:» elsewhere. */
const listSep = (): string => (/^win/.test((window as unknown as { kurokawaTools?: { os?: string } }).kurokawaTools?.os ?? '') ? ';' : ':');
/** The chosen shaders (Anime4K — for anime, or as asked in the player —, hdr-toys with its curve; on a computer the
 *  catalogue's too) set on mpv now, with the options they need. False: the shaders pack is not here. */
export async function applyShaders(mpv: MpvControl, o: { anime: boolean; w: number; h: number; P?: PlayerPrefs }): Promise<boolean> {
  const P = o.P ?? getPrefs(); const K = await import('../packs'); const st = (await K.status().catch(() => null)) as { shaders?: { version: string | null; dir?: string } } | null;
  const dir = st?.shaders?.version ? st.shaders.dir : null; const anyOn = !!P.anime4k || Object.values(P.shaders ?? {}).some((x) => x?.on);
  if (!dir) { if (!anyOn) mpv.set('glsl-shaders', ''); return !anyOn; }
  const S = await import('./shaderCatalog'); const desk = !!(window as unknown as { kurokawaTools?: unknown }).kurokawaTools;
  // (The phone: Anime4K and hdr-toys only — the catalogue's others are a computer's.)
  const shaders = desk ? P.shaders ?? {} : { ...(P.shaders?.['hdr-toys'] ? { 'hdr-toys': P.shaders['hdr-toys'] } : {}) };
  const plan = S.shaderPlan(dir, { anime4k: !!P.anime4k && !tooBigForAnime4k(o.w, o.h), anime4kMode: P.anime4kMode ?? 'A', anime4kTier: P.anime4kTier ?? (desk ? 'hq' : 'fast'), anime4kAnimeOnly: P.anime4kAnimeOnly !== false, shaders, hdrTone: P.hdrTone, hdrGamut: P.hdrGamut, hdrToSdr: desk ? P.hdrToSdr !== false : false, rtxHdr: desk && !!P.rtxHdr }, o.anime);
  mpv.set('glsl-shaders', plan.shaders.join(listSep()));
  for (const l of plan.lines) { const i = l.indexOf('='); if (i > 0) mpv.set(l.slice(0, i), l.slice(i + 1)); }
  return true;
}

/** The reader's mpv.conf lines the phone's mpv did not take at open (mpvOptions.ts MPV_OPEN_OPTIONS): set as
 *  properties once the file is in; the keys that load code or open a door are never set. */
export function confLeftovers(conf: string): [string, string][] {
  const out: [string, string][] = [];
  for (const line of (conf ?? '').split('\n')) {
    const l = line.trim().replace(/^--/, ''); if (!l || l.startsWith('#')) continue; const i = l.indexOf('='); const k = (i > 0 ? l.slice(0, i) : l).trim(); const v = i > 0 ? l.slice(i + 1).trim() : 'yes';
    if (!/^[a-z0-9-]+$/i.test(k) || MPV_OPEN_KEYS.includes(k) || k === 'vo' || /^(scripts?|load-scripts?|script-opts|input-|ytdl-raw|screenshot-(directory|template)|config|include|profile|gpu-context)/i.test(k)) continue;
    out.push([k, v]);
  }
  return out;
}

/** Everything above once the file has loaded: debanding (both), and on the phone the shaders, the curve, the reader's
 *  lines and scripts. */
export async function afterLoad(mpv: MpvControl, o: { anime: boolean; w: number; h: number }): Promise<void> {
  const P = getPrefs(); const desk = !!(window as unknown as { kurokawaTools?: unknown }).kurokawaTools;
  if (debandOf(P) !== 'none' || P.debandIterations !== undefined) applyDeband(mpv, P);
  if (desk) return;
  if (P.anime4k || Object.values(P.shaders ?? {}).some((x) => x?.on)) await applyShaders(mpv, { ...o, P }).catch(() => false);
  if (P.toneMapping) mpv.set('tone-mapping', P.toneMapping);
  for (const [k, v] of confLeftovers(P.mpvConf ?? '')) mpv.set(k, v);
  if (P.luaOn && P.luaScripts?.some((s) => s.on)) await (await import('./luaScripts')).loadOn(mpv, P.luaScripts).catch(() => undefined);
}
