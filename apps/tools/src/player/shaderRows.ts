// (A computer's mpv) Settings → Playback → Video & decoder → «Shaders»: the shaders pack's line (not downloaded, coming,
// ready), Anime4K (on, its mode, its tier, anime only) and each shader of the catalogue (shaderCatalog.ts) as a switch,
// with its variant when it has several; one held off by HDR to SDR or RTX Video HDR said so. Turning one on with the
// pack not here offers it (packs.ts, the download card).
import { h, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getPrefs } from './prefs';
import { setDecoding } from './decodingState';
import { SHADER_CATALOG, ANIME4K_MODES, HDR_TONES, HDR_GAMUTS, blockedBy } from './shaderCatalog';
import type { PlayerPrefs } from './prefs';

/** Each entry's words (literal keys: the build finds every key it uses). */
const words = (): Record<string, { cat: string; desc: string; variants?: Record<string, [string, string]> }> => ({
  'fsrcnnx': { cat: t('sh_fsrcnnx_cat'), desc: t('sh_fsrcnnx_desc'), variants: { hq: [t('sh_fsrcnnx_hq'), t('sh_fsrcnnx_hq_sub')], light: [t('sh_fsrcnnx_light'), t('sh_fsrcnnx_light_sub')] } },
  'fsr': { cat: t('sh_fsr_cat'), desc: t('sh_fsr_desc') },
  'nis': { cat: t('sh_nis_cat'), desc: t('sh_nis_desc') },
  'sgsr': { cat: t('sh_sgsr_cat'), desc: t('sh_sgsr_desc') },
  'ravu': { cat: t('sh_ravu_cat'), desc: t('sh_ravu_desc'), variants: { r3: [t('sh_ravu_r3'), t('sh_ravu_r3_sub')], r4: [t('sh_ravu_r4'), t('sh_ravu_r4_sub')], r2: [t('sh_ravu_r2'), t('sh_ravu_r2_sub')] } },
  'nnedi3': { cat: t('sh_nnedi3_cat'), desc: t('sh_nnedi3_desc'), variants: { nns32: [t('sh_nnedi3_nns32'), t('sh_nnedi3_nns32_sub')], nns64: [t('sh_nnedi3_nns64'), t('sh_nnedi3_nns64_sub')], nns128: [t('sh_nnedi3_nns128'), t('sh_nnedi3_nns128_sub')] } },
  'ssimsuperres': { cat: t('sh_ssimsuperres_cat'), desc: t('sh_ssimsuperres_desc') },
  'krig': { cat: t('sh_krig_cat'), desc: t('sh_krig_desc') },
  'adaptive-sharpen': { cat: t('sh_adaptive_sharpen_cat'), desc: t('sh_adaptive_sharpen_desc') },
  'cas': { cat: t('sh_cas_cat'), desc: t('sh_cas_desc') },
  'hdr-toys': { cat: t('sh_hdr_toys_cat'), desc: t('sh_hdr_toys_desc') },
});
const modeWords = (): Record<string, [string, string]> => ({ A: [t('a4k_A'), t('a4k_A_sub')], B: [t('a4k_B'), t('a4k_B_sub')], C: [t('a4k_C'), t('a4k_C_sub')], AA: [t('a4k_AA'), t('a4k_AA_sub')], BB: [t('a4k_BB'), t('a4k_BB_sub')], CA: [t('a4k_CA'), t('a4k_CA_sub')] });

/** `phone`: the phone's rows — Anime4K and hdr-toys only (the catalogue's others are a computer's), no HDR-to-SDR lock
 *  (the phone has no such switch), Anime4K's Fast/Balanced/High. */
export function shaderRows(rerender: () => void, phone = false): HTMLElement {
  const P = getPrefs(); const W = words(); const M = modeWords();
  const set = (o: Partial<PlayerPrefs>) => { setDecoding(o as never); rerender(); };
  const want = async (o: Partial<PlayerPrefs>) => { set(o); const K = await import('../packs'); await K.ensurePacks(['shaders'], t('shPackWhy')).catch(() => false); rerender(); };
  const sw = (key: string, label: string, hint: string, on: boolean, fn: (v: boolean) => void, disabled = false) => h('label', { class: 'row switch-row', 'data-shader': key }, h('span', null, label, h('small', { class: 'src' }, hint)), h('input', { type: 'checkbox', role: 'switch', checked: on, disabled, onchange: (e: Event) => fn((e.target as HTMLInputElement).checked) }));
  const pick = (key: string, label: string, opts: [string, string, string?][], cur: string, fn: (v: string) => void) => h('div', { class: 'row', 'data-shader': key }, h('span', null, label), pickButton(label, opts, cur, fn, t('close')));
  // (The pack: ready, or not here with a Download, or coming with how far.)
  const state = h('small', { class: 'src', role: 'status' }); const get = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'get-shaders', hidden: true, onclick: async () => { get.disabled = true; const K = await import('../packs'); await K.ensurePacks(['shaders'], t('shPackWhy'), { start: true }).catch(() => false); rerender(); } }, t('download'));
  const packRow = h('div', { class: 'row kt-shader-pack', 'data-row': 'shadersPack' }, h('span', null, t('packShaders'), state), get);
  void import('../packs').then(async (K) => { const draw = async () => { const now = K.packNow(); if (now?.name === 'shaders') { packRow.dataset.state = 'getting'; state.textContent = `${localDigits(now.total ? Math.floor((now.done * 100) / now.total) : 0)}%`; get.hidden = true; return; }
    const st = await K.status().catch(() => null); const here = !!st?.shaders?.version; packRow.dataset.state = here ? 'ready' : 'none'; state.textContent = here ? t('shPackReady') : t('shPackNot'); get.hidden = here; };
    const off = K.onPackNow(() => { if (!packRow.isConnected) { off(); return; } void draw(); }); await draw(); });
  const sh = P.shaders ?? {}; const rows: HTMLElement[] = [packRow];
  rows.push(sw('anime4k', t('a4kTitle'), t('a4kHint'), !!P.anime4k, (v) => (v ? void want({ anime4k: true }) : set({ anime4k: false }))));
  if (P.anime4k) {
    rows.push(pick('anime4kMode', t('a4kMode'), ANIME4K_MODES.map((m) => [m, M[m][0], M[m][1]]), P.anime4kMode ?? 'A', (v) => set({ anime4kMode: v as PlayerPrefs['anime4kMode'] })));
    const tiers: [string, string][] = phone ? [['light', t('a4kLight')], ['fast', t('a4kBalanced')], ['high', t('a4kHigh')]] : [['hq', t('a4kHq')], ['high', t('a4kHigh')], ['fast', t('a4kFast')], ['light', t('a4kLight')]];
    rows.push(pick('anime4kTier', t('a4kTier'), tiers, P.anime4kTier ?? (phone ? 'fast' : 'hq'), (v) => set({ anime4kTier: v as PlayerPrefs['anime4kTier'] })));
    rows.push(sw('anime4kAnimeOnly', t('a4kAnimeOnly'), t('a4kAnimeOnlyHint'), P.anime4kAnimeOnly !== false, (v) => set({ anime4kAnimeOnly: v })));
  }
  for (const e of SHADER_CATALOG) {
    if (phone && e.id !== 'hdr-toys') continue;
    const w = W[e.id]; const cur = sh[e.id] ?? {}; const locked = !phone && blockedBy(e, { hdrToSdr: P.hdrToSdr !== false, rtxHdr: !!P.rtxHdr && P.hdrToSdr === false });
    const put = (o: { on?: boolean; variant?: string }) => ({ shaders: { ...(getPrefs().shaders ?? {}), [e.id]: { ...cur, ...o } } });
    rows.push(sw(e.id, `${e.name} · ${w.cat}`, locked ? `${w.desc} ${t('shLocked')}` : phone && e.id === 'hdr-toys' ? t('sh_hdr_toys_desc_phone') : w.desc, !!cur.on && !locked, (v) => (v ? void want(put({ on: true })) : set(put({ on: false }))), locked));
    // (hdr-toys: its tone mapping and gamut mapping — another player's choices.)
    if (cur.on && !locked && e.id === 'hdr-toys') {
      rows.push(pick('hdrTone', t('hdrTone'), HDR_TONES.map((v) => [v, t(`hdrTone_${v}` as 'hdrTone_astra')]), P.hdrTone ?? 'astra', (v) => set({ hdrTone: v as PlayerPrefs['hdrTone'] })));
      rows.push(pick('hdrGamut', t('hdrGamut'), HDR_GAMUTS.map((v) => [v, t(`hdrGamut_${v}` as 'hdrGamut_bottosson')]), P.hdrGamut ?? 'bottosson', (v) => set({ hdrGamut: v as PlayerPrefs['hdrGamut'] })));
    }
    if (cur.on && !locked && e.variants && w.variants) rows.push(pick(`${e.id}:variant`, t('shVariant'), e.variants.map((v) => [v.id, w.variants![v.id][0], w.variants![v.id][1]]), cur.variant ?? e.variants[0].id, (v) => set(put({ variant: v }))));
  }
  return h('div', { class: 'kt-set-rows kt-shader-rows' }, h('h4', null, t('shGroup')), h('p', { class: 'hint' }, t(phone ? 'shGroupHintPhone' : 'shGroupHint')), ...rows);
}
