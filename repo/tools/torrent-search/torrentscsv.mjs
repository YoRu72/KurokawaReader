// Torrents-CSV (torrents-csv.com) — an open index of torrents the DHT announces, many from sites that cannot be read
// directly; by name only: a picked film as its name and year, an episode as the series' name with S01E05; seeders
// first. search(query, { fetch, settings, title }) → results.
export const settings = [{ id: 'domain', label: 'Address', type: 'text', value: 'https://torrents-csv.com' }, { id: 'size', label: 'Results', type: 'number', value: 40 }];
const TR = ['udp://tracker.opentrackr.org:1337/announce', 'udp://open.stealth.si:80/announce', 'udp://exodus.desync.com:6969/announce'].map((x) => `&tr=${encodeURIComponent(x)}`).join('');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const two = (n) => String(n).padStart(2, '0');

export async function search(query, ctx) {
  const t = ctx.title; const cfg = ctx.settings || {};
  const base = String(cfg.domain || 'https://torrents-csv.com').replace(/\/+$/, '');
  const q = t?.title ? (t.kind === 'series' && t.season && t.episode ? `${t.title} S${two(t.season)}E${two(t.episode)}` : t.kind === 'movie' && t.year ? `${t.title} ${t.year}` : t.title) : String(query || '').trim();
  if (!q || /^tt\d+$/.test(q)) return [];
  const url = `${base}/service/search?q=${encodeURIComponent(q)}&size=${Math.min(100, Math.max(5, Number(cfg.size) || 40))}`;
  let r = await ctx.fetch(url, { headers: { Accept: 'application/json' } });
  if (r.status === 429 || r.status >= 500) { await wait(1500); r = await ctx.fetch(url, { headers: { Accept: 'application/json' } }); }
  if (!r.ok) throw new Error(`Torrents-CSV: HTTP ${r.status}`);
  const body = await r.text(); let j;
  try { j = JSON.parse(body); } catch { /* below */ }
  if (!j || !Array.isArray(j.torrents)) throw new Error(/^\s*</.test(body) ? 'Torrents-CSV answered with a web page instead of its list (the site may be down).' : 'Torrents-CSV answered in a shape this source does not know.');
  const seen = new Set(); const out = [];
  for (const x of j.torrents) {
    const hash = String(x?.infohash || '').toLowerCase();
    // (Some names carry the site they were seen on in front — «www.site.org - Name» —: the name alone kept.)
    const title = String(x?.name || '').replace(/^\s*www\.[a-z0-9-]+\.[a-z]{2,}\s+-\s+/i, '').trim();
    if (!/^[0-9a-f]{40}$/.test(hash) || !title || seen.has(hash)) continue;
    seen.add(hash);
    out.push({ title, source: 'torrentscsv', magnet: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${TR}`, size: Number(x.size_bytes) || undefined, seeds: Number(x.seeders) || 0, peers: Number(x.leechers) || 0,
      date: Number(x.created_unix) ? new Date(Number(x.created_unix) * 1000).toISOString().slice(0, 10) : undefined, quality: /\b(2160p|1080p|720p|480p)\b/i.exec(title)?.[1] });
  }
  return out.sort((a, b) => b.seeds - a.seeds);
}
