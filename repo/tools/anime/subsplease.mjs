// SubsPlease (subsplease.org): the English-subtitled releases of the season's simulcasts, by its JSON search — the
// Hayase source interface (single / batch). Each episode comes in 1080p, 720p and 480p with its magnet (the file's
// real name, its size, trackers). SubsPlease names a later season «Show S2» or keeps counting from the first season
// («Show - 59»), so the season's form and the number from the first season are both asked; its search answers the
// latest 30 of a show, so the episode's number goes into the search.
const API = 'https://subsplease.org/api/';
const pad = (n) => String(n).padStart(2, '0');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SEASON = /\s*(?:[:\-–]\s*)?(?:\b(\d{1,2})(?:st|nd|rd|th)\s+season\b|\bseason\s*(\d{1,2})\b|\bs(\d{1,2})\b(?!\s*e\d))\s*/i;
const seasonOf = (n) => { const m = SEASON.exec(n); const s = m ? Number(m[1] || m[2] || m[3]) : 0; return s ? { base: n.replace(m[0], ' ').replace(/\s+/g, ' ').trim(), season: s } : { base: n.trim(), season: 1 }; };
const latin = (s) => /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(s);
const key = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const namesOf = (q) => (q.query ? [q.query] : (q.titles || []).filter(latin).slice(0, 2));
function hexOf(h) {
  if (/^[a-f0-9]{40}$/i.test(h)) return h.toLowerCase();
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0, out = '';
  for (const ch of h.toUpperCase()) { const v = A.indexOf(ch); if (v < 0) return ''; val = (val << 5) | v; bits += 5; if (bits >= 8) { out += ((val >>> (bits - 8)) & 255).toString(16).padStart(2, '0'); bits -= 8; } }
  return out.length === 40 ? out : '';
}

async function search(q, s) {
  const url = `${API}?${new URLSearchParams({ f: 'search', tz: 'UTC', s })}`; let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await q.fetch(url, { headers: { Accept: 'application/json' } });
      if (r.ok) {
        // (Served as a web page's type, but JSON: an object keyed by «Show - 05», or an empty list for nothing.)
        let j; try { j = JSON.parse(await r.text()); } catch { throw Object.assign(new Error('SubsPlease answered with a web page instead of results (it may be checking visitors); try again later'), { final: true }); }
        if (Array.isArray(j)) return [];
        if (!j || typeof j !== 'object') throw Object.assign(new Error('SubsPlease answered in a form this source does not know; the source needs an update'), { final: true });
        return Object.values(j).filter((e) => e && typeof e.show === 'string' && Array.isArray(e.downloads));
      }
      last = new Error(r.status === 429 ? 'SubsPlease is limiting requests right now; try again in a minute' : `SubsPlease answered HTTP ${r.status}`); if (r.status !== 429 && r.status < 500) break;
    } catch (e) { if (e.final) throw e; last = new Error(`SubsPlease could not be reached (${e?.message || e})`); }
    await sleep(1500);
  }
  throw last;
}
/** An entry's releases (one per resolution), each with the name its file really has. */
function releases(e, batch) {
  const out = [];
  for (const d of e.downloads) {
    const m = typeof d?.magnet === 'string' && /btih:([a-z0-9]{32,40})/i.exec(d.magnet); const hash = m && hexOf(m[1]); if (!hash) continue;
    const p = new URLSearchParams(d.magnet.slice(d.magnet.indexOf('?') + 1));
    const title = p.get('dn') || `[SubsPlease] ${e.show} - ${e.episode} (${d.res}p)`;
    out.push({ title, link: d.magnet, hash, size: Number(p.get('xl')) || 0, seeders: 0, leechers: 0, downloads: 0, date: e.release_date ? new Date(e.release_date) : undefined, accuracy: 'medium', resolution: /^\d+$/.test(String(d.res)) ? `${d.res}p` : undefined, group: 'SubsPlease', ...(batch ? { type: 'batch' } : { episode: Number(e.episode) }) });
  }
  return out;
}
const isRange = (ep) => /^\d+\s*-\s*\d+$/.test(String(ep).trim());
// (The entry is this show's: its name, with the season SubsPlease writes as «S2», is one of the show's names.)
// (Asked by the number from the first season, the show's first name is the answer: «Kusuriya no Hitorigoto - 59».)
const ours = (e, names, counted = false) => { const k = key(e.show); return names.some((n) => { const s = seasonOf(n); return k === key(n) || k === key(s.base) + (s.season > 1 && !counted ? `s${s.season}` : ''); }); };

export default {
  async test(q = {}) { const r = await (q.fetch || fetch)(`${API}?f=schedule&tz=UTC`); return r.ok; },
  async single(q) {
    const names = namesOf(q); if (!names.length) return [];
    const ep = q.episode; const abs = q.absoluteEpisodeNumber && q.absoluteEpisodeNumber !== ep ? q.absoluteEpisodeNumber : 0;
    // (Asked in turn, the first answer kept: the season's own name, then the name with the number from the first season.)
    const tries = [];
    for (const n of names) { const s = seasonOf(n); tries.push([`${s.season > 1 ? `${s.base} S${s.season}` : s.base} ${pad(ep)}`, ep, false]); if (abs) tries.push([`${s.base} ${pad(abs)}`, abs, true]); }
    let failed = null;
    for (const [s, want, counted] of tries) {
      let es; try { es = await search(q, s); } catch (e) { failed ??= e; continue; }
      const hit = es.filter((e) => !isRange(e.episode) && Number(e.episode) === want && (q.query || ours(e, names, counted)));
      if (hit.length) return hit.flatMap((e) => releases(e, false));
    }
    if (failed) throw failed;
    return [];
  },
  async batch(q) {
    const names = namesOf(q); if (!names.length) return [];
    let failed = null;
    for (const n of names) {
      const s = seasonOf(n); let es; try { es = await search(q, s.season > 1 ? `${s.base} S${s.season}` : s.base); } catch (e) { failed ??= e; continue; }
      const hit = es.filter((e) => isRange(e.episode) && (q.query || ours(e, names)));
      if (hit.length) return hit.flatMap((e) => releases(e, true));
    }
    if (failed) throw failed;
    return [];
  },
  // (SubsPlease releases series, not films.)
  async movie() { return []; },
};
