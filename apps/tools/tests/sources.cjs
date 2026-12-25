// The catalogue's anime and torrent sources (repo/tools/anime/*.mjs, torrent-search/nyaa.mjs, subs/animetosho.mjs) run
// against made-up pages and answers (tests/data/sources/) through a fake fetch — no site is ever asked; and the app's
// side of them (src/anime/providers.ts: a source made for some languages starts switched on only for their readers,
// the query carries the subtitle languages and the episode's number from the first season), compiled with stubs.
// Checked per source: the address asked (every name and episode form in one request for Nyaa), what is read from the
// answer (hash from hex or base32, size, seeders, date, batch, episode), what is left out (another season's pack,
// a single episode for a batch, a removed or hashless release), duplicates, one polite retry on 429, and a plain
// sentence — never a crash or an empty list — for a page or answer of an unknown shape.
const path = require('node:path'); const fs = require('node:fs'); const { pathToFileURL } = require('node:url'); const esb = require('esbuild');
const ROOT = path.join(__dirname, '..', '..', '..'); const REPO = path.join(ROOT, 'repo', 'tools'); const DATA = path.join(__dirname, 'data', 'sources'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const data = (f) => fs.readFileSync(path.join(DATA, f), 'utf8');
const mod = async (rel) => import(pathToFileURL(path.join(REPO, rel)).href);
/** A fake fetch: `answer(url)` gives { status, body, headers } (or throws); every address asked is kept. */
const fake = (answer) => { const asked = []; const f = async (url) => { asked.push(String(url)); const a = await answer(String(url), asked.length); return new Response(a.body ?? '', { status: a.status ?? 200, headers: a.headers ?? {} }); }; f.asked = asked; return f; };
const qOf = (u) => new URL(u).searchParams.get('q');
const HEX = (c) => c.repeat(40);
const SHOW = { titles: ['Hoshizora Bakery 2nd Season', 'Starlit Bakery Season 2', 'ホシゾラ・ベーカリー 2', 'مخبز النجوم 2'], episode: 5, episodeCount: 12, absoluteEpisodeNumber: 17, subLangs: ['en'] };
const throwsWords = async (what, p, re) => { try { await p; ok(what, false, 'no error'); } catch (e) { ok(`${what}: «${String(e.message).slice(0, 90)}»`, re.test(e.message) && !/undefined|TypeError|is not a function/.test(e.message), e.message); } };

(async () => {
  /* ---------- Nyaa (anime) ---------- */
  {
    const N = await mod('anime/nyaa.mjs'); const nyaa = N.default;
    let f = fake(() => ({ body: data('nyaa-hoshizora.xml') }));
    const rs = await nyaa.single({ ...SHOW, fetch: f }, {});
    ok('Nyaa: one request for every name and episode form', f.asked.length === 1, f.asked);
    const q = qOf(f.asked[0]); console.log('     q =', q);
    for (const form of ['(hoshizora bakery 2nd season 05)', '(hoshizora bakery s02e05)', '(hoshizora bakery s2 05)', '(hoshizora bakery season 2 05)', '(hoshizora bakery 17)', '(starlit bakery s02e05)']) ok(`Nyaa: asks ${form}`, q.includes(form), q);
    ok('Nyaa: no quoted phrase inside a group (Nyaa answers nothing to it)', !/"/.test(q), q);
    ok('Nyaa: an English-only reader asks the English-translated section', new URL(f.asked[0]).searchParams.get('c') === '1_2');
    ok('Nyaa: duplicates by hash dropped', rs.length === new Set(rs.map((r) => r.hash)).size && rs.length === 6, rs.length);
    const r1 = rs.find((r) => r.hash === HEX('1'));
    ok('Nyaa: the release read (size, seeders, episode, resolution, group, accuracy)', r1 && r1.size === Math.round(1.3 * 1073741824) && r1.seeders === 410 && r1.episode === 5 && r1.resolution === '1080p' && r1.group === 'Lumen' && r1.accuracy === 'medium', r1);
    ok('Nyaa: a magnet with trackers and the name', /^magnet:\?xt=urn:btih:1{40}&dn=.+&tr=/.test(r1.link));
    ok('Nyaa: entities in names decoded', rs.some((r) => r.title.endsWith('[720p] & more')), rs.map((r) => r.title));
    ok('Nyaa: a range in a name marks a batch', rs.find((r) => r.hash === HEX('4'))?.type === 'batch');
    ok('Nyaa: seeders first', rs.every((r, i) => !i || rs[i - 1].seeders >= r.seeders));
    {
      // (A name with an apostrophe — left out of the asked words — still names the show when a release spells it «Bakers»
      // between the other words.)
      const item = (t, h) => `<item><title>${t}</title><pubDate>Fri, 06 Nov 2026 10:00:00 -0000</pubDate><nyaa:seeders>9</nyaa:seeders><nyaa:infoHash>${h}</nyaa:infoHash><nyaa:size>1 GiB</nyaa:size></item>`;
      const g = fake(() => ({ body: `<rss><channel>${item('Moonlit Bakers Tale S02E05 1080p WEB-DL', HEX('a'))}${item('Moonlit Bakers S02E05 1080p', HEX('b'))}</channel></rss>` }));
      const xs = await nyaa.single({ titles: ["Moonlit Baker's Tale Season 2"], episode: 5, subLangs: ['en'], fetch: g }, {});
      ok('Nyaa: a release spelling the apostrophe word its own way is sure; one missing a word is not', xs.find((r) => r.hash === HEX('a'))?.accuracy === 'medium' && xs.find((r) => r.hash === HEX('b'))?.accuracy === 'low', xs.map((r) => [r.title, r.accuracy]));
    }
    // The section from the reader's subtitle languages; a set one wins.
    f = fake(() => ({ body: data('nyaa-hoshizora.xml') })); await nyaa.single({ ...SHOW, subLangs: ['ar', 'en'], fetch: f }, {});
    ok('Nyaa: an Arabic reader asks every anime section, and the Arabic name', new URL(f.asked[0]).searchParams.get('c') === '1_0' && qOf(f.asked[0]).includes('مخبز النجوم'), f.asked[0]);
    f = fake(() => ({ body: data('nyaa-hoshizora.xml') })); await nyaa.single({ ...SHOW, subLangs: ['ar'], fetch: f }, { category: '1_4', filter: '2', domain: 'https://mirror.example.test/' });
    ok('Nyaa: a chosen section, filter and mirror', /^https:\/\/mirror\.example\.test\/\?page=rss/.test(f.asked[0]) && new URL(f.asked[0]).searchParams.get('c') === '1_4' && new URL(f.asked[0]).searchParams.get('f') === '2', f.asked[0]);
    ok('Nyaa: no uploader asked unless one is set', !new URL(f.asked[0]).searchParams.has('u'), f.asked[0]);
    f = fake(() => ({ body: data('nyaa-hoshizora.xml') })); await nyaa.single({ ...SHOW, fetch: f }, { uploader: ' Lumen Subs ' });
    ok('Nyaa: an uploader set narrows the search to that account', new URL(f.asked[0]).searchParams.get('u') === 'Lumen Subs' && qOf(f.asked[0]).includes('(hoshizora bakery s02e05)'), f.asked[0]);
    // A batch: only packs of this season.
    f = fake(() => ({ body: data('nyaa-hoshizora.xml') })); const bs = await nyaa.batch({ ...SHOW, episode: 0, fetch: f }, {});
    ok('Nyaa batch: only packs of this season (not season 1\'s nor 3\'s, not single episodes), marked batch', bs.length === 1 && bs[0].type === 'batch' && bs[0].hash === HEX('4'), bs.map((r) => r.title));
    ok('Nyaa batch: one request; no group of loose «season 2» words alone', f.asked.length === 1 && !/\([^)]* season \d+\)/.test(qOf(f.asked[0])) && qOf(f.asked[0]).includes('(hoshizora bakery s02)'), qOf(f.asked[0]));
    // The name's reading.
    const L = (t) => N.look(t);
    ok('Nyaa look: «S2 - 05» is episode 5 of season 2, not a batch', L('[A] Show S2 - 05 [1080p]').episode === 5 && L('[A] Show S2 - 05 [1080p]').season === 2 && !L('[A] Show S2 - 05 [1080p]').batch);
    ok('Nyaa look: «[2025]» is a year, not an episode', L('[JP] Show : Season 02 S02 [2025] COMPLETE 1080p').episode === undefined && L('[JP] Show : Season 02 S02 [2025] COMPLETE 1080p').batch);
    ok('Nyaa look: «1100 ~ 1111» a batch; «x264-10bit» not a range', L('Show - 1100 ~ 1111 [1080p]').batch && !L('[A] Show - 05 [1080p x264-10bit]').batch);
    ok('Nyaa names: «Kaiju No. 8» keeps its number; «2nd Season» read', N.seasonOf('Kaiju No. 8').season === 1 && N.seasonOf('Kaiju No. 8').base === 'Kaiju No. 8' && N.seasonOf('Hoshizora Bakery 2nd Season').season === 2);
    // Busy: once more after a pause; twice busy, said in words; a web page, said in words.
    f = fake((u, n) => (n === 1 ? { status: 429, headers: { 'retry-after': '1' } } : { body: data('nyaa-hoshizora.xml') }));
    const again = await nyaa.single({ ...SHOW, fetch: f }, {}); ok('Nyaa: 429 then asked once more', f.asked.length === 2 && again.length === 6, f.asked.length);
    f = fake(() => ({ status: 429, headers: { 'retry-after': '1' } })); await throwsWords('Nyaa: busy twice', nyaa.single({ ...SHOW, fetch: f }, {}), /limiting requests/); ok('Nyaa: no third try', f.asked.length === 2);
    f = fake(() => ({ body: '<!DOCTYPE html><html><body>Checking your browser</body></html>' })); await throwsWords('Nyaa: a web page instead of the feed', nyaa.single({ ...SHOW, fetch: f }, {}), /web page instead of its feed/); ok('Nyaa: a web page is not asked again', f.asked.length === 1);
    f = fake(() => { throw new TypeError('Failed to fetch'); }); await throwsWords('Nyaa: unreachable', nyaa.single({ ...SHOW, fetch: f }, {}), /could not be reached .*mirror/);
    f = fake(() => ({ status: 404 })); await throwsWords('Nyaa: HTTP 404 said', nyaa.single({ ...SHOW, fetch: f }, {}), /HTTP 404/);
    f = fake(() => ({ body: data('nyaa-hoshizora.xml') })); await nyaa.single({ ...SHOW, query: 'Typed Name', fetch: f }, {});
    ok('Nyaa: a typed name alone', qOf(f.asked[0]).startsWith('(typed name 05)|(typed name s01e05)') && !/hoshizora|starlit/.test(qOf(f.asked[0])), qOf(f.asked[0]));
  }
  /* ---------- Nyaa (torrent search) ---------- */
  {
    const T = await mod('torrent-search/nyaa.mjs');
    let f = fake(() => ({ body: data('nyaa-hoshizora.xml') }));
    const rs = await T.search('hoshizora', { fetch: f, settings: {}, title: { kind: 'anime', title: 'Hoshizora Bakery', titles: ['Hoshizora Bakery', 'Starlit Bakery'], season: 2, episode: 5 } });
    const q = qOf(f.asked[0]); console.log('     q =', q);
    ok('Torrent search Nyaa: the names in plain-word groups with the season forms', q === '(hoshizora bakery 05)|(hoshizora bakery s02e05)|(hoshizora bakery s2 05)|(starlit bakery 05)|(starlit bakery s02e05)|(starlit bakery s2 05)', q);
    ok('Torrent search Nyaa: results', rs.length === 7 && rs[0].magnet.startsWith('magnet:') && rs[0].seeds === 410, rs.length);
    ok('Torrent search Nyaa: the category read from its own tag, not from «nyaa:categoryId» before it (no markup in the date line)', rs.every((r) => !/[<>]/.test(r.date) && r.date.includes('Anime - English-translated')), rs[0].date);
    f = fake((u, n) => ({ body: n === 1 ? '<rss><channel></channel></rss>' : data('nyaa-hoshizora.xml') }));
    await T.search('typed words', { fetch: f, settings: {}, title: { kind: 'anime', title: 'Hoshizora Bakery', titles: ['Hoshizora Bakery'], episode: 5 } });
    ok('Torrent search Nyaa: nothing by the names → what was typed', f.asked.length === 2 && qOf(f.asked[1]) === 'typed words', f.asked);
    f = fake(() => ({ status: 503 })); await throwsWords('Torrent search Nyaa: failing twice', T.search('x', { fetch: f, settings: {} }), /HTTP 503/); ok('Torrent search Nyaa: 503 asked twice', f.asked.length === 2);
  }
  /* ---------- AnimeTosho ---------- */
  {
    const A = (await mod('anime/animetosho.mjs')).default; const { readList } = await mod('anime/animetosho.mjs');
    const pages = (u) => (/\/episode\/777$/.test(u) ? { body: data('tosho-episode.html') } : /\/series\/hoshizora\.4242\?order=size-d$/.test(u) ? { body: data('tosho-series.html') } : /\/series\/4242(\?|$)/.test(u) ? { body: data('tosho-series.html').replace(/<div class="home_list_entry[\s\S]*?(?=<div class="home_list_pagination)/, '') } : /\/episode\/|\/series\//.test(u) ? { status: 404, body: '<html><title>Error</title></html>' } : /\/search\?/.test(u) ? { body: /aids=4242/.test(u) ? data('tosho-episode.html') : data('tosho-empty.html') } : { status: 500 });
    let f = fake(pages); let rs = await A.single({ ...SHOW, anidbEid: 777, anidbAid: 4242, fetch: f });
    ok('AnimeTosho: an episode by its AniDB episode id, one page, exact', f.asked.length === 1 && /animetosho\.org\/episode\/777$/.test(f.asked[0]) && rs.length === 2 && rs.every((r) => r.accuracy === 'high'), f.asked);
    const r = rs[0];
    ok('AnimeTosho: base32 magnet read as hex; size, seeders, date (UTC)', r.hash === HEX('1') && r.size === 1395864371 && r.seeders === 84 && r.leechers === 1 && r.date.toISOString() === '2026-04-06T19:23:00.000Z', r);
    ok('AnimeTosho: a hex magnet and entities in names', rs[1].hash === HEX('2') && rs[1].title.includes('1080p & WEB-DL'), rs[1]);
    f = fake(pages); rs = await A.single({ ...SHOW, anidbEid: 999, anidbAid: 4242, fetch: f });
    ok('AnimeTosho: an unknown episode (404) → a search inside the show', f.asked.length === 2 && /search\?q=05&aids=4242/.test(f.asked[1]) && rs.length === 2 && rs[0].accuracy === 'medium', f.asked);
    f = fake(pages); rs = await A.single({ ...SHOW, fetch: f });
    ok('AnimeTosho: by name when no id (the first name, then the second); nothing found is an empty list', f.asked.length === 2 && /search\?q=Hoshizora%20Bakery%202nd%20Season%2005$/.test(f.asked[0]) && /search\?q=Starlit%20Bakery%20Season%202%2005$/.test(f.asked[1]) && rs.length === 0, f.asked);
    f = fake(pages); rs = await A.batch({ ...SHOW, episode: 0, anidbAid: 4242, fetch: f });
    // (The site's «/series/AID» redirects to «/series/slug.AID» and drops the query: the slug is read, then asked sorted.)
    ok('AnimeTosho batch: the show\'s page largest first, only packs', /series\/4242$/.test(f.asked[0]) && /series\/hoshizora\.4242\?order=size-d$/.test(f.asked[1]) && rs.length === 1 && rs[0].type === 'batch' && rs[0].hash === HEX('4'), [f.asked, rs]);
    ok('AnimeTosho: a release with no magnet left out; paging seen', readList(data('tosho-series.html')).items.length === 2 && readList(data('tosho-series.html')).more === true);
    f = fake(() => ({ body: '<html><body><h1>Welcome to the new site</h1></body></html>' })); await throwsWords('AnimeTosho: a changed page', A.single({ ...SHOW, fetch: f }), /not what this source knows/);
    f = fake(() => ({ status: 403, body: '<div class="errorbox"><h2>Feed disabled</h2></div>' })); await throwsWords('AnimeTosho: refused', A.single({ ...SHOW, fetch: f }), /switched this off/);
    {
      // (The first name finds nothing → the English one, in the same form; nothing asked a third time.)
      const named = (u) => ({ body: /Starlit/.test(decodeURIComponent(u)) ? data('tosho-search-names.html') : data('tosho-empty.html') });
      const EN = { ...SHOW, media: { titleEnglish: 'Starlit Bakery Season 2' } };
      f = fake(named); rs = await A.single({ ...EN, fetch: f });
      ok('AnimeTosho: by name, the English name when the first finds nothing', f.asked.length === 2 && qOf(f.asked[0]) === 'Hoshizora Bakery 2nd Season 05' && qOf(f.asked[1]) === 'Starlit Bakery Season 2 05' && rs.length === 5 && rs.every((r) => r.accuracy === 'low'), f.asked);
      f = fake(named); rs = await A.batch({ ...EN, episode: 0, fetch: f });
      ok('AnimeTosho batch by name: a range and a season named with no episode are packs; «100 - 05», a date and «S02E05» are not', f.asked.length === 2 && new URL(f.asked[1]).searchParams.get('order') === 'size-d' && JSON.stringify(rs.map((r) => r.hash[0]).sort()) === '["7","9"]' && rs.every((r) => r.type === 'batch'), [f.asked, rs.map((r) => r.title)]);
      f = fake(named); rs = await A.single({ ...EN, query: 'Hoshizora', fetch: f });
      ok('AnimeTosho: what was typed is the only name asked', f.asked.length === 1 && qOf(f.asked[0]) === 'Hoshizora 05' && rs.length === 0, f.asked);
      f = fake(named); await throwsWords('AnimeTosho: a show started after the archive froze', A.single({ ...EN, anidbAid: 4242, media: { ...EN.media, startDate: { year: 2026, month: 10, day: 3 } }, fetch: f }), /stopped adding releases on 9 May 2026/); ok('AnimeTosho: … said without asking', f.asked.length === 0, f.asked);
      f = fake(named); rs = await A.single({ ...EN, media: { ...EN.media, startDate: { year: 2026, month: 5 } }, fetch: f });
      ok('AnimeTosho: a start in May 2026 with no day is still asked', f.asked.length === 2 && rs.length === 5, f.asked);
      f = fake((u, n) => { if (n === 1) throw new DOMException('The operation timed out.', 'TimeoutError'); return named(u); }); rs = await A.single({ ...EN, query: 'Starlit Bakery', fetch: f });
      ok('AnimeTosho: a request past its time asked once more', f.asked.length === 2 && rs.length === 5, f.asked);
      f = fake(() => { throw new DOMException('The operation timed out.', 'TimeoutError'); }); await throwsWords('AnimeTosho: no answer in time', A.single({ ...EN, query: 'Starlit Bakery', fetch: f }), /did not answer in time/);
    }
    const S = (await mod('subs/animetosho.mjs')).default; f = fake(() => ({ status: 500 }));
    await throwsWords('AnimeTosho subtitles: the closed store said, nothing asked', S.search({ anilistId: 1, title: 'x', languages: [], fetch: f }), /no longer offers subtitles/); ok('AnimeTosho subtitles: no request', f.asked.length === 0);
    f = fake(() => ({ status: 500 })); ok('AnimeTosho subtitles: a film or a series is not its own: nothing, no failure, no request', JSON.stringify(await S.search({ kind: 'movie', title: 'x', languages: ['en'], fetch: f })) === '[]' && JSON.stringify(await S.search({ kind: 'series', title: 'x', languages: ['en'], fetch: f })) === '[]' && f.asked.length === 0);
    await throwsWords('AnimeTosho subtitles: an anime still told', S.search({ kind: 'anime', anilistId: 1, title: 'x', languages: ['en'], fetch: f }), /no longer offers subtitles/);
  }
  /* ---------- nekoBT ---------- */
  {
    const K = (await mod('anime/nekobt.mjs')).default;
    let f = fake(() => ({ body: data('nekobt-hoshizora.json'), headers: { 'content-type': 'application/json' } }));
    const rs = await K.single({ ...SHOW, fetch: f });
    const qs = f.asked.map((u) => new URL(u).searchParams.get('query')).sort(); console.log('     queries =', qs.join(' | '));
    ok('nekoBT: the romaji and English names without the season words, and the number from the first season', JSON.stringify(qs) === JSON.stringify(['Hoshizora Bakery 05', 'Hoshizora Bakery 17', 'Starlit Bakery 05']), qs);
    ok('nekoBT: removed and hashless releases left out, duplicates merged', rs.length === 2, rs.map((r) => r.title));
    const a = rs.find((r) => r.hash === HEX('1'));
    ok('nekoBT: size, seeders, its magnet, date', a.size === 1395864371 && a.seeders === 41 && a.leechers === 2 && a.link.includes('tracker.example.test') && a.date.getTime() === 1785000000000, a);
    ok('nekoBT: «medium» only for a release naming the show and the episode, «low» otherwise', a.accuracy === 'medium' && rs.find((r) => r.hash === HEX('8')).accuracy === 'low', rs.map((r) => r.accuracy));
    ok('nekoBT: a release without a magnet gets one from its hash', rs.find((r) => r.hash === HEX('8')).link === `magnet:?xt=urn:btih:${HEX('8')}`);
    f = fake(() => ({ body: data('nekobt-hoshizora.json') })); const bs = await K.batch({ ...SHOW, episode: 0, fetch: f });
    ok('nekoBT batch: only what it marks a batch', bs.length === 1 && bs[0].type === 'batch' && bs[0].hash === HEX('8'), bs);
    f = fake(() => ({ body: '<!doctype html><title>Just a moment…</title>' })); await throwsWords('nekoBT: a web page', K.single({ ...SHOW, fetch: f }), /web page instead of results/);
    f = fake(() => ({ body: JSON.stringify({ error: false, data: { torrents: [] } }) })); await throwsWords('nekoBT: an unknown answer', K.single({ ...SHOW, fetch: f }), /form this source does not know/);
  }
  /* ---------- SubsPlease ---------- */
  {
    const P = (await mod('anime/subsplease.mjs')).default;
    let f = fake((u) => ({ body: new URL(u).searchParams.get('s') === 'Hoshizora Bakery S2 05' ? data('subsplease-hoshizora.json') : '[]' }));
    let rs = await P.single({ ...SHOW, fetch: f });
    ok('SubsPlease: the season as SubsPlease names it («Show S2 05»), one request', f.asked.length === 1 && new URL(f.asked[0]).searchParams.get('s') === 'Hoshizora Bakery S2 05' && new URL(f.asked[0]).searchParams.get('f') === 'search', f.asked);
    ok('SubsPlease: only this season\'s episode, three resolutions, the file\'s real name and size', rs.length === 3 && rs.every((r) => r.title.startsWith('[SubsPlease] Hoshizora Bakery S2 - 05')) && rs.find((r) => r.resolution === '1080p')?.size === 1400000000 && rs.find((r) => r.resolution === '1080p')?.hash === HEX('c') && rs.every((r) => r.episode === 5), rs.map((r) => [r.title, r.hash, r.size]));
    f = fake((u) => ({ body: new URL(u).searchParams.get('s') === 'Hoshizora Bakery 17' ? data('subsplease-counted.json') : '[]' }));
    rs = await P.single({ ...SHOW, fetch: f });
    ok('SubsPlease: nothing by the season → the number from the first season', f.asked.length === 2 && rs.length === 3 && rs[0].hash.length === 40 && rs.every((r) => r.episode === 17), [f.asked, rs.length]);
    f = fake(() => ({ body: data('subsplease-hoshizora.json') })); const bs = await P.batch({ ...SHOW, episode: 0, fetch: f });
    ok('SubsPlease batch: the season\'s range only', bs.length === 3 && bs.every((r) => r.type === 'batch' && r.title.includes('01-12')), bs.map((r) => r.title));
    f = fake(() => ({ body: '[]' })); ok('SubsPlease: nothing is an empty list', (await P.single({ ...SHOW, absoluteEpisodeNumber: undefined, fetch: f })).length === 0);
    f = fake(() => ({ body: '<html>maintenance</html>' })); await throwsWords('SubsPlease: a web page', P.single({ ...SHOW, fetch: f }), /web page instead of results/);
  }
  /* ---------- Mikan ---------- */
  {
    const M = (await mod('anime/mikan.mjs')).default;
    let f = fake(() => ({ body: data('mikan-hoshizora.xml') }));
    const rs = await M.single({ ...SHOW, titles: [...SHOW.titles, '星空面包房 第二季'], fetch: f });
    const qs = f.asked.map((u) => new URL(u).searchParams.get('searchstr')).sort(); console.log('     queries =', qs.join(' | '));
    ok('Mikan: the romaji name and a Chinese one, with the episode; the number from the first season', JSON.stringify(qs) === JSON.stringify(['Hoshizora Bakery 05', 'Hoshizora Bakery 17', '星空面包房 第二季 05']), qs);
    const a = rs.find((r) => r.hash === HEX('a'));
    ok('Mikan: hash from the item\'s page, size, Beijing time, «medium» for the episode named', rs.length === 2 && a && a.accuracy === 'medium' && rs.find((r) => r.hash === HEX('b')).accuracy === 'low' && a.size === 1395864371 && a.date.toISOString() === '2026-11-06T15:42:00.000Z' && a.link.startsWith(`magnet:?xt=urn:btih:${HEX('a')}`), a);
    f = fake(() => ({ body: data('mikan-hoshizora.xml') })); const bs = await M.batch({ ...SHOW, episode: 0, fetch: f });
    ok('Mikan batch: «合集» and a range', bs.length === 1 && bs[0].hash === HEX('b') && bs[0].type === 'batch', bs);
    { const it = (t, c) => `<item><link>https://mikan.example.test/Home/Episode/${HEX(c)}</link><title>${t}</title><contentLength>1</contentLength></item>`;
      f = fake(() => ({ body: `<rss><channel>${it('[Lumen] Hoshizora Bakery 100 - 05 [1080p]', 'c')}${it('[Lumen] 星空面包房 86 - 05 [1080p]', 'd')}${it('[Lumen] Hoshizora Bakery [01-12][1080p]', 'e')}${it('[Lumen] Hoshizora Bakery - 01 ~ 12 [1080p]', 'f')}</channel></rss>` }));
      const ms = await M.batch({ ...SHOW, episode: 0, fetch: f });
      ok('Mikan batch: a title ending in a number is one episode; «[01-12]» and «01 ~ 12» are batches', JSON.stringify(ms.map((r) => r.hash).sort()) === JSON.stringify([HEX('e'), HEX('f')]), ms.map((r) => r.title)); }
    f = fake(() => ({ body: '<html>blocked</html>' })); await throwsWords('Mikan: a web page', M.single({ ...SHOW, fetch: f }), /web page instead of its feed/);
  }
  /* ---------- Anime Garden ---------- */
  {
    const G = (await mod('anime/animegarden.mjs')).default;
    let f = fake(() => ({ body: data('garden-hoshizora.json'), headers: { 'content-type': 'application/json' } }));
    const rs = await G.single({ ...SHOW, titles: [...SHOW.titles, '星空面包房 第二季'], fetch: f });
    const qs = f.asked.map((u) => new URL(u).searchParams.get('search')).sort(); console.log('     queries =', qs.join(' | '));
    ok('Anime Garden: the romaji name and a Chinese one, with the episode; the number from the first season', JSON.stringify(qs) === JSON.stringify(['Hoshizora Bakery 05', 'Hoshizora Bakery 17', '星空面包房 第二季 05']) && f.asked.every((u) => /^https:\/\/api\.animes\.garden\/resources\?/.test(u) && new URL(u).searchParams.get('pageSize') === '50'), f.asked);
    ok('Anime Garden: a release without a magnet left out, the same release from two indexes kept once', rs.length === 4 && new Set(rs.map((r) => r.hash)).size === 4, rs.map((r) => [r.title, r.hash]));
    const a = rs.find((r) => r.hash === HEX('1'));
    ok('Anime Garden: dmhy\'s base32 hash read as hex; size, date, group, a magnet with the name and trackers', a && a.size === 734003200 && a.date.toISOString() === '2026-11-06T12:00:00.000Z' && a.group === 'Lumen字幕组' && /^magnet:\?xt=urn:btih:1{40}&dn=.+&tr=/.test(a.link) && a.seeders === 0, a);
    ok('Anime Garden: a hex hash (ANi) read as it is', rs.some((r) => r.hash === HEX('2')));
    ok('Anime Garden: «medium» only for a release naming the show and the episode, «low» otherwise', a.accuracy === 'medium' && rs.find((r) => r.hash === HEX('6'))?.accuracy === 'low', rs.map((r) => [r.title, r.accuracy]));
    ok('Anime Garden: a collection («合集») marked batch', rs.find((r) => r.hash === HEX('4'))?.type === 'batch' && !a.type);
    f = fake(() => ({ body: data('garden-hoshizora.json') })); const bs = await G.batch({ ...SHOW, episode: 0, fetch: f });
    ok('Anime Garden batch: only collections', bs.length === 1 && bs[0].hash === HEX('4') && bs[0].type === 'batch' && bs[0].accuracy === 'medium', bs);
    { const one = (t, c) => ({ title: t, magnet: `magnet:?xt=urn:btih:${HEX(c)}`, size: 1, type: '动画' });
      f = fake(() => ({ body: JSON.stringify({ resources: [one('[Lumen] Hoshizora Bakery 100 - 05 [1080p]', 'a'), one('[Lumen] 星空面包房 [01-12][1080p]', 'b')] }) })); const ns = await G.movie({ ...SHOW, titles: ['Hoshizora Bakery'], fetch: f });
      ok('Anime Garden: a title ending in a number is one episode, «[01-12]» a batch', !ns.find((r) => r.hash === HEX('a'))?.type && ns.find((r) => r.hash === HEX('b'))?.type === 'batch', ns.map((r) => [r.title, r.type])); }
    { const one = (t, c, type = '动画') => ({ title: t, magnet: `magnet:?xt=urn:btih:${HEX(c)}`, size: 1, type });
      f = fake(() => ({ body: JSON.stringify({ resources: [one('[Lumen] Hoshizora Bakery S2 [BDRip 1080p]', 'c', '合集'), one('[Lumen] Hoshizora Bakery S2 [BDRip 1080p] v2', 'd')] }) }));
      const cs = await G.batch({ ...SHOW, titles: ['Hoshizora Bakery'], episode: 0, fetch: f });
      ok('Anime Garden: the index\'s own «合集» type makes a batch whose name says nothing of it', cs.length === 1 && cs[0].hash === HEX('c'), cs.map((r) => r.title)); }
    { // (A long-running show: the first page full of its episodes, the collection on the second.)
      const eps = Array.from({ length: 50 }, (_, i) => ({ title: `[Lumen] Hoshizora Bakery - ${String(i + 1).padStart(2, '0')} [1080p]`, magnet: `magnet:?xt=urn:btih:${(i + 1).toString(16).padStart(40, '0')}`, size: 1, type: '动画' }));
      const page = (u) => (new URL(u).searchParams.get('page') === '1' ? { body: JSON.stringify({ resources: eps, pagination: { page: 1, pageSize: 50, complete: false } }) } : { body: JSON.stringify({ resources: [{ title: '[Lumen] Hoshizora Bakery [01-50][合集]', magnet: `magnet:?xt=urn:btih:${HEX('e')}`, size: 1, type: '合集' }], pagination: { page: 2, pageSize: 50, complete: true } }) });
      f = fake(page); const ps = await G.batch({ ...SHOW, titles: ['Hoshizora Bakery'], episode: 0, fetch: f });
      ok('Anime Garden batch: a full first page → the second asked too, its collection found; never a third', JSON.stringify(f.asked.map((u) => new URL(u).searchParams.get('page'))) === '["1","2"]' && ps.length === 1 && ps[0].hash === HEX('e'), { asked: f.asked, ps: ps.map((r) => r.title) });
      f = fake(page); await G.single({ ...SHOW, titles: ['Hoshizora Bakery'], fetch: f });
      ok('Anime Garden: an episode asks one page only', f.asked.length && f.asked.every((u) => new URL(u).searchParams.get('page') === '1'), f.asked);
      f = fake(() => ({ body: JSON.stringify({ resources: eps.slice(0, 49), pagination: { page: 1, pageSize: 50, complete: true } }) })); await G.batch({ ...SHOW, titles: ['Hoshizora Bakery'], episode: 0, fetch: f });
      ok('Anime Garden batch: a page not full → no second ask', f.asked.length === 1, f.asked); }
    f = fake((u, n) => (n === 1 ? { status: 429 } : { body: data('garden-hoshizora.json') })); const again = await G.movie({ ...SHOW, titles: ['Hoshizora Bakery'], fetch: f });
    ok('Anime Garden: 429 then asked once more', f.asked.length === 2 && again.length === 4, f.asked.length);
    f = fake(() => ({ status: 503 })); await throwsWords('Anime Garden: failing twice', G.movie({ ...SHOW, titles: ['Hoshizora Bakery'], fetch: f }), /HTTP 503/); ok('Anime Garden: no third try', f.asked.length === 2);
    f = fake(() => ({ body: '<!doctype html><title>Just a moment…</title>' })); await throwsWords('Anime Garden: a web page', G.single({ ...SHOW, fetch: f }), /web page instead of results/);
    f = fake(() => ({ body: JSON.stringify({ status: 'OK', items: [] }) })); await throwsWords('Anime Garden: an unknown answer', G.single({ ...SHOW, fetch: f }), /form this source does not know/);
  }
  /* ---------- Tokyo Toshokan ---------- */
  {
    const T = (await mod('anime/tokyotosho.mjs')).default;
    let f = fake(() => ({ body: data('tokyotosho-hoshizora.xml') }));
    const rs = await T.single({ ...SHOW, fetch: f });
    const qs = f.asked.map((u) => new URL(u).searchParams.get('terms')).sort(); console.log('     queries =', qs.join(' | '));
    ok('Tokyo Toshokan: the romaji and English names without the season words, the number from the first season, only its anime sections', JSON.stringify(qs) === JSON.stringify(['Hoshizora Bakery 05', 'Hoshizora Bakery 17', 'Starlit Bakery 05']) && f.asked.every((u) => u.startsWith('https://www.tokyotosho.info/rss.php?') && new URL(u).searchParams.get('filter') === '1,7,10,11'), f.asked);
    ok('Tokyo Toshokan: other sections, a release without a magnet and a repost of the same hash left out', rs.length === 4 && !rs.some((r) => /Artbook|Something Else/.test(r.title)), rs.map((r) => r.title));
    const a = rs.find((r) => r.hash === HEX('d'));
    ok('Tokyo Toshokan: base32 hash read as hex; size from its text, date, entities in names, the magnet kept with its trackers', a && a.size === Math.round(1.3 * 1073741824) && a.date.toISOString() === '2026-11-06T13:00:00.000Z' && a.title.endsWith('[1080p] & extras') && a.link.includes(`btih:${HEX('d')}&dn=`) && a.link.includes('tracker.example.test'), a);
    ok('Tokyo Toshokan: raws and non-English sections kept', rs.some((r) => r.hash === HEX('3') && r.size === 512 * 1048576) && rs.some((r) => r.hash === HEX('a')));
    ok('Tokyo Toshokan: «medium» for the show and episode named, by either name', a.accuracy === 'medium' && rs.find((r) => r.hash === HEX('a'))?.accuracy === 'medium');
    ok('Tokyo Toshokan: the Batch section marked batch', rs.find((r) => r.hash === HEX('e'))?.type === 'batch' && !a.type);
    f = fake(() => ({ body: data('tokyotosho-hoshizora.xml') })); const bs = await T.batch({ ...SHOW, episode: 0, fetch: f });
    ok('Tokyo Toshokan batch: only batches', bs.length === 1 && bs[0].hash === HEX('e'), bs.map((r) => r.title));
    {
      const { readFeed } = await mod('anime/tokyotosho.mjs'); const it = (t, c) => `<item><category>Anime</category><title>${t}</title><description><![CDATA[<a href="magnet:?xt=urn:btih:${HEX(c)}">Magnet Link</a><br />Size: 1GB]]></description><pubDate>Fri, 06 Nov 2026 13:00:00 GMT</pubDate></item>`;
      const xs = readFeed(`<rss><channel>${it('[Kumo] Hoshizora Bakery - S02 [BD 1080p]', 'a')}${it('Hoshizora.Bakery.S02E05.1080p.WEB', 'b')}${it('[Kumo] Hoshizora Bakery S2 - 05 [1080p]', 'c')}</channel></rss>`);
      ok('Tokyo Toshokan: a season named with no episode is a batch; «S02E05» and «S2 - 05» are not', xs.find((r) => r.hash === HEX('a'))?.type === 'batch' && !xs.find((r) => r.hash === HEX('b'))?.type && !xs.find((r) => r.hash === HEX('c'))?.type, xs.map((r) => [r.title, r.type]));
      const ys = readFeed(`<rss><channel>${it('[Kumo] Hoshizora Bakery 100 - 05 [1080p]', 'a')}${it('[Kumo] Hoshizora No. 8 - 09 [1080p]', 'b')}${it('[Kumo] Hoshizora Bakery - 05 [2026-10-05]', 'c')}${it('[Kumo] Hoshizora Bakery (01-12) [1080p]', 'd')}${it('[Kumo] Hoshizora Bakery - 01 ~ 12 [1080p]', 'e')}</channel></rss>`);
      ok('Tokyo Toshokan: a title ending in a number, or a date, is not a range; «(01-12)» and «01 ~ 12» are', JSON.stringify(ys.map((r) => r.type ?? '')) === '["","","","batch","batch"]', ys.map((r) => [r.title, r.type]));
    }
    f = fake((u, n) => (n === 1 ? { status: 429 } : { body: data('tokyotosho-hoshizora.xml') })); await T.movie({ ...SHOW, titles: ['Hoshizora Bakery'], fetch: f });
    ok('Tokyo Toshokan: 429 then asked once more', f.asked.length === 2, f.asked.length);
    f = fake(() => ({ status: 404 })); await throwsWords('Tokyo Toshokan: HTTP 404 said, not asked again', T.movie({ ...SHOW, titles: ['Hoshizora Bakery'], fetch: f }), /HTTP 404/); ok('Tokyo Toshokan: a 404 asked once', f.asked.length === 1);
    f = fake(() => ({ body: '<html><body>Checking your browser</body></html>' })); await throwsWords('Tokyo Toshokan: a web page', T.single({ ...SHOW, fetch: f }), /web page instead of its feed/);
    f = fake(() => { throw new TypeError('Failed to fetch'); }); await throwsWords('Tokyo Toshokan: unreachable', T.movie({ ...SHOW, titles: ['Hoshizora Bakery'], fetch: f }), /could not be reached/);
  }
  /* ---------- AniLiberty ---------- */
  {
    const L = (await mod('anime/aniliberty.mjs')).default;
    const site = (u) => (/\/app\/search\/releases\?/.test(u) ? { body: data('aniliberty-search.json') } : /\/anime\/torrents\/release\/101$/.test(u) ? { body: data('aniliberty-torrents-101.json') } : /\/anime\/torrents\/release\/100$/.test(u) ? { body: data('aniliberty-torrents-100.json') } : { status: 404 });
    const SHOWL = { ...SHOW, media: { idMal: 90002 } };
    let f = fake(site); let rs = await L.single({ ...SHOWL, fetch: f });
    ok('AniLiberty: the show found by name (no season words), told by its MyAnimeList id; only its torrents asked', f.asked.length === 2 && new URL(f.asked[0]).searchParams.get('query') === 'Hoshizora Bakery' && f.asked[0].startsWith('https://anilibria.top/api/v1/app/search/releases?') && /\/release\/101$/.test(f.asked[1]), f.asked);
    ok('AniLiberty: an episode answered by the pack holding it, exact, marked batch', rs.length === 1 && rs[0].hash === HEX('9') && rs[0].accuracy === 'high' && rs[0].type === 'batch', rs.map((r) => [r.title, r.hash]));
    const a = rs[0];
    ok('AniLiberty: size, seeders, leechers, downloads, date, resolution, its magnet', a.size === 3200000000 && a.seeders === 30 && a.leechers === 2 && a.downloads === 500 && a.date.toISOString() === '2026-11-07T09:00:00.000Z' && a.resolution === '1080p' && a.link.includes('tracker.example.test') && a.title.endsWith('[1-6]') && !('_from' in a), a);
    f = fake(site); rs = await L.single({ ...SHOWL, episode: 9, absoluteEpisodeNumber: undefined, fetch: f });
    ok('AniLiberty: no pack holding the episode is an empty list', rs.length === 0);
    f = fake(site); const bs = await L.batch({ ...SHOWL, episode: 0, fetch: f });
    ok('AniLiberty batch: every pack of the show, seeders first, a hashless one left out', bs.length === 2 && bs[0].hash === HEX('9') && bs[1].hash === HEX('b') && bs.every((r) => r.type === 'batch'), bs.map((r) => r.hash));
    f = fake(site); rs = await L.batch({ ...SHOW, episode: 0, fetch: f });
    ok('AniLiberty: without the MyAnimeList id, the release of the same name, «medium»', /\/release\/101$/.test(f.asked[1]) && f.asked.length === 2 && rs.every((r) => r.accuracy === 'medium'), f.asked);
    f = fake(site); rs = await L.single({ ...SHOW, media: { idMal: 1 }, fetch: f });
    ok('AniLiberty: a show the site does not have: nothing, and no torrents asked', rs.length === 0 && f.asked.length === 1, f.asked);
    f = fake((u, n) => (n === 1 ? { status: 429 } : site(u))); rs = await L.single({ ...SHOWL, fetch: f });
    ok('AniLiberty: 429 then asked once more', f.asked.length === 3 && rs.length === 1, f.asked.length);
    f = fake(() => ({ body: JSON.stringify({ data: [] }) })); await throwsWords('AniLiberty: an unknown answer', L.single({ ...SHOWL, fetch: f }), /form this source does not know/);
    f = fake(() => ({ body: '<html>maintenance</html>' })); await throwsWords('AniLiberty: a web page', L.single({ ...SHOWL, fetch: f }), /web page instead of results/);
  }
  /* ---------- the app's side (src/anime/providers.ts) ---------- */
  {
    const STUBS = {
      native: `export const nativePlatform = () => 'desktop'; export const ktPlugin = () => null;`,
      db: `const store = globalThis.__store; export const db = { getMeta: async (k) => store[k], setMeta: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }, getFile: async () => null, putFile: async () => {}, deleteFile: async () => {} };`,
      http: `export const request = async () => ({ status: 500, body: '' }); export const addonFetch = () => async () => new Response('');`,
      settings: `export const getSettings = () => globalThis.__settings; export const updateSettings = (p) => Object.assign(globalThis.__settings, p);`,
      anilist: `export const idsOf = async () => ({ anidb: 4242 }); export const titlesOf = (m) => [m.titleRomaji]; export const episodeArt = async () => new Map([[5, { absolute: 17 }], [6, { absolute: 6 }]]);`,
      addons: `export const loadIndex = async () => globalThis.__index; export const installed = (id) => globalThis.__installed.includes(id);`,
      i18n: `export const getLang = () => globalThis.__lang; export const t = (k) => k;`,
      siteFault: `export const siteFault = async (_r, _u, other) => new Error(other);`,
      'releases/ahead': `export const favouritesAhead = (rs) => rs;`, 'anime/cryptojs': `export const CryptoJS = {};`, 'anime/tsjs': `export const toJs = async (s) => s;`, 'anime/addonHealth': `export const noteHealth = () => {};`,
    };
    const stubPlugin = { name: 'stubs', setup(b) {
      // (Everything but the module under test, the name reader and the Blu-ray detector is a stub; one not listed is empty — only reached by
      // the dynamic imports this test does not take.)
      b.onResolve({ filter: /^\.\.?\// }, (a) => { const rel = path.relative(SRC, path.resolve(a.resolveDir, a.path)).replace(/\\/g, '/').replace(/\.ts$/, ''); return rel === 'anime/anitomy' || rel === 'streams/bluray' ? undefined : { path: rel, namespace: 'stub' }; });
      b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path] ?? 'export {};', loader: 'js' }));
    } };
    const out = path.join(__dirname, '.sources-providers.mjs');
    await esb.build({ entryPoints: [path.join(SRC, 'anime', 'providers.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: out, plugins: [stubPlugin], logLevel: 'error' });
    try {
      const P = await import(pathToFileURL(out).href + `?t=${Date.now()}`);
      const ix = { addons: [{ id: 'anime-a', kind: 'anime-provider', name: 'A', version: '1', module: 'anime/a.mjs' }, { id: 'anime-zh', kind: 'anime-provider', name: 'Zh', version: '1', module: 'anime/zh.mjs', langs: ['zh'] }] };
      const run = async (subLangs, lang) => { globalThis.__store = {}; globalThis.__settings = { subLangs, animeQuality: '1080', addons: [], addonSettings: {} }; globalThis.__index = ix; globalThis.__installed = ['anime-a', 'anime-zh']; globalThis.__lang = lang; const P2 = await import(pathToFileURL(out).href + `?t=${Math.random()}`); await P2.syncBuiltins(); return Object.fromEntries((await P2.providers()).map((p) => [p.id, p.enabled])); };
      let en = await run(['en', 'ar'], 'ar');
      ok('providers: a source made for Chinese readers starts off for an Arabic/English reader; others on', en['kurokawa:anime-a'] === true && en['kurokawa:anime-zh'] === false, en);
      en = await run(['zh'], 'en'); ok('providers: … and on for a reader of Chinese subtitles', en['kurokawa:anime-zh'] === true, en);
      en = await run([], 'zh'); ok('providers: … or when the app is in Chinese', en['kurokawa:anime-zh'] === true, en);
      ok('providers: forReader', P.forReader(undefined, []) && P.forReader(['zh'], ['en', 'zh']) && !P.forReader(['zh'], ['en']));
      {
        // (An installed source whose new version adds a setting: the setting shows in its sheet, labels in each language.)
        globalThis.__store = { 'anime:providers': [{ id: 'kurokawa:anime-a', name: 'A', version: '0', format: 'module', code: 'addon:anime-a', enabled: false, builtin: true, options: {} }] };
        globalThis.__settings = { subLangs: ['en'], animeQuality: '1080', addons: [], addonSettings: {} }; globalThis.__index = { addons: [{ ...ix.addons[0], settings: [{ id: 'uploader', label: 'Uploader', labels: { ar: 'الرافع' }, type: 'text' }] }] }; globalThis.__installed = ['anime-a']; globalThis.__lang = 'en';
        const P3 = await import(pathToFileURL(out).href + `?t=${Math.random()}`); await P3.syncBuiltins(); const p = (await P3.providers()).find((x) => x.id === 'kurokawa:anime-a');
        ok('providers: a new version\'s setting reaches an installed source (with its labels); its switch kept', p.version === '1' && p.options?.uploader?.labels?.ar === 'الرافع' && p.enabled === false, p);
      }
      globalThis.__settings = { subLangs: ['ar', 'en'], animeQuality: '1080', addons: [], addonSettings: {} };
      const media = { id: 9, titleRomaji: 'Hoshizora Bakery 2nd Season', episodes: 12, format: 'TV' };
      const q5 = await P.buildQuery(media, 5); const q6 = await P.buildQuery(media, 6);
      ok('providers: the query carries the subtitle languages and the number from the first season', JSON.stringify(q5.subLangs) === '["ar","en"]' && q5.absoluteEpisodeNumber === 17 && q6.absoluteEpisodeNumber === undefined && q5.anidbAid === 4242, { s: q5.subLangs, a5: q5.absoluteEpisodeNumber, a6: q6.absoluteEpisodeNumber });
    } finally { fs.rmSync(out, { force: true }); }
  }
  /* ---------- the catalogue ---------- */
  {
    const ix = JSON.parse(fs.readFileSync(path.join(REPO, 'index.json'), 'utf8')); const by = Object.fromEntries(ix.addons.map((a) => [a.id, a]));
    const kids = by.anime.children;
    ok('catalogue: the new sources are the Anime add-on\'s', ['anime-nekobt', 'anime-subsplease', 'anime-mikan'].every((k) => kids.includes(k) && by[k]?.kind === 'anime-provider' && by[k].parent === 'anime'), kids);
    ok('catalogue: each source module exists and has an Arabic description', kids.every((k) => !by[k].module || (fs.existsSync(path.join(REPO, by[k].module)) && by[k].descriptions?.ar)), kids);
    ok('catalogue: Mikan is for Chinese readers', JSON.stringify(by['anime-mikan'].langs) === '["zh"]');
    ok('catalogue: Anime Garden, Tokyo Toshokan and AniLiberty are the Anime add-on\'s, for the app that knows sources by language', ['anime-animegarden', 'anime-tokyotosho', 'anime-aniliberty'].every((k) => kids.includes(k) && by[k]?.kind === 'anime-provider' && by[k].parent === 'anime' && by[k].minApp === '0.27.3' && ['ar', 'ja', 'ko', 'zh'].every((l) => by[k].descriptions?.[l])), kids);
    ok('catalogue: Anime Garden for Chinese readers, AniLiberty for Russian ones, Tokyo Toshokan for everyone', JSON.stringify(by['anime-animegarden'].langs) === '["zh"]' && JSON.stringify(by['anime-aniliberty'].langs) === '["ru"]' && !by['anime-tokyotosho'].langs);
    ok('catalogue: Nyaa has an uploader setting, labelled in every language', ['ar', 'ja', 'ko', 'zh'].every((l) => by['anime-nyaa'].settings.find((x) => x.id === 'uploader')?.labels?.[l]));
  }
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e && e.stack); process.exit(1); });
