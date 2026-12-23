// A page of one list for every place that names manga (tests/mangaswitch.cjs), each drawn the way its screen has to draw it:
// what it lists comes through src/manga/policy.ts and nothing else. Not part of the app.
import { WorkPool } from '../../src/manga/works';
import { sourceFacts } from '../../src/manga/facts';
import { addCategory, addToLibrary, categories, continueReading, mangaLibrary, savePlace, setCategories } from '../../src/manga/library';
import { adultOn, choicesNow, coverOf, fieldsShown, hasSwitch, itemsShown, jobsShown, mayShow, onPolicyChange, ready, recentNow, savedNow, searchRun, searchSave, setAdult, shown, sourcesAllowed, stampOf, visible, wordsShown } from '../../src/manga/policy';
import { emptyQuery } from '../../src/manga/query';
import { setParentPin, turnOff } from '../../src/library/parental';
import type { EngineField, EngineManga, EngineSource, MangaEngine } from '../../src/manga/engine';
import type { DownloadJob, Work } from '../../src/manga/types';

const engine = (window as unknown as { __ktMangaEngine: MangaEngine }).__ktMangaEngine;
const pool = new WorkPool(); let sources: EngineSource[] = [], jobs: DownloadJob[] = [], log: { text: string; title: string; rated: ReturnType<typeof stampOf> }[] = []; const rows = new Map<string, EngineManga[]>();
const FIELDS: EngineField[] = [{ kind: 'group', name: 'Genre', fields: ['Drama', 'Hentai', 'Smut', 'Lolicon'].map((name) => ({ kind: 'tri', name, state: 0 as const })) }, { kind: 'select', name: 'Kind', values: ['All', 'Adult', 'Comedy'], state: 0 }];

const el = (tag: string, text?: string, kids: Node[] = []): HTMLElement => { const e = document.createElement(tag); if (text) e.textContent = text; e.append(...kids); return e; };
const name = (w: Work): string => w.titles[0].text;
const card = (w: Work, more = ''): HTMLElement => { const e = el('li', `${name(w)} ${more}`.trim()); e.title = name(w); e.dataset.key = w.key; e.dataset.cover = coverOf(w, 'library'); if (e.dataset.cover !== 'none' && w.cover) { const i = document.createElement('img'); i.alt = name(w); i.src = w.cover; e.append(i); } return e; };
const place = (id: string, title: string, items: HTMLElement[], note = ''): HTMLElement => { const s = el('section', undefined, [el('h2', `${title} (${items.length})`), ...(note ? [el('p', note)] : []), el('ul', undefined, items)]); s.id = id; return s; };

function draw(): void {
  const found = shown(pool.works()), lib = mangaLibrary(), here = choicesNow(sources), q = jobsShown(jobs), now = sourcesAllowed(sources, 'browse');
  const field = (f: EngineField): HTMLElement[] => (f.kind === 'group' ? f.fields.flatMap(field) : f.kind === 'select' ? f.values.map((v) => el('li', v)) : [el('li', f.name)]);
  const sw = document.createElement('button'); sw.id = 'switch'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(adultOn())); sw.textContent = 'Show what is for adults'; sw.onclick = () => setAdult(!adultOn());
  document.body.replaceChildren(...(hasSwitch() ? [sw] : []),
    place('discover', 'Discover', found.map((w) => card(w))), place('search', 'Search', found.map((w) => card(w, wordsShown(w.genres).join(' · '))), `${now.length} of ${now.length} sources asked`),
    ...now.map((s) => place(`source-${s.id}`, s.name, itemsShown(rows.get(s.id) ?? [], s).map((m) => el('li', m.title)))),
    place('library', 'Library', lib.map((x) => card(x.work))), ...categories().map((c) => place(`shelf-${c.id}`, c.name, mangaLibrary({ category: c.id }).map((x) => card(x.work)))),
    place('updates', 'Updates', shown(lib.map((x) => x.work), 'library').map((w) => card(w, 'Chapter 2'))), place('history', 'History', continueReading({ all: true }).map((x) => card(x.work, 'Chapter 1'))), place('home', 'Continue', continueReading().map((x) => card(x.work))),
    place('downloads', 'Downloads', q.jobs.map((j) => el('li', `${j.workTitle} ${j.stage}`)), q.running ? `${q.running} hidden` : ''),
    place('notes', 'Notifications', visible(log, 'notify', (x) => ({ ...x.rated, title: x.title, mine: true })).map((x) => el('li', x.text))), place('widget', 'Widget', lib.map((x) => x.work).filter((w) => mayShow({ ...w, mine: true }, 'widget')).map((w) => el('li', name(w)))),
    place('recent', 'Recent searches', recentNow().map((x) => el('li', x.text))), place('saved', 'Saved searches', savedNow().map((x) => el('li', x.name))),
    place('ratings', 'Age rating', here.ratings.map((r) => el('li', r))), place('tags', 'Tags', here.tags.map((t) => el('li', t.id))), place('sources', 'Sources', here.sources.map((s) => el('li', s.name))), place('fields', 'Filters of a source', fieldsShown(FIELDS).fields.flatMap(field)));
}
async function start(): Promise<void> {
  await ready(); sources = (await engine.sources()).filter((s) => s.supported);
  for (const s of sources.filter((x) => ['safe', 'mixed', 'adult'].includes(x.warning)).slice(0, 9)) { try { const l = await engine.popular(s.id, 1); rows.set(s.id, l.items); for (const m of l.items) pool.add(sourceFacts(await engine.details(s.id, m.url), s, { full: true })); } catch { /* a source of the fake that fails on purpose */ } }
  if (!localStorage.getItem('kt.manga.lib')) {
    setAdult(true); const all = pool.works(); for (const w of all) { addToLibrary(w); savePlace(w, { key: 'n:1' }, { releaseId: 'r', page: 1, pages: 9 }); }
    const night = all.filter((w) => w.adult), shelf = addCategory('Night shelf')!, day = addCategory('Day shelf')!; setCategories(night, [shelf.id, day.id]); setCategories(all.filter((w) => !w.adult), [day.id]);
    for (const w of all) searchRun({ ...emptyQuery(), text: name(w) }, w.adult); for (const w of all) searchSave(`All of ${name(w)}`, { ...emptyQuery(), text: name(w) }, false, w.adult); setAdult(false);
  }
  jobs = pool.works().map((w, i) => ({ id: `j${i}`, workKey: w.key, workTitle: name(w), chapterKey: 'n:1', stage: 'downloading', rated: stampOf(w) }) as DownloadJob);
  log = pool.works().map((w) => ({ title: name(w), text: `${name(w)}: chapter 2 is out`, rated: stampOf(w) }));
  onPolicyChange(draw); draw(); document.body.dataset.ready = '1';
}
Object.assign(window, { parent2: { set: () => setParentPin('p1', '2468'), off: () => turnOff('p1') } });
void start();
