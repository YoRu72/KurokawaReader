// nekoBT (nekobt.to): an anime tracker with a JSON search — the Hayase source interface (single / batch / movie).
// Its answers carry what a release is: the info hash and a magnet with trackers, the size, seeders and leechers, a
// batch flag. The romaji and English names are asked side by side (its search is loose about
// «S02E05» against «05», so a season's own words are left out); the number counted from the first season too.
const BASE = 'https://nekobt.to/api/v1/torrents/search';
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SEASON = /\s*(?:[:\-–]\s*)?(?:\b\d{1,2}(?:st|nd|rd|th)\s+season\b|\bseason\s*\d{1,2}\b|\bs\d{1,2}\b(?!\s*e\d))\s*/i;
const baseOf = (n) => n.replace(SEASON, ' ').replace(/\s+/g, ' ').trim();
const latin = (s) => /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s);
const namesOf = (q) => (q.query ? [q.query] : [...new Set((q.titles || []).filter(latin).slice(0, 2).map(baseOf))]).filter(Boolean);

async function ask(q, query) {
  const url = `${BASE}?${new URLSearchParams({ query, limit: '50' })}`; let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await q.fetch(url, { headers: { Accept: 'application/json' } });
      if (r.ok) {
        let j; try { j = JSON.parse(await r.text()); } catch { throw Object.assign(new Error('nekoBT answered with a web page instead of results (it may be checking visitors); try again later'), { final: true }); }
        if (j?.error) throw Object.assign(new Error(`nekoBT: ${typeof j.message === 'string' ? j.message : 'the search was refused'}`), { final: true });
        if (!Array.isArray(j?.data?.results)) throw Object.assign(new Error('nekoBT answered in a form this source does not know; the source needs an update'), { final: true });
        return j.data.results;
      }
      last = new Error(r.status === 429 ? 'nekoBT is limiting requests right now; try again in a minute' : `nekoBT answered HTTP ${r.status}`); if (r.status !== 429 && r.status < 500) break;
    } catch (e) { if (e.final) throw e; last = new Error(`nekoBT could not be reached (${e?.message || e})`); }
    await sleep(1500);
  }
  throw last;
}
function map(r) {
  const hash = String(r.infohash || '').toLowerCase(); if (!/^[a-f0-9]{40}$/.test(hash) || r.deleted || r.hidden) return null;
  return { title: String(r.title || ''), link: typeof r.magnet === 'string' && r.magnet.startsWith('magnet:') ? r.magnet : `magnet:?xt=urn:btih:${hash}`, hash, size: Number(r.filesize) || 0, seeders: Number(r.seeders) || 0, leechers: Number(r.leechers) || 0, downloads: Number(r.completed) || 0, date: r.uploaded_at ? new Date(Number(r.uploaded_at)) : undefined, accuracy: 'medium', type: r.batch ? 'batch' : undefined };
}
// (Several searches at once; one that fails is left out unless all do, and then the first reason is said.)
async function many(q, queries) {
  const got = await Promise.allSettled([...new Set(queries)].map((x) => ask(q, x)));
  if (got.every((g) => g.status === 'rejected')) throw got[0].reason;
  const seen = new Set(); const out = [];
  for (const g of got) if (g.status === 'fulfilled') for (const r of g.value) { const m = map(r); if (m && !seen.has(m.hash)) { seen.add(m.hash); out.push(m); } }
  return out.sort((a, b) => b.seeders - a.seeders);
}

export default {
  async test(q = {}) { const r = await (q.fetch || fetch)(`${BASE}?query=test&limit=1`); return r.ok; },
  async single(q) { const ns = namesOf(q); const abs = q.absoluteEpisodeNumber && q.absoluteEpisodeNumber !== q.episode ? q.absoluteEpisodeNumber : 0; return (await many(q, [...ns.map((n) => `${n} ${pad(q.episode)}`), ...(abs && ns[0] ? [`${ns[0]} ${pad(abs)}`] : [])])); },
  async batch(q) { return (await many(q, namesOf(q))).filter((r) => r.type === 'batch'); },
  async movie(q) { return many(q, namesOf(q)); },
};
