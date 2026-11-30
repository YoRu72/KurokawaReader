// SubDL (api.subdl.com): by IMDb id or name, season and episode; needs the user's free API key.
// (An answer read: a short reason for a refusal, a bot-check page or a page in place of data — never a raw throw.)
const botCheck = (text) => /just a moment|cf-chl|challenge-platform/i.test(String(text).slice(0, 4000));
const why = (r, text = '') => (botCheck(text) ? 'the site asks for a browser check' : r.status === 429 ? 'too many requests; try again later' : `HTTP ${r.status}`);
async function data(r) { const text = await r.text(); if (!r.ok || botCheck(text)) throw new Error(why(r, text)); try { return JSON.parse(text); } catch { throw new Error('answered with a page, not data'); } }
export default {
  async search(q, ctx) {
    const key = ctx.settings.apiKey; if (!key) { const e = new Error('SubDL needs an API key (free at subdl.com)'); e.code = 'key'; e.site = 'https://subdl.com/panel/api'; throw e; }
    const p = new URLSearchParams({ api_key: key, languages: q.languages.map((l) => l.toUpperCase()).join(','), subs_per_page: '30' });
    if (q.imdbId) p.set('imdb_id', q.imdbId); else p.set('film_name', q.title);
    if (q.kind !== 'movie') { p.set('type', 'tv'); if (q.season) p.set('season_number', String(q.season)); if (q.episode) p.set('episode_number', String(q.episode)); } else p.set('type', 'movie');
    const r = await q.fetch(`https://api.subdl.com/api/v1/subtitles?${p}`);
    if (r.status === 401 || r.status === 403) { const e = new Error('the API key was refused'); e.code = 'key'; e.site = 'https://subdl.com/panel/api'; throw e; }
    // (No match is `status: false` with an «error» saying so: nothing found, not a failure.)
    const j = await data(r); if (!j.status) { if (/can.?t find|not found|no (results|subtitles)/i.test(String(j.error || ''))) return []; throw new Error(String(j.error || 'unexpected answer').slice(0, 120)); }
    return (j.subtitles || []).map((s) => ({ title: s.release_name || s.name, language: (s.lang || s.language || '').toLowerCase().slice(0, 2) || undefined, url: `https://dl.subdl.com${s.url}`, site: 'SubDL', season: s.season, episode: s.episode, hi: !!s.hi, archive: 'zip' }));
  },
};
