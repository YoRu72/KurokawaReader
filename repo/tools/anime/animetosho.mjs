// AnimeTosho (animetosho.org), read from its pages — the Hayase source interface (single / batch / movie). Its feed
// and API were switched off in 2026 and its updates stopped on 9 May 2026: the site stays up as a frozen archive of
// the releases up to then, so this finds older shows, not new episodes. An episode by its AniDB episode id (its
// page lists exactly that episode's releases), else the show's AniDB id (its page, 75 a page, newest first, or a
// search inside it), else the name. A page that is not what it used to be says so in words, never an empty list.
const BASE = 'https://animetosho.org';
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
const pad = (n) => String(n).padStart(2, '0');
function hexOf(h) {
  if (/^[a-f0-9]{40}$/i.test(h)) return h.toLowerCase();
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0, out = '';
  for (const ch of h.toUpperCase()) { const v = A.indexOf(ch); if (v < 0) return ''; val = (val << 5) | v; bits += 5; if (bits >= 8) { out += ((val >>> (bits - 8)) & 255).toString(16).padStart(2, '0'); bits -= 8; } }
  return out.length === 40 ? out : '';
}
class Changed extends Error { constructor(what) { super(`AnimeTosho's page is not what this source knows (${what}); the source needs an update`); } }

/** The releases listed on a page (the front page, a search, a show's or an episode's page): its entries, and whether
 *  an older page follows. */
export function readList(html) {
  if (!/class="home_list_(?:entry|filter|pagination|datesep)|id="topbar_title"/.test(html)) throw new Changed('no release list');
  const parts = html.split(/<div class="home_list_entry(?=[ "])/).slice(1);
  const out = [];
  for (const p of parts) {
    const a = /<div class="link"><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(p); if (!a) continue;
    const mag = /href="(magnet:\?[^"]+)"/.exec(p); const bt = mag && /btih:([a-z0-9]{32,40})/i.exec(mag[1]); const hash = bt ? hexOf(bt[1]) : '';
    if (!hash) continue;  // (a release only on direct-download hosts: nothing here can fetch it)
    const title = unent(a[2].replace(/<[^>]+>/g, '')).trim();
    const sz = /Total file size: ([\d,]+) bytes/.exec(p); const d = /Date\/time submitted: (\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/.exec(p);
    const sl = /Seeders: (\d+) \/ Leechers: (\d+)/.exec(p); const files = /\((\d+) files\)/.exec(p);
    out.push({ title, link: unent(mag[1]), hash, size: sz ? Number(sz[1].replace(/,/g, '')) : 0, seeders: sl ? Number(sl[1]) : 0, leechers: sl ? Number(sl[2]) : 0, downloads: 0, date: d ? new Date(Date.UTC(+d[3], +d[2] - 1, +d[1], +d[4], +d[5])) : undefined, accuracy: 'medium', page: a[1], files: files ? Number(files[1]) : 1 });
  }
  if (parts.length && !parts.some((p) => /<div class="link"><a href=/.test(p))) throw new Changed('releases without their links');
  return { items: out, more: /home_list_pagination">[\s\S]{0,400}?\?page=\d+[^"]*">Older Entries/.test(html), html };
}
// (A missing show or episode is a 404: not an error, nothing there. Asked twice when busy; the switched-off feed's
// «Feed disabled» and any other refusal said in words.)
async function page(q, path) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await q.fetch(`${BASE}${path}`); const body = await r.text();
      if (r.status === 404) return null;
      if (r.ok) return readList(body);
      last = new Error(r.status === 429 ? 'AnimeTosho is limiting requests right now; try again in a minute' : /Feed disabled/i.test(body) ? 'AnimeTosho switched this off' : `AnimeTosho answered HTTP ${r.status}`);
      if (r.status !== 429 && r.status < 500) break;
    } catch (e) { if (e instanceof Changed) throw e; last = new Error(`AnimeTosho could not be reached (${e?.message || e})`); }
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw last;
}
const qs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const title = (q) => (q.query || q.titles?.[0] || '').replace(/["*|()-]/g, ' ').replace(/\s+/g, ' ').trim();
// (A release that holds several episodes' files — not one episode with its extras or a subtitle file —, or says so in
// its name: a batch.)
const isBatch = (r) => r.files > 3 || /\b(batch|complete)\b|\b\d{1,4}\s*[-~]\s*\d{1,4}\b/i.test(r.title);
const strip = ({ page: _p, files: _f, ...r }) => r;

export default {
  async test(q = {}) { const r = await (q.fetch || fetch)(BASE); return r.ok; },
  async single(q) {
    if (q.anidbEid && !q.query) { const p = await page(q, `/episode/${q.anidbEid}`); if (p?.items.length) return p.items.map((r) => strip({ ...r, accuracy: 'high' })); }
    if (q.anidbAid && !q.query) {
      // (Inside the show by the episode's number — its search finds «- 05» and «S02E05» alike —, then by the number
      // counted from the first season when the first finds nothing; «05 | 33» in one search finds less than either.)
      for (const n of [q.episode, q.absoluteEpisodeNumber !== q.episode ? q.absoluteEpisodeNumber : 0].filter(Boolean)) { const p = await page(q, `/search?${qs({ q: pad(n), aids: q.anidbAid })}`); if (p?.items.length) return p.items.map(strip); }
    }
    const t = title(q); if (!t) return [];
    const p = await page(q, `/search?${qs({ q: `${t} ${pad(q.episode)}` })}`);
    return (p?.items ?? []).map((r) => strip({ ...r, accuracy: 'low' }));
  },
  async batch(q) {
    let items = [];
    if (q.anidbAid && !q.query) {
      // (The show's page, largest first: its season packs lead; a second page only when the first held none. «/series/AID»
      // redirects to «/series/slug.AID» and drops its query, so the slug is read from the first page — newest first,
      // whose packs are kept when the slug cannot be found.)
      const first = await page(q, `/series/${q.anidbAid}`);
      if (first) {
        const slug = new RegExp(`/series/([a-z0-9-]*\\.${Number(q.anidbAid)})(?=[?"#])`, 'i').exec(first.html)?.[1];
        if (!slug) items = first.items.filter(isBatch);
        else for (let n = 1; n <= 2; n++) { const p = await page(q, `/series/${slug}?${qs({ order: 'size-d', page: n > 1 ? n : undefined })}`); if (!p) break; items = items.concat(p.items.filter(isBatch)); if (items.length || !p.more) break; }
      }
      if (items.length) return items.map((r) => strip({ ...r, type: 'batch' }));
    }
    const t = title(q); if (!t) return [];
    const p = await page(q, `/search?${qs({ q: t, order: 'size-d' })}`);
    return (p?.items ?? []).filter(isBatch).map((r) => strip({ ...r, type: 'batch', accuracy: 'low' }));
  },
  async movie(q) {
    if (q.anidbAid && !q.query) { const p = await page(q, `/series/${q.anidbAid}`); if (p?.items.length) return p.items.map(strip); }
    const t = title(q); if (!t) return [];
    const p = await page(q, `/search?${qs({ q: t })}`);
    return (p?.items ?? []).map((r) => strip({ ...r, accuracy: 'low' }));
  },
};
