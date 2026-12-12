// The subtitle panel's search (S5): the show's title (its id while the words are still its title), the season and the
// episode; every installed source asked at once, each one's wait counted; the results ranked for this episode
// (subs/search rankForEpisode) with the match estimate against this video (releaseMatch.ts), twenty at a time; one
// click loads it into the player. Its states: the words asked for, searching, none found, every source failed (with
// «Try again»), more than a page (Show more). The same search is kept ten minutes.
import { h } from '../../ui/dom';
import { t, localDigits } from '../../i18n';
import { getSettings } from '../../settings';
import { pcIcon } from './icons';
import { classLabels, rankByRelease, searchKey, cachedSearch, keepSearch } from '../../subs/releaseMatch';
import type { SubPanelHost } from './subPanel';
import type { SubQuery, SubResult } from '../../subs/search';

export const PAGE = 20;
const numOf = (v: string): number | undefined => { const s = v.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)); if (!s) return undefined; const n = Number(s); return Number.isFinite(n) && n >= 0 ? n : undefined; };
interface Found { query: SubQuery; title: string; results: SubResult[]; failed: string[]; /** Each failed source and its error (for what it asks: a key, a site's check). */ fails: { a: import('../../addons').AddonEntry; e: Error }[]; sources: number }

export function searchSection(host: SubPanelHost): HTMLElement {
  const box = h('div', { class: 'pcx-sp-scroll pcx-sp-search' });
  const q = h('input', { type: 'search', class: 'pcx-pop-search-in', dir: 'auto', placeholder: t('subsSearchHint'), 'aria-label': t('subsSearchHint'), enterkeyhint: 'search' }) as HTMLInputElement;
  const num = (ph: string) => h('input', { type: 'text', inputmode: 'numeric', class: 'pcx-sp-num', placeholder: ph, 'aria-label': ph, dir: 'ltr' }) as HTMLInputElement;
  const seIn = num(t('tvSeason')); const epIn = num(t('subsEpisode'));
  const go = h('button', { type: 'submit', class: 'pcx-sp-use' }, pcIcon('search', 12, 2.2), t('search'));
  const form = h('form', { class: 'pcx-sp-sform', onsubmit: (e: Event) => { e.preventDefault(); void run(); } }, h('div', { class: 'pcx-pop-search' }, pcIcon('search', 13, 2.2), q), seIn, epIn, go);
  const status = h('p', { class: 'pcx-sp-line', 'aria-live': 'polite' }); const list = h('div', { class: 'pcx-pop-list pcx-sp-results' }); const more = h('div');
  box.append(form, status, list, more);
  let ask: Awaited<ReturnType<SubPanelHost['searchAsk']>> | null = null; let token = 0; let shown = PAGE;
  void host.searchAsk().then((a) => { ask = a; q.value = a.title; seIn.hidden = !a.series; if (a.season != null) seIn.value = String(a.season); if (a.episode != null) epIn.value = String(a.episode); status.textContent = t('psSearchAsk'); });
  const retry = () => h('button', { type: 'button', class: 'pcx-sp-use ghost', onclick: () => void run() }, pcIcon('refresh', 12, 2.2), t('subsTryAgain'));
  const draw = async (f: Found, busy: boolean, my: number) => {
    const S = await import('../../subs/search'); if (my !== token) return;
    const ranked = await S.rankForEpisode(f.results, { langs: getSettings().subLangs, episode: f.query.episode, season: f.query.season, videoName: ask?.videoName }); if (my !== token) return;
    const verdicts = new Map(rankByRelease(ranked.map((x, i) => ({ id: String(i), text: x.r.title, external: true })), host.stream()).map((v) => [Number(v.id), v]));
    status.replaceChildren(...(busy ? [h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 12, 2.4))] : []), busy ? t('psSearching', { n: localDigits(f.sources - f.failed.length), m: localDigits(f.sources) }) : ranked.length ? t('psFound', { n: localDigits(ranked.length) }) : '');
    // (Each source that did not answer said by name and why, in plain words — with results or without —, and what it
    // asks for, a key or the site's check, one tap away.)
    const W = await import('../../subs/why'); if (my !== token) return;
    const fails = f.fails.length ? h('div', { class: 'pcx-sp-fails', role: 'group' }, h('p', { class: 'pcx-sp-fails-head', dir: 'auto' }, t('subsSourcesDown', { n: localDigits(f.fails.length), m: localDigits(f.sources) })),
      ...f.fails.map(({ a, e }) => { const fix = W.fixFor(e, a, () => void run()); return h('div', { class: 'pcx-sp-fail', dataset: { id: a.id } }, h('small', { dir: 'auto' }, W.plainWhy(e, a.name)), fix ? h('button', { type: 'button', class: 'pcx-sp-use ghost pcx-sp-fix', onclick: fix.run }, fix.label) : null); })) : null;
    if (!ranked.length && !busy) { list.replaceChildren(h('div', { class: 'pcx-sp-empty' }, h('p', { dir: 'auto' }, f.failed.length && f.failed.length >= f.sources ? t('subsNoneAnswered') : t('psNoneFound')), ...(fails ? [fails] : []), ...(f.failed.length ? [retry()] : []))); more.replaceChildren(); return; }
    list.replaceChildren(...ranked.slice(0, shown).map((x, i) => {
      const v = verdicts.get(i); const pct = v?.percent;
      const row = h('button', { type: 'button', class: 'pcx-sp-res', onclick: async () => {
        row.classList.add('busy'); row.setAttribute('aria-busy', 'true');
        try { const { fetchResult } = await import('../../subs/findSheet'); const files = await fetchResult(x.r, f.query); const ok = files.length ? await host.loadFiles(files, x.r.language) : false; row.classList.toggle('done', ok); row.classList.toggle('fail', !ok); }
        catch (e) { row.classList.add('fail'); void import('../../subs/why').then((W) => W.loadFailed(e as Error, x.r.site)); } finally { row.classList.remove('busy'); row.removeAttribute('aria-busy'); }
      } }, h('span', { class: 'pcx-sp-badge', dir: 'ltr' }, (x.r.language ?? '?').toUpperCase().slice(0, 3)),
        h('span', { class: 'pcx-track-text' }, h('span', { class: 'pcx-track-title', dir: 'auto', title: x.r.title }, x.r.title), h('span', { class: 'pcx-sp-meta' }, h('span', { dir: 'auto' }, x.r.site), ...(x.pack ? [h('span', { class: 'pcx-sp-tag info' }, t('subsBadgeSeason'))] : []), ...classLabels({ hearingImpaired: !!x.r.hi, machineTranslated: !!x.r.ai }, t, 'compact').map((c) => h('span', { class: 'pcx-sp-tag warn' }, c.label)), ...(x.format ? [h('span', { dir: 'ltr' }, x.format)] : []))),
        h('span', { class: 'pcx-sp-est', title: pct === undefined ? `${t('psMatch')}: ${t('psUnknown')}` : `${t('psMatch')}: ${localDigits(pct)}%` }, h('span', { class: pct === undefined ? 'mute' : pct >= 90 ? 'acc' : pct >= 70 ? '' : 'mute', dir: 'ltr' }, pct === undefined ? '—' : `${localDigits(pct)}%`)));
      return row;
    }), ...(fails && !busy ? [fails] : []));
    more.replaceChildren(...(ranked.length > shown ? [h('button', { type: 'button', class: 'pcx-sp-again', onclick: () => { shown += PAGE; void draw(f, busy, my); } }, t('psShowMore', { n: localDigits(Math.min(PAGE, ranked.length - shown)) }))] : []));
  };
  const run = async () => {
    const my = ++token; shown = PAGE; const words = q.value.trim(); list.replaceChildren(); more.replaceChildren();
    if (!words) { status.textContent = t('subsSearchHint'); return; }
    const season = seIn.hidden ? ask?.season : numOf(seIn.value); const episode = numOf(epIn.value);
    status.replaceChildren(h('span', { class: 'pcx-sp-spin' }, pcIcon('loader', 12, 2.4)), t('loading'));
    const S = await import('../../subs/search'); const srcs = await S.subtitleSources(); if (my !== token) return;
    if (!srcs.length) { status.textContent = t('subsNoSources'); return; }
    const key = searchKey({ title: words, season, episode, langs: getSettings().subLangs, sources: srcs.map((a) => a.id) });
    const hit = cachedSearch<Found>(key); if (hit) { await draw(hit, false, my); return; }
    let query: SubQuery; let title = words;
    try {
      const L = await import('../../subs/lookup'); const same = !!ask && words === ask.title; const ref = same && ask!.anilistId ? `anilist:${ask!.anilistId}` : same && ask!.imdbId ? ask!.imdbId : words;
      const cards = await L.lookup(ref); if (my !== token) return;
      if (!cards.length) { status.textContent = ''; list.replaceChildren(h('div', { class: 'pcx-sp-empty' }, h('p', null, t('psNoneFound')))); return; }
      const best = L.bestCard(cards, words, { season, episode, year: same ? ask?.year : undefined }); if (!best) { status.textContent = ''; list.replaceChildren(h('div', { class: 'pcx-sp-empty' }, h('p', null, t('psNoneFound')))); return; }
      const c = await L.enrich(best); if (my !== token) return; title = c.title; query = S.queryFor(c, season, episode, getSettings().subLangs); if (same && ask?.videoName) query.fileName = ask.videoName;
    } catch (e) { if (my === token) { status.textContent = ''; list.replaceChildren(h('div', { class: 'pcx-sp-empty' }, h('p', { dir: 'auto' }, String((e as Error).message ?? e)), retry())); } return; }
    const f: Found = { query, title, results: [], failed: [], fails: [], sources: srcs.length }; let left = srcs.length;
    void draw(f, true, my);
    await S.searchSubtitles(query, (a, res) => {
      if (my !== token) return; left--;
      if (res instanceof Error) { f.failed.push(`${a.name}: ${res.message.split('\n')[0].slice(0, 120)}`); f.fails.push({ a, e: res }); } else f.results = f.results.concat(res);
      void draw(f, left > 0, my);
    });
    if (my !== token) return; if (f.failed.length < f.sources) keepSearch(key, f); void draw(f, false, my);
    void import('../../subs/autoOffer').then((m) => m.offerAuto(1500));
  };
  return box;
}
