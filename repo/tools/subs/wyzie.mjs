// Wyzie Subs (sub.wyzie.io): films and series by IMDb id (or name), season and episode, every language asked at once;
// one search covers the sites it gathers (its own list can be narrowed: «opensubtitles,subdl», blank: all), and only
// hearing-impaired files are asked for when the app's search prefers SDH. Needs the user's own free key (sub.wyzie.io/redeem).
const BASE = 'https://sub.wyzie.io/search';
// (An answer read: a short reason for a refusal, a bot-check page or a page in place of data — never a raw throw.)
const botCheck = (text) => /just a moment|cf-chl|challenge-platform/i.test(String(text).slice(0, 4000));
const why = (r, text = '') => (botCheck(text) ? 'the site asks for a browser check' : r.status === 429 ? 'too many requests; try again later' : `HTTP ${r.status}`);
const keyError = (msg) => { const e = new Error(msg); e.code = 'key'; e.site = 'https://sub.wyzie.io/redeem'; return e; };
const lang2 = (s) => { const v = String(s || '').toLowerCase(); return /^[a-z]{2}$/.test(v) ? v : /^[a-z]{2}[-_]/.test(v) ? v.slice(0, 2) : undefined; };
export default {
  async search(q, ctx) {
    // (Off until the user enters their own key: without one it asks nothing and is not counted as failed.)
    const key = String(ctx.settings.apiKey || '').trim(); if (!key) return [];
    const p = new URLSearchParams();
    if (q.imdbId) p.set('id', q.imdbId.startsWith('tt') ? q.imdbId : `tt${q.imdbId}`); else if (q.title) p.set('query', q.title); else return [];
    if (q.kind !== 'movie') { if (q.season != null) p.set('season', String(q.season)); if (q.episode != null) p.set('episode', String(q.episode)); }
    const sources = String(ctx.settings.sources || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    p.set('source', sources.length ? sources.join(',') : 'all'); if (q.hi) p.set('hi', 'true'); if (q.languages.length) p.set('language', q.languages.join(',')); p.set('key', key);
    const r = await q.fetch(`${BASE}?${p}`, { headers: { Accept: 'application/json' } });
    if (r.status === 401 || r.status === 403) throw keyError('the API key was refused');
    // (Nothing found is a 404 with a message, not a failure.)
    if (r.status === 404 || r.status === 400) return [];
    const text = await r.text(); if (!r.ok || botCheck(text)) throw new Error(why(r, text));
    let arr; try { arr = JSON.parse(text); } catch { throw new Error('answered with a page, not data'); }
    if (!Array.isArray(arr)) return [];
    return arr.filter((s) => s && s.url).map((s) => ({
      title: s.release || s.fileName || s.media || s.display || 'subtitle', language: lang2(s.language) || lang2(s.display), site: 'Wyzie', url: s.url,
      hi: !!(s.isHearingImpaired || s.hi), downloads: typeof s.downloads === 'number' ? s.downloads : undefined, season: q.season, episode: q.episode,
      ...(s.source ? { note: String(s.source) } : {}),
    }));
  },
};
