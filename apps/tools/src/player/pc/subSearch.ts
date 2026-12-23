// The subtitle panel's search (S5): the show's title (its id while the words are still its title), the season and the
// episode; every installed source asked at once, each one's wait counted; the results ranked for this episode
// (subs/search rankForEpisode) with the match estimate against this video (releaseMatch.ts), twenty at a time; one
// click loads it into the player. Its states: the words asked for, searching, none found (or «too new»), every source
// failed (with «Try again»), more than a page (Show more). The same search is kept ten minutes.
// (S5b–S5d, as Harbor's search section) Typing offers the works that match — a film, a series or an anime, its year —,
// one picked is searched instead of the file's guess, «×» goes back to what is playing; the season and episode have
// steppers; the results can hide HI/SDH, keep only forced ones and be sorted by source («n of m» shown); each row says
// its downloads, its short release label (subs/releaseLabel.ts), has its details and «Download to disk». What was
// asked, the filters, the results and the scroll are kept while the same video plays, so the panel opens as it was.
// What plays is also asked for by its fingerprint, beside the search (subs/exactFile.ts): a subtitle made for this very
// file comes first among those of its language, marked «Exact file».
import { h, toast } from '../../ui/dom';
import { t, localDigits, getLang } from '../../i18n';
import { getSettings } from '../../settings';
import { pcIcon } from './icons';
import { classLabels, rankByRelease, searchKey, cachedSearch, keepSearch } from '../../subs/releaseMatch';
import { releaseLabel } from '../../subs/releaseLabel';
import { armMarquee } from '../../ui/marquee';
import type { SubPanelHost, SearchAsk } from './subPanel';
import type { SubQuery, SubResult } from '../../subs/search';
import type { TitleCard } from '../../subs/lookup';

export const PAGE = 20;
const numOf = (v: string): number | undefined => { const s = v.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)); if (!s) return undefined; const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : undefined; };
interface Found { query: SubQuery; title: string; results: SubResult[]; failed: string[]; /** Each failed source and its error (for what it asks: a key, a site's check). */ fails: { a: import('../../addons').AddonEntry; e: Error }[]; sources: number; /** The work searched (for «too new»). */ card?: TitleCard; /** The sources still being asked by the video's fingerprint: done when their answers are in `results`. */ asked?: Promise<void> | null }
/** Forced: said by the source, or by the name. */
export const isForced = (r: SubResult): boolean => !!r.forced || /(^|[^a-z])forced([^a-z]|$)/i.test(r.title);
/** A download count, short («1.2K»), in the app's language and digits. */
export const compactCount = (n: number): string => { try { return localDigits(new Intl.NumberFormat(getLang(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)); } catch { return localDigits(n); } };
export interface Filters { hideHI: boolean; forcedOnly: boolean; bySource: boolean }
/** The ranked results the filters keep, in the order shown (by source: the site's name, the rank within it). */
export function applyFilters<T extends { r: SubResult }>(ranked: T[], f: Filters): T[] {
  const vis = ranked.filter((x) => !(f.hideHI && x.r.hi) && !(f.forcedOnly && !isForced(x.r)));
  return f.bySource ? vis.map((x, i) => [x, i] as const).sort((a, b) => a[0].r.site.localeCompare(b[0].r.site) || a[1] - b[1]).map(([x]) => x) : vis;
}

/** (S5d) What stays while the same video plays: the words, the work picked, the filters, the results and the scroll. */
interface Kept { key: string; words: string; season: string; episode: string; card: TitleCard | null; found: Found | null; filters: Filters; shown: number; scroll: number }
let kept: Kept | null = null;
const playingKey = (a: SearchAsk): string => JSON.stringify([a.videoName ?? '', a.title, a.season ?? null, a.episode ?? null]);

export function searchSection(host: SubPanelHost): HTMLElement {
  const box = h('div', { class: 'pcx-sp-scroll pcx-sp-search' });
  const q = h('input', { type: 'search', class: 'pcx-pop-search-in', dir: 'auto', placeholder: t('subsSearchHint'), 'aria-label': t('subsSearchHint'), enterkeyhint: 'search', autocomplete: 'off', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false' }) as HTMLInputElement;
  const num = (ph: string) => h('input', { type: 'text', inputmode: 'numeric', class: 'pcx-sp-num', placeholder: ph, 'aria-label': ph, dir: 'ltr' }) as HTMLInputElement;
  const seIn = num(t('tvSeason')); const epIn = num(t('subsEpisode'));
  // (a − n + stepper per number; its order follows the reading direction)
  const stepNum = (inp: HTMLInputElement, less: string, more: string, cls: string) => {
    const by = (d: number) => { inp.value = String(Math.max(cls === 'se' ? 0 : 1, (numOf(inp.value) ?? (d > 0 ? 0 : 2)) + d)); onNumber(); };
    return h('div', { class: `pcx-sp-stepnum ${cls}` }, h('span', { class: 'pcx-sp-steplabel', dir: 'auto' }, inp.placeholder),
      h('button', { type: 'button', class: 'pcx-sp-step', 'aria-label': less, onclick: () => by(-1) }, pcIcon('minus', 13, 2.4)), inp,
      h('button', { type: 'button', class: 'pcx-sp-step', 'aria-label': more, onclick: () => by(1) }, pcIcon('plus', 13, 2.4)));
  };
  const seBox = stepNum(seIn, t('ssxSeasonLess'), t('ssxSeasonMore'), 'se'); const epBox = stepNum(epIn, t('ssxEpisodeLess'), t('ssxEpisodeMore'), 'ep');
  const go = h('button', { type: 'submit', class: 'pcx-sp-use' }, pcIcon('search', 12, 2.2), t('search'));
  const back = h('button', { type: 'button', class: 'pcx-sp-back', hidden: true, 'aria-label': t('ssxBackToPlaying'), title: t('ssxBackToPlaying'), onmousedown: (e: Event) => e.preventDefault(), onclick: () => toPlaying() }, pcIcon('x', 13, 2.4));
  const sug = h('div', { class: 'pcx-sp-suggest', role: 'listbox', 'aria-label': t('ssxSuggest'), hidden: true });
  const kind = h('span', { class: 'pcx-sp-kind', hidden: true });
  const form = h('form', { class: 'pcx-sp-sform', onsubmit: (e: Event) => { e.preventDefault(); closeSug(); void run(); } }, h('div', { class: 'pcx-sp-qwrap' }, h('div', { class: 'pcx-pop-search' }, pcIcon('search', 13, 2.2), q, back), sug), go);
  const target = h('div', { class: 'pcx-sp-target' }, kind, seBox, epBox);
  const status = h('p', { class: 'pcx-sp-line', 'aria-live': 'polite' }); const filters = h('div', { class: 'pcx-sp-sfilters', hidden: true }); const list = h('div', { class: 'pcx-pop-list pcx-sp-results' }); const more = h('div');
  box.append(form, target, status, filters, list, more);
  armMarquee(list, '.pcx-sp-resrow');
  let ask: SearchAsk | null = null; let token = 0; let shown = PAGE; let card: TitleCard | null = null; let last: Found | null = null;
  const fl: Filters = { hideHI: false, forcedOnly: false, bySource: false };
  const showNums = (series: boolean) => { seBox.hidden = !series; epBox.hidden = card ? card.kind === 'movie' : false; };
  const paintBack = () => { back.hidden = !card && (!ask || q.value.trim() === ask.title); };
  const paintKind = () => { kind.hidden = !card; if (card) kind.replaceChildren(pcIcon(card.kind === 'movie' ? 'film' : 'tv', 12, 2.2), h('span', { dir: 'auto' }, `${card.kind === 'anime' ? t('kindAnime') : card.kind === 'series' ? t('kindSeries') : t('tvFilm')}${card.year ? ` · ${localDigits(card.year)}` : ''}`)); };
  // (the scroll: the box on a computer, the sheet on a phone)
  const scroller = (): HTMLElement | null => { let e: HTMLElement | null = box; while (e) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight) return e; e = e.parentElement; } return null; };
  const keep = () => { if (!ask) return; kept = { key: playingKey(ask), words: q.value, season: seIn.value, episode: epIn.value, card, found: last, filters: { ...fl }, shown, scroll: scroller()?.scrollTop ?? 0 }; };
  let scrollArmed: HTMLElement | null = null;
  const armScroll = () => { const s = scroller(); if (!s || s === scrollArmed) return; scrollArmed = s; s.addEventListener('scroll', () => { if (box.isConnected && kept && ask && kept.key === playingKey(ask)) kept.scroll = s.scrollTop; }, { passive: true }); };
  void host.searchAsk().then(async (a) => {
    ask = a; const k = kept?.key === playingKey(a) ? kept : null;
    if (k) { q.value = k.words; seIn.value = k.season; epIn.value = k.episode; card = k.card; Object.assign(fl, k.filters); shown = k.shown; }
    else { q.value = a.title; if (a.season != null) seIn.value = String(a.season); if (a.episode != null) epIn.value = String(a.episode); }
    showNums(card ? card.kind === 'series' : a.series); paintBack(); paintKind(); status.textContent = t('psSearchAsk');
    if (k?.found) { const top = k.scroll; last = k.found; const my = ++token; const put = () => { const s = scroller(); if (s) s.scrollTop = top; if (kept) kept.scroll = top; }; await showing(k.found, my, put); put(); requestAnimationFrame(() => { put(); armScroll(); }); }
  });
  const toPlaying = () => { if (!ask) return; card = null; q.value = ask.title; seIn.value = ask.season != null ? String(ask.season) : ''; epIn.value = ask.episode != null ? String(ask.episode) : ''; showNums(ask.series); paintBack(); paintKind(); closeSug(); void run(); };
  // ---- the title suggestions (the works the words match; arrows move, Enter picks, Escape closes)
  let sugTimer = 0; let sugToken = 0; let sugCards: TitleCard[] = []; let sugAt = -1;
  const closeSug = () => { sug.hidden = true; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); sugAt = -1; window.clearTimeout(sugTimer); sugToken++; };
  const pick = (c: TitleCard) => { card = c; q.value = c.title; if (c.kind !== 'movie') { if (!epIn.value) epIn.value = '1'; if (c.kind === 'series' && !seIn.value) seIn.value = '1'; } showNums(c.kind === 'series'); paintBack(); paintKind(); closeSug(); void run(); };
  const paintSug = () => { [...sug.children].forEach((el, i) => { el.classList.toggle('on', i === sugAt); el.setAttribute('aria-selected', String(i === sugAt)); }); const on = sug.children[sugAt] as HTMLElement | undefined; if (on) { q.setAttribute('aria-activedescendant', on.id); on.scrollIntoView({ block: 'nearest' }); } };
  const suggest = () => {
    const words = q.value.trim(); window.clearTimeout(sugTimer); const my = ++sugToken;
    if (words.length < 2 || (ask && words === ask.title && !card)) { closeSug(); return; }
    sugTimer = window.setTimeout(async () => {
      sug.hidden = false; q.setAttribute('aria-expanded', 'true'); sug.replaceChildren(h('p', { class: 'pcx-sp-sugline' }, h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 12, 2.4)), t('ssxFindingTitles')));
      const L = await import('../../subs/lookup'); const cards = await L.lookup(words).catch(() => [] as TitleCard[]); if (my !== sugToken || !box.isConnected) return;
      sugCards = cards.slice(0, 8); sugAt = -1; if (!sugCards.length) { closeSug(); return; }
      sug.replaceChildren(...sugCards.map((c, i) => {
        const cover = c.cover ? h('img', { src: c.cover, alt: '', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).replaceWith(pcIcon(c.kind === 'movie' ? 'film' : 'tv', 14, 2)) }) : pcIcon(c.kind === 'movie' ? 'film' : 'tv', 14, 2);
        return h('button', { type: 'button', role: 'option', id: `pcx-sug-${my}-${i}`, class: 'pcx-sp-sug', 'aria-selected': 'false', onmousedown: (e: Event) => e.preventDefault(), onclick: () => pick(c) },
          h('span', { class: 'pcx-sp-sugcover' }, cover),
          h('span', { class: 'pcx-track-text' }, h('span', { class: 'pcx-track-title', dir: 'auto' }, c.title), h('span', { class: 'pcx-sp-meta' }, pcIcon(c.kind === 'movie' ? 'film' : 'tv', 11, 2.2), h('span', null, c.kind === 'anime' ? t('kindAnime') : c.kind === 'series' ? t('kindSeries') : t('tvFilm')), ...(c.year ? [h('span', { 'aria-hidden': 'true' }, '·'), h('span', { dir: 'ltr' }, localDigits(c.year))] : []))));
      }));
    }, 350);
  };
  q.addEventListener('input', () => { if (card && q.value.trim() !== card.title) { card = null; paintKind(); } paintBack(); suggest(); });
  q.addEventListener('focus', () => { if (q.value.trim() && ask && q.value.trim() !== ask.title && !card) suggest(); });
  q.addEventListener('blur', () => closeSug());
  q.addEventListener('keydown', (e) => {
    if (sug.hidden || !sugCards.length) { if (e.key === 'Escape' && !sug.hidden) { e.preventDefault(); e.stopPropagation(); closeSug(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sugAt = (sugAt + (e.key === 'ArrowDown' ? 1 : -1) + sugCards.length) % sugCards.length; paintSug(); }
    else if (e.key === 'Enter' && sugAt >= 0) { e.preventDefault(); pick(sugCards[sugAt]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSug(); }
  });
  // (a stepper's number changed after a search: searched again, once the taps settle)
  let numTimer = 0; const onNumber = () => { paintBack(); window.clearTimeout(numTimer); if (last) numTimer = window.setTimeout(() => void run(), 500); };
  for (const i of [seIn, epIn]) i.addEventListener('change', onNumber);
  const retry = () => h('button', { type: 'button', class: 'pcx-sp-use ghost', onclick: () => void run() }, pcIcon('refresh', 12, 2.2), t('subsTryAgain'));
  const chip = (label: string, k: keyof Filters, f: Found, my: number) => h('button', { type: 'button', class: 'pcx-sp-chip' + (fl[k] ? ' on' : ''), 'aria-pressed': String(fl[k]), dataset: { f: k }, onclick: () => { fl[k] = !fl[k]; shown = PAGE; keep(); void draw(f, busyNow, my); } }, label);
  let busyNow = false;
  // (Only the latest drawing lands: one started for an earlier answer may finish after it.)
  let drawing = 0;
  const draw = async (f: Found, busy: boolean, my: number) => {
    busyNow = busy; const mine = ++drawing; const stale = () => my !== token || mine !== drawing;
    const S = await import('../../subs/search'); if (stale()) return;
    const ranked = await S.rankForEpisode(f.results, { langs: getSettings().subLangs, episode: f.query.episode, season: f.query.season, videoName: ask?.videoName }); if (stale()) return;
    const verdicts = new Map(rankByRelease(ranked.map((x, i) => ({ id: String(i), text: x.r.title, external: true, synced: x.r.exact })), host.stream()).map((v) => [Number(v.id), v]));
    const vis = applyFilters(ranked.map((x, i) => ({ ...x, i })), fl);
    status.replaceChildren(...(busy ? [h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 12, 2.4))] : []), busy ? t('psSearching', { n: localDigits(f.sources - f.failed.length), m: localDigits(f.sources) }) : ranked.length ? t('psFound', { n: localDigits(ranked.length) }) : '');
    filters.hidden = !ranked.length;
    filters.replaceChildren(chip(t('ssxHideHI'), 'hideHI', f, my), chip(t('ssxForcedOnly'), 'forcedOnly', f, my), chip(t('ssxBySource'), 'bySource', f, my), h('span', { class: 'pcx-sp-shown', dir: 'auto' }, t('ssxShownOf', { shown: localDigits(vis.length), total: localDigits(ranked.length) })));
    // (Each source that did not answer said by name and why, in plain words — with results or without —, and what it
    // asks for, a key or the site's check, one tap away.)
    const W = await import('../../subs/why'); if (stale()) return;
    const fails = f.fails.length ? h('div', { class: 'pcx-sp-fails', role: 'group' }, h('p', { class: 'pcx-sp-fails-head', dir: 'auto' }, t('subsSourcesDown', { n: localDigits(f.fails.length), m: localDigits(f.sources) })),
      ...f.fails.map(({ a, e }) => { const fix = W.fixFor(e, a, () => void run()); return h('div', { class: 'pcx-sp-fail', dataset: { id: a.id } }, h('small', { dir: 'auto' }, W.plainWhy(e, a.name)), fix ? h('button', { type: 'button', class: 'pcx-sp-use ghost pcx-sp-fix', onclick: fix.run }, fix.label) : null); })) : null;
    if (!ranked.length && !busy) {
      const allDown = !!f.failed.length && f.failed.length >= f.sources;
      const line = h('p', { dir: 'auto', class: 'pcx-sp-none' }, allDown ? t('subsNoneAnswered') : t('psNoneFound'));
      list.replaceChildren(h('div', { class: 'pcx-sp-empty' }, line, ...(fails ? [fails] : []), ...(f.failed.length ? [retry()] : []))); more.replaceChildren(); keep();
      // («Too new»: an episode or film out less than two weeks ago — asked only now, when nothing was found)
      if (!allDown && f.card) { const L = await import('../../subs/lookup'); const d = await L.airDate(f.card, f.query.season, f.query.animeEpisode ?? f.query.episode); if (my === token && L.isVeryNew(d)) { line.textContent = t('ssxTooNew'); line.classList.add('pcx-sp-toonew'); } }
      return;
    }
    if (ranked.length && !vis.length) { list.replaceChildren(h('p', { class: 'pcx-pop-note', dir: 'auto' }, t('psNoFilterMatch')), ...(fails && !busy ? [fails] : [])); more.replaceChildren(); keep(); return; }
    list.replaceChildren(...vis.slice(0, shown).map((x) => resultRow(x, verdicts.get(x.i)?.percent, f)), ...(fails && !busy ? [fails] : []));
    more.replaceChildren(...(vis.length > shown ? [h('button', { type: 'button', class: 'pcx-sp-again', onclick: () => { shown += PAGE; keep(); void draw(f, busy, my); } }, t('psShowMore', { n: localDigits(Math.min(PAGE, vis.length - shown)) }))] : []));
    keep(); armScroll();
  };
  /** The search by title done: what it found drawn, and drawn again once the answers to the fingerprint are in (with
   *  nothing found yet, still searching until then). */
  const showing = async (f: Found, my: number, after?: () => void) => {
    const more = f.asked; await draw(f, !!more && !f.results.length, my);
    if (more) void more.then(async () => { if (my !== token) return; await draw(f, false, my); after?.(); });
  };
  const resultRow = (x: { r: SubResult; pack?: boolean; format?: string }, pct: number | undefined, f: Found): HTMLElement => {
    const r = x.r; const label = releaseLabel(r.title); const forced = isForced(r);
    const main = h('button', { type: 'button', class: 'pcx-sp-res', onclick: async () => {
      main.classList.add('busy'); main.setAttribute('aria-busy', 'true');
      try { const { fetchResult } = await import('../../subs/findSheet'); const files = await fetchResult(r, f.query); const ok = files.length ? await host.loadFiles(files, r.language, r.exact) : false; main.classList.toggle('done', ok); main.classList.toggle('fail', !ok); }
      catch (e) { main.classList.add('fail'); void import('../../subs/why').then((W) => W.loadFailed(e as Error, r.site)); } finally { main.classList.remove('busy'); main.removeAttribute('aria-busy'); }
    } }, h('span', { class: 'pcx-sp-badge', dir: 'ltr' }, (r.language ?? '?').toUpperCase().slice(0, 3)),
      // (S20: the short release label for its title — the whole name its tooltip and in its details)
      h('span', { class: 'pcx-track-text' }, h('span', { class: 'pcx-track-title', dir: 'auto', title: r.title, dataset: { raw: r.title } }, label ?? r.title),
        h('span', { class: 'pcx-sp-meta' }, h('span', { dir: 'auto' }, r.site), ...(r.downloads ? [h('span', { class: 'pcx-sp-dl', title: t('ssxDownloads', { n: localDigits(r.downloads) }), 'aria-label': t('ssxDownloads', { n: localDigits(r.downloads) }) }, pcIcon('download', 11, 2.4), h('span', { dir: 'ltr' }, compactCount(r.downloads)))] : []),
          ...(r.exact ? [h('span', { class: 'pcx-sp-tag exact' }, t('subsExactFile'))] : []), ...(x.pack ? [h('span', { class: 'pcx-sp-tag info' }, t('subsBadgeSeason'))] : []), ...classLabels({ hearingImpaired: !!r.hi, forced, machineTranslated: !!r.ai }, t, 'compact').map((c) => h('span', { class: `pcx-sp-tag ${c.kind === 'forced' ? 'info' : 'warn'}` }, c.label)), ...(x.format ? [h('span', { dir: 'ltr' }, x.format)] : []))),
      h('span', { class: 'pcx-sp-est', title: pct === undefined ? `${t('psMatch')}: ${t('psUnknown')}` : `${t('psMatch')}: ${localDigits(pct)}%` }, h('span', { class: pct === undefined ? 'mute' : pct >= 90 ? 'acc' : pct >= 70 ? '' : 'mute', dir: 'ltr' }, pct === undefined ? '—' : `${localDigits(pct)}%`)));
    const details = h('div', { class: 'pcx-sp-details', hidden: true, role: 'region', 'aria-label': t('ssxDetails') });
    const info = h('button', { type: 'button', class: 'pcx-sp-ibtn pcx-sp-info', 'aria-expanded': 'false', 'aria-label': t('ssxDetails'), title: t('ssxDetails'), onclick: () => {
      const open = !!details.hidden; details.hidden = !open; info.setAttribute('aria-expanded', String(open)); info.classList.toggle('on', open);
      if (open && !details.childElementCount) void import('../../subs/common').then(({ LANG_NAMES }) => {
        const ep = r.episode ?? f.query.episode; const se = r.season ?? f.query.season;
        const rows: [string, string, boolean?][] = [[t('ssxRelease'), r.title], ...(label ? [[t('ssxFormat'), label, true] as [string, string, boolean]] : []), [t('ssxSource'), r.site], [t('ssxLanguage'), r.language ? `${LANG_NAMES[r.language] ?? r.language.toUpperCase()}` : '—'],
          ...(ep != null ? [[t('ssxEpisode'), se != null ? `S${String(se).padStart(2, '0')}E${String(ep).padStart(2, '0')}` : localDigits(ep), true] as [string, string, boolean]] : []),
          ...(r.downloads ? [[t('ssxDlCount'), localDigits(r.downloads.toLocaleString('en-US')), true] as [string, string, boolean]] : []), ...(r.rating ? [[t('ssxRating'), localDigits(r.rating), true] as [string, string, boolean]] : []),
          ...(r.hi || forced || r.ai ? [[t('ssxMarks'), classLabels({ hearingImpaired: !!r.hi, forced, machineTranslated: !!r.ai }, t).map((c) => c.label).join(' · ')] as [string, string]] : []), ...(r.note ? [['', r.note] as [string, string]] : [])];
        details.replaceChildren(h('dl', null, ...rows.flatMap(([k, v, ltr]) => [h('dt', { dir: 'auto' }, k), h('dd', { dir: ltr ? 'ltr' : 'auto' }, v)])),
          ...(r.page ? [h('button', { type: 'button', class: 'pcx-sp-use ghost pcx-sp-page', onclick: () => void import('../../native').then((N) => N.openExternal(r.page!)) }, pcIcon('link', 12, 2.2), t('ssxOpenPage'))] : []));
      });
    } }, pcIcon('info', 14, 2.2));
    const save = h('button', { type: 'button', class: 'pcx-sp-ibtn pcx-sp-save', 'aria-label': t('ssxSave'), title: t('ssxSave'), onclick: async () => {
      if (save.classList.contains('busy')) return; save.classList.add('busy'); save.classList.remove('fail'); save.replaceChildren(h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 14, 2.4)));
      try { const C = await import('../../subs/common'); await C.saveSubtitle(r, f.query, f.title); save.classList.add('done'); save.title = t('ssxSaving'); save.replaceChildren(pcIcon('check', 14, 2.6)); toast(t('ssxSaving')); }
      catch (e) { save.classList.add('fail'); save.title = t('ssxSaveFailed'); save.replaceChildren(pcIcon('x', 14, 2.6)); toast(`${t('ssxSaveFailed')}: ${String((e as Error).message ?? e).slice(0, 120)}`, 'error', 5000); }
      finally { save.classList.remove('busy'); }
    } }, pcIcon('download', 14, 2.2));
    return h('div', { class: 'pcx-sp-resrow' }, h('div', { class: 'pcx-sp-resline' }, main, info, save), details);
  };
  const run = async () => {
    const my = ++token; shown = PAGE; last = null; const words = q.value.trim(); list.replaceChildren(); more.replaceChildren(); filters.hidden = true; window.clearTimeout(numTimer);
    if (!words) { status.textContent = t('subsSearchHint'); return; }
    const season = seBox.hidden ? (card ? undefined : ask?.season) : numOf(seIn.value); const episode = epBox.hidden ? undefined : numOf(epIn.value);
    status.replaceChildren(h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 12, 2.4)), t('loading'));
    const S = await import('../../subs/search'); const srcs = await S.subtitleSources(); if (my !== token) return;
    if (!srcs.length) { status.textContent = t('subsNoSources'); return; }
    // (Still what plays: its fingerprint read meanwhile, and what was found kept for this file.)
    const file = !card && !!ask && words === ask.title && season === ask.season && episode === ask.episode ? ask.file : undefined; const FH = file ? await import('../../subs/fileHash') : null; const hash = FH && file ? FH.fileHash(file) : null; if (my !== token) return;
    const key = searchKey({ title: card ? `${card.kind}:${JSON.stringify(card.ids)}` : words, season, episode, langs: getSettings().subLangs, sources: srcs.map((a) => a.id) }) + (FH && file ? FH.hashKey(file) : '');
    const hit = cachedSearch<Found>(key); if (hit) { last = hit; await showing(hit, my); return; }
    let query: SubQuery; let title = words; let used: TitleCard;
    try {
      const L = await import('../../subs/lookup'); const same = !card && !!ask && words === ask.title;
      if (card) used = card;
      else {
        const ref = same && ask!.anilistId ? `anilist:${ask!.anilistId}` : same && ask!.imdbId ? ask!.imdbId : words;
        const cards = await L.lookup(ref); if (my !== token) return;
        const best = cards.length ? L.bestCard(cards, words, { season, episode, year: same ? ask?.year : undefined }) : null;
        if (!best) { status.textContent = ''; list.replaceChildren(h('div', { class: 'pcx-sp-empty' }, h('p', null, t('psNoneFound')))); return; }
        used = best;
      }
      const c = await L.enrich(used); if (my !== token) return; used = c; title = c.title; query = S.queryFor(c, season, episode, getSettings().subLangs); if (same && ask?.videoName) query.fileName = ask.videoName;
    } catch (e) { if (my === token) { status.textContent = ''; list.replaceChildren(h('div', { class: 'pcx-sp-empty' }, h('p', { dir: 'auto' }, String((e as Error).message ?? e)), retry())); } return; }
    const X = hash ? await import('../../subs/exactFile') : null; if (my !== token) return; if (X) query = X.withKnown(query, file);
    const f: Found = { query, title, results: [], failed: [], fails: [], sources: srcs.length, card: used }; let left = srcs.length; last = f;
    void draw(f, true, my);
    // (Its answers go into what is found whenever they come, also into the results kept.)
    if (X && hash) f.asked = X.searchExact(query, hash, (rs) => { f.results = X.mergeExact(f.results, rs); if (my === token) void draw(f, left > 0, my); }).then(() => { f.asked = null; });
    await S.searchSubtitles(query, (a, res) => {
      if (my !== token) return; left--;
      if (res instanceof Error) { f.failed.push(`${a.name}: ${res.message.split('\n')[0].slice(0, 120)}`); f.fails.push({ a, e: res }); } else f.results = X ? X.mergeExact(f.results, res) : f.results.concat(res);
      void draw(f, left > 0, my);
    });
    if (my !== token) return; if (f.failed.length < f.sources) keepSearch(key, f); await showing(f, my); if (my !== token) return;
    void import('../../subs/autoOffer').then((m) => m.offerAuto(1500));
  };
  return box;
}
