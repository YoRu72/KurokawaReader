// The manga library's three pages (its own, the doubles, the move) alone in a page, for tests/mangalibraryview.cjs and
// its pictures. The library is filled from what the test hands in (window.__seed); the engine is the made-up one.
import { applyDocumentLang, getLang, loadLang, t } from '../../src/i18n';
import { h } from '../../src/ui/dom';
import { wireBack, wirePcBack } from '../../src/ui/backnav';
import { wireScrollEdges } from '../../src/ui/scrollEdge';
import { onRoute } from '../../src/router';
import { addCategory, libraryPort } from '../../src/manga/library';
import { infoKey, infoOf, knownKey } from '../../src/manga/known';
import { keep, type LibraryChange, type Op } from '../../src/manga/keep';
import { setAdult } from '../../src/manga/policy';
import { setMangaPrefs } from '../../src/manga/prefs';
import { shelfPrefs } from '../../src/manga/shelf';
import { mangaJobs } from '../../src/manga/jobs';
import { dueAt } from '../../src/check/clock';
import { conn } from '../../src/manga/conn';
import { mangaCheck, mangaUpdates } from '../../src/manga/updateRun';
import * as doubles from '../../src/manga/doubles';
import { render as library } from '../../src/views/manga/library';
import { openMove, render as move } from '../../src/views/manga/migrate';
import { toggleLibrary } from '../../src/views/manga/ui';

/** What the clock does when its time has come. */
async function checkIfDue(): Promise<boolean> { const c = mangaCheck(), at = dueAt(c, {}, Date.now()); if (at === null || at > Date.now()) return false; await c.run({ by: 'clock', signal: new AbortController().signal, conn: conn() }); return true; }
interface Seed { cats: string[]; works: { change: LibraryChange; cats: number[]; info?: Record<string, unknown>; chapters?: number; lang?: string; newestAt?: number }[] }
const w = window as unknown as { __seed?: Seed; __ml: unknown; __offline?: boolean };
// (The machine the test runs on may have no network at all.)
Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !w.__offline });
async function seed(s: Seed): Promise<void> {
  const ids = s.cats.map((c) => addCategory(c)!.id); libraryPort.change(s.works.map((x) => ({ ...x.change, category: x.cats.map((i) => ids[i]) }))); const ops: Op[] = [], day = 864e5;
  for (const x of s.works) {
    const n = x.chapters ?? 0, lang = x.lang ?? 'en', at = x.newestAt ?? Date.now(); ops.push([knownKey(x.change.key), Array.from({ length: n }, (_, i) => ({ k: `n:${i + 1}`, n: i + 1, l: [lang], at: at - (n - 1 - i) * 7 * day, f: at }))]);
    ops.push([infoKey(x.change.key), { total: n, unread: n - (x.change.read?.length ?? 0), top: n, lang, newestAt: at, checkedAt: at, ...x.info }]);
  }
  // (Checked just now: the check by itself is not due while the test looks at other things.)
  ops.push(['run', { at: Date.now(), by: 'auto', ended: Date.now(), total: 0, done: 0, left: [], works: 0, chapters: 0, skipped: [], troubles: [], rests: {} }]);
  await keep().write(ops);
}
void (async () => {
  const pc = new URLSearchParams(location.search).has('pc'); document.documentElement.classList.toggle('pc', pc); await loadLang(getLang()); applyDocumentLang(); wireBack(); wirePcBack(); wireScrollEdges(); setMangaPrefs({ languages: ['en', 'ar'] });
  if (w.__seed && !libraryPort.all().length) await seed(w.__seed);
  const app = h('div', { id: 'app' }); document.body.append(app); let off: (() => void) | null = null;
  const show = (): void => {
    // (Read from the address itself: how the router names the section's pages is the section's own matter.)
    const at = /^#\/manga\/?(.*)$/.exec(location.hash)?.[1] ?? ''; off?.(); const from = performance.now();
    // (The library itself stands under the section's bar and tabs; the doubles and the move have the whole window.)
    const tab = at === 'library'; const host = h('div', { class: tab ? 'body anime-body' : 'view manga-host', 'data-at': at }); app.replaceChildren(!tab ? host : h('div', { class: 'view anime-view manga-view' }, h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', { role: 'heading' }, getLang() === 'ar' ? 'المانجا' : 'Manga'))), h('div', { class: `chips filter-chips${pc ? '' : ' one-line tabline'}` }, ...(['tvDiscover', 'animeLibrary', 'navDownloads'] as const).map((k) => h('button', { type: 'button', class: `chip${k === 'animeLibrary' ? ' on' : ''}` }, t(k)))), host));
    off = /^library/.test(at) ? library(host, at) : /^migrate/.test(at) ? move(host) : null; document.documentElement.dataset.drawn = String(Math.round(performance.now() - from));
  };
  onRoute(show); show();
  w.__ml = { all: () => libraryPort.all(), get: (k: string) => libraryPort.get(k), info: (k: string) => infoOf(k), adult: setAdult, prefs: setMangaPrefs, shelf: shelfPrefs, jobs: mangaJobs, updates: mangaUpdates, checkIfDue, doubles, move: openMove, toggle: toggleLibrary };
  document.documentElement.dataset.ready = '1';
})();
