// The manga pages that go by days, each at its own address, over what a test puts in the app's own store
// (tests/mangadays.cjs, and nothing else). `?pc`: as on a computer. Where they lead (a manga's page, the reader) is only
// noted: window.__days.went().
import { applyDocumentLang, getLang, loadLang, loadRest, t } from '../../src/i18n';
import { h, icon } from '../../src/ui/dom';
import { wireBack, wirePcBack } from '../../src/ui/backnav';
import { keep, type Op } from '../../src/manga/keep';
import { addCategory, addToLibrary, chooseLang, libraryEntry, markNumbers, setCategories } from '../../src/manga/library';
import { addJobs, mangaJobs } from '../../src/manga/jobs';
import { EngineError, type MangaEngine } from '../../src/manga/engine';
import { mangaUpdates } from '../../src/manga/updateRun';
import type { Work } from '../../src/manga/types';
import { setMangaPrefs } from '../../src/manga/prefs';
import { getSettings, updateSettings } from '../../src/settings';
import { navigate } from '../../src/router';

interface Seed { ops?: Op[]; /** Works of the library: read up to a number, and in which language. */ lib?: { w: Work; read?: number; lang?: string }[]; local?: Record<string, unknown>; /** [name, icon] of a navigation drawn around the page, for a picture. */ nav?: [string, string][] }
const w = window as unknown as { __seed?: Seed; __days: unknown }; const went: string[] = [];
const PAGES: Record<string, () => Promise<{ render: (host: HTMLElement, at?: string) => () => void }>> = {
  history: () => import('../../src/views/manga/history'), updates: () => import('../../src/views/manga/updates'),
  upcoming: () => import('../../src/views/manga/upcoming'), stats: () => import('../../src/views/manga/stats'),
};

// (The made-up engine is written into the page as text, so its errors only look like the app's; the real one throws these.)
const made = (window as unknown as { __ktMangaEngine?: MangaEngine }).__ktMangaEngine;
if (made) { const ask = made.chapters; made.chapters = (...a) => ask(...a).catch((e: EngineError) => { throw e?.name === 'EngineError' ? new EngineError(e.kind, e.message, e.detail) : e; }); }

void (async () => {
  const pc = location.search.includes('pc'); document.documentElement.classList.toggle('pc', pc);
  await loadLang(getLang()); await loadRest(); applyDocumentLang(); wireBack(); wirePcBack();
  for (const [k, v] of Object.entries(w.__seed?.local ?? {})) localStorage.setItem(k, JSON.stringify(v)); if (w.__seed?.ops) await keep().write(w.__seed.ops);
  for (const x of w.__seed?.lib ?? []) { addToLibrary(x.w); if (x.lang) chooseLang(x.w, x.lang); if (x.read) markNumbers(x.w, 1, x.read); }
  const app = h('div', { id: 'app' }); document.body.append(app); const nav = w.__seed?.nav;
  if (nav && pc) document.body.prepend(h('nav', { class: 'nav-rail' }, h('div', { class: 'rail-brand' }, h('img', { src: 'icons/icon.svg', alt: '' }), h('b', { class: 'rail-name' }, t('appName'))), h('button', { type: 'button', class: 'rail-fab' }, icon('plus'), h('span', { class: 'rail-fab-label' }, t('addDownload'))), h('div', { class: 'rail-items' }, ...nav.map(([n, ic], i) => h('button', { type: 'button', class: `rail-item${i === 2 ? ' active' : ''}` }, h('span', { class: 'rail-pill' }, icon(ic)), h('span', { class: 'rail-label' }, n))))));
  if (nav && !pc) document.body.append(h('nav', { class: 'bottom-nav' }, ...nav.map(([n, ic], i) => h('button', { type: 'button', class: `nav-item${i === 2 ? ' active' : ''}` }, h('span', { class: 'nav-pill' }, icon(ic)), h('span', { class: 'nav-label' }, n)))));
  let close: (() => void) | null = null;
  const show = async (): Promise<void> => {
    const [, name, rest] = /^#\/manga\/([a-z]+)(.*)$/.exec(location.hash) ?? []; close?.(); close = null; app.replaceChildren(); if (!name || !PAGES[name]) { went.push(decodeURIComponent(location.hash.slice(1))); return; }
    const host = h('div', { class: 'view' }); app.append(host); close = (await PAGES[name]()).render(host, rest);
  };
  window.addEventListener('hashchange', () => void show()); await show();
  w.__days = { went: () => went, keep: () => keep(), go: navigate, prefs: setMangaPrefs, settings: getSettings, set: updateSettings, entry: libraryEntry, sort: (name: string, keys: string[]) => setCategories(keys, [addCategory(name)!.id]), jobs: mangaJobs, addJobs, run: mangaUpdates };
  document.documentElement.dataset.ready = '1';
})();
