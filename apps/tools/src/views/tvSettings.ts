// Settings → TV & Movies: the stream service as its configure page offers it — the sites it reads, the order, the
// qualities left out, a language put first —, the quality wanted and what decides among equals, the Debrid
// add-on's key used or not, or a configuration copied from the stream service's own page; a link to the series
// followed (the «New episodes» manager).
import { layout, setLayout, presetOf, applyPreset, type HomePreset } from '../library/homeLayout';
import { hideSeenOn, setHideSeen } from '../library/hideSeen';
import { tastePicks, setTastePicks, TASTE_MAX } from '../tv/tastePicks';
import { GENRES } from '../tv/cinemeta';
import { h, icon, pickButton, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { updateSettings, getSettings } from '../settings';
import { PROVIDERS, QUALITY_OUT, tvPrefs, type TvPrefs } from '../tv/torrentio';
import { follows } from '../tv/library';
import { favouritesRow } from './favouritesSheet';
import { tvKeysRows } from './tvKeys';

const LANGS: [string, string][] = [['', '—'], ['english', 'English'], ['arabic', 'العربية'], ['japanese', '日本語'], ['korean', '한국어'], ['chinese', '中文'], ['french', 'Français'], ['german', 'Deutsch'], ['spanish', 'Español'], ['latino', 'Latino'], ['portuguese', 'Português'], ['italian', 'Italiano'], ['russian', 'Русский'], ['turkish', 'Türkçe'], ['hindi', 'हिन्दी']];
/** The genres liked (five at most: the others wait until one is let go). */
function tasteChips(): HTMLElement {
  const box = h('div', { class: 'chip-row wrap tv-taste' });
  const name = (g: string) => { const k = `tvGenre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'tvFilm'); return v && v !== k ? v : g; };
  const draw = () => { const on = tastePicks(); box.replaceChildren(...GENRES.movie.map((g) => h('button', { type: 'button', class: 'chip small' + (on.includes(g) ? ' on' : ''), 'data-genre': g, 'aria-pressed': String(on.includes(g)), disabled: !on.includes(g) && on.length >= TASTE_MAX, onclick: () => { setTastePicks(on.includes(g) ? on.filter((x) => x !== g) : [...on, g]); draw(); } }, name(g)))); };
  draw(); return box;
}
export function tvSettingsCard(rerender: () => void): HTMLElement {
  const p = tvPrefs(); const set = (o: Partial<TvPrefs>) => updateSettings({ tv: { ...tvPrefs(), ...o } });
  const row = (label: string, control: Node, hint?: string) => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
  const multi = (opts: [string, string][], on: string[], setTo: (v: string[]) => void) => { const box = h('div', { class: 'chip-row wrap' }); const draw = () => box.replaceChildren(...opts.map(([v, l]) => h('button', { type: 'button', class: 'chip small' + (on.includes(v) ? ' on' : ''), onclick: () => { on = on.includes(v) ? on.filter((x) => x !== v) : [...on, v]; setTo(on); draw(); } }, l))); draw(); return box; };
  const fl = follows();
  return h('section', { class: 'card', id: 'tv' }, h('h3', null, t('navTv')), h('p', { class: 'hint' }, t('tvSettingsHint')),
    row(t('animeQuality'), pickButton(t('animeQuality'), [['', t('allQualities')], ['2160', '2160p'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']], p.quality, (v) => set({ quality: v as '' }), t('close'))),
    row(t('animeLookup'), pickButton(t('animeLookup'), [['quality', t('lookupQuality')], ['size', t('lookupSize')], ['seeders', t('lookupSeeders')]], p.lookup, (v) => set({ lookup: v as 'quality' }), t('close'))),
    favouritesRow(),
    h('span', { class: 'label' }, t('tvProviders')), multi(PROVIDERS.map(([v], i): [string, string] => [v, t('tvSiteN', { n: localDigits(i + 1) })]), p.providers, (v) => set({ providers: v.length ? v : ['yts'] })),
    row(t('tvSort'), pickButton(t('tvSort'), [['qualitysize', t('tvSortQualitySize')], ['quality', t('tvSortQuality')], ['seeders', t('sortSeeds')], ['size', t('sortSize')]], p.sort, (v) => set({ sort: v as 'quality' }), t('close'))),
    h('span', { class: 'label' }, t('tvLeaveOut')), multi(QUALITY_OUT, p.qualityOut, (v) => set({ qualityOut: v })),
    row(t('tvLanguage'), pickButton(t('tvLanguage'), LANGS, p.language, (v) => set({ language: v }), t('close')), t('tvLanguageHint')),
    h('label', { class: 'row switch-row' }, h('span', null, t('tvUseDebrid'), h('small', { class: 'src' }, t('tvUseDebridHint'))), h('input', { type: 'checkbox', role: 'switch', checked: p.debrid, onchange: (e: Event) => set({ debrid: (e.target as HTMLInputElement).checked }) })),
    // (The home chosen at the first start — ui/onboard.ts —, and the genres picked there that seed «Picked for you».)
    row(t('obHomeLayout'), pickButton<string>(t('obHomeLayout'), [['featured', t('obFeatured'), t('obFeaturedHint')], ['simple', t('obSimple'), t('obSimpleHint')], ...(presetOf() ? [] : [['own', t('obHomeOwn')] as [string, string]])], presetOf() ?? 'own', (v) => { if (v !== 'own') { applyPreset(v as HomePreset); rerender(); } }, t('close'))),
    h('span', { class: 'label' }, t('obGenres')), tasteChips(), h('small', { class: 'src tv-taste-hint' }, t('obGenresHint', { max: localDigits(TASTE_MAX) })),
    h('label', { class: 'row switch-row' }, h('span', null, t('hideUnreleased'), h('small', { class: 'src' }, t('hideUnreleasedHint'))), h('input', { type: 'checkbox', role: 'switch', checked: layout().hideUnreleased, onchange: (e: Event) => setLayout({ hideUnreleased: (e.target as HTMLInputElement).checked }) })),
    h('label', { class: 'row switch-row home-hideseen' }, h('span', null, t('hideSeen'), h('small', { class: 'src' }, t('hideSeenHint'))), h('input', { type: 'checkbox', role: 'switch', checked: hideSeenOn(), onchange: (e: Event) => setHideSeen((e.target as HTMLInputElement).checked) })),
    // (Anime kept out of the rows here — it has its own tab: tv/animeHide.ts.)
    h('label', { class: 'row switch-row tv-hide-anime' }, h('span', null, t('hlHideAnime'), h('small', { class: 'src' }, t('hlHideAnimeHint'))), h('input', { type: 'checkbox', role: 'switch', checked: !!layout().hideAnime, onchange: (e: Event) => setLayout({ hideAnime: (e.target as HTMLInputElement).checked }) })),
    row(t('tvCustom'), h('input', { type: 'text', dir: 'ltr', value: p.custom, placeholder: 'https://…/manifest.json', autocomplete: 'off', onchange: (e: Event) => { set({ custom: (e.target as HTMLInputElement).value.trim() }); toast(t('save')); } }), t('tvCustomHint')),
    // (AI search with the reader's own Groq or OpenRouter key — off without one: views/tvAi.ts.)
    h('button', { type: 'button', class: 'dest-row tv-ai-set', onclick: () => void import('./tvAi').then((m) => m.aiSettingsSheet()) }, icon('flash'), h('span', { class: 'grow' }, t('aiSettings'), h('small', { class: 'src' }, t('aiSettingsRow')))),
    // (The series followed live in one list with the anime rules: «New episodes», src/views/autoManager.ts.)
    h('button', { type: 'button', class: 'dest-row auto-mgr-link', onclick: () => void import('./autoManager').then((m) => m.openAutoManager()) }, icon('bell'), h('span', { class: 'grow' }, t('autoMgrLink')), fl.length ? h('small', { class: 'src' }, localDigits(fl.length)) : null),
    // (The reader's own keys for title data and scores: views/tvKeys.ts.)
    tvKeysRows(rerender));
}
