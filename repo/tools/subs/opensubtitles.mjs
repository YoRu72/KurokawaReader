// OpenSubtitles: with the user's API key, the REST v1 API (by IMDb id — a show's parent id with season and
// episode — or text; each download link asked for when tapped). Without a key, opensubtitles.org's own JSON
// search (by IMDb id, season and episode, or text) with its zip downloads, so the source works out of the box.
// `byHash`: the subtitles made for one very file, asked by its fingerprint (`q.videoHash`, its size `q.videoSize`), as
// Harbor's opensubtitles.ts does (MIT); only an answer that says it was matched by it is given, marked `exact`.
const L = { zh: 'zh-CN', pt: 'pt-PT' };
// opensubtitles.org's three-letter language ids.
const L3 = { en: 'eng', ar: 'ara', ja: 'jpn', ko: 'kor', zh: 'chi', fr: 'fre', de: 'ger', es: 'spa', pt: 'por', it: 'ita', ru: 'rus', tr: 'tur', fa: 'per', id: 'ind', vi: 'vie', th: 'tha', nl: 'dut', pl: 'pol', sv: 'swe', he: 'heb', hi: 'hin', ms: 'may', el: 'ell', ro: 'rum', hu: 'hun', cs: 'cze', uk: 'ukr', bg: 'bul', hr: 'hrv', sr: 'scc', da: 'dan', fi: 'fin', no: 'nor', bn: 'ben', ur: 'urd' };
const UA = 'KurokawaTools v1';
const REST = 'https://rest.opensubtitles.org/search';
async function restList(q, path) {
  const r = await q.fetch(`${REST}/${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`OpenSubtitles: HTTP ${r.status}`);
  let j; try { j = await r.json(); } catch { throw new Error('OpenSubtitles answered with a page, not data'); }
  return Array.isArray(j) ? j : [];
}
// (Every language's answers; an error only when none came.)
async function perLanguage(q, one) {
  const got = await Promise.allSettled(q.languages.slice(0, 4).map(one));
  const ok = got.filter((x) => x.status === 'fulfilled').flatMap((x) => x.value);
  if (!ok.length && got.some((x) => x.status === 'rejected')) throw got.find((x) => x.status === 'rejected').reason;
  return ok;
}
const restRow = (s) => ({ title: (s.MovieReleaseName || s.SubFileName || '').trim() || s.SubFileName, note: s.SubFileName, language: (s.ISO639 || '').toLowerCase().slice(0, 2) || undefined, site: 'OpenSubtitles', hi: s.SubHearingImpaired === '1', ai: s.SubAutoTranslation === '1', downloads: Number(s.SubDownloadsCnt) || 0, page: s.SubtitlesLink, season: Number(s.SeriesSeason) || undefined, episode: Number(s.SeriesEpisode) || undefined, url: s.ZipDownloadLink, archive: 'zip' });
async function keyless(q) {
  // (One language per request: the search takes a single value per field.)
  const ok = await perLanguage(q, (lang) => {
    const seg = [];
    if (q.kind !== 'movie' && q.episode) seg.push(`episode-${q.episode}`);
    seg.push(q.imdbId ? `imdbid-${q.imdbId.replace(/^tt/, '')}` : `query-${encodeURIComponent(q.title.toLowerCase())}`);
    if (q.kind !== 'movie' && q.season) seg.push(`season-${q.season}`);
    seg.push(`sublanguageid-${L3[lang] || lang}`);
    return restList(q, seg.join('/'));
  });
  return ok.filter((s) => s.ZipDownloadLink).map(restRow);
}
async function keylessHash(q) {
  // (Its fields in alphabetical order, as this search wants them.)
  const ok = await perLanguage(q, (lang) => restList(q, [...(q.videoSize ? [`moviebytesize-${Math.round(q.videoSize)}`] : []), `moviehash-${q.videoHash}`, `sublanguageid-${L3[lang] || lang}`].join('/')));
  return ok.filter((s) => s.ZipDownloadLink && s.MatchedBy === 'moviehash').map((s) => { const id = Number(s.SeriesEpisode) ? s.SeriesIMDBParent : s.IDMovieImdb; return { ...restRow(s), exact: true, imdbId: Number(id) ? String(id) : undefined }; });
}
// (An answer read: a short reason for a refusal, a bot-check page or a page in place of data — never a raw throw.)
const botCheck = (text) => /just a moment|cf-chl|challenge-platform/i.test(String(text).slice(0, 4000));
const why = (r, text = '') => (botCheck(text) ? 'the site asks for a browser check' : r.status === 429 ? 'too many requests; try again later' : `HTTP ${r.status}`);
async function data(r) { const text = await r.text(); if (!r.ok || botCheck(text)) throw new Error(why(r, text)); try { return JSON.parse(text); } catch { throw new Error('answered with a page, not data'); } }
const withFile = (j) => (j.data || []).filter((d) => d.attributes?.files?.length);
const row = (d) => { const a = d.attributes; return { title: a.release || a.files[0].file_name, language: (a.language || '').toLowerCase().slice(0, 2), site: 'OpenSubtitles', hi: a.hearing_impaired, downloads: a.download_count, page: a.url, season: a.feature_details?.season_number, episode: a.feature_details?.episode_number, ai: a.ai_translated || a.machine_translated, resolve: { fileId: a.files[0].file_id } }; };
export default {
  async search(q, ctx) {
    const key = ctx.settings.apiKey; if (!key) return keyless(q);
    const headers = { 'Api-Key': key, 'User-Agent': UA, Accept: 'application/json' };
    const p = new URLSearchParams({ languages: q.languages.map((l) => L[l] || l).join(','), order_by: 'download_count', order_direction: 'desc' });
    if (q.imdbId) { const id = q.imdbId.replace(/^tt/, ''); if (q.kind === 'movie' || !q.episode) p.set('imdb_id', id); else p.set('parent_imdb_id', id); } else p.set('query', q.title);
    if (q.season) p.set('season_number', String(q.season)); if (q.episode) p.set('episode_number', String(q.episode));
    const r = await q.fetch(`https://api.opensubtitles.com/api/v1/subtitles?${p}`, { headers });
    // (A key refused or the API out of service: the keyless search instead of nothing.)
    if (!r.ok) { if (r.status === 401 || r.status === 403 || r.status >= 500) return keyless(q); throw new Error(`OpenSubtitles: ${why(r, await r.text())}`); }
    const j = await data(r);
    return withFile(j).map(row);
  },
  async byHash(q, ctx) {
    if (!/^[0-9a-f]{16}$/.test(q.videoHash || '')) return [];
    const key = ctx.settings.apiKey; if (!key) return keylessHash(q);
    const p = new URLSearchParams({ languages: q.languages.map((l) => L[l] || l).join(','), moviehash: q.videoHash });
    const r = await q.fetch(`https://api.opensubtitles.com/api/v1/subtitles?${p}`, { headers: { 'Api-Key': key, 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) { if (r.status === 401 || r.status === 403 || r.status >= 500) return keylessHash(q); throw new Error(`OpenSubtitles: ${why(r, await r.text())}`); }
    const j = await data(r);
    return withFile(j).filter((d) => d.attributes.moviehash_match === true).map((d) => { const f = d.attributes.feature_details; const id = f?.parent_imdb_id || f?.imdb_id; return { ...row(d), exact: true, imdbId: id ? String(id) : undefined }; });
  },
  /** The direct link of one result (OpenSubtitles hands it out per download). */
  async resolve(res, q, ctx) {
    const r = await q.fetch('https://api.opensubtitles.com/api/v1/download', { method: 'POST', headers: { 'Api-Key': ctx.settings.apiKey, 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ file_id: res.resolve.fileId }) });
    const j = await data(r); if (!j.link) throw new Error(j.message || 'no link'); return { url: j.link, name: j.file_name };
  },
};
