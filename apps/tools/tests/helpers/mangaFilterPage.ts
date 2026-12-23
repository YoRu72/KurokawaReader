// A small page of manga results for tests/mangafilter.cjs, and nothing else: the filter panel over the works of the
// made-up engine (mangaFake.cjs), judged here by plain rules, or over a list the test hands in (window.__works, with the
// total its catalogue gave). `#pc`: the panel beside the results, as the app's page puts it.
import { applyDocumentLang, getLang, loadLang } from '../../src/i18n';
import { h, icon } from '../../src/ui/dom';
import { wireBack, wirePcBack } from '../../src/ui/backnav';
import { closeFilters, filtersOpen, openFilters, syncFilters } from '../../src/views/manga/filterPanel';
import { chosenRow } from '../../src/views/manga/chosen';
import * as Q from '../../src/manga/query';
import { setMangaPrefs } from '../../src/manga/prefs';
import { adultOn, alwaysOut, queryNow } from '../../src/manga/policy';
import { mangaRoad, mangaWords } from '../../src/views/manga/tagRoad';
import { tagChip } from '../../src/views/tagTap';
import { spelled } from '../../src/manga/nameAlias';
import { loadAliases, wordsOf } from '../../src/manga/tagFind';
import { tagById, tagName } from '../../src/manga/tags';
import { learnTags, settled } from '../../src/manga/tagLearn';
import { learn, settled as learned, type Lesson } from '../../src/manga/nameBook';
import type { EngineSource, MangaEngine } from '../../src/manga/engine';

interface Card { title: string; cover?: string; type?: string; year?: number }
interface Fact extends Card { ids: Set<string>; authors: string[]; artists: string[]; groups: string[]; chapters: number; adult: boolean; sources: string[] }
const w = window as unknown as { __ktMangaEngine: MangaEngine; __works?: { list: Card[]; total: number; sources: number }; __mf: unknown };
let facts: Fact[] = []; let sources: EngineSource[] = []; let q: Q.MangaQuery = Q.fromLink(new URLSearchParams(location.search).get('q') ?? ''); const asked: string[] = []; let answered = 0; let last: string | null | undefined;

async function read(): Promise<void> {
  const eng = w.__ktMangaEngine; sources = await eng.sources(); await loadAliases(); const by = new Map<string, Fact>();
  for (const s of sources.filter((x) => x.supported && !['104', '105'].includes(x.id))) for (const it of (await eng.popular(s.id, 1)).items) {
    const d = await eng.details(s.id, it.url); const list = await eng.chapters(s.id, it.url); const ids = new Set([...(d.genres ?? []), d.status ?? ''].filter(Boolean).flatMap((g) => wordsOf(g) ?? [])); if (![...ids].some((x) => x.startsWith('type:'))) ids.add('type:manga');
    const had = by.get(d.title); if (had) { had.sources.push(s.id); continue; }
    by.set(d.title, { title: d.title, cover: d.cover, ids, authors: d.author ? [d.author] : [], artists: d.artist ? [d.artist] : [], groups: [...new Set(list.map((c) => c.scanlator ?? '').filter(Boolean))], chapters: list.length, adult: s.warning === 'adult' || [...ids].some((x) => tagById(x)?.adult), sources: [s.id] });
  }
  facts = [...by.values()];
}
function finds(q0: Q.MangaQuery): Fact[] {
  const held = queryNow(q0); if (!held) return []; const x = held.query; const out = [...held.tags, ...held.types.map((t) => `type:${t}`)];
  return facts.filter((f) => {
    if (f.adult && !adultOn()) return false; if (out.some((id) => f.ids.has(id)) || held.groups.some((g) => f.groups.includes(g))) return false;
    const say = (r: Record<string, Q.Tri>, has: (k: string) => boolean, yes: 'all' | 'any', no: 'all' | 'any') => { const a = Object.keys(r).filter((k) => r[k] === 1), b = Object.keys(r).filter((k) => r[k] === -1); return (!a.length || (yes === 'all' ? a.every(has) : a.some(has))) && (!b.length || !(no === 'all' ? b.every(has) : b.some(has))); };
    if (!say(x.tags, (k) => f.ids.has(k), x.yesMode, x.noMode) || !say(x.types as Record<string, Q.Tri>, (k) => f.ids.has(`type:${k}`), 'any', 'any') || !say(x.groups, (k) => f.groups.includes(k), 'any', 'any')) return false;
    if (x.status.length && !x.status.some((s) => f.ids.has(`status:${s}`))) return false; if (Array.isArray(x.sources) && !x.sources.some((s) => f.sources.includes(s))) return false;
    if (x.chapters && ((x.chapters[0] ?? 0) > f.chapters || (x.chapters[1] ?? Infinity) < f.chapters)) return false;
    return x.people.every((p) => { const names = p.role === 'author' ? f.authors : p.role === 'artist' ? f.artists : [...f.authors, ...f.artists]; return names.some((n) => spelled(n)?.key === spelled(p.name)?.key) === (p.want === 1); });
  });
}
const cards = (x: Q.MangaQuery): Card[] => (w.__works ? w.__works.list : finds(x));
const count = (x: Q.MangaQuery, signal: AbortSignal): Promise<{ n: number; more: boolean; can?: number } | null> => new Promise((ok, no) => {
  // (With what is always left out and the switch for 18+: a link does not carry them, and changing one is another question.)
  asked.push(`${Q.toLink(x)}|${JSON.stringify(Q.leftOut())}|${adultOn()}`); signal.addEventListener('abort', () => no(new DOMException('stopped', 'AbortError')), { once: true });
  setTimeout(() => { answered++; ok(w.__works ? { n: w.__works.total, more: true } : { n: finds(x).length, more: false, can: sources.length - 5 }); }, 60);
});

void (async () => {
  const pc = location.hash.includes('pc'); document.documentElement.classList.toggle('pc', pc); await loadLang(getLang()); applyDocumentLang(); wireBack(); wirePcBack(); if (!w.__works) await read(); else sources = Array.from({ length: w.__works.sources }, (_, i) => ({ id: String(i), name: `Extension ${i}`, lang: ['en', 'ar', 'ja', 'es', 'all'][i % 5], supported: true, warning: 'safe' }) as EngineSource);
  const grid = h('div', { class: 'rv-grid' }); const n = h('span', { class: 'rv-n' }); const aside = h('aside', { class: 'rv-side', hidden: true }); const take = (x: Q.MangaQuery) => { q = x; draw(); };
  const row = chosenRow(q, (x) => { take(x); syncFilters(x); }, { wrap: pc });
  const draw = () => { row.update(q); const list = cards(q); n.textContent = w.__works ? `${w.__works.total.toLocaleString('en-US')}+` : String(list.length); grid.replaceChildren(...list.map((c) => h('div', { class: 'rv-card' }, h('img', { src: c.cover ?? '', alt: '' }), h('b', { dir: 'auto' }, c.title), h('small', null, [tagName(`type:${c.type ?? 'manga'}`, getLang()), c.year].filter(Boolean).join(' · '))))); };
  const open = async () => {
    if (filtersOpen()) { closeFilters(); return; } aside.hidden = !pc; const r = await openFilters(q, { ...(pc ? { host: aside, onChange: take } : {}), count, sources: async () => sources }); aside.hidden = true; last = r ? Q.toLink(r) : r; if (r) take(r);
  };
  document.body.append(h('div', { id: 'app', class: 'rv' }, h('main', null, h('div', { class: 'rv-top' }, n, h('span', { class: 'grow' }), h('button', { type: 'button', class: 'icon-btn rv-filter', 'aria-label': 'Filters', onclick: () => void open() }, icon('filter'))), row, grid), aside)); draw();
  w.__mf = { open, asked, answered: () => answered, last: () => last, link: () => Q.toLink(q), query: () => q, titles: () => cards(q).map((c) => c.title), set: (l: string) => { take(Q.fromLink(l)); syncFilters(q); }, prefs: setMangaPrefs, Q, learn: (l: Parameters<typeof learnTags>[0]) => { learnTags(l); return settled(); }, names: (l: Lesson) => { learn(l); return learned(); }, road: mangaRoad, words: mangaWords, chip: tagChip, out: alwaysOut };
  document.documentElement.dataset.ready = '1';
})();
