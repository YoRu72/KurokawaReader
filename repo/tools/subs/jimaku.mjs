// Jimaku (jimaku.cc): Japanese (and some English) anime subtitles by AniList id; needs the user's free API key.
const BASE = 'https://jimaku.cc/api';
// (An answer read: a short reason for a refusal, a bot-check page or a page in place of data — never a raw throw.)
const botCheck = (text) => /just a moment|cf-chl|challenge-platform/i.test(String(text).slice(0, 4000));
const why = (r, text = '') => (botCheck(text) ? 'the site asks for a browser check' : r.status === 429 ? 'too many requests; try again later' : `HTTP ${r.status}`);
async function data(r) { const text = await r.text(); if (!r.ok || botCheck(text)) throw new Error(why(r, text)); try { return JSON.parse(text); } catch { throw new Error('answered with a page, not data'); } }
export default {
  async search(q, ctx) {
    if (!q.anilistId) return []; const key = ctx.settings.apiKey; if (!key) { const e = new Error('Jimaku needs an API key (free at jimaku.cc)'); e.code = 'key'; e.site = 'https://jimaku.cc/account'; throw e; }
    const h = { Authorization: key };
    const r = await q.fetch(`${BASE}/entries/search?anilist_id=${q.anilistId}`, { headers: h }); if (r.status === 401 || r.status === 403) { const e = new Error('the API key was refused'); e.code = 'key'; e.site = 'https://jimaku.cc/account'; throw e; }
    const out = [];
    const entries = await data(r); for (const e of Array.isArray(entries) ? entries.slice(0, 3) : []) {
      const rr = await q.fetch(`${BASE}/entries/${e.id}/files${(q.animeEpisode ?? q.episode) ? `?episode=${q.animeEpisode ?? q.episode}` : ""}`, { headers: h }); if (!rr.ok) continue;
      const files = await data(rr); for (const f of Array.isArray(files) ? files : []) out.push({ title: f.name, language: e.english_name && /\beng?\b|english/i.test(f.name) ? 'en' : 'ja', site: 'Jimaku', url: f.url, size: f.size, archive: /\.(zip|rar|7z)$/i.test(f.name) ? f.name.split('.').pop().toLowerCase() : undefined });
    }
    return out.filter((x) => !q.languages.length || q.languages.includes(x.language));
  },
};
