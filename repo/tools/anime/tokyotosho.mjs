// Tokyo Toshokan (tokyotosho.info): an index of anime releases from many hosts (Nyaa, AniDex, groups' own trackers),
// by its RSS search — the Hayase source interface (single / batch / movie). Only its anime sections are asked —
// Anime, Raws, Non-English and Batch — and anything else the feed carries is left out. Each item holds a magnet
// (its info hash mostly in base32, read here as hex) and the size as text; there are no seeder counts.
const BASE = 'https://www.tokyotosho.info/rss.php';
// (1 Anime, 7 Raws, 10 Non-English, 11 Batch: the feed answers only these, unasked it mixes in adult sections.)
const FILTER = '1,7,10,11'; const KEEP = new Set(['anime', 'raws', 'non-english', 'batch']);
const TR = ['udp://tracker.opentrackr.org:1337/announce', 'http://nyaa.tracker.wf:7777/announce'].map((x) => `&tr=${encodeURIComponent(x)}`).join('');
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
const text = (xml, tag) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml); return m ? unent(m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '')).trim() : ''; };
const SEASON = /\s*(?:[:\-–]\s*)?(?:\b\d{1,2}(?:st|nd|rd|th)\s+season\b|\bseason\s*\d{1,2}\b|\bs\d{1,2}\b(?!\s*e\d))\s*/i;
const baseOf = (n) => n.replace(SEASON, ' ').replace(/\s+/g, ' ').trim();
const latin = (s) => /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s);
// (The romaji and English names, without a season's words — the index matches every word asked.)
const namesOf = (q) => (q.query ? [q.query] : [...new Set((q.titles || []).filter(latin).slice(0, 2).map(baseOf))]).filter(Boolean);
const toBytes = (s) => { const m = /([\d.]+)\s*([KMGT]?)i?B\b/i.exec(s); return m ? Math.round(Number(m[1]) * 1024 ** ' KMGT'.indexOf(m[2].toUpperCase() || ' ')) : 0; };
/** A magnet's info hash as 40 hex digits: given so, or in base32 (32 letters). */
export function hashOf(magnet) {
  const h = /btih:([a-z2-7]{32}|[a-f0-9]{40})(?:$|&)/i.exec(String(magnet || ''))?.[1]; if (!h) return '';
  if (h.length === 40) return h.toLowerCase();
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0, out = '';
  for (const ch of h.toUpperCase()) { val = ((val << 5) | A.indexOf(ch)) & 0xfff; bits += 5; if (bits >= 8) { out += ((val >>> (bits - 8)) & 255).toString(16).padStart(2, '0'); bits -= 8; } }
  return out;
}
// (A batch: a range, «complete», or a season named with no episode — «Show S02 [BD 1080p]».)
// (A title ending in a number — «Mob Psycho 100 - 05», «86 - 05» — is one episode, as the app reads it: a range counts
// only rising, and with spaces round its dash only when zero-padded — «01 - 12».)
const ranged = (t) => [...t.matchAll(/(?<![\d.\-])\b(\d{1,3})(\s*[-~～]\s*)(\d{1,3})\b(?![\-.]\d)/g)].some((m) => Number(m[3]) > Number(m[1]) && (!/\s/.test(m[2]) || !m[2].includes('-') || m[1][0] === '0'));
const isBatch = (t) => /batch|complete|全集|合集/i.test(t) || ranged(t) || (/\bS\d{1,2}\b|\bSeason\s*\d{1,2}\b/i.test(t) && !/\bS\d{1,2}\s?E\d|\s[-–]\s\d{1,4}(?:v\d)?\b|\[\d{1,4}(?:v\d)?\]|\bE(?:p|pisode)?\s?\d{1,4}\b/i.test(t));

export function readFeed(xml) {
  if (!/<rss[\s>]|<channel[\s>]/.test(xml)) throw Object.assign(new Error('Tokyo Toshokan answered with a web page instead of its feed (it may be checking visitors); try again later'), { final: true });
  return xml.split('<item>').slice(1).map((it) => {
    const cat = text(it, 'category').toLowerCase(); const title = text(it, 'title'); const desc = text(it, 'description');
    const magnet = /href="(magnet:[^"]+)"/.exec(desc)?.[1] ?? ''; const hash = hashOf(magnet);
    const date = new Date(text(it, 'pubDate'));
    return { cat, title, link: magnet ? (/[?&]dn=/.test(magnet) ? magnet : magnet.replace(/btih:[^&]+/, `btih:${hash}&dn=${encodeURIComponent(title)}`)) : `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${TR}`, hash, size: toBytes(/Size:\s*([^<]+)/i.exec(desc)?.[1] ?? ''), seeders: 0, leechers: 0, downloads: 0, date: isFinite(date) ? date : undefined, accuracy: 'low' };
  }).filter((x) => x.title && x.hash && KEEP.has(x.cat)).map(({ cat, ...r }) => (cat === 'batch' || isBatch(r.title) ? { ...r, type: 'batch' } : r));
}
async function feed(q, terms) {
  const url = `${BASE}?${new URLSearchParams({ terms, filter: FILTER })}`; let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await q.fetch(url);
      if (r.ok) return readFeed(await r.text());
      last = new Error(r.status === 429 ? 'Tokyo Toshokan is limiting requests right now; try again in a minute' : `Tokyo Toshokan answered HTTP ${r.status}`); if (r.status !== 429 && r.status < 500) break;
    } catch (e) { if (e.final) throw e; last = new Error(`Tokyo Toshokan could not be reached (${e?.message || e})`); }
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

// (Found by name: «medium» only when the release names the show and the episode asked, «low» otherwise — as Nyaa's —,
// so a loose match never outranks a well-seeded exact one.)
const flat = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sure = (r, names, ep) => names.some((n) => flat(r.title).includes(flat(n))) && (!ep || new RegExp(`(?:^|[\\s\\[\\-_E])0*${ep}(?:v\\d)?(?=$|[\\s\\]\\)._])`, 'i').test(r.title));
const judged = (rs, names, ep) => rs.map((r) => ({ ...r, accuracy: sure(r, names, ep) ? 'medium' : 'low' }));

export default {
  async test(q = {}) { const r = await (q.fetch || fetch)(`${BASE}?filter=${FILTER}`); return r.ok; },
  async single(q) { const ns = namesOf(q); const abs = q.absoluteEpisodeNumber && q.absoluteEpisodeNumber !== q.episode ? q.absoluteEpisodeNumber : 0; const rs = await many(q, [...ns.map((n) => `${n} ${pad(q.episode)}`), ...(abs && ns[0] ? [`${ns[0]} ${pad(abs)}`] : [])]); return rs.map((r) => ({ ...r, accuracy: sure(r, ns, q.episode) || (abs && sure(r, ns, abs)) ? 'medium' : 'low' })); },
  async batch(q) { const ns = namesOf(q); return judged((await many(q, ns)).filter((r) => r.type === 'batch'), ns); },
  async movie(q) { const ns = namesOf(q); return judged(await many(q, ns), ns); },
};
