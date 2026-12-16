// Nyaa for anime episodes (the Hayase source interface: single / batch / movie (query, options)), through its RSS feed.
// Every way releases name the episode is asked in ONE request — Nyaa's «|» between groups of plain words (a quoted
// phrase inside a group makes Nyaa answer nothing) —: the show's romaji and English names (and a synonym in the
// reader's script), «Title - 05», «S02E05», «S2 - 05», «2nd Season - 05», the number counted from the first season.
// The feed holds the best 75 by seeders and ignores paging, so the query is kept narrow instead. Each release's
// episode, resolution and group are read from its name; a batch is told by its name, and only batches answer a batch.
// An uploader set in the settings narrows every search to that account's releases (a release group one trusts).
const TR = ['http://nyaa.tracker.wf:7777/announce', 'udp://open.stealth.si:80/announce', 'udp://tracker.opentrackr.org:1337/announce', 'udp://exodus.desync.com:6969/announce', 'udp://tracker.torrent.eu.org:451/announce'].map((x) => `&tr=${encodeURIComponent(x)}`).join('');
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
const text = (xml, tag) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml); return m ? unent(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')).trim() : ''; };
const toBytes = (s) => { const m = /([\d.]+)\s*(KiB|MiB|GiB|TiB|B)/i.exec(s); if (!m) return 0; return Math.round(Number(m[1]) * { b: 1, kib: 1024, mib: 1048576, gib: 1073741824, tib: 1099511627776 }[m[2].toLowerCase()]); };
const pad = (n) => String(n).padStart(2, '0');
const ord = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/* ---------- names ---------- */
// (A show's season as its name says it — «2nd Season», «Season 2», «S2» —, and the name without it; a bare number at
// the end is part of many names — «Kaiju No. 8» — and stays.)
const SEASON = /\s*(?:[:\-–]\s*)?(?:\b(\d{1,2})(?:st|nd|rd|th)\s+season\b|\bseason\s*(\d{1,2})\b|\bs(\d{1,2})\b(?!\s*e\d))\s*/i;
export function seasonOf(name) { const m = SEASON.exec(name); const n = m ? Number(m[1] || m[2] || m[3]) : 0; if (!m || !n) return { base: name.trim(), season: 1 }; return { base: (name.slice(0, m.index) + ' ' + name.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(), season: n || 1 }; }
// (The words of a name as Nyaa matches them: a word with an apostrophe — «Journey's», spelt «Journeys» by many — is
// left out rather than split; operators and punctuation go; seven words are plenty to tell a show.)
export const words = (s, max = 7) => s.normalize('NFKC').replace(/\S*['’`ʼ]\S*/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase().split(' ').filter(Boolean).slice(0, max).join(' ');
const SCRIPT = { ar: /\p{Script=Arabic}/u, ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u, ko: /\p{Script=Hangul}/u, zh: /\p{Script=Han}/u };
const latin = (s) => /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s);
/** The names asked: a typed one alone; else the romaji and English names and one more Latin synonym, and a synonym
 *  in the script of each subtitle language the reader chose (an Arabic name for an Arabic reader). */
export function namesOf(q) {
  if (q.query) return [q.query];
  const ts = (q.titles || []).filter(Boolean); const out = ts.filter(latin).slice(0, 3);
  for (const l of q.subLangs || []) { const re = SCRIPT[l]; const n = re && ts.find((t) => re.test(t) && !out.includes(t)); if (n) out.push(n); }
  return out.length ? out : ts.slice(0, 1);
}

/* ---------- a release's name read ---------- */
const RANGE = /(?:^|[\s\[(_-])(?:ep?|vol\.?\s*)?(\d{1,4})\s*(?:-|~|～|to)\s*(?:ep?)?(\d{1,4})(?=$|[\s\])_.+])/i;
/** What a release name tells: its episode, its season, a range or a whole-season word (a batch), resolution, group. */
export function look(title) {
  const t = title.replace(/_/g, ' ').replace(/\[[0-9a-f]{8}\]/gi, ' ');
  const se = /\bS(\d{1,2})\s?E(\d{1,4})(?:v\d)?\b/i.exec(t);
  const ser = /\bS\d{1,2}E(\d{1,4})\s*(?:-|~)\s*(?:S\d{1,2})?E?(\d{1,4})\b/i.exec(t); const r = ser || RANGE.exec(t); const range = r && Number(r[2]) > Number(r[1]) && !(Number(r[1]) >= 1900 && Number(r[2]) >= 1900) && !/^(?:264|265)$/.test(r[2]) ? [Number(r[1]), Number(r[2])] : null;
  const dash = /\s[-–]\s(\d{1,4})(?:v\d)?(?=$|[\s\[(.])/.exec(t); const ew = /\b(?:EP?|Episode)\s?(\d{1,4})(?:v\d)?\b/i.exec(t) || /\[(\d{1,4})(?:v\d)?\]/.exec(t);
  const sm = /\bS(\d{1,2})(?!\d)|\b(\d{1,2})(?:st|nd|rd|th)\s+Season\b|\bSeason\s*(\d{1,2})\b/i.exec(t);
  const season = se ? Number(se[1]) : sm ? Number(sm[1] || sm[2] || sm[3]) : undefined;
  const year = (m) => m && m[1].length === 4 && +m[1] >= 1950 && +m[1] <= 2099;  // («[2025]», « - 2023»: a year, not an episode)
  const episode = range ? undefined : se ? Number(se[2]) : dash && !year(dash) ? Number(dash[1]) : ew && !year(ew) ? Number(ew[1]) : undefined;
  const multiSeason = /\bS\d{1,2}\s*[-~+&]\s*S\d{1,2}\b|\bSeasons?\s*\d+\s*[-~+&,]\s*\d+/i.test(t);
  const batch = !!range || multiSeason || /\b(batch|complete|全集|合集|BD-?BOX|Vol\.?\s*\d+\s*-\s*\d+)\b/i.test(t) || (season !== undefined && episode === undefined && !/\b(?:movie|film|ova|special)\b/i.test(t));
  return { episode, range, season, multiSeason, batch, resolution: /\b(2160p|1080p|720p|540p|480p|4k)\b/i.exec(t)?.[1]?.toLowerCase(), group: /^\s*\[([^\]]+)\]/.exec(title)?.[1]?.trim() };
}

/* ---------- the feed ---------- */
const plain = (r) => (r.status === 429 ? 'Nyaa is limiting requests right now (too many); try again in a minute' : `Nyaa answered HTTP ${r.status}`);
// (Asked once more, after a short pause, when Nyaa is busy, failing or unreachable; a web page in place of the feed is
// said in words — a check for visitors, or a mirror address that is not a Nyaa site.)
async function rss(fetch, base, q, cat, filter, user) {
  const url = `${base}/?page=rss&q=${encodeURIComponent(q)}&c=${cat}&f=${filter}${user ? `&u=${encodeURIComponent(user)}` : ''}&s=seeders&o=desc`;
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) { const body = await r.text(); if (!/<rss[\s>]|<channel[\s>]/.test(body)) throw Object.assign(new Error(`Nyaa (${base}) answered with a web page instead of its feed — a check for visitors, or the address is not a Nyaa site`), { final: true }); return parse(body); }
      last = new Error(plain(r)); if (r.status !== 429 && r.status < 500) break;
      const wait = Number(r.headers?.get?.('retry-after')); await sleep(Math.min(4000, wait > 0 ? wait * 1000 : 1500));
    } catch (e) { if (e.final) throw e; last = new Error(`Nyaa could not be reached (${e?.message || e}); the site may be blocked on this network — a mirror can be set in this source's settings`); if (i === 0) await sleep(1500); }
  }
  throw last;
}
function parse(xml) {
  return xml.split('<item>').slice(1).map((it) => {
    const title = text(it, 'title'); const hash = text(it, 'nyaa:infoHash').toLowerCase(); const l = look(title);
    return { title, link: `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(title)}${TR}`, hash, size: toBytes(text(it, 'nyaa:size')), seeders: Number(text(it, 'nyaa:seeders')) || 0, leechers: Number(text(it, 'nyaa:leechers')) || 0, downloads: Number(text(it, 'nyaa:downloads')) || 0, date: new Date(text(it, 'pubDate')), accuracy: 'low', episode: l.episode, resolution: l.resolution, group: l.group, trusted: text(it, 'nyaa:trusted') === 'Yes', remake: text(it, 'nyaa:remake') === 'Yes', _look: l };
  }).filter((x) => /^[a-f0-9]{40}$/.test(x.hash));
}
/** The section asked: the setting, or — on «auto» — English-translated for a reader of English subtitles only, every
 *  anime section otherwise (Arabic, French… releases are in «non-English-translated», raws in «raw»). */
export function categoryOf(o, q) { const c = String(o.category || 'auto'); if (c !== 'auto') return c; const ls = (q.subLangs || []).filter(Boolean); return !ls.length || ls.every((l) => l === 'en') ? '1_2' : '1_0'; }
async function ask(q, o, groups) {
  const base = String(o.domain || 'https://nyaa.si').trim().replace(/\/+$/, '');
  const kw = words(String(o.keyword || ''));
  const gs = [...new Set(groups.map((g) => words(g, 12)).filter(Boolean).map((g) => (kw ? `${g} ${kw}` : g)))].slice(0, 14);
  if (!gs.length) return [];
  const rows = await rss(q.fetch, base, gs.length > 1 ? gs.map((g) => `(${g})`).join('|') : gs[0], categoryOf(o, q), String(o.filter ?? '0'), String(o.uploader || '').trim());
  const seen = new Set(); return rows.filter((r) => !seen.has(r.hash) && seen.add(r.hash));
}
// (Every word of the name is in the release's — not as one run: «words» leaves out «Journey's», which a release spells
// «Journeys» or «Journey`s» between the others.)
const named = (r, names) => { const t = new Set(r.title.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u)); return names.some((n) => { const w = words(seasonOf(n).base); return w && w.split(' ').every((x) => t.has(x)); }); };
const done = (rs) => rs.map(({ _look, ...r }) => r).sort((a, b) => b.seeders - a.seeders);

export default {
  async test(q = {}, o = {}) { const r = await (q.fetch || fetch)(`${String(o.domain || 'https://nyaa.si').replace(/\/+$/, '')}/?page=rss`); return r.ok; },
  async single(q, o = {}) {
    const names = namesOf(q); const ep = q.episode; const abs = q.absoluteEpisodeNumber && q.absoluteEpisodeNumber !== ep ? q.absoluteEpisodeNumber : 0;
    const groups = [];
    // (Nyaa does not always find «S01E05» by «05»: each form is asked.)
    for (const name of names) {
      const s = seasonOf(name); const n = words(name); const base = words(s.base); const e = pad(ep);
      if (s.season > 1) groups.push(`${n} ${e}`, `${base} s${pad(s.season)}e${e}`, `${base} s${s.season} ${e}`, `${base} season ${s.season} ${e}`, `${base} ${ord(s.season)} season ${e}`);
      else groups.push(`${n} ${e}`, ...(ep < 100 ? [`${n} s01e${e}`] : []));
      if (abs) groups.push(`${base} ${pad(abs)}`);
    }
    const rows = await ask(q, o, groups);
    for (const r of rows) if (named(r, names) && (r._look.episode === ep || (abs && r._look.episode === abs))) r.accuracy = 'medium';
    return done(rows.map((r) => (r._look.batch ? { ...r, type: 'batch' } : r)));
  },
  async batch(q, o = {}) {
    const names = namesOf(q); const groups = []; let season = 1;
    for (const name of names) {
      const s = seasonOf(name); season = Math.max(season, s.season); const n = words(name);
      // («Season 2» as two loose words would match every later season's «Season 3 … 2.0»: the packs' own words instead.)
      groups.push(`${n} batch`, `${n} complete`, `${n} bd`, `${words(s.base)} s${pad(s.season)}`);
      if (q.episodeCount > 1) groups.push(`${n} 01 ${pad(q.episodeCount)}`);
    }
    const rows = await ask(q, o, groups);
    // (Only what is a batch, and of this season: a single episode, or another season's pack, is not an answer.)
    const fits = rows.filter((r) => r._look.batch && (r._look.season === undefined || r._look.multiSeason || r._look.season === season || !!q.query));
    for (const r of fits) if (named(r, names)) r.accuracy = 'medium';
    return done(fits.map((r) => ({ ...r, type: 'batch' })));
  },
  async movie(q, o = {}) { const names = namesOf(q); const rows = await ask(q, o, names.map((n) => words(n))); for (const r of rows) if (named(r, names)) r.accuracy = 'medium'; return done(rows); },
};
