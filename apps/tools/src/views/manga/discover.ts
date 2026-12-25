// Discover: what is in demand, what is being read, what is popular and new, by country and by genre, and the searches the
// reader wants as rows. The last answer is painted at once and asked for again when it is old. AniList away, a row is
// asked of the other catalogues and of every extension, as a search is, and what they answer is kept as AniList's is; only
// what nobody answers says so in its place, and the others stay. A new answer changes the cards that are other ones, once
// nothing moves under a finger; none at all changes nothing. What the policy bars is not in any of them.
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
import { lasting } from '../../manga/coverOf';
import { whenStill } from '../../manga/hands';
import { asRows, byNow, keepable, lookAgain, rowsFrom, worksIn, type KeptRows } from '../../manga/keptRows';
import { continueReading, handLinks } from '../../manga/library';
import { adultOn, alwaysOut, choicesNow, coverOf, isAdult, isNever, onPolicyChange, queryNow, ratingsNow, ready, savedNow, shown, tagsNow } from '../../manga/policy';
import { emptyQuery, setTri, toLink, type MangaQuery, type SavedSearch, type TypeId } from '../../manga/query';
import { askAniList, planAniList } from '../../manga/askAniList';
import { engineReady } from '../../manga/updateRun';
import { tagById, tagName } from '../../manga/tags';
import { onRated } from '../../manga/rating';
import { onMarks } from '../../manga/sourceMarks';
import type { Work, WorkFacts } from '../../manga/types';
import { buildWorks } from '../../manga/works';
import { mangaHero } from './hero';
import { continueCard, isPc, markCards, onLibrary, workCard } from './ui';

/** AniList says nothing for so long: the others are asked meanwhile. */
const PATIENCE = 8000;

/** A catalogue's own answer, without the reader's part in it and what is never shown. */
type Listed = { facts: WorkFacts }[]; type Rows = Record<'trending' | 'popular' | 'fresh' | 'top', Listed>;
const listed = (l: Listed): Listed => l.filter((x) => !isNever(x.facts)).map((x) => ({ facts: x.facts }));
/** What the others answered in AniList's place (keptRows.ts), under the name its own answer has: that takes its place when it comes. */
function keepTheirs(key: string, l: KeptRows): void { const k = keepable(l); if (k) { keep(key, k); refreshedOk(key); } }
/** What may be shown of it now. */
const seenIn = (k: KeptRows, q: MangaQuery): Work[] => shown(worksIn(k, q), 'browse', q);
/** A row's worth: fewer than that (most of them away) are not put in the place of a whole row that was there. */
const ENOUGH = 12; const instead = (now: readonly Work[], was: readonly Work[]): boolean => now.length >= Math.min(ENOUGH, was.length);
/** All that a card shows of its work and that may change, to tell whether it is another one. */
const looks = (l: readonly Work[]): string => JSON.stringify(l.map((w) => [w.key, coverOf(w, 'browse'), isAdult(w), lasting(w.cover), w.titles[0]?.text, w.year, w.score, w.status, w.chapters]));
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
  // (`show` once there is a row's worth, and again when all have answered, `end`: no reshuffling at every answer.)
  let turns: import('../../manga/askAll').Turns | undefined;
  function elsewhere(q: MangaQuery, show: (l: KeptRows, end: boolean) => void, none: () => void, on: AbortSignal = signal): void {
    void import('../../manga/askAll').then((m) => {
      if (on.aborted) return; let shownYet = false, over = false; turns ??= new m.Turns();
      const h = m.askAll(q, (a) => {
        if (over || on.aborted) return; const w = shown(a.works, 'browse', q).slice(0, 20), end = a.done || !a.busy;
        // (Nothing in it that would stand in the row is no answer: a row whose askers have all ended says so.)
        const l = w.length && (end || (!shownYet && w.length >= ENOUGH)) ? rowsFrom(w, a.behind, q) : null, some = !!l && seenIn(l, q).length > 0; if (some) { shownYet = true; show(l!, end); } if (!end) return; over = true; if (!some) none(); setTimeout(() => h.stop(), 0);
      }, { signal: on, fill: 24, turns, engine: () => engineReady().catch(() => null) });
    }).catch(() => { if (!on.aborted) none(); });
  }

  /* ---- the four rows of one answer ---- */
  let rows: Rows | null = null, asking = false; const LIST: [Rail, keyof Rows][] = [[trending, 'trending'], [popular, 'popular'], [fresh, 'fresh'], [top, 'top']], WANTED = query({ sort: 'views7' }); let spare: KeptRows | null = null, asked: AbortController | null = null; const keyNow = (): string => `discover:manga|${adultOn() ? 1 : 0}`;
  // (What the others have in demand is one row, and the top; there is no telling which of it is new or best.)
  // (Word of who some work is for comes again and again while the library is asked about, and with every work he opens. The
  //  cards that stand here are drawn anew only when it changes one of them: also under a work's page, for what turns out to
  //  be for adults must be gone before he is back. A new answer the same way: only the rows that are other ones.)
  let drawn: string[] = []; const put = (i: number, w: Work[], news: boolean, card: (w: Work, n: number) => HTMLElement = (x) => workCard(x)): void => { const sig = looks(w); if (news && drawn[i] === sig) return; drawn[i] = sig; LIST[i][0].fill(w.map(card)); if (!i) hero.set(w.filter((x) => x.cover)); };
  const calm = (f: () => void): void => { if (drawn.length) whenStill(() => { if (!signal.aborted) f(); }); else f(); };
  const spares = (): Work[] => (spare ? seenIn(spare, WANTED) : []);
  // (With nothing of it to be seen: its place is held while somebody is asked, and otherwise says that there is nothing.)
  const drawSpare = (news = false): void => { const w = spares(), now = trending.el.dataset.state; if (!spare) return; if (!w.length) { if (!asked && !asking) { if (now === 'ready' || now === 'loading') fail(); } else if (now !== 'loading') { drawn = []; hero.set([]); trending.loading(); } return; } put(0, w, news); for (const [i, [r]] of LIST.entries()) if (i) { drawn[i] = ''; r.el.hidden = true; } };
  let why: unknown; const askOthers = (): void => {
    if (asked) return; const mine = asked = new AbortController(), key = keyNow(); signal.addEventListener('abort', () => mine.abort(), { once: true });
    elsewhere(WANTED, (l, end) => { if (end) asked = null; const was = spares(); if (rows || (was.length && !(end && instead(seenIn(l, WANTED), was)))) return; spare = l; keepTheirs(key, l); calm(() => { if (!rows) drawSpare(true); }); }, () => { asked = null; if (!rows && !asking && !spares().length) fail(); }, mine.signal);
  };
  const fail = (): void => { drawn = []; hero.el.hidden = true; for (const [r] of LIST) { r.el.hidden = r !== trending; if (r === trending) r.fail(reasonOf(why), why); } };
  const letGo = (): void => { asked?.abort(); asked = null; spare = null; };
  const draw = (news = false): void => { if (!rows) { drawSpare(news); return; } for (const [i, [, k]] of LIST.entries()) put(i, worksOf(rows[k]), news, (x, n) => workCard(x, k === 'trending' ? { rank: n + 1 } : {})); };
  async function load(force = false): Promise<void> {
    const key = keyNow(); let had = cached<Rows | KeptRows>(key); const old = had && asRows(had.v); if (old && !rows) { spare ??= old; lookAgain(old); }
    if (had && (old ? !seenIn(old, WANTED).length : !(had.v as Rows).trending)) had = null; else if (had && !rows) { if (!old) rows = had.v as Rows; draw(true); }
    // (Asked of others than he would ask now, it is there and no rest is had on it.)
    if (asking || (!force && had && (!old || old.by === byNow(WANTED)) && restFor(key))) return; asking = true; const late = rows ? 0 : window.setTimeout(() => { if (asking && !rows && !signal.aborted) askOthers(); }, PATIENCE);
    try { const l = await mangaRows({ adult: adultOn() }, { signal }), v: Rows = { trending: listed(l.trending), popular: listed(l.popular), fresh: listed(l.fresh), top: listed(l.top) }; if (signal.aborted || key !== keyNow()) return; if (v.trending.length || v.popular.length) { keep(key, v); refreshedOk(key); } else if (rows || spares().length) return; letGo(); rows = v; calm(() => draw(true)); }
    catch (e) { asking = false; why = e; if (!signal.aborted && !rows) { if (!isOffline()) askOthers(); else if (!spares().length) fail(); } }
    finally { clearTimeout(late); asking = false; if (!signal.aborted && key !== keyNow()) { rows = null; void load(); } }
  }
  for (const [r] of LIST) r.reload = () => { letGo(); drawn = []; hero.el.hidden = false; for (const [x] of LIST) { x.el.hidden = false; if (x !== r && x.el.dataset.state !== 'loading') x.loading(); } void load(true); };

  /** (Otherwise by now is whom he asks, or how one of them stands: what they said is judged anew, and whom he would ask now is asked.) */
  const again = new Set<() => void>(), rejudged = (): void => { if (signal.aborted) return; for (const f of again) f(); if (rows || !spare) return; if (spare.by !== byNow(WANTED) || !spares().length) { asked?.abort(); asked = null; void load(true); } draw(true); };

  /* ---- a row that is asked for when it comes near ---- */
  const near = (el: HTMLElement, run: () => void): void => { if (typeof IntersectionObserver !== 'function') { run(); return; } const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); run(); } }, { root: body, rootMargin: '500px' }); io.observe(el); signal.addEventListener('abort', () => io.disconnect()); };
  /** (`ask` answers null where AniList has no words for what is wanted: then the others are asked.) */
  function filled(r: Rail, key: string, q: MangaQuery | undefined, wide: MangaQuery, ask: () => Promise<{ facts: WorkFacts }[] | null>): () => void {
    let there = '', spare: KeptRows | null = null; const put = (w: Work[]): void => { const sig = looks(w), on = r.el.dataset.state === 'ready'; if (on && sig === there) return; const go = (): void => { there = sig; r.fill(w.map((x) => workCard(x))); }; if (on && there) whenStill(() => { if (!signal.aborted) go(); }); else go(); };
    const run = async (force = false): Promise<void> => {
      await kept(); if (signal.aborted) return; const had = cached<Listed | KeptRows>(key), old = had && asRows(had.v), own = had && Array.isArray(had.v) ? had.v : null, was = (): Work[] => (old ? seenIn(old, wide) : own ? worksOf(own, q) : []), has = was().length > 0; spare = old; if (old) lookAgain(old);
      if (has || own) { put(was()); if (!force && (!old || old.by === byNow(wide)) && restFor(key)) return; }
      const others = (none: () => void): void => elsewhere(wide, (l, end) => { const w = seenIn(l, wide), n = was(); if (n.length && !(end && instead(w, n))) return; spare = l; keepTheirs(key, l); put(w); }, () => { if (!was().length) none(); });
      try { const got = await ask(); if (signal.aborted) return; if (!got) { others(() => r.fill([])); return; } const v = listed(got); if (v.length) { keep(key, v); refreshedOk(key); } else if (has) return; spare = null; put(worksOf(v, q)); } catch (e) { if (signal.aborted || own) return; if (!isOffline()) others(() => r.fail(reasonOf(e), e)); else if (!was().length) r.fail(reasonOf(e), e); }
    };
    r.reload = () => void run(true); again.add(() => { if (!spare || !r.el.isConnected) return; const w = seenIn(spare, wide); if (w.length) put(w); else r.loading(); if (!w.length || spare.by !== byNow(wide)) void run(true); }); return () => void run();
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

  const whole = (): void => { row = ''; drawn = []; again.clear(); if (rows || spare) { hero.set([]); for (const [r] of LIST) { r.el.hidden = false; r.loading(); } } rows = null; letGo(); drawReading(); drawSaved(); country.replaceChildren(); drawCountry(); drawGenres(); void load(); };
  void Promise.all([ready().catch(() => undefined), kept()]).then(() => { if (!signal.aborted) whole(); }); drawReading();
  onLibrary(body, () => { drawReading(); hero.marks(); markCards(body); }, signal); window.addEventListener('kt-manga-prefs', () => { if (!signal.aborted) { draw(); row = ''; drawReading(); rejudged(); } }, { signal });
  const offs = [onPolicyChange(whole), onMarks(rejudged), onRated((lists) => { if (lists && !signal.aborted) { draw(true); drawReading(); } }), ...(isPc() ? [] : [pullToRefresh(body, () => load(true))])];
  return () => { stop.abort(); hero.stop(); for (const f of offs) f(); body.classList.remove('dc-page', 'mgs-discover'); page?.classList.remove('dc-home'); };
}
