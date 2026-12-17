// AniLiberty (anilibria.top, formerly AniLibria): anime with Russian voice-over, by its open JSON API — the Hayase
// source interface (single / batch / movie). The show is found by name and told by its MyAnimeList id; its torrents
// are season packs that grow as episodes air («1-12»), each with the info hash, size, seeders and leechers. An
// episode is answered by the packs holding it. On at first only for a reader who chose Russian.
const BASE = 'https://anilibria.top/api/v1';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SEASON = /\s*(?:[:\-–]\s*)?(?:\b\d{1,2}(?:st|nd|rd|th)\s+season\b|\bseason\s*\d{1,2}\b|\bs\d{1,2}\b(?!\s*e\d))\s*/i;
const baseOf = (n) => n.replace(SEASON, ' ').replace(/\s+/g, ' ').trim();
const latin = (s) => /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s);
const flat = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

async function get(q, url) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await q.fetch(url, { headers: { Accept: 'application/json' } });
      if (r.ok) {
        let j; try { j = JSON.parse(await r.text()); } catch { throw Object.assign(new Error('AniLiberty answered with a web page instead of results (it may be checking visitors); try again later'), { final: true }); }
        if (!Array.isArray(j)) throw Object.assign(new Error('AniLiberty answered in a form this source does not know; the source needs an update'), { final: true });
        return j;
      }
      last = new Error(r.status === 429 ? 'AniLiberty is limiting requests right now; try again in a minute' : `AniLiberty answered HTTP ${r.status}`); if (r.status !== 429 && r.status < 500) break;
    } catch (e) { if (e.final) throw e; last = new Error(`AniLiberty could not be reached (${e?.message || e})`); }
    await sleep(1500);
  }
  throw last;
}
/** The show's releases on the site, with how sure the match is: by MyAnimeList id «high»; without one, by the same
 *  name «medium»; a name typed by hand takes the first answers «low». At most two are asked for their torrents. */
async function releases(q) {
  const typed = q.query ? String(q.query).trim() : ''; const names = (q.titles || []).filter(latin);
  const word = typed || baseOf(names[0] || ''); if (!word) return [];
  const found = await get(q, `${BASE}/app/search/releases?${new URLSearchParams({ query: word })}`);
  const mal = Number(q.media?.idMal) || 0;
  if (typed) return found.slice(0, 2).map((r) => ({ r, accuracy: 'low' }));
  if (mal) return found.filter((r) => Number(r?.mal?.id) === mal).slice(0, 2).map((r) => ({ r, accuracy: 'high' }));
  const want = new Set(names.map(flat));
  return found.filter((r) => want.has(flat(r?.name?.english)) || want.has(flat(r?.alias?.replace(/-/g, ' ')))).slice(0, 2).map((r) => ({ r, accuracy: 'medium' }));
}
function map(t, accuracy) {
  const hash = String(t?.hash || '').toLowerCase(); if (!/^[a-f0-9]{40}$/.test(hash)) return null;
  const title = String(t.label || t.filename || '').replace(/\.torrent$/i, '').trim(); if (!title) return null;
  const m = /^\s*(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?\s*$/.exec(String(t.description ?? '')); const from = m ? Number(m[1]) : 0; const to = m ? Number(m[2] || m[1]) : 0;
  const date = new Date(t.updated_at || t.created_at || '');
  return { title, link: typeof t.magnet === 'string' && t.magnet.startsWith('magnet:') ? t.magnet : `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}`, hash, size: Number(t.size) || 0, seeders: Number(t.seeders) || 0, leechers: Number(t.leechers) || 0, downloads: Number(t.completed_times) || 0, date: isFinite(date) ? date : undefined, accuracy, resolution: typeof t.quality?.value === 'string' ? t.quality.value : undefined, type: to > from ? 'batch' : undefined, _from: from, _to: to };
}
async function torrents(q) {
  const rels = await releases(q); const out = []; const seen = new Set();
  for (const { r, accuracy } of rels) for (const t of await get(q, `${BASE}/anime/torrents/release/${encodeURIComponent(r.id)}`)) { const x = map(t, accuracy); if (x && !seen.has(x.hash)) { seen.add(x.hash); out.push(x); } }
  return out.sort((a, b) => b.seeders - a.seeders);
}
const done = (rs) => rs.map(({ _from, _to, ...r }) => r);

export default {
  async test(q = {}) { const r = await (q.fetch || fetch)(`${BASE}/app/search/releases?query=test`); return r.ok; },
  // (A pack holding the episode — by the site's own range, or the number counted from the first season.)
  async single(q) { const ep = q.episode; const abs = q.absoluteEpisodeNumber || 0; return done((await torrents(q)).filter((r) => (r._from <= ep && ep <= r._to) || (abs && r._from <= abs && abs <= r._to))); },
  async batch(q) { return done((await torrents(q)).map((r) => ({ ...r, type: 'batch' }))); },
  async movie(q) { return done(await torrents(q)); },
};
