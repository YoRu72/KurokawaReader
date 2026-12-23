// AI search in TV & Movies (the catalogue and the AI service answered by stubs with made-up titles, the desktop bridge
// faked): off without a key — «Ask AI» opens its settings —; a key entered; a description sent with it, the titles the
// model names looked up in the catalogue (an episode with its real name, a title it does not know left out); the
// episode opened on its series' page; «Find an episode» there, grounded in the season list; a refused key in words; a
// Groq key already given for the voice subtitles used when none is entered.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const REPO = path.join(__dirname, '..', '..', '..', 'repo');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const SERIES = { id: 'tt7100000', type: 'series', name: 'Mint Raid', releaseInfo: '2017-2019', genres: ['Crime'], poster: '',
  videos: [[1, 1, 'Blueprints'], [1, 2, 'The Silent Alarm'], [1, 3, 'Inside Man'], [2, 1, 'Regroup'], [2, 2, 'Tunnels'], [2, 3, 'The Vault'], [2, 4, 'Getaway']].map(([s, e, n]) => ({ id: `tt7100000:${s}:${e}`, season: s, episode: e, name: n, released: '2018-01-01T00:00:00.000Z', overview: `Made-up summary of ${n}.` })) };
const FILM = { id: 'tt7200000', type: 'movie', name: 'Glass Harbor', releaseInfo: '2009', genres: ['Drama'], poster: '' };
const DECOY = { id: 'tt7300000', type: 'movie', name: 'Glass Harbor Live', releaseInfo: '2015', genres: ['Music'], poster: '' };
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 420, height: 860 } });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok || x === undefined ? '' : JSON.stringify(x)); if (!ok) errors.push(what); };
  await p.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/main\/repo\/(.*)/, (r) => { const f = path.join(REPO, r.request().url().split('/main/repo/')[1]); if (!fs.existsSync(f)) return r.fulfill({ status: 404 }); r.fulfill({ body: fs.readFileSync(f), contentType: /\.mjs$/.test(f) ? 'text/plain' : (MIME[path.extname(f)] || 'application/octet-stream') }); });
  await p.route('https://cinemeta-catalogs.strem.io/**', (r) => r.fulfill({ headers: cors, json: { metas: [] } }));
  await p.route('https://v3-cinemeta.strem.io/**', (r) => {
    const u = decodeURIComponent(r.request().url());
    const s = /\/catalog\/(movie|series)\/top\/search=(.*)\.json/.exec(u);
    if (s) { const q = s[2].toLowerCase(); const all = [SERIES, FILM, DECOY].filter((m) => m.type === s[1] && m.name.toLowerCase().includes(q)); return r.fulfill({ headers: cors, json: { metas: all.map(({ videos, ...m }) => ({ ...m, imdb_id: m.id })) } }); }
    const m = /\/meta\/(movie|series)\/(tt\d+)\.json/.exec(u); const one = m && [SERIES, FILM, DECOY].find((x) => x.id === m[2]);
    r.fulfill({ headers: cors, json: one ? { meta: { ...one, imdb_id: one.id } } : {} });
  });
  // (The AI service: the request kept; what it answers set per step.)
  const sent = []; let answer = () => ({ status: 500, body: '{}' });
  await p.route('https://api.groq.com/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (/\/models$/.test(r.request().url())) return r.fulfill({ headers: cors, json: { data: [{ id: 'llama-3.3-70b-versatile' }, { id: 'openai/gpt-oss-120b' }] } });
    const body = JSON.parse(r.request().postData() || '{}'); sent.push({ auth: r.request().headers().authorization, body });
    const a = answer(body); r.fulfill({ status: a.status ?? 200, headers: { ...cors, 'content-type': 'application/json' }, body: typeof a.body === 'string' ? a.body : JSON.stringify(a.body) });
  });
  const reply = (content) => ({ body: { choices: [{ message: { content } }] } });
  await p.addInitScript(() => {
    localStorage.setItem('kr.lang', 'en'); const tasks = [];
    window.kurokawaTools = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => tasks, add: async () => ({}), pause: async () => {}, resume: async () => {}, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {}, open: async () => {}, openExternal: async () => {}, defaultDir: async () => '/d', pickDir: async () => '/x', onTasks: (cb) => { cb(tasks); return () => {}; } };
  });

  await p.goto(`http://127.0.0.1:${port}/#/settings/addons`); await p.waitForSelector('.addon-row');
  await p.click('.addon-row:has-text("TV & Movies") .btn'); await p.waitForSelector('.toast');
  await p.goto(`http://127.0.0.1:${port}/#/tv?tab=search`); await p.waitForSelector('.tv-ai-btn');
  check('off without a key, and says so', /Off until/.test(await p.textContent('.tv-ai-state')));
  await p.click('.tv-ai-btn'); await p.waitForSelector('.ai-set-sheet .ai-key');
  check('«Ask AI» without a key opens its settings', true);
  check('Groq chosen first', (await p.getAttribute('.ai-prov [aria-checked="true"]', 'aria-checked')) === 'true' && /Groq/.test(await p.textContent('.ai-prov [aria-checked="true"]')));
  check('the key is a hidden field', (await p.getAttribute('.ai-key', 'type')) === 'password');
  await p.fill('.ai-key', 'test-key-123'); await p.dispatchEvent('.ai-key', 'change');
  check('the key kept', JSON.parse(await p.evaluate(() => localStorage.getItem('kt.ai.search'))).keys.groq === 'test-key-123');
  await p.waitForFunction(() => /Ready/.test(document.querySelector('.ai-set')?.textContent ?? ''));
  await p.keyboard.press('Escape'); await p.waitForSelector('.ai-set-sheet', { state: 'detached' });
  check('the row names the model', /With Llama 3\.3 70B/.test(await p.textContent('.tv-ai-state')));

  // A description: the model's titles found in the catalogue.
  answer = (b) => reply('Sure! ```json\n[{"title":"Mint Raid","type":"series","season":2,"episode":3,"episodeTitle":"Vault Night"},{"title":"Glass Harbor","year":2009,"type":"movie"},{"title":"No Such Picture","year":1999,"type":"movie"},{"title":"glass harbor","type":"movie"}]\n```');
  await p.fill('.search-input', 'the show where a crew robs the mint'); await p.click('.tv-ai-btn');
  await p.waitForSelector('.tv-ai-out .tv-ai-ep');
  const req = sent[sent.length - 1];
  check('sent with the key', req.auth === 'Bearer test-key-123');
  check('sent the model and the words', req.body.model === 'llama-3.3-70b-versatile' && req.body.messages[1].content === 'the show where a crew robs the mint' && req.body.temperature === 0.4);
  check('the episode: its series, number and real name', /Mint Raid/.test(await p.textContent('.tv-ai-ep')) && /S2 · E3/.test(await p.textContent('.tv-ai-ep')) && /The Vault/.test(await p.textContent('.tv-ai-ep')));
  const names = await p.$$eval('.tv-ai-out .tv-card .anime-title', (e) => e.map((x) => x.textContent));
  check('the film found, not its look-alike, an unknown one left out, no repeats', JSON.stringify(names) === '["Glass Harbor"]', names);
  // (Opened: its series' page, at that season, the episode's sheet.)
  await p.click('.tv-ai-ep'); await p.waitForFunction(() => location.hash.includes('/tv/series/tt7100000'));
  await p.waitForSelector('.ep-sheet'); check('the episode opened on its page', /S2 ?E3/.test(await p.textContent('.ep-sheet')));
  check('asked only once', await p.evaluate(() => sessionStorage.getItem('kt.tv.openEp')) === null);
  await p.keyboard.press('Escape'); await p.waitForSelector('.ep-sheet', { state: 'detached' });

  // «Find an episode» on the series' page.
  answer = () => reply('[{"season":1,"episode":2},{"season":9,"episode":9},{"season":1,"episode":2}]');
  await p.click('.ep-filter-btn'); await p.click('.p14-ai'); await p.waitForSelector('.ai-ep-sheet .ai-ep-input');
  await p.fill('.ai-ep-input', 'the one where the alarm does not ring'); await p.press('.ai-ep-input', 'Enter');
  await p.waitForSelector('.ai-ep-row');
  const ep = sent[sent.length - 1].body; const user = ep.messages[1].content;
  check('the season list sent as ground truth', /Show: Mint Raid/.test(user) && /s2e3: The Vault - Made-up summary/.test(user) && /the alarm does not ring/.test(user));
  const rows = await p.$$eval('.ai-ep-row', (e) => e.map((x) => x.textContent));
  check('only episodes it has, once each', rows.length === 1 && /S1 · E2/.test(rows[0]) && /The Silent Alarm/.test(rows[0]), rows);
  await p.click('.ai-ep-row'); await p.waitForSelector('.ep-sheet'); check('a found episode opens', /S1 ?E2/.test(await p.textContent('.ep-sheet')));
  await p.keyboard.press('Escape'); await p.waitForSelector('.ep-sheet', { state: 'detached' });
  answer = () => reply('No idea, sorry.');
  await p.click('.ep-filter-btn'); await p.click('.p14-ai'); await p.fill('.ai-ep-input', 'something else'); await p.press('.ai-ep-input', 'Enter');
  await p.waitForFunction(() => /No episode matched/.test(document.querySelector('.ai-ep-out')?.textContent ?? ''));
  check('nothing matched, said so', true); await p.keyboard.press('Escape');

  // A refused key, in words.
  answer = () => ({ status: 401, body: { error: { message: 'Invalid API Key' } } });
  await p.goto(`http://127.0.0.1:${port}/#/tv?tab=search`); await p.waitForSelector('.tv-ai-btn');
  await p.fill('.search-input', 'anything'); await p.click('.tv-ai-btn'); await p.waitForSelector('.tv-ai-err');
  check('a refused key explained', /key was refused/.test(await p.textContent('.tv-ai-err')));

  // The Groq key of the voice subtitles, used when none is entered here.
  await p.evaluate(() => { localStorage.setItem('kt.ai.search', JSON.stringify({ provider: 'groq', keys: { groq: '', openrouter: '' }, models: { groq: 'openai/gpt-oss-120b', openrouter: '' } })); const pl = JSON.parse(localStorage.getItem('kt.player') || '{}'); pl.voice = { provider: 'groq', key: 'voice-key-9', base: '', model: '', lang: 'auto' }; localStorage.setItem('kt.player', JSON.stringify(pl)); });
  await p.goto(`http://127.0.0.1:${port}/#/tv?tab=search`); await p.waitForSelector('.tv-ai-btn');
  answer = () => reply('{"results":[{"title":"Glass Harbor","year":2009,"type":"movie","season":null,"episode":null,"episodeTitle":null}]}');
  await p.fill('.search-input', 'a quiet drama by the sea'); await p.click('.tv-ai-btn'); await p.waitForSelector('.tv-ai-out .tv-card');
  check('the voice subtitles\' Groq key used', sent[sent.length - 1].auth === 'Bearer voice-key-9' && sent[sent.length - 1].body.model === 'openai/gpt-oss-120b');
  check('a wrapped {"results": …} reply read', /Glass Harbor/.test(await p.textContent('.tv-ai-out')));
  await p.click('.tv-ai-gear'); await p.waitForSelector('.ai-borrowed'); check('the settings say whose key it is', /voice subtitles/.test(await p.textContent('.ai-borrowed')));


  // A model id typed in; live web on: the web's results (a stub Jina Reader) put in the prompt first.
  const jina = [];
  await p.route('https://r.jina.ai/**', (r) => { const u = r.request().url(); jina.push({ u, auth: r.request().headers().authorization });
    if (/duckduckgo/.test(u)) return r.fulfill({ headers: cors, contentType: 'text/plain', body: '## [Glass Harbor (2009) - Wiki](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FGlass_Harbor)\n[Glass Harbor is a made-up 2009 drama film](https://en.wikipedia.org/wiki/Glass_Harbor)\n\n## [Some review page here](https://reviews.example/glass)\n' });
    r.fulfill({ headers: cors, contentType: 'text/plain', body: '# Glass Harbor\nA made-up drama about a lighthouse keeper.' }); });
  await p.fill('.ai-set-sheet .ai-custom input', 'custom/model-x'); await p.click('.ai-set-sheet .ai-custom button[type=submit]');
  check('a custom model id kept', JSON.parse(await p.evaluate(() => localStorage.getItem('kt.ai.search'))).models.groq === 'custom/model-x');
  check('a switch, not a check box', (await p.getAttribute('.ai-set-sheet .switch-row input', 'role')) === 'switch');
  await p.click('.ai-set-sheet .switch-row input'); await p.fill('.ai-set-sheet input[placeholder="jina_…"]', 'jina-test'); await p.dispatchEvent('.ai-set-sheet input[placeholder="jina_…"]', 'change');
  const cfg = JSON.parse(await p.evaluate(() => localStorage.getItem('kt.ai.search'))); check('live web and its key kept', cfg.web === true && cfg.jinaKey === 'jina-test', cfg);
  await p.keyboard.press('Escape'); await p.waitForSelector('.ai-set-sheet', { state: 'detached' });
  await p.fill('.search-input', 'that lighthouse film'); await p.click('.tv-ai-btn'); await p.waitForSelector('.tv-ai-out .tv-card');
  const wq = sent[sent.length - 1].body; const sys = wq.messages[0].content;
  check('sent the custom model', wq.model === 'custom/model-x');
  check('the web results in the prompt, the real link, the page read', /Live web context/.test(sys) && /en\.wikipedia\.org\/wiki\/Glass_Harbor/.test(sys) && /lighthouse keeper/.test(sys) && !/duckduckgo\.com\/l\//.test(sys), sys.slice(-400));
  check('Jina asked with its key', jina.length >= 2 && jina.every((x) => x.auth === 'Bearer jina-test'));
  await p.waitForTimeout(900);
  check('the picks kept when the catalogue search runs after', !!(await p.$('.tv-ai-out .tv-ai-h')));
  check('no «No results» under the AI picks', await p.evaluate(() => [...document.querySelectorAll('p.empty')].every((e) => !e.offsetParent)), await p.evaluate(() => [...document.querySelectorAll('p.empty')].map((e) => [e.textContent, e.parentElement.className, e.parentElement.previousElementSibling?.className, e.parentElement.childElementCount, [...e.parentElement.parentElement.children].map((c) => c.className + ':' + !!c.querySelector('.tv-ai-h')).join(','), !!document.getElementById('aisearch-css'), getComputedStyle(e).display].join('|'))));

  check('no page errors', errors.length === 0 || (console.log(errors), false));
  await br.close(); web.close(); if (errors.length) process.exit(1); console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
