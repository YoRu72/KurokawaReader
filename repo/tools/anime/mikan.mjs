// Mikan Project (mikanani.me): the Chinese fansub groups' releases, by its RSS search — the Hayase source interface
// (single / batch / movie). Its names carry the romaji title beside the Chinese one, so the show's romaji name finds
// them; each item's page is named by the release's info hash, and its size is given. Chinese groups write the
// episode as «[05]», «- 05» or «第05话»; the app reads the number from the name.
const BASE = 'https://mikanani.me/RSS/Search';
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
const text = (xml, tag) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml); return m ? unent(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')).trim() : ''; };
const SEASON = /\s*(?:[:\-–]\s*)?(?:\b\d{1,2}(?:st|nd|rd|th)\s+season\b|\bseason\s*\d{1,2}\b|\bs\d{1,2}\b(?!\s*e\d))\s*/i;
const baseOf = (n) => n.replace(SEASON, ' ').replace(/\s+/g, ' ').trim();
const latin = (s) => /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s);
// (The romaji name first — the one Mikan's names carry —; a Chinese synonym when the show has one.)
const namesOf = (q) => (q.query ? [q.query] : [...new Set([...(q.titles || []).filter(latin).slice(0, 1).map(baseOf), ...(q.titles || []).filter((t) => /\p{Script=Han}/u.test(t) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)).slice(0, 1)])]).filter(Boolean);

export function readFeed(xml) {
  if (!/<rss[\s>]|<channel[\s>]/.test(xml)) throw new Error('Mikan answered with a web page instead of its feed (it may be checking visitors); try again later');
  return xml.split('<item>').slice(1).map((it) => {
    const link = text(it, 'link'); const enc = /<enclosure[^>]*url="([^"]+)"/.exec(it)?.[1] ?? '';
    const hash = (/\/([a-f0-9]{40})(?:\.torrent)?(?:$|[?#])/i.exec(link) ?? /\/([a-f0-9]{40})\.torrent/i.exec(enc))?.[1]?.toLowerCase() ?? '';
    const title = text(it, 'title'); const when = text(it, 'pubDate');
    // (Mikan's times are Beijing's, written without a zone.)
    const date = when ? new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(when) ? when : `${when}+08:00`) : undefined;
    return { title, link: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}&tr=${encodeURIComponent('udp://tracker.opentrackr.org:1337/announce')}&tr=${encodeURIComponent('http://nyaa.tracker.wf:7777/announce')}`, hash, size: Number(text(it, 'contentLength')) || Number(/length="(\d+)"/.exec(it)?.[1]) || 0, seeders: 0, leechers: 0, downloads: 0, date: date && isFinite(date) ? date : undefined, accuracy: 'low' };
  }).filter((x) => x.title && /^[a-f0-9]{40}$/.test(x.hash));
}
async function feed(q, s) {
  const url = `${BASE}?${new URLSearchParams({ searchstr: s })}`; let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await q.fetch(url);
      if (r.ok) return readFeed(await r.text());
      last = new Error(r.status === 429 ? 'Mikan is limiting requests right now; try again in a minute' : `Mikan answered HTTP ${r.status}`); if (r.status !== 429 && r.status < 500) break;
    } catch (e) { if (/web page/.test(e?.message)) throw e; last = new Error(`Mikan could not be reached (${e?.message || e})`); }
    await sleep(1500);
  }
  throw last;
}
async function many(q, queries) {
  const got = await Promise.allSettled([...new Set(queries)].map((x) => feed(q, x)));
  if (got.every((g) => g.status === 'rejected')) throw got[0].reason;
  const seen = new Set(); const out = [];
  for (const g of got) if (g.status === 'fulfilled') for (const r of g.value) if (!seen.has(r.hash)) { seen.add(r.hash); out.push(r); }
  return out;
}
// (A title ending in a number — «Mob Psycho 100 - 05», «86 - 05» — is one episode, as the app reads it: a range counts
// only rising, and with spaces round its dash only when zero-padded — «01 - 12».)
const ranged = (t) => [...t.matchAll(/(?<![\d.\-])\b(\d{1,3})(\s*[-~～]\s*)(\d{1,3})\b(?![\-.]\d)/g)].some((m) => Number(m[3]) > Number(m[1]) && (!/\s/.test(m[2]) || !m[2].includes('-') || m[1][0] === '0'));
const isBatch = (t) => /合集|全集|batch|complete/i.test(t) || ranged(t);

// (Found by name: «medium» only when the release names the show and the episode asked, «low» otherwise — as Nyaa's —,
// so a loose match never outranks a well-seeded exact one.)
const flat = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sure = (r, names, ep) => names.some((n) => flat(r.title).includes(flat(n))) && (!ep || new RegExp(`(?:^|[\\s\\[\\-_E第])0*${ep}(?:v\\d)?(?=$|[\\s\\]\\)._话話集])`, 'i').test(r.title));
const judged = (rs, names, ep) => rs.map((r) => ({ ...r, accuracy: sure(r, names, ep) ? 'medium' : 'low' }));

export default {
  async test(q = {}) { const r = await (q.fetch || fetch)(`${BASE}?searchstr=test`); return r.ok; },
  async single(q) { const ns = namesOf(q); const abs = q.absoluteEpisodeNumber && q.absoluteEpisodeNumber !== q.episode ? q.absoluteEpisodeNumber : 0; const rs = await many(q, [...ns.map((n) => `${n} ${pad(q.episode)}`), ...(abs && ns[0] ? [`${ns[0]} ${pad(abs)}`] : [])]); return rs.map((r) => ({ ...r, accuracy: sure(r, ns, q.episode) || (abs && sure(r, ns, abs)) ? 'medium' : 'low' })); },
  async batch(q) { const ns = namesOf(q); return judged((await many(q, ns)).filter((r) => isBatch(r.title)), ns).map((r) => ({ ...r, type: 'batch' })); },
  async movie(q) { const ns = namesOf(q); return judged(await many(q, ns), ns); },
};
