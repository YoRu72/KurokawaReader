// A made-up AniList for the drive: an account that is nobody's and its manga list, answered as graphql.anilist.co answers.
// The app's questions are led here inside its own page (`lead`), so AniList itself is never asked and never written; a
// change that is sent is counted and refused. mangasite.mjs serves it at /anilist, mangaload.mjs fills it.
import { plain } from './mangasite.mjs';

export const ME = { id: 990000000, name: 'made-up-reader', scoreFormat: 'POINT_100' }, KEY = 'made-up';
/** The number a plain work has there; of ten, one has none. */
export const numbered = (i) => i % 10 !== 0; const FIRST = 990000000;
export const numberOf = (i) => FIRST + i;

const date = (year) => ({ year, month: 1 + (year % 12), day: 1 + (year % 28) });
/** A work as a list's entry has it: everything a card is made of. */
export function media(id, at = '') {
  const i = id - FIRST, w = plain(i);
  return { id, idMal: null, title: { romaji: w.title, english: w.title, native: null, userPreferred: w.title }, synonyms: [`${w.title} Again`, `The ${w.title}`], coverImage: { large: `${at}/cover/${w.slug}.png`, extraLarge: `${at}/cover/${w.slug}.png` }, bannerImage: null, format: 'MANGA', status: 'RELEASING', chapters: null, volumes: null, countryOfOrigin: 'JP', startDate: date(2000 + (i % 25)), endDate: { year: null, month: null, day: null }, genres: ['Action', 'Drama'], averageScore: 60 + (i % 30), popularity: 1000 + i, isAdult: false, siteUrl: `${at}/read/${w.slug}`,
    tags: ['Travel', 'School', 'Food', 'Music', 'Sea', 'Letters', 'Work', 'Winter'].map((name, k) => ({ name, rank: 90 - 5 * k })), staff: { edges: [{ role: 'Story & Art', node: { id: 990100000 + (i % 700), name: { full: `A. Writer ${i % 700}`, native: null, alternative: [] } } }] }, description: `A made-up story, the ${i}th of them.`, relations: { edges: [] } };
}
const STATES = ['CURRENT', 'PLANNING', 'COMPLETED', 'PAUSED'];
const entry = (id, now) => { const i = id - FIRST, status = STATES[i % 4]; return { id: 991000000 + i, status, progress: status === 'PLANNING' ? 0 : 1 + (i % 30), progressVolumes: 0, score: 0, repeat: 0, notes: null, private: false, startedAt: { year: null, month: null, day: null }, completedAt: { year: null, month: null, day: null }, updatedAt: Math.floor(now / 1000) - i * 3600 }; };

/** An account whose list holds `on` works out of the `n` of a library: of those that have a number, the first ones. */
export function account(n, on, now = Date.now()) { const l = []; for (let i = 1; i <= n && l.length < on; i++) if (numbered(i)) l.push(numberOf(i)); return { works: n, on: new Set(l), now, reads: 0, lists: 0, writes: 0 }; }

/** The fields asked for at the top of a question, each with its own words: [the name it is answered by, what it is, the text]. */
export function fields(query) {
  const out = []; let i = query.indexOf('{') + 1;
  while (i > 0 && i < query.length) {
    const m = /^[\s,]*(\w+)\s*(?::\s*(\w+))?\s*/.exec(query.slice(i)); if (!m) break; const from = i; i += m[0].length; let deep = 0;
    // (Its arguments, then what is asked of it: to the end of its braces, or to its end when it has none.)
    if (query[i] === '(') { do { if (query[i] === '(') deep++; if (query[i] === ')') deep--; i++; } while (deep && i < query.length); while (/\s/.test(query[i] ?? '')) i++; }
    if (query[i] === '{') { do { if (query[i] === '{') deep++; if (query[i] === '}') deep--; i++; } while (deep && i < query.length); } out.push([m[1], m[2] ?? m[1], query.slice(from, i)]);
  }
  return out;
}
/** What it answers: { data }, or { errors } to a change. `at`: where its pictures are. */
export function answer({ query = '', variables: v = {} }, al, at = '') {
  if (/^\s*mutation/.test(query)) { al.writes++; return { errors: [{ message: 'The made-up AniList takes no change', status: 400 }], data: null }; }
  const mine = (m, text) => (/\bmediaListEntry\b/.test(text) ? { ...m, mediaListEntry: al.on.has(m.id) ? entry(m.id, al.now) : null } : m), known = (id) => id > FIRST && id <= FIRST + al.works && numbered(id - FIRST), data = {}; al.reads++;
  for (const [name, what, text] of fields(query)) {
    if (what === 'Viewer') data[name] = ME;
    else if (what === 'MediaListCollection') { const manga = !/\btype:\s*ANIME\b/.test(text); if (manga) al.lists++; data[name] = { lists: !manga ? [] : STATES.map((s) => ({ name: s, entries: [...al.on].map((id) => ({ ...entry(id, al.now), media: media(id, at) })).filter((e) => e.status === s) })) }; }
    else if (what === 'Page' || what === 'Media') {
      const id = /\bid(?:_in)?:\s*\$(\w+)/.exec(text)?.[1], q = /\bsearch:\s*\$(\w+)/.exec(text)?.[1], no = q && /\bplain story (\d{3,4})\b/i.exec(String(v[q] ?? ''))?.[1];
      const ids = id ? [v[id]].flat().filter(known) : q ? [numberOf(+(no ?? 0))].filter(known) : /\bidMal/.test(text) ? [] : Array.from({ length: 20 }, (_, i) => numberOf(i + 1)).filter(known), l = ids.map((x) => mine(media(x, at), text));
      data[name] = what === 'Media' ? l[0] ?? null : { pageInfo: { hasNextPage: false }, ...(/\bmedia\s*\(/.test(text) ? { media: l } : {}), ...(/\bstaff\s*\((?:search|id)/.test(text) ? { staff: [] } : {}) };
    } else data[name] = null;
  }
  return { data };
}
/** Run in the app's page: from here on whatever it asks AniList goes to `to`, by the same way as before (the phone's own client, or the page's). */
export function lead(to) {
  const ours = (u) => /^https:\/\/graphql\.anilist\.co(\/|$)/.test(String(u)), all = window.Capacitor?.Plugins, P = all?.KurokawaTools; if (window.__led) return !!P?.httpRequest; window.__led = true;
  const f = window.fetch.bind(window); window.fetch = (u, o) => f(ours(u?.url ?? u) ? to : u, o); if (!P?.httpRequest) return false;
  // (The bridge makes the plugin a plain object, or one that hands out every function anew: that one is stood in for.)
  const was = P.httpRequest.bind(P), led = (o) => was(ours(o?.url) ? { ...o, url: to } : o); P.httpRequest = led; if (P.httpRequest !== led) all.KurokawaTools = new Proxy({}, { get: (_, k) => (k === 'httpRequest' ? led : P[k]) }); return all.KurokawaTools.httpRequest === led;
}
