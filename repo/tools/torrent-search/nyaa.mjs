// Nyaa (nyaa.si) — anime (and more) torrents, through its RSS feed. search(query, { fetch, settings, title }) → results.
// A picked work is asked for by all its names at once (Nyaa's «|» between groups of plain words, one request), its
// episode with them; anime is looked for in the anime category; a mirror, the category and the filter are its settings.
const TR = ['http://nyaa.tracker.wf:7777/announce', 'udp://open.stealth.si:80/announce', 'udp://tracker.opentrackr.org:1337/announce', 'udp://exodus.desync.com:6969/announce'].map((x) => `&tr=${encodeURIComponent(x)}`).join('');
// (The tag itself, not one whose name starts with it: «nyaa:category» is not «nyaa:categoryId».)
const text = (xml, tag) => { const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml); return m ? m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() : ''; };
const size = (s) => { const m = /([\d.]+)\s*(KiB|MiB|GiB|TiB|B)/i.exec(s); if (!m) return undefined; return Math.round(Number(m[1]) * { b: 1, kib: 1024, mib: 1048576, gib: 1073741824, tib: 1099511627776 }[m[2].toLowerCase()]); };
const ep2 = (n) => String(n).padStart(2, '0');
// (A name as Nyaa matches it: plain words — Nyaa answers nothing to a quoted phrase inside a «(…)|(…)» group —, a
// word with an apostrophe left out rather than split, seven words at most.)
const words = (s, max = 7) => String(s).normalize('NFKC').replace(/\S*['’`ʼ]\S*/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase().split(' ').filter(Boolean).slice(0, max).join(' ');

function queryOf(query, t) {
  if (!t || !(t.titles?.length || t.title)) return query;
  const names = [...new Set([t.title, ...(t.titles || [])].filter((x) => x && /[\p{L}\p{N}]/u.test(x)).map((x) => words(x)).filter(Boolean))].slice(0, 4);
  const ep = t.kind !== 'movie' && t.episode ? t.episode : undefined; const se = t.season && t.season > 1 ? t.season : 0;
  // (A TV series' episode as live-action releases name it: «S01E02», or in a first season «E02» / «EP02». Nyaa matches
  // a word's start, so «e02» does not find «S01E02», and a bare «02» finds any work sharing a word of the name.)
  if (t.kind === 'series' && ep) { const g = names.flatMap((n) => [`${n} s${ep2(t.season || 1)}e${ep2(ep)}`, ...(se ? [] : [`${n} e${ep2(ep)}`, `${n} ep${ep2(ep)}`])]).slice(0, 12); return g.length > 1 ? g.map((p) => `(${p})`).join('|') : g[0]; }
  // (An episode as releases name it: «Title - 05», «S02E05», «S2 - 05».)
  const parts = names.flatMap((n) => (ep ? [`${n} ${ep2(ep)}`, ...(se ? [`${n} s${ep2(se)}e${ep2(ep)}`, `${n} s${se} ${ep2(ep)}`] : [])] : [n])).slice(0, 12);
  return parts.length > 1 ? parts.map((p) => `(${p})`).join('|') : parts[0] || query;
}

// (Asked once more, after a short pause, when Nyaa is busy, failing or unreachable; a web page in place of the feed —
// a check for visitors, a mirror address that is not a Nyaa site — said in words.)
async function feed(ctx, url) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await ctx.fetch(url);
      if (r.ok) { const body = await r.text(); if (!/<rss[\s>]|<channel[\s>]/.test(body)) throw Object.assign(new Error('Nyaa answered with a web page instead of its feed — a check for visitors, or the address is not a Nyaa site'), { final: true }); return body; }
      last = new Error(r.status === 429 ? 'Nyaa is limiting requests right now (too many); try again in a minute' : `Nyaa answered HTTP ${r.status}`); if (r.status !== 429 && r.status < 500) break;
      const wait = Number(r.headers?.get?.('retry-after')); await new Promise((ok) => setTimeout(ok, Math.min(4000, wait > 0 ? wait * 1000 : 1500)));
    } catch (e) { if (e.final) throw e; last = new Error(`Nyaa could not be reached (${e?.message || e}); the site may be blocked on this network — a mirror can be set in this source's settings`); if (i === 0) await new Promise((ok) => setTimeout(ok, 1500)); }
  }
  throw last;
}
async function rss(ctx, base, q, cat, filter) {
  const body = await feed(ctx, `${base}/?page=rss&q=${encodeURIComponent(q)}&c=${cat}&f=${filter}&s=seeders&o=desc`);
  return body.split('<item>').slice(1).map((it) => {
    const title = text(it, 'title'); const hash = text(it, 'nyaa:infoHash').toLowerCase(); const page = text(it, 'guid');
    const flags = [text(it, 'nyaa:trusted') === 'Yes' ? 'trusted' : '', text(it, 'nyaa:remake') === 'Yes' ? 'remake' : ''].filter(Boolean);
    const when = Date.parse(text(it, 'pubDate'));
    return {
      title, source: 'nyaa', magnet: hash ? `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${TR}` : undefined, url: hash ? undefined : text(it, 'link'),
      size: size(text(it, 'nyaa:size')), seeds: Number(text(it, 'nyaa:seeders')) || 0, peers: Number(text(it, 'nyaa:leechers')) || 0,
      date: [isFinite(when) ? new Date(when).toISOString().slice(0, 10) : '', text(it, 'nyaa:category'), ...flags].filter(Boolean).join(' · '), link: page || undefined,
      quality: /\b(2160p|1080p|720p|480p)\b/i.exec(title)?.[1],
    };
  }).filter((x) => x.title && (x.magnet || x.url));
}

export async function search(query, ctx) {
  const cfg = ctx.settings || {}; const t = ctx.title;
  const base = String(cfg.domain || 'https://nyaa.si').replace(/\/+$/, '');
  const cat = !cfg.category || cfg.category === 'auto' ? (t?.kind === 'anime' ? '1_0' : '0_0') : cfg.category;
  const filter = String(cfg.filter ?? '0');
  const q = queryOf(query, t);
  // (A picked film or TV series: only rows that carry one of its names — Nyaa's word matching lets in other works.)
  const names = t && t.kind !== 'anime' ? [t.title, ...(t.titles || [])].map((x) => words(x || '', 99).replace(/ /g, '')).filter(Boolean) : [];
  const mine = (rs) => (names.length ? rs.filter((r) => { const w = words(r.title, 99).replace(/ /g, ''); return names.some((n) => w.includes(n)); }) : rs);
  // (The names all at once first; nothing of the work back — a name Nyaa spells otherwise —: what was typed, as it is.)
  const rows = mine(await rss(ctx, base, q, cat, filter));
  if (rows.length || q === query) return rows;
  return mine(await rss(ctx, base, query, cat, filter));
}
