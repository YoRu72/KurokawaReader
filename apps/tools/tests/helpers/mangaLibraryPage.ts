// The manga library's three pages (its own, the doubles, the move) alone in a page, for tests/mangalibraryview.cjs and
// its pictures. The library is filled from what the test hands in (window.__seed); the engine is the made-up one.
import { applyDocumentLang, getLang, loadLang } from '../../src/i18n';
import { h } from '../../src/ui/dom';
import { wireBack, wirePcBack } from '../../src/ui/backnav';
import { onRoute, parseRoute } from '../../src/router';
import { addCategory, libraryPort } from '../../src/manga/library';
import { infoKey, infoOf, knownKey } from '../../src/manga/known';
import { keep, type LibraryChange, type Op } from '../../src/manga/keep';
import { setAdult } from '../../src/manga/policy';
import { setMangaPrefs } from '../../src/manga/prefs';
import { shelfPrefs } from '../../src/manga/shelf';
import { mangaJobs } from '../../src/manga/jobs';
import { mangaUpdates } from '../../src/manga/updateRun';
import * as doubles from '../../src/manga/doubles';
import { render as library } from '../../src/views/manga/library';
import { openMove, render as move } from '../../src/views/manga/migrate';

interface Seed { cats: string[]; works: { change: LibraryChange; cats: number[]; info?: Record<string, unknown>; chapters?: number; lang?: string; newestAt?: number }[] }
const w = window as unknown as { __seed?: Seed; __ml: unknown };
async function seed(s: Seed): Promise<void> {
  const ids = s.cats.map((c) => addCategory(c)!.id); libraryPort.change(s.works.map((x) => ({ ...x.change, category: x.cats.map((i) => ids[i]) }))); const ops: Op[] = [], day = 864e5;
  for (const x of s.works) {
    const n = x.chapters ?? 0, lang = x.lang ?? 'en', at = x.newestAt ?? Date.now(); ops.push([knownKey(x.change.key), Array.from({ length: n }, (_, i) => ({ k: `n:${i + 1}`, n: i + 1, l: [lang], at: at - (n - 1 - i) * 7 * day, f: at }))]);
    ops.push([infoKey(x.change.key), { total: n, unread: n - (x.change.read?.length ?? 0), top: n, lang, newestAt: at, checkedAt: at, ...x.info }]);
  }
  await keep().write(ops);
}
void (async () => {
  document.documentElement.classList.toggle('pc', new URLSearchParams(location.search).has('pc')); await loadLang(getLang()); applyDocumentLang(); wireBack(); wirePcBack(); setMangaPrefs({ languages: ['en', 'ar'] });
  if (w.__seed && !libraryPort.all().length) await seed(w.__seed);
  const app = h('div', { id: 'app' }); document.body.append(app); let off: (() => void) | null = null;
  const show = (): void => {
    const r = parseRoute(); const at = r.name === 'manga' ? r.at ?? '' : ''; off?.(); const host = h('div', { class: 'view', 'data-at': at }); app.replaceChildren(host); const from = performance.now();
    off = /^library/.test(at) ? library(host, at) : /^migrate/.test(at) ? move(host) : null; document.documentElement.dataset.drawn = String(Math.round(performance.now() - from));
  };
  onRoute(show); show();
  w.__ml = { all: () => libraryPort.all(), get: (k: string) => libraryPort.get(k), info: (k: string) => infoOf(k), adult: setAdult, prefs: setMangaPrefs, shelf: shelfPrefs, jobs: mangaJobs, updates: mangaUpdates, doubles, move: openMove };
  document.documentElement.dataset.ready = '1';
})();
