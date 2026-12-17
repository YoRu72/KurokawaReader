// The app's own subtitle sources (repo/tools/subs/*.mjs) looked at once each: ONE ordinary request per source,
// with a fixed harmless query, and a table of what came back — source, HTTP status or reason, result count. Sources
// that need the user's key are listed as «needs a key» and not asked. A source being down is the result, not a
// failure: this always exits 0. Run by hand: node scripts/subs-health.mjs (or the «Subtitle sources health» workflow).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const UA = 'KurokawaTools v1';
const count = (re) => (text) => (text.match(re) || []).length;
const arr = (pick) => (text) => { const j = JSON.parse(text); const v = pick(j); return Array.isArray(v) ? v.length : 0; };
// (The same address each module asks first, for a well-known film or show.)
const PROBES = {
  'subs-opensubtitles': { url: 'https://rest.opensubtitles.org/search/imdbid-0111161/sublanguageid-eng', headers: { 'User-Agent': UA, Accept: 'application/json' }, n: arr((j) => j) },
  'subs-subsource': { url: 'https://api.subsource.net/v1/movie/search', method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query: 'The Shawshank Redemption', includeSeasons: true, limit: 15 }), n: arr((j) => j.results) },
  'subs-gestdown': { url: 'https://api.gestdown.info/shows/search/Friends', n: arr((j) => j.shows) },
  'subs-podnapisi': { url: 'https://www.podnapisi.net/subtitles/search/advanced?keywords=The+Shawshank+Redemption&language=en&movie_type=movie', headers: { Accept: 'application/json' }, n: arr((j) => j.data) },
  'subs-subf2m': { url: 'https://subf2m.co/subtitles/searchbytitle?query=tt0111161&l=', n: count(/<div class="title">/g) },
  'subs-animetosho': { url: 'https://feed.animetosho.org/json?q=One+Piece&qx=1', n: arr((j) => j) },
  'subs-yify': { url: 'https://yifysubtitles.ch/movie-imdb/tt0111161', n: count(/href="\/subtitles\//g) },
  'subs-subdl': { key: true },
  'subs-jimaku': { key: true },
  'subs-wyzie': { key: true },
};
const botCheck = (text) => /just a moment|cf-chl|challenge-platform/i.test(text.slice(0, 4000));

async function probe(p) {
  if (p.key) return { status: 'needs a key', n: '' };
  if (!p.url) return { status: 'no probe', n: '' };
  try {
    const r = await fetch(p.url, { method: p.method ?? 'GET', headers: { 'User-Agent': UA, ...p.headers }, body: p.body, signal: AbortSignal.timeout(20000) });
    const text = await r.text();
    if (botCheck(text)) return { status: `${r.status} browser check`, n: '' };
    if (!r.ok) return { status: r.status === 429 ? '429 too many requests' : `HTTP ${r.status}`, n: '' };
    try { return { status: `${r.status} ok`, n: String(p.n(text)) }; } catch { return { status: `${r.status} not data`, n: '' }; }
  } catch (e) { return { status: e?.name === 'TimeoutError' ? 'timed out' : String(e?.cause?.code || e?.message || e).slice(0, 60), n: '' }; }
}

const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'repo', 'tools', 'index.json'), 'utf8'));
const sources = index.addons.filter((a) => a.kind === 'subtitle-source' && a.module);
const rows = [];
for (const a of sources) rows.push({ source: a.name, ...(await probe(PROBES[a.id] ?? {})) });  // (one at a time)
const w = [Math.max(6, ...rows.map((r) => r.source.length)), Math.max(6, ...rows.map((r) => r.status.length))];
console.log(`${'source'.padEnd(w[0])}  ${'status'.padEnd(w[1])}  results`);
for (const r of rows) console.log(`${r.source.padEnd(w[0])}  ${r.status.padEnd(w[1])}  ${r.n}`);
if (process.env.GITHUB_STEP_SUMMARY) { try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `| source | status | results |\n|---|---|---|\n${rows.map((r) => `| ${r.source} | ${r.status} | ${r.n} |`).join('\n')}\n`); } catch { /* no summary */ } }
process.exit(0);
