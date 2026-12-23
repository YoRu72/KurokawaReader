// Podnapisi.NET: the advanced search answered as JSON (one request per language, the languages asked at once);
// the download is a zip; no key needed. When the site puts up a browser check, the app says so and offers to
// open the site once so the check is passed in its own window.
// `byHash`: the subtitles made for one very file, asked by its fingerprint (`q.videoHash`) of the site's older search,
// which answers in XML — as Harbor's sub-source-podnapisi.ts does (MIT).
const SITE = 'https://www.podnapisi.net';
async function answer(r) {
  const text = await r.text(); const xml = /^\s*<\?xml|^\s*<results/i.test(text);
  if (r.status === 403 || r.status === 503 || (!xml && /<html|just a moment|cf-chl|challenge/i.test(text.slice(0, 2000)))) { const e = new Error('Podnapisi asks for a browser check'); e.code = 'check'; e.site = SITE; throw e; }
  if (!r.ok) throw new Error(`Podnapisi: HTTP ${r.status}`);
  return text;
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1').replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(parseInt(d || x, d ? 10 : 16)) : ENT[n] ?? m)).trim();
const tag = (xml, name) => { const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml); return m ? plain(m[1].trim()) : ''; };
export default {
  async byHash(q) {
    if (!/^[0-9a-f]{16}$/.test(q.videoHash || '')) return [];
    const text = await answer(await q.fetch(`${SITE}/subtitles/search/old?sMH=${q.videoHash}&sXML=1`, { headers: { Accept: 'application/xml' } }));
    const items = [...text.matchAll(/<subtitle>([\s\S]*?)<\/subtitle>/g)].map((m) => m[1]);
    // (The rows do not say what they were matched by: the question was the fingerprint alone. One file is one film or
    // episode, so an answer that names several is not an answer to it — nothing taken.)
    if (new Set(items.map((x) => [tag(x, 'movieId') || tag(x, 'title').toLowerCase(), tag(x, 'tvSeason'), tag(x, 'tvEpisode')].join('|'))).size > 1) return [];
    const out = [];
    for (const x of items) {
      const pid = tag(x, 'pid'); const language = tag(x, 'language').toLowerCase().slice(0, 2); if (!/^[\w-]+$/.test(pid) || !q.languages.includes(language) || (q.kind === 'movie' && q.year && Number(tag(x, 'year')) && Math.abs(Number(tag(x, 'year')) - q.year) > 1)) continue;
      const rel = tag(x, 'release').split(/\s+/).filter(Boolean); const flags = tag(x, 'flags'); const page = tag(x, 'url');
      out.push({ title: rel[0] || `${tag(x, 'title') || q.title}${tag(x, 'year') ? ` (${tag(x, 'year')})` : ''}`, note: rel.slice(1).join(' / ') || undefined, language, site: 'Podnapisi', hi: flags.includes('n'), forced: flags.includes('f') || undefined, downloads: Number(tag(x, 'downloads')) || undefined, page: /^https?:/.test(page) ? page : undefined, url: `${SITE}/subtitles/${pid}/download?container=zip`, archive: 'zip', season: Number(tag(x, 'tvSeason')) || undefined, episode: Number(tag(x, 'tvEpisode')) || undefined, exact: true });
    }
    return out;
  },
  async search(q) {
    const one = async (lang) => {
      const p = new URLSearchParams({ keywords: q.title, language: lang }); if (q.year && q.kind === 'movie') p.set('year', String(q.year));
      if (q.kind === 'movie') p.set('movie_type', 'movie'); else { p.append('movie_type', 'tv-series'); p.append('movie_type', 'mini-series'); if (q.season) p.set('seasons', String(q.season)); if (q.episode) p.set('episodes', String(q.episode)); }
      const r = await q.fetch(`${SITE}/subtitles/search/advanced?${p}`, { headers: { Accept: 'application/json' } });
      const text = await answer(r);
      let j; try { j = JSON.parse(text); } catch { throw new Error('Podnapisi answered with a page, not data'); }
      return (j.data || []).map((d) => ({ d, lang }));
    };
    const got = await Promise.allSettled(q.languages.slice(0, 4).map(one));
    const ok = got.filter((x) => x.status === 'fulfilled').flatMap((x) => x.value);
    if (!ok.length && got.some((x) => x.status === 'rejected')) throw got.find((x) => x.status === 'rejected').reason;
    const out = []; const seen = new Set();
    for (const { d, lang } of ok) { if (seen.has(d.id)) continue; seen.add(d.id); const rel = [...(d.releases || []), ...(d.custom_releases || [])]; out.push({ title: rel[0] || `${d.movie?.title || q.title}${d.movie?.year ? ` (${d.movie.year})` : ''}`, note: rel.slice(1).join(' / ') || undefined, language: (d.language || lang).toLowerCase().slice(0, 2), site: 'Podnapisi', hi: (d.flags || []).includes('hearing_impaired'), page: d.url ? new URL(d.url, SITE).href : undefined, url: `${SITE}/subtitles/${d.id}/download?container=zip`, archive: 'zip', season: d.movie?.episode_info?.season, episode: d.movie?.episode_info?.episode }); }
    return out;
  },
};
