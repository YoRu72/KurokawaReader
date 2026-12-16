// TheRARBG (therarbg.to) — films and series from its own listing (RARBG's heir, many dubbed and multi-language
// releases): a picked film by its IMDb id; an episode by the series' name with S01E05 and with S01 (its season's packs),
// another work of the same name left out by the IMDb id each row carries; else what was typed.
// search(query, { fetch, settings, title }) → results.
export const settings = [{ id: 'domain', label: 'Address', type: 'text', value: 'https://therarbg.to' }];
const TR = ['udp://tracker.opentrackr.org:1337/announce', 'udp://open.stealth.si:80/announce', 'udp://exodus.desync.com:6969/announce'].map((x) => `&tr=${encodeURIComponent(x)}`).join('');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const two = (n) => String(n).padStart(2, '0');
// (Its address takes the words between colons and slashes: those characters dropped.)
const words = (s) => String(s).replace(/[:/\\?#%]+/g, ' ').replace(/\s+/g, ' ').trim();

async function list(ctx, base, kw, cat) {
  const url = `${base}/get-posts/keywords:${encodeURIComponent(kw)}${cat ? `:category:${cat}` : ''}/?format=json`;
  let r = await ctx.fetch(url, { headers: { Accept: 'application/json' } });
  if (r.status === 429 || r.status >= 500) { await wait(1500); r = await ctx.fetch(url, { headers: { Accept: 'application/json' } }); }
  if (!r.ok) throw new Error(`TheRARBG: HTTP ${r.status}`);
  const body = await r.text();
  try { const j = JSON.parse(body); if (j && Array.isArray(j.results)) return j.results; } catch { /* below */ }
  throw new Error(/^\s*</.test(body) ? 'TheRARBG answered with a web page instead of its list (the site may be down or checking browsers).' : 'TheRARBG answered in a shape this source does not know.');
}

export async function search(query, ctx) {
  const t = ctx.title; const base = String(ctx.settings?.domain || 'https://therarbg.to').replace(/\/+$/, '');
  let asks; let imdb = '';
  if (t?.kind === 'movie' && t.imdb) { imdb = t.imdb; asks = [[t.imdb, 'Movies']]; }
  else if (t?.kind === 'series' && t.title && t.season) { imdb = t.imdb || ''; const n = words(t.title); asks = [...(t.episode ? [[`${n} S${two(t.season)}E${two(t.episode)}`, 'TV']] : []), [`${n} S${two(t.season)}`, 'TV']]; }
  else if (t?.kind === 'series' && t.imdb) { imdb = t.imdb; asks = [[t.imdb, 'TV']]; }
  else { const q = words(query); if (!q) return []; asks = [[q, '']]; }
  // (Two asks for an episode: one failing is told only when the other found nothing.)
  const got = await Promise.allSettled(asks.map(([kw, cat]) => list(ctx, base, kw, cat)));
  const rows = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
  if (!rows.length) { const bad = got.find((g) => g.status === 'rejected'); if (bad) throw bad.reason; }
  const seen = new Set(); const out = [];
  for (const x of rows) {
    const hash = String(x?.h || '').toLowerCase(); const title = String(x?.n || '').trim();
    if (!/^[0-9a-f]{40}$/.test(hash) || !title || seen.has(hash)) continue;
    // (A row of another work: its IMDb id says so.)
    if (imdb && x.i && x.i !== imdb) continue;
    seen.add(hash);
    out.push({ title, source: 'therarbg', magnet: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${TR}`, size: Number(x.s) || undefined, seeds: Number(x.se) || 0, peers: Number(x.le) || 0,
      date: Number(x.a) ? new Date(Number(x.a) * 1000).toISOString().slice(0, 10) : undefined, quality: /\b(2160p|1080p|720p|480p)\b/i.exec(title)?.[1],
      ...(imdb && x.i === imdb ? { meta: { exact: 'title' } } : {}) });
  }
  return out.sort((a, b) => b.seeds - a.seeds);
}
