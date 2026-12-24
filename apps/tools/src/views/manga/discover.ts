// Discover: what is in demand, what is being read, what is popular and new, by country and by genre, and the searches the
// reader wants as rows. The last answer is painted at once and asked for again when it is old. AniList away, a row is
// asked of the other catalogues and of every extension, as a search is; only what nobody answers says so in its place, and
// the others stay. What the policy bars is not in any of them.
import { getLang, t } from '../../i18n';
import { navigate } from '../../router';
import { h } from '../../ui/dom';
import { rail, type Rail } from '../../ui/discover';
import { catTile, rowKeys } from '../../ui/homeRows';
import { pullToRefresh } from '../../ui/gestures';
import { isOffline } from '../../ui/offline';
import { cached, keep, ready as kept } from '../../anime/listCache';
import { reasonOf, refreshedOk, restFor } from '../animeNet';
import { mangaRows, searchManga } from '../../manga/alManga';
import { continueReading, handLinks } from '../../manga/library';
import { adultOn, alwaysOut, choicesNow, coverOf, isAdult, onPolicyChange, queryNow, ratingsNow, ready, savedNow, shown, tagsNow } from '../../manga/policy';
import { emptyQuery, setTri, toLink, type MangaQuery, type SavedSearch, type TypeId } from '../../manga/query';
import { askAniList, planAniList } from '../../manga/askAniList';
import { engineReady } from '../../manga/updateRun';
import { tagById, tagName } from '../../manga/tags';
import { onRated } from '../../manga/rating';
import type { Work, WorkFacts } from '../../manga/types';
import { buildWorks } from '../../manga/works';
import { mangaHero } from './hero';
import { continueCard, isPc, markCards, onLibrary, workCard } from './ui';

/** AniList says nothing for so long: the others are asked meanwhile. */
const PATIENCE = 8000;

type Rows = Awaited<ReturnType<typeof mangaRows>>;
const worksOf = (list: readonly { facts: WorkFacts }[], q?: MangaQuery): Work[] => shown(buildWorks(list.map((x) => x.facts), handLinks()).works, 'browse', q);
export const goSearch = (q: MangaQuery): void => { const l = toLink(q); navigate(`/manga/search${l ? `?${l}` : ''}`); };
const query = (x: Partial<MangaQuery>): MangaQuery => ({ ...emptyQuery(), ...x });
/** The countries a manga comes from, as the types they are called by. */
const COUNTRIES: [TypeId, string][] = [['manga', 'ja'], ['manhwa', 'ko'], ['manhua', 'zh']];
const GENRES = ['action', 'romance', 'comedy', 'fantasy', 'drama', 'isekai', 'slice-of-life', 'horror', 'mystery', 'psychological', 'sci-fi', 'supernatural', 'sports', 'thriller', 'adventure', 'martial-arts', 'historical', 'school-life', 'music', 'mecha'];

export function render(body: HTMLElement): () => void {
  const stop = new AbortController(), { signal } = stop; body.classList.add('dc-page', 'mgs-discover'); const page = body.closest('.view'); page?.classList.add('dc-home');
  const hero = mangaHero(), all = (q: Partial<MangaQuery>) => () => goSearch(query(q));
  const reading = rail(t('mgsContinue'), undefined, { kind: 'cont', count: 3 }), trending = rail(t('mgsTrending'), undefined, { seeAll: all({ sort: 'views7' }) }), popular = rail(t('mgsPopular'), undefined, { seeAll: all({ sort: 'follows', status: ['ongoing'] }) }), fresh = rail(t('mgsNew'), undefined, { seeAll: all({ sort: 'year', status: ['ongoing'] }) }), top = rail(t('tvSortRating'), undefined, { seeAll: all({ sort: 'score' }) });
  const saved = h('div', { class: 'mgs-saved', hidden: true }), country = h('div', { class: 'mgs-country', hidden: true }), genres = rail(t('dcGenres'), undefined, { kind: 'square' }); reading.el.hidden = true; reading.el.classList.add('mgs-reading'); trending.el.classList.add('mgs-ranked'); popular.el.classList.add('mgs-popular'); fresh.el.classList.add('mgs-new'); top.el.classList.add('mgs-top'); genres.el.classList.add('mgs-genres');
  body.replaceChildren(hero.el, reading.el, saved, trending.el, popular.el, country, fresh.el, top.el, genres.el); rowKeys(body);

  /* ---- what he reads ---- */
  let row = ''; const drawReading = (): void => { const l = continueReading({ limit: 20 }), sig = JSON.stringify(l.map((r) => [r.workKey, r.place, r.done, r.work.cover, coverOf(r.work, 'library')])); if (sig === row) return; row = sig; reading.fill(l.map(continueCard)); };

  /* ---- without AniList ---- */
  // (`show` once there is a row's worth, and again when all have answered: no reshuffling at every answer.)
  let turns: import('../../manga/askAll').Turns | undefined;
  function elsewhere(q: MangaQuery, show: (w: Work[]) => void, none: () => void, on: AbortSignal = signal): void {
    void import('../../manga/askAll').then((m) => {
      if (on.aborted) return; let shownYet = false, over = false; turns ??= new m.Turns();
      const h = m.askAll(q, (a) => {
        if (over || on.aborted) return; const w = shown(a.works, 'browse', q).slice(0, 20), end = a.done || !a.busy;
        if (w.length && (end || (!shownYet && w.length >= 12))) { shownYet = true; show(w); } if (!end) return; over = true; if (!w.length) none(); setTimeout(() => h.stop(), 0);
      }, { signal: on, fill: 24, turns, engine: () => engineReady().catch(() => null) });
    }).catch(() => { if (!on.aborted) none(); });
  }

  /* ---- the four rows of one answer ---- */
  let rows: Rows | null = null, asking = false; const LIST: [Rail, keyof Rows][] = [[trending, 'trending'], [popular, 'popular'], [fresh, 'fresh'], [top, 'top']]; let spare: Work[] = [], instead: AbortController | null = null; const keyNow = (): string => `discover:manga|${adultOn() ? 1 : 0}`;
  // (What the others have in demand is one row, and the top; there is no telling which of it is new or best.)
  // (Word of who some work is for comes again and again while the library is asked about, and with every work he opens. The
  //  cards that stand here are drawn anew only when it changes one of them: also under a work's page, for what turns out to
  //  be for adults must be gone before he is back.)
  let drawn = ''; const same = (lists: readonly (readonly Work[])[], news: boolean): boolean => { const was = drawn; drawn = JSON.stringify(lists.map((l) => l.map((w) => [w.key, coverOf(w, 'browse'), isAdult(w)]))); return news && drawn === was; };
  const drawSpare = (news = false): void => { if (!spare.length) return; const w = shown(spare, 'browse'); if (same([w], news)) return; trending.fill(w.map((x) => workCard(x))); hero.set(w.filter((x) => x.cover)); for (const [r] of LIST) if (r !== trending) r.el.hidden = true; };
  let why: unknown; const askOthers = (): void => {
    if (instead) return; const mine = instead = new AbortController(); signal.addEventListener('abort', () => mine.abort(), { once: true });
    elsewhere(query({ sort: 'views7' }), (w) => { if (!rows) { spare = w; drawSpare(); } }, () => { if (!rows && !asking) fail(); else instead = null; }, mine.signal);
  };
  const fail = (): void => { hero.el.hidden = true; for (const [r] of LIST) { r.el.hidden = r !== trending; if (r === trending) r.fail(reasonOf(why), why); } };
  const letGo = (): void => { instead?.abort(); instead = null; spare = []; };
  const draw = (news = false): void => { if (!rows) { drawSpare(news); return; } const lists = LIST.map(([, k]) => worksOf(rows![k])); if (same(lists, news)) return; for (const [i, [r, k]] of LIST.entries()) { const w = lists[i]; r.fill(w.map((x, n) => workCard(x, k === 'trending' ? { rank: n + 1 } : {}))); if (k === 'trending') hero.set(w.filter((x) => x.cover)); } };
  async function load(force = false): Promise<void> {
    const key = keyNow(), had = cached<Rows>(key); if (had && !rows) { rows = had.v; draw(); } if (asking || (!force && had && restFor(key))) return; asking = true; const late = had ? 0 : window.setTimeout(() => { if (asking && !rows && !signal.aborted) askOthers(); }, PATIENCE);
    try { const v = await mangaRows({ adult: adultOn() }, { signal }); if (signal.aborted || key !== keyNow()) return; if (v.trending.length || v.popular.length) { keep(key, v); refreshedOk(key); } letGo(); rows = v; draw(); }
    catch (e) { asking = false; why = e; if (!signal.aborted && !rows && !spare.length) { if (isOffline()) fail(); else askOthers(); } }
    finally { clearTimeout(late); asking = false; if (!signal.aborted && key !== keyNow()) { rows = null; void load(); } }
  }
  for (const [r] of LIST) r.reload = () => { letGo(); hero.el.hidden = false; for (const [x] of LIST) { x.el.hidden = false; if (x !== r && x.el.dataset.state !== 'loading') x.loading(); } void load(true); };

  /* ---- a row that is asked for when it comes near ---- */
  const near = (el: HTMLElement, run: () => void): void => { if (typeof IntersectionObserver !== 'function') { run(); return; } const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); run(); } }, { root: body, rootMargin: '500px' }); io.observe(el); signal.addEventListener('abort', () => io.disconnect()); };
  /** (`ask` answers null where AniList has no words for what is wanted: then the others are asked.) */
  function filled(r: Rail, key: string, q: MangaQuery | undefined, wide: MangaQuery, ask: () => Promise<{ facts: WorkFacts }[] | null>): () => void {
    const run = async (force = false): Promise<void> => {
      await kept(); if (signal.aborted) return; const had = cached<{ facts: WorkFacts }[]>(key); if (had) r.fill(worksOf(had.v, q).map((w) => workCard(w))); if (had && !force && restFor(key)) return;
      const others = (none: () => void): void => elsewhere(wide, (w) => r.fill(w.map((x) => workCard(x))), none);
      try { const got = await ask(); if (signal.aborted) return; if (!got) { others(() => r.fill([])); return; } const v = got.map((x) => ({ facts: x.facts })); if (v.length) { keep(key, v); refreshedOk(key); } r.fill(worksOf(v, q).map((w) => workCard(w))); } catch (e) { if (signal.aborted || had) return; if (isOffline()) r.fail(reasonOf(e), e); else others(() => r.fail(reasonOf(e), e)); }
    };
    r.reload = () => void run(true); return () => void run();
  }

  /* ---- by country ---- */
  let land: TypeId = 'manga';
  const drawCountry = (): void => {
    const out = alwaysOut(), here = COUNTRIES.filter(([type, l]) => !(out.types as readonly string[]).includes(type) && !out.langs.includes(l)); country.hidden = here.length < 2; if (country.hidden) { country.replaceChildren(); return; }
    if (!here.some(([x]) => x === land)) land = here[0][0]; const l = here.find(([x]) => x === land)![1];
    const r = rail(t('mgsCountries'), undefined, { seeAll: all({ types: { [land]: 1 }, sort: 'follows' }) }), pick = h('div', { class: 'mgs-lands', role: 'group', 'aria-label': t('mgsCountries') }, ...here.map(([x]) => h('button', { type: 'button', class: `chip small${x === land ? ' on' : ''}`, 'aria-pressed': String(x === land), onclick: () => { if (x === land) return; land = x; drawCountry(); country.querySelector<HTMLElement>('.chip.on')?.focus({ preventScroll: true }); } }, tagName(`type:${x}`, getLang()))));
    r.row.before(pick); const had = country.childElementCount; country.replaceChildren(r.el); const go = filled(r, `discover:manga:${l}|${adultOn() ? 1 : 0}`, undefined, query({ types: { [land]: 1 }, sort: 'follows' }), async () => (await searchManga({ sort: 'trending', origin: l, perPage: 24, adult: adultOn(), notFormats: ['novel'] }, { signal })).items); if (had) go(); else near(r.el, go);
  };

  /* ---- searches as rows ---- */
  const drawSaved = (): void => {
    const l = savedNow().filter((s) => s.row).slice(0, 8); saved.hidden = !l.length;
    saved.replaceChildren(...l.map((s: SavedSearch) => {
      const r = rail(s.name, undefined, { seeAll: () => goSearch(s.query) }); near(r.el, filled(r, `discover:manga:q|${toLink(s.query)}|${adultOn() ? 1 : 0}`, s.query, s.query, async () => { const held = queryNow(s.query), plan = held && planAniList(held, held.query.ratings.length ? held.query.ratings : ratingsNow()); return plan && (await askAniList(plan, 1, { signal })).voices; })); return r.el;
    }));
  };

  /* ---- genres ---- */
  const drawGenres = (): void => {
    const may = new Set(tagsNow().map((x) => x.id)), out = new Set(alwaysOut().tags); const ids = [...new Set([...choicesNow([]).usual.slice(0, 6), ...GENRES])].filter((id) => may.has(id) && !out.has(id) && tagById(id)).slice(0, 20); const ICON: Record<string, string> = { action: 'flash', romance: 'heart', comedy: 'mic', fantasy: 'star', horror: 'moon', mystery: 'search', 'sci-fi': 'chip', music: 'music', adventure: 'globe', 'school-life': 'books', historical: 'scroll', sports: 'target', isekai: 'globe', drama: 'user', 'slice-of-life': 'cloud' };
    genres.fill(ids.map((id) => catTile({ label: tagName(id, getLang()), icon: ICON[id] ?? 'tag', onClick: () => goSearch(setTri(query({ sort: 'follows' }), id, 1)) })));
  };

  const whole = (): void => { row = ''; if (rows || spare.length) { hero.set([]); for (const [r] of LIST) { r.el.hidden = false; r.loading(); } } rows = null; letGo(); drawReading(); drawSaved(); country.replaceChildren(); drawCountry(); drawGenres(); void load(); };
  void Promise.all([ready().catch(() => undefined), kept()]).then(() => { if (!signal.aborted) whole(); }); drawReading();
  onLibrary(body, () => { drawReading(); hero.marks(); markCards(body); }, signal); window.addEventListener('kt-manga-prefs', () => { if (!signal.aborted) { draw(); row = ''; drawReading(); } }, { signal });
  const offs = [onPolicyChange(whole), onRated((lists) => { if (lists && !signal.aborted) { draw(true); drawReading(); } }), ...(isPc() ? [] : [pullToRefresh(body, () => load(true))])];
  return () => { stop.abort(); hero.stop(); for (const f of offs) f(); body.classList.remove('dc-page', 'mgs-discover'); page?.classList.remove('dc-home'); };
}
