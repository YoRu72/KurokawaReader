// The library, the history and the updates over works nobody has rated yet, and a catalogue the test holds the answers of
// (tests/mangarating.cjs, and nothing else). window.__seed: { works: [Work, chapters read][], log } ; `window.__rate` is
// what the catalogue says of each number, `window.__mr.open()` lets it speak.
import { applyDocumentLang, getLang, loadLang, loadRest, t } from '../../src/i18n';
import { h, icon } from '../../src/ui/dom';
import { wireBack, wirePcBack } from '../../src/ui/backnav';
import { onRoute } from '../../src/router';
import { mdFacts } from '../../src/manga/facts';
import { addToLibrary, libraryPort, savePlace } from '../../src/manga/library';
import { noteReading } from '../../src/manga/history';
import { keep } from '../../src/manga/keep';
import { ready, setAdult } from '../../src/manga/policy';
import { startRatings, type Catalogues } from '../../src/manga/rating';
import type { Work } from '../../src/manga/types';

interface Seed { works: { w: Work; ch: number; at: number }[]; log: unknown[]; closed?: boolean; nav?: [string, string][] }
const w = window as unknown as { __seed: Seed; __rate: Record<string, string>; __veiled: Set<string>; __mr: unknown }; let shut = !!w.__seed.closed; const wait: (() => void)[] = [], asked: string[][] = [];
const cat: Catalogues = {
  closed: () => 0,
  async ask(kind, list, net) {
    asked.push([kind, ...list.map((x) => x.ids.md?.[0] ?? x.name)]); if (shut) await new Promise<void>((r) => wait.push(r)); if (net.signal?.aborted) return [];
    return list.map((x) => { const id = x.ids.md?.[0], r = id && w.__rate[id]; if (!id || !r) return []; if (r === 'safe' || r === 'suggestive') w.__veiled.delete(id); return [mdFacts({ id, attributes: { title: { en: x.name }, contentRating: r, originalLanguage: 'ja', tags: [] }, relationships: [] } as unknown as Parameters<typeof mdFacts>[0])]; });
  },
};
const PAGES: Record<string, () => Promise<{ render: (host: HTMLElement, at?: string) => () => void }>> = { library: () => import('../../src/views/manga/library'), history: () => import('../../src/views/manga/history'), updates: () => import('../../src/views/manga/updates') };

void (async () => {
  document.documentElement.classList.toggle('pc', location.search.includes('pc')); await loadLang(getLang()); await loadRest(); applyDocumentLang(); wireBack(); wirePcBack(); await ready();
  if (!libraryPort.all().length) { for (const x of w.__seed.works) { addToLibrary(x.w); savePlace(x.w, { key: `n:${x.ch}` }, { releaseId: 'r', page: 4, pages: 20 }); await noteReading(x.w, { key: `n:${x.ch}`, number: x.ch, lang: 'en', releaseId: '12|/c', page: 4, pages: 20, seconds: 200 }, { now: x.at }); } await keep().write([['log', w.__seed.log]]); }
  const app = h('div', { id: 'app' }); document.body.append(app); const nav = w.__seed.nav; if (nav) document.body.append(h('nav', { class: 'bottom-nav' }, ...nav.map(([n, ic], i) => h('button', { type: 'button', class: `nav-item${i === 2 ? ' active' : ''}` }, h('span', { class: 'nav-pill' }, icon(ic)), h('span', { class: 'nav-label' }, n)))));
  let off: (() => void) | null = null, n = 0;
  const show = async (): Promise<void> => { const at = /^#\/manga\/(.*)$/.exec(location.hash)?.[1] ?? '', me = ++n, page = PAGES[at.split('/')[0]]; off?.(); off = null; const host = h('div', { class: 'view' }); app.replaceChildren(host); if (!page) return; const m = await page(); if (me === n) off = m.render(host, at); };
  onRoute(() => void show()); await show(); startRatings({ catalogues: cat, pace: 40 });
  w.__mr = { t, adult: setAdult, asked: () => asked, open: () => { shut = false; wait.splice(0).forEach((f) => f()); }, covers: async (key: string) => (await import('../../src/views/manga/covers')).openCovers(w.__seed.works.find((x) => x.w.key === key)!.w) };
  document.documentElement.dataset.ready = '1';
})();
