// The show's page, its further parts (loaded after the page, never on the start path): its other titles and its tags
// (spoiler tags hidden until asked), its related anime and its manga and novels as cover rows, its characters with
// their voice actors (names only), how AniList's users keep and score it, what they recommend beside it, and its
// discussion threads (read here; replying is AniList's own page). Each part is made once and kept: the page draws
// itself again often (a download's progress) and puts the same nodes back.
import { titleMenu, animeItem } from '../ui/titleMenu';
import { h, icon, toast, openSheet } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import { navigate } from '../router';
import { getSettings } from '../settings';
import { rail, poster } from '../ui/discover';
import { openExternal } from '../native';
import { fmtFormat, statusName, titleOf } from './anime';
import type { Anime, AlStatus } from '../anilist';
import { detailOf, donutArcs, threadsOf, commentsOf, postPieces, type Detail, type Related, type Character, type Thread } from '../anime/alDetail';

/** A part and its key on «Arrange this page» (library/detailLayout.ts): named by what it is, so a saved layout keeps
 *  finding it whichever of the others a show has. («rel» is the relations' own key: the rail takes the chips' place.) */
export type MoreKey = 'about' | 'rel' | 'adapt' | 'chars' | 'stats' | 'recs' | 'threads';
export type MorePart = [key: MoreKey, el: HTMLElement | null];
export interface MoreParts { /** under the synopsis */ top: MorePart[]; /** under the episodes and notes */ bottom: MorePart[]; /** the details came (the old related chips can go) */ ready: boolean; /** a part's name on «Arrange this page» */ name: (k: MoreKey) => string }
const MORE_LABEL: Record<MoreKey, Parameters<typeof t>[0]> = { about: 'dlayAbout', rel: 'animeRelations', adapt: 'alAdaptations', chars: 'alCharacters', stats: 'alStats', recs: 'tvMoreLikeThis', threads: 'alDiscussions' };

const REL: Record<string, Parameters<typeof t>[0]> = { PREQUEL: 'relPrequel', SEQUEL: 'relSequel', SIDE_STORY: 'relSide', PARENT: 'relParent', ALTERNATIVE: 'relAlternative', SPIN_OFF: 'relSpinoff', SOURCE: 'relSource', ADAPTATION: 'relAdaptation', SUMMARY: 'relSummary', COMPILATION: 'relCompilation', CONTAINS: 'relContains', CHARACTER: 'relCharacter', OTHER: 'relOther' };
const relName = (r: string) => (REL[r] ? t(REL[r]) : r);
const FMT_MORE: Record<string, Parameters<typeof t>[0]> = { MANGA: 'fmtManga', NOVEL: 'fmtNovel', ONE_SHOT: 'fmtOneShot' };
const fmt = (f?: string) => (f ? (FMT_MORE[f] ? t(FMT_MORE[f]) : fmtFormat(f)) : '');
const roleName = (r: string) => t(r === 'MAIN' ? 'alRoleMain' : r === 'BACKGROUND' ? 'alRoleBackground' : 'alRoleSupporting');
/** 1.2K, 3.4M: in the interface's language and digits. */
const compact = (n: number) => { try { return new Intl.NumberFormat(dateLocale('data'), { notation: 'compact', maximumFractionDigits: 1 }).format(n); } catch { return localDigits(n); } };
// (The list states' colours: cool hues and a red — never yellow, amber or orange.)
const STATUS_COLOR: Record<string, string> = { CURRENT: 'hsl(210 70% 60%)', COMPLETED: 'hsl(155 50% 50%)', PLANNING: 'hsl(265 55% 66%)', PAUSED: 'hsl(190 45% 55%)', DROPPED: 'hsl(350 65% 60%)', REPEATING: 'hsl(300 40% 62%)' };

export function animeMore(a: Anime, signal: AbortSignal, redraw: () => void): MoreParts {
  const parts: MoreParts = { top: [], bottom: [], ready: false, name: (k) => t(MORE_LABEL[k]) };
  const threads = threadsCard(a, signal); parts.bottom = [['threads', threads]];
  const adult = !!getSettings().animeAdult;
  void detailOf(a.id, titleOf(a), adult).then((d) => {
    if (signal.aborted) return;
    parts.top = [['about', aboutCard(d)]];
    parts.bottom = [['rel', relatedRail(d.related, 'animeRelations', false)], ['adapt', relatedRail(d.adaptations, 'alAdaptations', true)], ['chars', charactersRail(d.characters)], ['stats', statsCard(d)], ['recs', recsRail(d)], ['threads', threads]];
    parts.ready = true; redraw();
  }).catch(() => undefined);
  return parts;
}

/* ---------- other titles and tags ---------- */
function aboutCard(d: Detail): HTMLElement | null {
  if (!d.titles.length && !d.tags.length) return null;
  const sec = h('section', { class: 'card anime-about' });
  if (d.titles.length) {
    const label = { native: t('alTitleNative'), romaji: t('alTitleRomaji'), english: t('alTitleEnglish'), synonyms: t('alTitleSynonyms') } as const;
    const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => toast(t('copied')), () => undefined); };
    // (Synonyms under one label, each its own line; every title copied with a tap.)
    const rows: HTMLElement[] = []; let lastKind = '';
    for (const r of d.titles.slice(0, 10)) {
      rows.push(h('div', { class: 'al-title-row' }, h('span', { class: 'al-title-k' }, r.kind === lastKind ? '' : label[r.kind]),
        h('button', { type: 'button', class: 'al-title-v', dir: 'auto', title: t('copy'), onclick: () => copy(r.value) }, r.value)));
      lastKind = r.kind;
    }
    sec.append(h('h3', null, t('alOtherTitles')), h('div', { class: 'al-titles' }, ...rows));
  }
  if (d.tags.length) {
    const open = (name: string) => navigate(`/anime?tab=search&tag=${encodeURIComponent(name)}`);
    const chip = (x: Detail['tags'][number]) => h('button', { type: 'button', class: 'chip small al-tag' + (x.spoiler ? ' spoil' : ''), title: t('alTagRank', { n: x.rank }), onclick: () => open(x.name) }, h('span', { dir: 'auto' }, x.name), h('small', { class: 'al-tag-rank' }, `${localDigits(x.rank)}%`));
    const plain = d.tags.filter((x) => !x.spoiler); const spoil = d.tags.filter((x) => x.spoiler);
    const box = h('div', { class: 'chips al-tags' }, ...plain.map(chip));
    if (spoil.length) {
      const reveal = h('button', { type: 'button', class: 'chip small al-tag-reveal', 'aria-expanded': 'false' }, icon('eye'), t('alTagSpoilers', { n: spoil.length }));
      reveal.addEventListener('click', () => { reveal.replaceWith(...spoil.map(chip)); });
      box.append(reveal);
    }
    sec.append(h('h3', null, t('alTags')), box);
  }
  return sec;
}

/* ---------- related anime, and the manga and novels ---------- */
function relatedRail(xs: Related[], title: 'animeRelations' | 'alAdaptations', manga: boolean): HTMLElement | null {
  if (!xs.length) return null;
  const r = rail(t(title), manga ? 'books' : undefined, { count: Math.min(8, xs.length) });
  r.fill(xs.map((x) => titleMenu(poster({ key: `rel:${x.id}`, image: x.cover, title: x.title, badge: relName(x.relation), badgeKind: x.upcoming ? 'soon' : 'plain',
    sub: [fmt(x.format), x.year ? localDigits(x.year) : '', x.upcoming ? t('alUpcoming') : ''].filter(Boolean).join(' · '),
    // (No reading here: a manga or a novel opens on AniList.)
    onClick: () => (manga ? void openExternal(x.url) : navigate(`/anime/${x.id}`)) }), manga ? null : animeItem(x))));
  r.el.classList.add(manga ? 'al-adapt-rail' : 'al-related-rail');
  return r.el;
}

/* ---------- characters ---------- */
function charactersRail(cs: Character[]): HTMLElement | null {
  if (!cs.length) return null;
  const r = rail(t('alCharacters'), undefined, { count: Math.min(8, cs.length) });
  r.fill(cs.map((c) => { const va = c.vas.find((v) => v.lang === 'ja') ?? c.vas[0];
    return poster({ key: `ch:${c.id}`, image: c.image, title: c.name, badge: c.role === 'MAIN' ? roleName(c.role) : undefined, sub: va ? va.name : roleName(c.role), onClick: () => characterSheet(c) }); }));
  r.el.classList.add('al-chars-rail');
  return r.el;
}
function characterSheet(c: Character): void {
  const sh = openSheet(c.name, t('close')); sh.el.classList.add('al-char-sheet');
  const line = (k: string, v: string, native?: string) => h('div', { class: 'al-title-row' }, h('span', { class: 'al-title-k' }, k), h('span', { class: 'al-title-v plain', dir: 'auto' }, v, native ? h('small', { class: 'src', dir: 'auto' }, ` ${native}`) : null));
  sh.body.append(h('div', { class: 'al-char-head' },
    // (A character's drawing; the voice actors are named only, never pictured.)
    c.image ? h('img', { class: 'al-char-pic', src: c.image, alt: '', decoding: 'async' }) : null,
    h('div', { class: 'al-titles' }, h('p', { class: 'src al-char-role' }, [roleName(c.role), c.favourites ? t('alFavourites', { n: compact(c.favourites) }) : ''].filter(Boolean).join(' · ')), c.native ? line(t('alTitleNative'), c.native) : null,
      ...c.vas.map((v) => line(t(v.lang === 'ja' ? 'alVaJa' : 'alVaEn'), v.name, v.native && v.native !== v.name ? v.native : undefined)))));
  if (c.url) sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void openExternal(c.url!) }, icon('external'), t('alOpenAniList')));
}

/* ---------- statistics ---------- */
function statsCard(d: Detail): HTMLElement | null {
  const arcs = donutArcs(d.status); const scores = d.scores.filter((x) => x.amount > 0);
  if (!arcs.length && !scores.length) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const sec = h('section', { class: 'card anime-stats' }, h('h3', null, t('alStats')));
  if (arcs.length) {
    const total = arcs.reduce((s, x) => s + x.amount, 0);
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 42 42'); svg.setAttribute('class', 'al-donut-svg'); svg.setAttribute('aria-hidden', 'true');
    const ring = (stroke: string, dash?: string, off?: number) => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', '21'); c.setAttribute('cy', '21'); c.setAttribute('r', '15.9155'); c.setAttribute('fill', 'none'); c.setAttribute('stroke', stroke); c.setAttribute('stroke-width', '5'); if (dash) { c.setAttribute('stroke-dasharray', dash); c.setAttribute('stroke-dashoffset', String(off)); } svg.append(c); };
    ring('var(--line, rgba(127,127,127,.25))');
    for (const x of arcs) ring(STATUS_COLOR[x.status] ?? 'hsl(220 10% 60%)', x.dash, x.offset);
    const name = (s: string) => (STATUS_COLOR[s] ? statusName(s as AlStatus) : s);
    sec.append(h('div', { class: 'al-donut' },
      h('div', { class: 'al-donut-pic' }, svg, h('span', { class: 'al-donut-mid' }, h('b', null, compact(total)), h('small', null, t('alOnLists')))),
      h('ul', { class: 'al-legend' }, ...arcs.map((x) => h('li', { dataset: { status: x.status } }, h('i', { class: 'al-dot', style: { background: STATUS_COLOR[x.status] ?? 'hsl(220 10% 60%)' } }), h('span', { class: 'grow' }, name(x.status)), h('b', null, compact(x.amount)), h('small', { class: 'src' }, `${localDigits(x.pct.toFixed(1))}%`))))));
  }
  if (scores.length) {
    const most = Math.max(...scores.map((x) => x.amount));
    sec.append(h('h4', { class: 'al-sub-h' }, t('alScores')), h('div', { class: 'al-scores', role: 'list' }, ...d.scores.map((x) => {
      const pct = most ? Math.max(2, Math.round((x.amount / most) * 100)) : 0; const said = t('alScoreN', { n: compact(x.amount), s: localDigits(x.score) });
      return h('div', { class: 'al-score', role: 'listitem', title: said, 'aria-label': said }, h('span', { class: 'al-score-bar' }, h('i', { style: { height: `${pct}%`, opacity: String(0.45 + (x.score / 100) * 0.55) } })), h('small', null, localDigits(x.score)));
    })));
  }
  return sec;
}

/* ---------- recommendations ---------- */
function recsRail(d: Detail): HTMLElement | null {
  if (!d.recs.length) return null;
  const r = rail(t('tvMoreLikeThis'), undefined, { count: Math.min(8, d.recs.length) });
  r.fill(d.recs.map((x) => titleMenu(poster({ key: `rec:${x.id}`, image: x.cover, color: x.color ?? undefined, title: x.title, sub: [fmt(x.format), x.year ? localDigits(x.year) : ''].filter(Boolean).join(' · '), onClick: () => navigate(`/anime/${x.id}`) }), animeItem(x))));
  r.el.classList.add('al-recs-rail');
  return r.el;
}

/* ---------- discussion threads (read-only) ---------- */
/** A line of facts (a name, a date, a count), each kept apart from the others' direction: a Latin user name beside an
 *  Arabic date would otherwise run the date's digits into the like count. */
const metaBits = (xs: string[]): (HTMLElement | string)[] => xs.filter(Boolean).flatMap((x, i) => [...(i ? [' · '] : []), h('bdi', null, x)]);
function threadsCard(a: Anime, signal: AbortSignal): HTMLElement {
  const list = h('div', { class: 'al-threads' }, h('div', { class: 'spinner small' }));
  const sec = h('section', { class: 'card anime-threads' }, h('h3', null, t('alDiscussions')), list);
  let page = 1; let started = false;
  const df = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short', year: 'numeric' });
  const row = (x: Thread) => h('button', { type: 'button', class: 'dest-row al-thread', dataset: { id: String(x.id) }, onclick: () => threadSheet(x, df) },
    icon(x.sticky ? 'pin' : 'note'),
    h('span', { class: 'grow' }, h('span', { class: 'al-thread-t', dir: 'auto' }, x.title), h('small', { class: 'src' }, ...metaBits([x.by, x.at ? df.format(new Date(x.at * 1000)) : '', x.sticky ? t('alPinned') : '', x.locked ? t('alLocked') : '']))),
    h('span', { class: 'al-thread-n', title: t('alRepliesN', { n: x.replies }) }, icon('note'), localDigits(x.replies)));
  const load = async () => {
    try {
      const r = await threadsOf(a.id, page); if (signal.aborted) return;
      list.querySelector('.spinner, .al-more')?.remove();
      if (page === 1 && !r.threads.length) { list.replaceChildren(h('p', { class: 'hint' }, t('alNoThreads'))); return; }
      list.append(...r.threads.map(row));
      if (r.more) { const more = h('button', { type: 'button', class: 'btn text small al-more', onclick: () => { more.replaceWith(h('div', { class: 'spinner small' })); page++; void load(); } }, t('more')); list.append(more); }
    } catch (e) {
      if (signal.aborted) return;
      list.querySelector('.spinner')?.remove();
      list.append(h('p', { class: 'hint al-more' }, String((e as Error).message ?? e), ' ', h('button', { type: 'button', class: 'btn text small', onclick: () => { list.querySelector('.al-more')?.remove(); list.append(h('div', { class: 'spinner small' })); void load(); } }, t('retry'))));
    }
  };
  // (Asked for only when the card comes near the screen: most visits never scroll this far. The margin counts against
  // the box the page scrolls in — found once the card is on the page —: against the window it would be clipped away by
  // that box, and the card would be asked for only once already on screen, showing its spinner every time.)
  let io: IntersectionObserver | null = null;
  const watch = (): void => {
    if (signal.aborted || started) return;
    if (!sec.isConnected) { setTimeout(watch, 400); return; } // (not on the page yet, or left off it by «Arrange this page»)
    let root: HTMLElement | null = sec.parentElement; while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    io = new IntersectionObserver((es) => { if (started || !es.some((x) => x.isIntersecting)) return; started = true; io?.disconnect(); void load(); }, { root, rootMargin: '300px 0px' });
    io.observe(sec);
  };
  requestAnimationFrame(watch); signal.addEventListener('abort', () => io?.disconnect(), { once: true });
  return sec;
}
/** A post's words: plain text, spoilers hidden behind a tap, pictures and videos named, never shown. */
function postBody(src: string): HTMLElement {
  const p = h('div', { class: 'al-post', dir: 'auto' });
  for (const x of postPieces(src)) {
    if (x.media) p.append(h('span', { class: 'al-post-media' }, icon('images'), t('alPicture')));
    else if (x.spoiler) { const s = h('button', { type: 'button', class: 'al-spoiler', 'aria-expanded': 'false' }, t('alSpoilerTap')); s.addEventListener('click', () => { s.replaceWith(h('span', { class: 'al-spoiler-open' }, x.text)); }, { once: true }); p.append(s); }
    else p.append(x.text);
  }
  return p;
}
function threadSheet(x: Thread, df: Intl.DateTimeFormat): void {
  const sh = openSheet(x.title, t('close')); sh.el.classList.add('al-thread-sheet');
  const meta = (by: string, at: number, likes?: number) => h('small', { class: 'src al-post-meta' }, ...metaBits([by, at ? df.format(new Date(at * 1000)) : '', likes ? `♥ ${localDigits(likes)}` : '']));
  sh.body.append(h('article', { class: 'al-op' }, meta(x.by, x.at), postBody(x.body)));
  const box = h('div', { class: 'al-comments' }, h('div', { class: 'spinner small' })); sh.body.append(box);
  let page = 1;
  const load = async () => {
    try {
      const r = await commentsOf(x.id, page); box.querySelector('.spinner')?.remove();
      if (page === 1 && !r.comments.length) box.append(h('p', { class: 'hint' }, t('alNoComments')));
      box.append(...r.comments.map((c) => h('article', { class: 'al-comment', dataset: { depth: String(c.depth) } }, meta(c.by, c.at, c.likes), postBody(c.text))));
      if (r.more) { const more = h('button', { type: 'button', class: 'btn text small', onclick: () => { more.replaceWith(h('div', { class: 'spinner small' })); page++; void load(); } }, t('more')); box.append(more); }
    } catch (e) { box.querySelector('.spinner')?.remove(); box.append(h('p', { class: 'hint' }, String((e as Error).message ?? e))); }
  };
  void load();
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void openExternal(x.url) }, icon('external'), t('alOpenAniList')));
}
