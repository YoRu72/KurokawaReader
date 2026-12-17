// Settings → TV & Movies, «Title data and scores»: the reader's own keys — the film and series database (the same key
// the plugins use), OMDb, MDBList and RPDB —, each optional and empty until given; with the database's key, text in the
// app's language, the region «where to watch» looks in, and the home rows by original language.
import { h } from '../ui/dom';
import { t, getLang } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { HOME_LANGS, homeLangs } from '../tv/feed';

// (The TV pages kept behind this one were made with the old keys and settings: dropped, to be made anew.)
const forget = () => window.dispatchEvent(new Event('kt:forget'));
const keyField = (label: string, hint: string, field: 'pluginTmdbKey' | 'omdbKey' | 'mdblistKey' | 'rpdbKey', cls: string, after?: () => void) =>
  h('label', { class: `field ${cls}` }, h('span', null, label), h('small', { class: 'src' }, hint),
    h('input', { type: 'password', dir: 'ltr', autocomplete: 'off', spellcheck: 'false', value: getSettings()[field] ?? '', onchange: (e: Event) => { updateSettings({ [field]: (e.target as HTMLInputElement).value.trim() }); forget(); after?.(); } }));
const langLabel = (code: string) => { try { return new Intl.DisplayNames([getLang()], { type: 'language' }).of(code) ?? code; } catch { return code; } };
export function tvKeysRows(rerender: () => void): HTMLElement {
  const s = getSettings(); const on = !!(s.pluginTmdbKey ?? '').trim();
  const langs = homeLangs(s.tvHomeLangs, getLang());
  const chips = h('div', { class: 'chip-row wrap tm-langs' }, ...HOME_LANGS.map((l) => h('button', { type: 'button', class: 'chip small' + (langs.includes(l) ? ' on' : ''), 'aria-pressed': String(langs.includes(l)), 'data-lang': l, onclick: () => {
    const cur = homeLangs(getSettings().tvHomeLangs, getLang()); updateSettings({ tvHomeLangs: cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l].slice(-4) }); forget(); rerender();
  } }, langLabel(l))));
  return h('div', { class: 'tm-keys' },
    h('h4', { class: 'label' }, t('tmKeysTitle')), h('p', { class: 'hint' }, t('tmKeysHint')),
    keyField(t('tmTmdbKey'), t('tmTmdbKeyHint'), 'pluginTmdbKey', 'tm-key-tmdb', rerender),
    h('label', { class: 'row switch-row' + (on ? '' : ' off') }, h('span', null, t('tmLocalize'), h('small', { class: 'src' }, t('tmLocalizeHint'))), h('input', { type: 'checkbox', role: 'switch', disabled: !on, checked: s.tmdbLocalize !== false, onchange: (e: Event) => { updateSettings({ tmdbLocalize: (e.target as HTMLInputElement).checked }); forget(); } })),
    h('label', { class: 'field' }, h('span', null, t('tmRegion')), h('small', { class: 'src' }, t('tmRegionHint')), h('input', { type: 'text', dir: 'ltr', maxlength: 2, autocomplete: 'off', placeholder: 'US', value: s.tmdbRegion ?? '', onchange: (e: Event) => { updateSettings({ tmdbRegion: (e.target as HTMLInputElement).value.trim().toUpperCase().slice(0, 2) }); forget(); } })),
    h('span', { class: 'label' }, t('tmHomeLangs')), h('small', { class: 'src' }, t('tmHomeLangsHint')), chips,
    keyField(t('tmOmdbKey'), t('tmOmdbKeyHint'), 'omdbKey', 'tm-key-omdb'),
    keyField(t('tmMdblistKey'), t('tmMdblistKeyHint'), 'mdblistKey', 'tm-key-mdb'),
    keyField(t('tmRpdbKey'), t('tmRpdbKeyHint'), 'rpdbKey', 'tm-key-rpdb'));
}
