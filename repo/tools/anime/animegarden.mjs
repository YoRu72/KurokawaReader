// Anime Garden (animes.garden): one open JSON search over the Chinese fansub indexes — dmhy, Bangumi Moe and ANi —
// the Hayase source interface (single / batch / movie). Each answer says the release's size in bytes, its fansub
// group and whether it is a collection («合集»); there are no seeder counts. dmhy's magnets carry the info hash in
// base32, read here as hex. The romaji name finds them (the groups write it beside the Chinese one), a Chinese
// synonym too; the app reads the episode from the name.
const BASE = 'https://api.animes.garden/resources';
const TR = ['udp://tracker.opentrackr.org:1337/announce', 'http://nyaa.tracker.wf:7777/announce', 'udp://open.stealth.si:80/announce'].map((x) => `&tr=${encodeURIComponent(x)}`).join('');
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SEASON = /\s*(?:[:\-–]\s*)?(?:\b\d{1,2}(?:st|nd|rd|th)\s+season\b|\bseason\s*\d{1,2}\b|\bs\d{1,2}\b(?!\s*e\d))\s*/i;
const baseOf = (n) => n.replace(SEASON, ' ').replace(/\s+/g, ' ').trim();
const latin = (s) => /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s);
const namesOf = (q) => (q.query ? [q.query] : [...new Set([...(q.titles || []).filter(latin).slice(0, 1).map(baseOf), ...(q.titles || []).filter((t) => /\p{Script=Han}/u.test(t) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)).slice(0, 1)])]).filter(Boolean);
/** A magnet's info hash as 40 hex digits: given so, or in base32 (32 letters) as dmhy's are. */
export function hashOf(magnet) {
  const h = /btih:([a-z2-7]{32}|[a-f0-9]{40})(?:$|&)/i.exec(String(magnet || ''))?.[1]; if (!h) return '';
  if (h.length === 40) return h.toLowerCase();
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0, out = '';
  for (const ch of h.toUpperCase()) { val = ((val << 5) | A.indexOf(ch)) & 0xfff; bits += 5; if (bits >= 8) { out += ((val >>> (bits - 8)) & 255).toString(16).padStart(2, '0'); bits -= 8; } }
  return out;
}

async function ask(q, search, page = 1) {
  const url = `${BASE}?${new URLSearchParams({ search, page: String(page), pageSize: '50' })}`; let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await q.fetch(url, { headers: { Accept: 'application/json' } });
      if (r.ok) {
        let j; try { j = JSON.parse(await r.text()); } catch { throw Object.assign(new Error('Anime Garden answered with a web page instead of results (it may be checking visitors); try again later'), { final: true }); }
        if (!Array.isArray(j?.resources)) throw Object.assign(new Error('Anime Garden answered in a form this source does not know; the source needs an update'), { final: true });
        return { rows: j.resources, full: j.resources.length >= 50 && j.pagination?.complete !== true };
      }
      last = new Error(r.status === 429 ? 'Anime Garden is limiting requests right now; try again in a minute' : `Anime Garden answered HTTP ${r.status}`); if (r.status !== 429 && r.status < 500) break;
    } catch (e) { if (e.final) throw e; last = new Error(`Anime Garden could not be reached (${e?.message || e})`); }
    await sleep(1500);
  }
  throw last;
}
// (A title ending in a number — «Mob Psycho 100 - 05», «86 - 05» — is one episode, as the app reads it: a range counts
// only rising, and with spaces round its dash only when zero-padded — «01 - 12».)
const ranged = (t) => [...t.matchAll(/(?<![\d.\-])\b(\d{1,3})(\s*[-~～]\s*)(\d{1,3})\b(?![\-.]\d)/g)].some((m) => Number(m[3]) > Number(m[1]) && (!/\s/.test(m[2]) || !m[2].includes('-') || m[1][0] === '0'));
const isBatch = (t) => /合集|全集|batch|complete/i.test(t) || ranged(t);
function map(r) {
  const hash = hashOf(r?.magnet); const title = String(r?.title || '').trim(); if (!hash || !title) return null;
  const date = r.createdAt ? new Date(r.createdAt) : undefined;
  return { title, link: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${TR}`, hash, size: Number(r.size) || 0, seeders: 0, leechers: 0, downloads: 0, date: date && isFinite(date) ? date : undefined, accuracy: 'low', group: typeof r.fansub?.name === 'string' ? r.fansub.name : undefined, type: r.type === '合集' || isBatch(title) ? 'batch' : undefined };
}
// (A batch asked by name on a long-running show: its episodes fill the first page, the collections may be on the
// next — one more page then, never more; that page failing keeps the first.)
async function deep(q, search, pages) {
  const a = await ask(q, search); if (pages < 2 || !a.full) return a.rows;
  const b = await ask(q, search, 2).catch(() => null); return b ? [...a.rows, ...b.rows] : a.rows;
}
// (Several searches at once; one that fails is left out unless all do, and then the first reason is said. The same
// release listed by two indexes is kept once.)
async function many(q, queries, pages = 1) {
  const got = await Promise.allSettled([...new Set(queries)].map((x) => deep(q, x, pages)));
  if (got.every((g) => g.status === 'rejected')) throw got[0].reason;
  const seen = new Set(); const out = [];
  for (const g of got) if (g.status === 'fulfilled') for (const r of g.value) { const m = map(r); if (m && !seen.has(m.hash)) { seen.add(m.hash); out.push(m); } }
  return out.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
}

// (Found by name: «medium» only when the release names the show and the episode asked, «low» otherwise — as Nyaa's —,
// so a loose match never outranks a well-seeded exact one.)
const flat = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const sure = (r, names, ep) => names.some((n) => flat(r.title).includes(flat(n))) && (!ep || new RegExp(`(?:^|[\\s\\[\\-_E第])0*${ep}(?:v\\d)?(?=$|[\\s\\]\\)._话話集])`, 'i').test(r.title));
const judged = (rs, names, ep) => rs.map((r) => ({ ...r, accuracy: sure(r, names, ep) ? 'medium' : 'low' }));

export default {
  async test(q = {}) { const r = await (q.fetch || fetch)(`${BASE}?page=1&pageSize=1`); return r.ok; },
  async single(q) { const ns = namesOf(q); const abs = q.absoluteEpisodeNumber && q.absoluteEpisodeNumber !== q.episode ? q.absoluteEpisodeNumber : 0; const rs = await many(q, [...ns.map((n) => `${n} ${pad(q.episode)}`), ...(abs && ns[0] ? [`${ns[0]} ${pad(abs)}`] : [])]); return rs.map((r) => ({ ...r, accuracy: sure(r, ns, q.episode) || (abs && sure(r, ns, abs)) ? 'medium' : 'low' })); },
  async batch(q) { const ns = namesOf(q); return judged((await many(q, ns, 2)).filter((r) => r.type === 'batch'), ns); },
  async movie(q) { const ns = namesOf(q); return judged(await many(q, ns), ns); },
};
