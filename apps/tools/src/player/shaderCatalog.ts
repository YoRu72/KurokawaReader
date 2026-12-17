// (A computer's mpv) GLSL shaders from the «shaders» pack (desktop/shaders-pack.cjs): Anime4K's modes and the shader
// catalogue — upscalers, prescalers, chroma, sharpeners, HDR tone mapping —, each in its stage of the chain (prescale,
// restore, chroma, sharpen, tone map), with the mpv options a shader needs beside it and those it cannot run with.
// Pure: the reader's choices in, mpv's glsl-shaders list and option lines out (the pack's folder given).
export type ShaderStage = 'prescale' | 'restore' | 'chroma' | 'sharpen' | 'tonemap';
export interface ShaderVariant { id: string; files: string[] }
export interface ShaderEntry { id: string; name: string; tier: 'fast' | 'quality' | 'heavy'; content: 'all' | 'anime' | 'hdr'; stage: ShaderStage; source: string; files: string[]; variants?: ShaderVariant[]; companion?: Record<string, string>; conflicts?: ('hdrToSdr' | 'rtxHdr')[] }
export const STAGE_ORDER: Record<ShaderStage, number> = { prescale: 10, restore: 20, chroma: 30, sharpen: 40, tonemap: 90 };
export const SHADER_CATALOG: ShaderEntry[] = [
  { id: 'fsrcnnx', name: 'FSRCNNX', tier: 'quality', content: 'all', stage: 'prescale', source: 'https://github.com/igv/FSRCNN-TensorFlow', files: ['FSRCNNX_x2_16-0-4-1.glsl'], variants: [{ id: 'hq', files: ['FSRCNNX_x2_16-0-4-1.glsl'] }, { id: 'light', files: ['FSRCNNX_x2_8-0-4-1.glsl'] }] },
  { id: 'fsr', name: 'AMD FSR', tier: 'fast', content: 'all', stage: 'prescale', source: 'https://gist.github.com/agyild/82219c545228d70c5604f865ce0b0ce5', files: ['FSR.glsl'] },
  { id: 'nis', name: 'NVIDIA NIS', tier: 'fast', content: 'all', stage: 'prescale', source: 'https://gist.github.com/agyild/7e8951915b2bf24526a9343d951db214', files: ['NVScaler.glsl'] },
  { id: 'sgsr', name: 'Snapdragon SGSR', tier: 'fast', content: 'all', stage: 'prescale', source: 'https://gist.github.com/agyild/7715b6b1f38427839d58f80884902cab', files: ['SGSR.glsl'] },
  { id: 'ravu', name: 'RAVU Lite', tier: 'fast', content: 'anime', stage: 'prescale', source: 'https://github.com/bjin/mpv-prescalers', files: ['ravu-lite-r3.hook'], variants: [{ id: 'r3', files: ['ravu-lite-r3.hook'] }, { id: 'r4', files: ['ravu-lite-r4.hook'] }, { id: 'r2', files: ['ravu-lite-r2.hook'] }] },
  { id: 'nnedi3', name: 'NNEDI3', tier: 'heavy', content: 'all', stage: 'prescale', source: 'https://github.com/bjin/mpv-prescalers', files: ['nnedi3-nns32-win8x4.hook'], variants: [{ id: 'nns32', files: ['nnedi3-nns32-win8x4.hook'] }, { id: 'nns64', files: ['nnedi3-nns64-win8x4.hook'] }, { id: 'nns128', files: ['nnedi3-nns128-win8x4.hook'] }] },
  { id: 'ssimsuperres', name: 'SSimSuperRes', tier: 'quality', content: 'all', stage: 'restore', source: 'https://gist.github.com/igv/2364ffa6e81540f29cb7ab4c9bc05b6b', files: ['SSimSuperRes.glsl'] },
  { id: 'krig', name: 'KrigBilateral', tier: 'quality', content: 'all', stage: 'chroma', source: 'https://gist.github.com/igv/a015fc885d5c22e6891820ad89555637', files: ['KrigBilateral.glsl'] },
  { id: 'adaptive-sharpen', name: 'Adaptive Sharpen', tier: 'fast', content: 'all', stage: 'sharpen', source: 'https://gist.github.com/igv/8a77e4eb8276753b54bb94c1c50c317e', files: ['adaptive-sharpen.glsl'] },
  { id: 'cas', name: 'Contrast Adaptive Sharpening', tier: 'fast', content: 'all', stage: 'sharpen', source: 'https://gist.github.com/agyild/bbb4e58298b2f86aa24da3032a0d2ee6', files: ['CAS.glsl'] },
  { id: 'hdr-toys', name: 'hdr-toys', tier: 'quality', content: 'hdr', stage: 'tonemap', source: 'https://github.com/natural-harmonia-gropius/hdr-toys', files: ['clip_both.glsl', 'pq_inv.glsl', 'astra.glsl', 'bottosson.glsl', 'bt1886.glsl'],
    companion: { 'tone-mapping': 'clip', 'gamut-mapping-mode': 'clip', 'target-colorspace-hint': 'no', 'target-prim': 'bt.2020', 'target-trc': 'pq' }, conflicts: ['hdrToSdr', 'rtxHdr'] },
];
export type Anime4kMode = 'A' | 'B' | 'C' | 'AA' | 'BB' | 'CA';
export const ANIME4K_MODES: Anime4kMode[] = ['A', 'B', 'C', 'AA', 'BB', 'CA'];
const CLAMP = 'Anime4K_Clamp_Highlights.glsl', D2 = 'Anime4K_AutoDownscalePre_x2.glsl', D4 = 'Anime4K_AutoDownscalePre_x4.glsl', UP_M = 'Anime4K_Upscale_CNN_x2_M.glsl', RE_M = 'Anime4K_Restore_CNN_M.glsl', RES_M = 'Anime4K_Restore_CNN_Soft_M.glsl';
/** The sizes of Anime4K's networks: light (S — a phone's Fast), fast (M — Balanced), high (L), hq (VL — a computer's best). */
export type Anime4kTier = 'light' | 'fast' | 'high' | 'hq';
export function anime4kFiles(mode: Anime4kMode, tier: Anime4kTier): string[] {
  const b = tier === 'hq' ? 'VL' : tier === 'high' ? 'L' : tier === 'light' ? 'S' : 'M'; const re = `Anime4K_Restore_CNN_${b}.glsl`, res = `Anime4K_Restore_CNN_Soft_${b}.glsl`, up = `Anime4K_Upscale_CNN_x2_${b}.glsl`, dn = `Anime4K_Upscale_Denoise_CNN_x2_${b}.glsl`;
  switch (mode) {
    case 'B': return [CLAMP, res, up, D2, D4, UP_M];
    case 'C': return [CLAMP, dn, D2, D4, UP_M];
    case 'AA': return [CLAMP, re, up, RE_M, D2, D4, UP_M];
    case 'BB': return [CLAMP, res, up, D2, RES_M, D4, UP_M];
    case 'CA': return [CLAMP, dn, D2, D4, RE_M, UP_M];
    default: return [CLAMP, re, up, D2, D4, UP_M];
  }
}
/** hdr-toys' tone mappings and gamut mappings (the pack has each); astra and bottosson the default. */
export const HDR_TONES = ['astra', 'bt2390', 'reinhard', 'linear'] as const; export const HDR_GAMUTS = ['bottosson', 'clip', 'jedypod'] as const;
export type HdrTone = typeof HDR_TONES[number]; export type HdrGamut = typeof HDR_GAMUTS[number];
/** hdr-toys' chain: PQ in, the tone and gamut mapping chosen, BT.1886 out. */
export const hdrToysFiles = (tone?: string, gamut?: string): string[] => ['clip_both.glsl', 'pq_inv.glsl', `${(HDR_TONES as readonly string[]).includes(tone ?? '') ? tone : 'astra'}.glsl`, `${(HDR_GAMUTS as readonly string[]).includes(gamut ?? '') ? gamut : 'bottosson'}.glsl`, 'bt1886.glsl'];
export interface ShaderChoices { hdrTone?: string; hdrGamut?: string; anime4k: boolean; anime4kMode: Anime4kMode; anime4kTier: Anime4kTier; anime4kAnimeOnly: boolean; shaders: Record<string, { on?: boolean; variant?: string }>; hdrToSdr: boolean; rtxHdr: boolean }
/** Whether a catalogue entry is held off by another setting (HDR to SDR, RTX Video HDR). */
export const blockedBy = (e: ShaderEntry, c: Pick<ShaderChoices, 'hdrToSdr' | 'rtxHdr'>): boolean => !!e.conflicts?.some((k) => c[k]);
/** mpv's glsl-shaders (Anime4K first — for anime when asked —, then the catalogue by stage) and the option lines the
 *  chosen shaders need, from the pack's folder. */
export function shaderPlan(dir: string, c: ShaderChoices, anime: boolean): { shaders: string[]; lines: string[] } {
  const base = dir.replace(/\\/g, '/').replace(/\/+$/, ''); const at = (f: string) => `${base}/${f}`;
  const stages: { order: number; paths: string[] }[] = []; const props: Record<string, string> = {};
  if (c.anime4k && (!c.anime4kAnimeOnly || anime)) stages.push({ order: 0, paths: anime4kFiles(c.anime4kMode, c.anime4kTier).map(at) });
  for (const e of SHADER_CATALOG) {
    const s = c.shaders[e.id]; if (!s?.on || blockedBy(e, c)) continue;
    const files = e.id === 'hdr-toys' ? hdrToysFiles(c.hdrTone, c.hdrGamut) : e.variants?.length ? (e.variants.find((v) => v.id === s.variant) ?? e.variants[0]).files : e.files;
    stages.push({ order: STAGE_ORDER[e.stage], paths: files.map(at) }); Object.assign(props, e.companion ?? {});
  }
  stages.sort((a, b) => a.order - b.order);
  return { shaders: stages.flatMap((s) => s.paths), lines: Object.entries(props).map(([k, v]) => `${k}=${v}`) };
}
