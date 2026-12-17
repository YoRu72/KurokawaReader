// TorrentsDB (torrentsdb.com) — films and series by their IMDb id (a work has to be picked: it has no name search),
// from the many sites it reads (EZTV, YTS, 1337x, LimeTorrents, Torrents-CSV, Rutor, Torrent9, 1lou and more); each
// result names the one file it means in a season pack. search(query, { fetch, settings, title }) → results.
export const settings = [{ id: 'domain', label: 'Address', type: 'text', value: 'https://torrentsdb.com' }];
const UNIT = { TB: 1099511627776, GB: 1073741824, MB: 1048576, KB: 1024 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// (One polite retry when it is busy — 429 or a server error —, never more.)
async function get(ctx, url) {
  let r = await ctx.fetch(url, { headers: { Accept: 'application/json' } });
  if (r.status === 429 || r.status >= 500) { await wait(1500); r = await ctx.fetch(url, { headers: { Accept: 'application/json' } }); }
  if (r.status === 404) return { streams: [] };
  if (!r.ok) throw new Error(`TorrentsDB: HTTP ${r.status}`);
  const body = await r.text();
  try { const j = JSON.parse(body); if (j && Array.isArray(j.streams)) return j; } catch { /* below */ }
  throw new Error(/^\s*</.test(body) ? 'TorrentsDB answered with a web page instead of its list (the site may be down or checking browsers).' : 'TorrentsDB answered in a shape this source does not know.');
}

export async function search(query, ctx) {
  const t = ctx.title; const typed = String(query || '').trim();
  const imdb = t?.imdb || (/^tt\d{5,}$/.test(typed) ? typed : '');
  if (!imdb) return [];
  const series = t?.kind === 'series';
  // (An episode is asked by its own id; a series without one has nothing to ask.)
  if (series && !(t.season && t.episode)) return [];
  const base = String(ctx.settings?.domain || 'https://torrentsdb.com').replace(/\/+$/, '');
  const id = series ? `${imdb}:${t.season}:${t.episode}` : imdb;
  const j = await get(ctx, `${base}/stream/${series ? 'series' : 'movie'}/${id}.json`);
  const seen = new Set(); const out = [];
  for (const st of j.streams) {
    const hash = String(st?.infoHash || '').toLowerCase(); if (!/^[0-9a-f]{40}$/.test(hash) || seen.has(hash + ':' + st.fileIdx)) continue;
    seen.add(hash + ':' + st.fileIdx);
    const lines = String(st.title || st.description || '').split('\n'); const info = lines.find((l) => /👤|💾|⚙️/.test(l)) || '';
    const title = (lines[0] || '').trim(); if (!title) continue;
    const sz = /💾\s*([\d.]+)\s*(TB|GB|MB|KB)/.exec(info); const site = /⚙️\s*(.+)$/.exec(info)?.[1]?.trim();
    // (A pack's file comes on the second line with its folders — «Featurettes/…/Podcast 02.mkv» —, kept for the app.)
    const path = lines.length > 2 && !/👤|💾|⚙️/.test(lines[1]) ? lines[1].trim() : undefined;
    const file = st.behaviorHints?.filename || (path ? path.split('/').pop().trim() : undefined);
    const tr = (st.sources || []).filter((x) => String(x).startsWith('tracker:')).map((x) => `&tr=${encodeURIComponent(String(x).slice(8))}`).join('');
    out.push({ title, source: 'torrentsdb', magnet: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${tr}`, size: sz ? Math.round(Number(sz[1]) * UNIT[sz[2]]) : undefined,
      seeds: Number(/👤\s*(\d+)/.exec(info)?.[1]) || 0, peers: 0, date: site, quality: /\b(2160p|1080p|720p|480p)\b/i.exec(`${st.name || ''} ${title}`)?.[1],
      meta: { exact: 'episode', file, ...(path && path.includes('/') ? { path } : {}), ...(Number.isInteger(st.fileIdx) ? { fileIdx: st.fileIdx } : {}), ...(site ? { site } : {}) } });
  }
  return out;
}
