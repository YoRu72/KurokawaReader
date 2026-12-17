// AI search's screens (the logic: tv/aiSearch.ts): in the TV & Movies search, «Ask AI» — what was typed described
// in words, the titles the model names as cards, an episode it means as a row that opens that episode —; on a
// series' page, «Find an episode» — a scene half remembered, the episodes it may be —; and its settings sheet
// (Groq or OpenRouter, the reader's own key, the model). Loaded only when one of them is opened.
import { h, icon, openSheet, pickButton, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import { openExternal } from '../native';
import type { TvMeta, TvEpisode } from '../tv/cinemeta';
import * as A from '../tv/aiSearch';
import { tvCard } from './tv';
import css from '../styles/aisearch.css' with { type: 'text' };

const style = (): void => { if (!document.getElementById('aisearch-css')) document.head.append(h('style', { id: 'aisearch-css' }, css as string)); };
const errText = (e: unknown): string => {
  if (e instanceof A.AiError) return e.key === 'aiErrStatus' ? t('aiErrStatus', { n: localDigits(e.status) }) : t(e.key);
  return t('aiErrFailed');
};
const thinking = (label: string): HTMLElement => h('div', { class: 'ai-thinking', role: 'status' }, h('span', { class: 'spinner small' }), h('span', null, label));
const seLabel = (s: number, e: number) => `S${localDigits(s)} · E${localDigits(e)}`;
/** Where a found episode is opened: its series' page, which reads this once it has the episodes (views/tvTitle.ts). */
export const OPEN_EP = 'kt.tv.openEp';

/** The TV search's AI row: the button, and under it what the model found. `query` reads the search field. */
export function aiSearchPanel(query: () => string): { el: HTMLElement; reset: () => void } {
  style();
  const out = h('div', { class: 'tv-ai-out' }); let run = 0; let asked = '';
  const btn = h('button', { type: 'button', class: 'btn tonal tv-ai-btn', onclick: () => void ask() }, icon('flash'), h('span', null, t('aiAsk')));
  const gear = h('button', { type: 'button', class: 'btn text tv-ai-gear', 'aria-label': t('aiSettings'), title: t('aiSettings'), onclick: () => aiSettingsSheet(() => drawState()) }, icon('settings'));
  const state = h('small', { class: 'src tv-ai-state' });
  const drawState = () => { const ai = A.activeAi(); state.textContent = ai ? t('aiUsing', { model: A.modelLabel(ai.provider, ai.model) }) : t('aiOffHint'); };
  const ask = async () => {
    const q = query().trim(); if (!A.aiReady()) { aiSettingsSheet(() => { drawState(); if (A.aiReady() && query().trim()) void ask(); }); return; }
    if (!q) { out.replaceChildren(h('p', { class: 'hint small tv-ai-hint' }, t('aiDescribe'))); return; }
    const mine = ++run; asked = q; const ai = A.activeAi()!;
    out.replaceChildren(thinking(t('aiAsking', { model: A.modelLabel(ai.provider, ai.model) })));
    try {
      const sug = await A.aiSuggest(q); if (mine !== run) return;
      const res = sug.length ? await A.resolveSuggestions(sug) : []; if (mine !== run) return;
      if (!res.length) { out.replaceChildren(h('p', { class: 'empty small' }, t('aiNothing'))); return; }
      const eps = res.filter((r) => r.season != null); const titles = res.filter((r) => r.season == null);
      out.replaceChildren(h('h3', { class: 'lib-h tv-ai-h' }, icon('flash'), h('span', null, t('aiPicks'))),
        ...eps.map((r) => epResult(r)),
        titles.length ? h('div', { class: 'anime-grid kc-grid' }, ...titles.map((r) => tvCard(r.meta))) : '');
    } catch (e) { if (mine === run) out.replaceChildren(errorBox(e, () => void ask())); }
  };
  drawState();
  const el = h('div', { class: 'tv-ai' }, h('div', { class: 'tv-ai-row' }, btn, state, gear), out);
  // (The catalogue's own search, run as the words are typed, clears the picks only once the words are not the ones asked:
  // a tap on «Ask AI» just before that search starts keeps its answer.)
  return { el, reset: () => { if (asked && query().trim() === asked) return; asked = ''; run++; out.replaceChildren(); drawState(); } };
}
const errorBox = (e: unknown, retry: () => void): HTMLElement => h('div', { class: 'tv-ai-err', role: 'alert' }, icon('alert'), h('span', { class: 'grow', dir: 'auto' }, errText(e)),
  h('button', { type: 'button', class: 'btn text small', onclick: retry }, t('tryAgain')), h('button', { type: 'button', class: 'btn text small', onclick: () => aiSettingsSheet() }, t('aiSettings')));
/** A suggested episode: its series' poster, the series, the season and episode and the episode's name; opens it. */
function epResult(r: A.AiResult): HTMLElement {
  const m = r.meta;
  return h('button', { type: 'button', class: 'tv-ai-ep', onclick: () => { try { sessionStorage.setItem(OPEN_EP, `${m.id}:${r.season}:${r.episode}`); } catch { /* none */ } navigate(`/tv/series/${encodeURIComponent(m.id)}?s=${r.season}`); } },
    m.poster ? h('img', { src: m.poster, alt: '', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).replaceWith(icon('tv')) }) : h('span', { class: 'tv-ai-noimg' }, icon('tv')),
    h('span', { class: 'grow' }, h('b', null, h('bdi', null, m.name)), h('small', { class: 'src' }, h('bdi', null, seLabel(r.season!, r.episode!)), r.episodeTitle ? ' · ' : '', r.episodeTitle ? h('bdi', null, r.episodeTitle) : '')),
    icon('play'));
}

/** A series' «Find an episode»: a scene described, the episodes it may be; `open` shows the one picked. */
export function findEpisodeSheet(m: TvMeta, open: (v: TvEpisode) => void): void {
  style();
  if (!A.aiReady()) { aiSettingsSheet(() => { if (A.aiReady()) findEpisodeSheet(m, open); }); return; }
  const sh = openSheet(t('aiFindEpisode'), t('close')); sh.el.classList.add('ai-ep-sheet');
  const input = h('input', { type: 'search', class: 'search-input ai-ep-input', placeholder: t('aiEpisodeHint'), 'aria-label': t('aiFindEpisode'), enterkeyhint: 'search', dir: 'auto' }) as HTMLInputElement;
  const out = h('div', { class: 'ai-ep-out' }, h('p', { class: 'hint small' }, t('aiEpisodeIdle'))); let run = 0;
  const go = async () => {
    const q = input.value.trim(); if (!q) return; const mine = ++run; const ai = A.activeAi(); if (!ai) return;
    out.replaceChildren(thinking(t('aiAsking', { model: A.modelLabel(ai.provider, ai.model) })));
    try {
      const found = await A.aiFindEpisodes(m.name, m.videos ?? [], q); if (mine !== run) return;
      out.replaceChildren(...(found.length ? found.map((v) => h('button', { type: 'button', class: 'tv-ai-ep ai-ep-row', onclick: () => { sh.close(); open(v); } },
        v.thumbnail ? h('img', { class: 'wide', src: v.thumbnail, alt: '', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).replaceWith(h('span', { class: 'tv-ai-noimg wide' }, icon('tv'))) }) : h('span', { class: 'tv-ai-noimg wide' }, icon('tv')),
        h('span', { class: 'grow' }, h('b', null, h('bdi', null, v.name || t('episodeN', { n: v.episode }))), h('small', { class: 'src' }, h('bdi', null, seLabel(v.season, v.episode))), v.overview ? h('small', { class: 'ai-ep-ov', dir: 'auto' }, v.overview) : null),
        icon('chevronRight'))) : [h('p', { class: 'empty small' }, t('aiEpisodeNone'))]));
    } catch (e) { if (mine === run) out.replaceChildren(errorBox(e, () => void go())); }
  };
  sh.body.append(h('form', { class: 'ai-ep-form', onsubmit: (e: Event) => { e.preventDefault(); void go(); } }, input, h('button', { type: 'submit', class: 'btn primary ai-ep-go' }, icon('flash'), h('span', null, t('aiFind')))), out);
  setTimeout(() => input.focus(), 60);
}

/** Settings → AI search: the service, the reader's own key (or the one already given for the same service), the model. */
export function aiSettingsSheet(done?: () => void): void {
  style();
  const sh = openSheet(t('aiSettings'), t('close'), { onClose: () => done?.() }); sh.el.classList.add('ai-set-sheet');
  const c = A.loadAi(); const box = h('div', { class: 'ai-set' }); let models = A.AI_MODELS[c.provider];
  const save = () => A.saveAi(c);
  const draw = () => {
    const p = c.provider; const borrowed = !c.keys[p].trim() && A.borrowedKey(p); const urls = A.AI_URLS[p];
    const seg = h('div', { class: 'segmented ai-prov', role: 'radiogroup', 'aria-label': t('aiProvider') }, ...(['groq', 'openrouter'] as const).map((v) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(p === v), 'aria-pressed': String(p === v), class: p === v ? 'on' : '', onclick: () => { c.provider = v; save(); models = A.AI_MODELS[v]; draw(); void refresh(); } }, A.AI_URLS[v].label)));
    const key = h('input', { type: 'password', class: 'ai-key', dir: 'ltr', autocomplete: 'off', spellcheck: 'false', value: c.keys[p], placeholder: borrowed ? t('aiKeyBorrowed') : t('aiKeyHint'), 'aria-label': t('aiKey'), onchange: (e: Event) => { c.keys[p] = (e.target as HTMLInputElement).value.trim(); save(); draw(); void refresh(); if (c.keys[p]) toast(t('saved')); } }) as HTMLInputElement;
    const opts = models.map((x): [string, string, string?] => [x.id, x.label, [x.free ? t('aiFree') : '', x.best ? t('aiRecommended') : ''].filter(Boolean).join(' · ') || undefined]);
    if (!opts.some((o) => o[0] === c.models[p])) opts.unshift([c.models[p], c.models[p]]);
    box.replaceChildren(
      h('p', { class: 'hint' }, t('aiSettingsHint')),
      h('div', { class: 'row' }, h('span', null, t('aiProvider')), seg),
      h('label', { class: 'ai-field' }, h('span', null, t('aiKey')), key),
      h('div', { class: 'ai-key-acts' }, h('button', { type: 'button', class: 'btn text small', onclick: () => void openExternal(urls.keyUrl) }, icon('external'), t('aiGetKey', { name: urls.label })), c.keys[p] ? h('button', { type: 'button', class: 'btn text small', onclick: () => { c.keys[p] = ''; save(); draw(); } }, icon('trash'), t('aiForgetKey')) : null),
      borrowed ? h('p', { class: 'hint small ai-borrowed' }, icon('key'), t(p === 'groq' ? 'aiBorrowedGroq' : 'aiBorrowedOr')) : '',
      h('div', { class: 'row' }, h('span', null, t('aiModel'), h('small', { class: 'src' }, t('aiModelHint'))), pickButton(t('aiModel'), opts, c.models[p], (v) => { c.models[p] = v; save(); }, t('close'))),
      // (Any id the service lists, for a model not offered here.)
      h('form', { class: 'ai-field ai-custom', onsubmit: (e: Event) => { e.preventDefault(); const v = custom.value.trim(); if (!v) return; c.models[p] = v; save(); custom.value = ''; draw(); toast(t('saved')); } },
        h('span', null, t('aiCustomModel'), h('small', { class: 'src' }, t('aiCustomModelHint', { name: urls.label }))), h('div', { class: 'ai-custom-row' }, custom, h('button', { type: 'submit', class: 'btn tonal' }, t('aiUseModel')))),
      h('p', { class: 'hint small' }, A.activeAi(c) ? t('aiReadyNote') : t('aiOffHint')),
      // (Live web: the top web results read into the prompt first — Jina Reader, keyless at low volume.)
      h('h3', { class: 'lib-h ai-sub' }, t('aiWeb')),
      h('label', { class: 'row switch-row' }, h('span', null, t('aiWebUse'), h('small', { class: 'src' }, t('aiWebHint'))), h('input', { type: 'checkbox', role: 'switch', checked: c.web, onchange: (e: Event) => { c.web = (e.target as HTMLInputElement).checked; save(); } })),
      h('label', { class: 'ai-field' }, h('span', null, t('aiJinaKey'), h('small', { class: 'src' }, t('aiJinaKeyHint'))),
        h('input', { type: 'password', class: 'ai-key', dir: 'ltr', autocomplete: 'off', spellcheck: 'false', value: c.jinaKey, placeholder: 'jina_…', 'aria-label': t('aiJinaKey'), onchange: (e: Event) => { c.jinaKey = (e.target as HTMLInputElement).value.trim(); save(); if (c.jinaKey) toast(t('saved')); } })),
      h('div', { class: 'ai-key-acts' }, h('button', { type: 'button', class: 'btn text small', onclick: () => void openExternal('https://jina.ai/reader') }, icon('external'), t('aiGetKey', { name: 'Jina' }))));
  };
  const custom = h('input', { type: 'text', class: 'ai-key', dir: 'ltr', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'vendor/model-name', 'aria-label': t('aiCustomModel') }) as HTMLInputElement;
  // (The service's own list read once in six hours: models it has retired are not offered.)
  const refresh = async () => { const p = c.provider; const live = await A.liveModels(p, c.keys[p].trim() || A.borrowedKey(p)); if (c.provider !== p) return; const next = A.pruneModels(A.AI_MODELS[p], live); if (next.length !== models.length) { models = next; draw(); } };
  draw(); void refresh(); sh.body.append(box);
}
