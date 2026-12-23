// A made-up downloader of chapters (src/manga/jobsNative.ts), for tests without a phone or a computer's shell: in node
// (`const f = mangaJobsFake({...})`) or in a page (`ctx.addInitScript(injectJobs({...}))`: it is `window.__ktMangaJobs`
// before the app starts). Nothing is fetched: a page «comes» every `tick` ms.
//   bad: {'<source>' or '<source>|<address>': <error>}   a place that fails with that error; 'short' = pages missing
//   pages: how many a chapter has when its release does not say    size: bytes of a page
//   store: {getItem, setItem}   where the queue is kept: a new fake over the same store is the app started again
//   jobs: what is there at the start (only when the store is empty)
// `f.set({wifi: false, room: 0, bad: {…}})` changes the world while it runs; `f.calls` is what was asked, in order.
function mangaJobsFake(opt) {
  const O = Object.assign({ tick: 20, pages: 20, size: 400000, wifi: true, room: 1e12, bad: {}, store: null, jobs: [], run: true }, opt);
  const KEY = 'fake.mangaJobs'; const calls = []; const subs = new Set(); let options = { atOnce: 2, wifiOnly: false, quiet: true }; let jobs = []; let timer = null; let dirty = new Set();
  const LIVE = ['id', 'stage', 'pause', 'error', 'place', 'tried', 'done', 'total', 'bytes', 'speed', 'file', 'doneAt']; const copy = (x) => JSON.parse(JSON.stringify(x));
  try { const s = O.store && O.store.getItem(KEY); if (s) { const v = JSON.parse(s); jobs = v.jobs; options = v.options; } else jobs = copy(O.jobs); } catch (e) { jobs = copy(O.jobs); }
  // (Started again: what was running waits its turn, the pages it had kept.)
  for (const j of jobs) if (j.stage === 'downloading') { j.stage = 'waiting'; delete j.speed; }
  const keep = () => { if (O.store) O.store.setItem(KEY, JSON.stringify({ jobs, options })); };
  const live = (j) => { const o = {}; for (const k of LIVE) if (j[k] !== undefined) o[k] = j[k]; return copy(o); };
  const tell = (gone) => { if (!dirty.size && !gone) return; const e = { jobs: jobs.filter((j) => dirty.has(j.id)).map(live) }; if (gone) e.gone = gone; dirty = new Set(); keep(); for (const f of [...subs]) f(copy(e)); };
  const places = (j) => [j.release, ...j.next].flatMap((r) => r.places.filter((p) => (p.access || 'open') === 'open').map((p) => ({ sourceId: p.sourceId, url: p.url, pages: r.pages })));
  const bad = (p) => O.bad[p.sourceId + '|' + p.url] || O.bad[p.sourceId]; const by = (id) => jobs.find((j) => j.id === id);
  const FINAL = ['gone', 'locked', 'unsupported', 'source-error', 'pages', 'crashed', 'network', 'limited', 'own-solver', 'untrusted', 'no-engine'];
  function step() {
    const held = options.wifiOnly && !O.wifi; const mark = (j) => dirty.add(j.id);
    for (const j of jobs) {
      if (held && j.stage !== 'ready' && j.pause !== 'user' && !j.error && j.pause !== 'wifi') { j.stage = 'waiting'; j.pause = 'wifi'; delete j.speed; mark(j); }
      if (!held && j.pause === 'wifi') { delete j.pause; mark(j); }
    }
    if (!held) {
      for (const j of jobs) { if (jobs.filter((x) => x.stage === 'downloading').length >= options.atOnce) break; if (j.stage === 'waiting' && !j.pause && !j.error) { j.stage = 'downloading'; const p = places(j)[j.place]; j.total = (p && p.pages) || j.total || O.pages; mark(j); } }
      for (const j of jobs.filter((x) => x.stage === 'downloading')) {
        const all = places(j), p = all[j.place]; let why = p ? bad(p) : 'gone'; mark(j);
        if (why === 'short') why = j.done >= j.total - 2 ? 'pages' : null; if (O.room < O.size) why = 'space';
        if (why === 'space' || why === 'needs-page' || why === 'folder') { j.stage = 'waiting'; j.error = why; delete j.speed; continue; }
        if (why && FINAL.includes(why)) { j.tried = [...(j.tried || []), { place: j.place, error: why }]; if (j.place + 1 < all.length) { j.place++; j.done = 0; j.bytes = 0; j.total = all[j.place].pages || O.pages; } else { j.stage = 'waiting'; j.error = why; delete j.speed; } continue; }
        j.done++; j.bytes += O.size; j.speed = Math.round(O.size * 1000 / O.tick); O.room -= O.size;
        if (j.done >= j.total) { j.stage = 'ready'; j.doneAt = Date.now(); j.file = (options.root || '/downloads') + '/Manga/' + j.folder + '/' + j.name; delete j.speed; }
      }
    }
    tell();
  }
  const go = () => { if (O.run && !timer) { timer = setInterval(step, O.tick); if (timer.unref) timer.unref(); } }; go();
  const api = {
    get jobs() { return jobs; }, get options() { return options; },
    mangaJobAdd: async (o) => { calls.push({ what: 'add', ids: (o.jobs || []).map((j) => j.id), order: o.order && o.order.slice(), options: o.options && copy(o.options) }); if (o.options) options = copy(o.options);
      for (const n of o.jobs || []) { const was = by(n.id); if (was && was.stage === 'ready') continue; const x = Object.assign(copy(n), { stage: 'waiting', done: 0, bytes: 0, place: 0 }); if (was) jobs[jobs.indexOf(was)] = x; else jobs.push(x); dirty.add(x.id); }
      if (o.order) { const at = new Map(o.order.map((id, i) => [id, i])); const slots = jobs.map((j, i) => (at.has(j.id) ? i : -1)).filter((i) => i >= 0); const moved = slots.map((i) => jobs[i]).sort((a, b) => at.get(a.id) - at.get(b.id)); slots.forEach((i, k) => { jobs[i] = moved[k]; }); }
      keep(); tell(); },
    mangaJobPause: async (o) => { calls.push({ what: 'pause', ids: o.ids.slice() }); for (const id of o.ids) { const j = by(id); if (j && j.stage !== 'ready') { j.stage = 'waiting'; j.pause = 'user'; delete j.speed; dirty.add(id); } } tell(); },
    mangaJobResume: async (o) => { calls.push({ what: 'resume', ids: o.ids.slice() }); for (const id of o.ids) { const j = by(id); if (!j || j.stage === 'ready') continue; delete j.pause; if (j.error) { if (j.error !== 'needs-page' && j.error !== 'space') { j.place = 0; j.done = 0; j.bytes = 0; delete j.tried; } delete j.error; } dirty.add(id); } tell(); },
    mangaJobRemove: async (o) => { calls.push({ what: 'remove', ids: o.ids.slice() }); const s = new Set(o.ids); jobs = jobs.filter((j) => !s.has(j.id)); tell(o.ids.slice()); },
    mangaJobList: async () => { calls.push({ what: 'list' }); return { jobs: copy(jobs) }; },
    onMangaJob: (f) => { subs.add(f); return () => subs.delete(f); },
  };
  return Object.assign(api, { calls, set: (x) => { Object.assign(O, x); if (x.run === false && timer) { clearInterval(timer); timer = null; } if (x.run) go(); }, step, stop: () => { clearInterval(timer); timer = null; keep(); } });
}
/** The script that puts it in a page before the app starts; its queue is kept in the page's own storage. */
const injectJobs = (opt = {}) => `window.__ktMangaJobs = (${mangaJobsFake.toString()})(Object.assign(${JSON.stringify(opt)}, { store: window.localStorage }));`;
module.exports = { mangaJobsFake, injectJobs };
