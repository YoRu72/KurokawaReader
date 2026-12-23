#!/usr/bin/env node
// The Arabic titles the anime pages show under a show's name when the app is in Arabic: AniList's number → title, from
// one question to Wikidata (its statements are CC0). Run by hand before a release; no phone ever asks it.
//   node scripts/anime-ar-titles.mjs            asks, and writes apps/tools/src/anime/arTitles.json
//   node scripts/anime-ar-titles.mjs answer.json   the same from an answer saved before
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'tools', 'src', 'anime', 'arTitles.json');
// (P8729: the show's number on AniList.)
const QUERY = 'SELECT ?al ?ar WHERE { ?i wdt:P8729 ?al; rdfs:label ?ar. FILTER(LANG(?ar) = "ar") }';
/** The title without the encyclopedia's own «(anime 1999)»; none when it is Persian or Urdu, or half a Latin name. */
export function clean(raw) {
  // (An article's name is told apart from others of that name in brackets; a season or part in brackets is the title's.)
  const s = raw.normalize('NFC').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s*\((?!\s*(?:الموسم|الجزء|موسم|جزء))[^()]*(?:أنمي|انمي|مسلسل|فيلم|فلم|رواية|مانغا|سلسلة|أوفا|(?:19|20)\d\d)[^()]*\)\s*$/, '').replace(/\s+([:،؛!؟])/g, '$1').replace(/:(?=\S)/g, ': ').replace(/\s+/g, ' ').trim();
  if (/[پچژگکیےہھٹڈڑں]/.test(s)) return null; return /[\u0621-\u064a]/.test(s) && !/[a-z]{3}/.test(s) ? s : null;
}
export function table(answer, date) {
  const t = {}; for (const b of answer?.results?.bindings ?? []) { const id = Number(b.al?.value); const v = clean(b.ar?.value ?? ''); if (Number.isInteger(id) && id > 0 && v && !t[id]) t[id] = v; }
  return { from: 'Wikidata, CC0', date, t };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let answer; const saved = process.argv[2];
  if (saved) answer = JSON.parse(fs.readFileSync(saved, 'utf8'));
  else {
    const r = await fetch(`https://query.wikidata.org/sparql?${new URLSearchParams({ query: QUERY })}`, { headers: { accept: 'application/sparql-results+json', 'user-agent': 'KurokawaTools (title table, run by hand)' }, signal: AbortSignal.timeout(90000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`); answer = await r.json();
  }
  const v = table(answer, new Date().toISOString().slice(0, 10)); const n = Object.keys(v.t).length;
  // (A short answer — the service cut it off — must not replace a full table.)
  let had = 0; try { had = Object.keys(JSON.parse(fs.readFileSync(OUT, 'utf8')).t).length; } catch { /* the first time */ }
  if (n < 500 || n < had * 0.9) throw new Error(`only ${n} titles (the table has ${had}): not written`);
  fs.writeFileSync(OUT, `${JSON.stringify(v)}\n`); console.log(`${n} titles, ${fs.statSync(OUT).size} bytes`);
}
