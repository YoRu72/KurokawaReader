// Internet Archive (archive.org) — public-domain and freely licensed feature films as direct video files (they play
// at once, no torrent): a picked film by its name and year (the Archive has no IMDb ids: an item is taken only when
// its title is the film's and its year within one of it), else what was typed; the most watched items first, each
// item's video files. search(query, { fetch, settings, title }) → results.
export const settings = [{ id: 'items', label: 'Items to open', type: 'number', value: 3 }];
const BASE = 'https://archive.org';
const VIDEO = /\.(mp4|m4v|mkv|webm)$/i;  // (not the small Ogg copies the Archive makes of each)
const LOW = /(?:^|[_\s.-])(?:512kb|256kb|64kb|ipod|psp|iphone)(?:[_\s.]|$)/i;  // (the small device copies, by name or format)
const tall = (f) => Math.max(Number(f.height) || 0, Math.round((Number(f.width) || 0) * 9 / 16));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// (Its search treats these as operators: dropped from the asked words.)
const words = (s) => String(s || '').replace(/[():"\\[\]{}^~*?!+\-&|/]+/g, ' ').replace(/\s+/g, ' ').trim();

async function json(ctx, url, what) {
  let r = await ctx.fetch(url, { headers: { Accept: 'application/json' } });
  if (r.status === 429 || r.status >= 500) { await wait(1500); r = await ctx.fetch(url, { headers: { Accept: 'application/json' } }); }
  if (!r.ok) throw new Error(`Internet Archive: HTTP ${r.status}`);
  const body = await r.text();
  try { return JSON.parse(body); } catch { throw new Error(/^\s*</.test(body) ? `Internet Archive answered with a web page instead of its ${what}.` : `Internet Archive answered its ${what} in a shape this source does not know.`); }
}

export async function search(query, ctx) {
  const t = ctx.title;
  if (t && t.kind !== 'movie') return [];
  const name = words(t?.title || query); if (!name || /^tt\d+$/.test(name)) return [];
  const year = t?.year;
  const q = `mediatype:movies AND collection:feature_films AND title:(${name})${year ? ` AND year:[${year - 1} TO ${year + 1}]` : ''}`;
  const j = await json(ctx, `${BASE}/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=downloads&sort[]=downloads+desc&rows=20&output=json`, 'search');
  const docs = j?.response?.docs;
  if (!Array.isArray(docs)) throw new Error('Internet Archive answered its search in a shape this source does not know.');
  // (A picked film: only items whose title is its name — the Archive's titles are free-form.)
  const want = t?.title ? flat(t.title) : '';
  const items = docs.filter((d) => d?.identifier && (!want || flat(d.title) === want)).slice(0, Math.min(6, Math.max(1, Number(ctx.settings?.items) || 3)));
  const out = [];
  for (const g of await Promise.allSettled(items.map((d) => json(ctx, `${BASE}/metadata/${encodeURIComponent(d.identifier)}`, 'item')))) {
    if (g.status !== 'fulfilled' || !Array.isArray(g.value?.files)) continue;
    const m = g.value; const id = m.metadata?.identifier; const label = String(m.metadata?.title || id || '').trim(); const y = String(m.metadata?.year || m.metadata?.date || '').slice(0, 4);
    if (!id) continue;
    // (The uploaded files, and of the copies the Archive made — 512kb, iPod, PSP, iPhone, h.264 — the best one only:
    // a small device copy only when nothing else plays.)
    const vids = m.files.filter((f) => f?.name && VIDEO.test(f.name));
    const orig = vids.filter((f) => f.source !== 'derivative');
    const best = vids.filter((f) => f.source === 'derivative').map((f) => ({ f, low: LOW.test(`${f.name} ${f.format || ''}`) })).filter((d) => !d.low || !orig.length)
      .sort((x, y) => Number(x.low) - Number(y.low) || tall(y.f) - tall(x.f) || (Number(y.f.size) || 0) - (Number(x.f.size) || 0))[0];
    for (const f of [...orig, ...(best ? [best.f] : [])]) {
      // (Named from the picture's real height — a wide film's from its width —; unknown left unnamed.)
      const h = tall(f); const q2 = h >= 2000 ? '2160p' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : h >= 540 ? '576p' : h >= 420 ? '480p' : h >= 320 ? '360p' : h ? '240p' : undefined;
      out.push({ title: `${label}${/^\d{4}$/.test(y) ? ` (${y})` : ''} — ${f.name}`, source: 'archive', url: `${BASE}/download/${encodeURIComponent(id)}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
        size: Number(f.size) || undefined, seeds: 0, peers: 0, date: y || undefined, link: `${BASE}/details/${encodeURIComponent(id)}`, quality: q2,
        meta: { direct: true, site: 'Internet Archive', file: f.name, ...(want ? { exact: 'title' } : {}) } });
    }
  }
  return out;
}
