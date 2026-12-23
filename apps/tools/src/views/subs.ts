// The Subtitles tab (with the Subtitles add-on): one box — a name, or an AniList / MAL / tt-id link — the title
// chosen from AniList and tt-id cards, the season and episode and languages picked, then every subtitle site at
// once, results grouped and ranked; a tap downloads the file (archives are unpacked by the Archives add-on).
import { h, icon, iconButton, toast, debounce } from '../ui/dom';
import { t, localDigits, formatBytes, countResults } from '../i18n';
import { navigate } from '../router';
import { poster } from '../ui/discover';
import { skeletonCards } from '../ui/cards';
import { emptyPlace } from '../ui/emptyPlace';
import { getSettings, updateSettings } from '../settings';
import { lookup, enrich, parseRef, type TitleCard } from '../subs/lookup';
import { searchSubtitles, subtitleSources, queryFor, rankForEpisode, type SubResult, type SubQuery } from '../subs/search';
import { LANG_NAMES, langSheet, problemChip, saveSubtitle } from '../subs/common';
import { historyChips, remember } from '../ui/searchHistory';
import { oneLine } from '../ui/phoneHeader';

const kindName = (k: TitleCard['kind']) => t(k === 'anime' ? 'kindAnime' : k === 'movie' ? 'formatMovie' : 'kindSeries');

export function subsView(q?: string): HTMLElement & { dispose?: () => void } {
  const body = h('div', { class: 'body subs-body' });
  const root = h('div', { class: 'view subs-view' }, h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', null, t('navSubs'))), h('div', { class: 'topbar-actions' }, iconButton('pen', t('wsTitle'), () => void import('../subs/workshop').then((m) => m.workshopSheet())), iconButton('puzzle', t('addons'), () => navigate('/settings/addons')))), body) as HTMLElement & { dispose?: () => void };
  const input = h('input', { type: 'search', class: 'search-input', placeholder: t('subsSearchHint'), value: q ?? '', enterkeyhint: 'search' }) as HTMLInputElement;
  const cards = h('div', { class: 'title-cards kc-row' }); const picked = h('div'); const results = h('div', { class: 'subs-results' });
  body.append(h('form', { class: 'search-form', onsubmit: (e: Event) => { e.preventDefault(); void find(); } }, input), cards, picked, results);
  let token = 0; let current: TitleCard | null = null; let season: number | undefined; let episode: number | undefined;
  // (Nothing looked for yet: what the page does, with the names looked for before; or that it has no site to ask, and the way to one.)
  const start = (): void => { const my = token; const hc = historyChips('subs', (w) => { input.value = w; void find(); });
    results.replaceChildren(emptyPlace('subtitles', t('subsStartTitle'), t('subsStart')), ...(hc ? [hc] : []));
    void subtitleSources().then((xs) => { if (xs.length || my !== token || input.value.trim() || current) return;
      results.replaceChildren(emptyPlace('subtitles', t('subsFind'), t('subsNoSources'), ['puzzle', t('subsGetAddon'), () => navigate('/addons')])); }).catch(() => undefined); };
  const find = async () => {
    const s = input.value.trim(); const my = ++token; picked.replaceChildren(); results.replaceChildren(); current = null;
    if (!s) { cards.replaceChildren(); start(); return; }
    navigate(`/subs?q=${encodeURIComponent(s)}`, true);
    cards.replaceChildren(...skeletonCards('poster', 4));
    try {
      const found = await lookup(s, getSettings().animeAdult); if (my !== token) return;
      if (!found.length) { cards.replaceChildren(h('p', { class: 'empty small' }, t('noResults'))); return; }
      cards.replaceChildren(...found.map((c) => poster({ image: c.cover, title: c.title, sub: [kindName(c.kind), c.year ? localDigits(c.year) : '', c.episodes ? t('episodesN', { n: c.episodes }) : '', c.ids.imdb ?? ''].filter(Boolean).join(' · '), onClick: () => void pick(c) })));
      if (parseRef(s)) { if (found.length === 1) void pick(found[0]); } else remember('subs', s);
    } catch (e) { cards.replaceChildren(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); }
  };
  const pick = async (c: TitleCard) => {
    picked.replaceChildren(h('div', { class: 'center small' }, h('div', { class: 'spinner small' }))); results.replaceChildren();
    const want = c; current = await enrich(c).catch(() => c); if (want !== c) return; season = c.kind === 'series' ? 1 : undefined; episode = undefined;
    cards.querySelectorAll('.dc-poster').forEach((el) => el.classList.toggle('on', (el as HTMLElement).querySelector('.dc-poster-title')?.textContent === c.title));
    drawPicked(); void run();
  };
  const drawPicked = () => {
    const c = current!; const s = getSettings();
    const num = (label: string, val: number | undefined, max: number | undefined, set: (v: number | undefined) => void) => h('label', { class: 'num-field' }, h('span', null, label), h('input', { type: 'number', min: '1', max: max ? String(max) : undefined, value: val ?? '', placeholder: t('subsAll'), inputmode: 'numeric', onchange: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); set(v > 0 ? v : undefined); void run(); } }));
    const langs = h('div', { class: 'chips lang-chips' }, ...s.subLangs.map((l) => h('span', { class: 'chip small on' }, LANG_NAMES[l] ?? l, iconButton('close', t('remove'), () => { updateSettings({ subLangs: s.subLangs.filter((x) => x !== l) }); drawPicked(); void run(); }))), h('button', { type: 'button', class: 'chip small', onclick: () => langSheet(() => { drawPicked(); void run(); }) }, icon('plus'), t('subsAddLang')));
    picked.replaceChildren(h('section', { class: 'card picked-card' }, h('div', { class: 'picked-row' }, c.cover ? h('img', { src: c.cover, alt: '' }) : null, h('div', { class: 'grow' }, h('b', { dir: 'auto' }, c.title), h('small', { class: 'src' }, [kindName(c.kind), c.year ? localDigits(c.year) : '', c.ids.imdb, c.ids.anilist ? `AniList ${localDigits(c.ids.anilist)}` : '', c.ids.mal ? `MAL ${localDigits(c.ids.mal)}` : ''].filter(Boolean).join(' · '))), iconButton('close', t('close'), () => { current = null; picked.replaceChildren(); results.replaceChildren(); })),
      c.kind === 'movie' ? null : h('div', { class: 'num-row' }, c.kind === 'series' ? num(t('subsSeason'), season, c.seasons, (v) => { season = v; }) : null, num(t('subsEpisode'), episode, c.episodes, (v) => { episode = v; drawPicked(); }), c.kind === 'anime' && episode && c.epMap?.[episode] ? h('small', { class: 'src', dir: 'ltr' }, `→ S${String(c.epMap[episode].s).padStart(2, '0')}E${String(c.epMap[episode].e).padStart(2, '0')}`) : null),
      langs));
  };
  const run = async () => {
    const c = current; if (!c) return; const my = ++token;
    const srcs = await subtitleSources();
    results.replaceChildren();
    if (!srcs.length) { results.append(h('div', { class: 'empty small' }, h('p', null, t('subsNoSources')), h('button', { type: 'button', class: 'btn primary small', onclick: () => navigate('/settings/addons') }, icon('puzzle'), t('addons')))); return; }
    const langs = getSettings().subLangs; if (!langs.length) { results.append(h('p', { class: 'empty small' }, t('subsPickLang'))); return; }
    const status = oneLine(h('div', { class: 'chips provider-chips' }, ...srcs.map((a) => h('span', { class: 'chip small busy', dataset: { id: a.id } }, h('span', { class: 'spinner tiny' }), a.name))));
    const list = h('div', { class: 'sub-list' }); results.append(status, list);
    const query = queryFor(c, season, episode, langs); let all: SubResult[] = [];
    // (S4: ranked as the player's search ranks them — the episode, the languages in order, the format, popularity.)
    let drawn = 0; const redraw = async () => { const n = ++drawn; const rs = (await rankForEpisode(all, { langs, episode, season })).map((x) => x.r); if (n !== drawn || my !== token) return; list.replaceChildren(...rs.slice(0, 150).map((r) => row(r, query))); if (!rs.length && !status.querySelector('.busy')) list.append(h('p', { class: 'empty small' }, t('noResults'))); };
    await searchSubtitles(query, (a, res) => {
      if (my !== token) return;
      const chip = status.querySelector<HTMLElement>(`[data-id="${CSS.escape(a.id)}"]`);
      if (chip) { chip.classList.remove('busy'); chip.querySelector('.spinner')?.remove(); if (res instanceof Error) problemChip(chip, a, res, () => void run()); else chip.append(h('small', null, ` ${countResults(res.length)}`)); }
      if (!(res instanceof Error)) all = all.concat(res); void redraw();
    });
  };
  const row = (r: SubResult, query: SubQuery) => h('button', { type: 'button', class: 'result-row sub-row', onclick: () => void download(r, query) },
    h('span', { class: 'lang-badge' }, (r.language ?? '?').toUpperCase()),
    h('span', { class: 'grow', dir: 'auto' }, h('span', { class: 'result-title' }, r.title), h('small', { class: 'src' }, [r.site, r.season && r.episode ? `S${localDigits(r.season)}E${localDigits(r.episode)}` : r.episode ? t('episodeN', { n: r.episode }) : '', r.hi ? t('subsHI') : '', r.partial ? t('subsPartial') : '', r.ai ? t('subsAI') : '', r.downloads ? `↓${localDigits(r.downloads)}` : '', r.size ? formatBytes(r.size) : '', r.archive ?? '', r.note ?? ''].filter(Boolean).join(' · '))),
    icon('download'));
  const download = async (r: SubResult, query: SubQuery) => {
    try { await saveSubtitle(r, query, current?.title); } catch (e) { toast(t('taskFailed', { error: String((e as Error).message ?? e) }), 'error', 5000); }
  };
  // A pasted link is looked up at once; a name once typing pauses.
  input.addEventListener('input', debounce(() => { const v = input.value.trim(); if (parseRef(v) || v.length >= 3) void find(); }, 700));
  if (q) void find(); else start();
  root.dispose = () => { token++; };
  return root;
}
