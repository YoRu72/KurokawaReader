// Subtitles from the manifest add-ons the user installed (Settings → Anime) that serve the `subtitles` resource:
// one request per add-on, to its own address only — the title's id, and the video's name, size and fingerprint when known —
// with nothing else sent (no key, no cookie). Each answer's items are direct links; an answer that is not the
// expected shape is no results, not an error.
import { providers, type ProviderEntry } from '../anime/providers';
import { request } from '../http';
import { siteFault } from '../siteFault';
import { noteHealth } from '../anime/addonHealth';
import type { SubQuery, SubResult } from './search';

/** The prefix of these sources' ids beside the installed ones (`manifest:<provider id>`). */
export const MANIFEST = 'manifest:';
export const servesSubs = (p: ProviderEntry): boolean => p.format === 'stremio' && !!p.serves?.includes('subtitles');
export async function manifestSubSources(): Promise<ProviderEntry[]> { return (await providers()).filter((p) => p.enabled && servesSubs(p)); }

// (Languages as two-letter codes, the ones the app uses: from three-letter codes and English names.)
const LANGS: Record<string, string[]> = {
  en: ['eng', 'english'], ar: ['ara', 'arabic'], ja: ['jpn', 'jap', 'japanese'], ko: ['kor', 'korean'], zh: ['chi', 'zho', 'chs', 'cht', 'ze', 'chinese'], fr: ['fre', 'fra', 'french'], de: ['ger', 'deu', 'german'],
  es: ['spa', 'spn', 'ea', 'spanish'], pt: ['por', 'pob', 'pb', 'portuguese'], it: ['ita', 'italian'], ru: ['rus', 'russian'], tr: ['tur', 'turkish'], fa: ['per', 'fas', 'persian', 'farsi'], id: ['ind', 'indonesian'],
  vi: ['vie', 'vietnamese'], th: ['tha', 'thai'], nl: ['dut', 'nld', 'dutch'], pl: ['pol', 'polish'], sv: ['swe', 'swedish'], he: ['heb', 'hebrew'], hi: ['hin', 'hindi'], ms: ['may', 'msa', 'malay'],
  el: ['gre', 'ell', 'greek'], ro: ['rum', 'ron', 'romanian'], hu: ['hun', 'hungarian'], cs: ['cze', 'ces', 'czech'], uk: ['ukr', 'ukrainian'], bg: ['bul', 'bulgarian'], hr: ['hrv', 'croatian'],
  sr: ['srp', 'scc', 'serbian'], da: ['dan', 'danish'], fi: ['fin', 'finnish'], no: ['nor', 'nob', 'nno', 'norwegian'], bn: ['ben', 'bengali'], ur: ['urd', 'urdu'],
};
const BY = new Map(Object.entries(LANGS).flatMap(([k, v]) => [[k, k], ...v.map((x) => [x, k] as [string, string])]));
export function langCode(s: unknown): string | undefined {
  const x = String(s ?? '').trim().toLowerCase(); if (!x) return undefined;
  const hit = BY.get(x) ?? BY.get(x.split(/[\s(]/)[0]); if (hit) return hit;
  const m = /^([a-z]{2,3})[-_]/.exec(x); if (m) return BY.get(m[1]) ?? (m[1].length === 2 ? m[1] : undefined);
  return /^[a-z]{2}$/.test(x) ? x : undefined;
}

/** The request for a query, or null when this add-on does not serve the title (its types or id prefixes). */
export function subtitlesUrl(p: ProviderEntry, q: SubQuery): string | null {
  const prefixes = p.subtitles?.idPrefixes ?? (p.media ?? '').split(',').filter(Boolean);
  const takes = (id: string) => !prefixes.length || prefixes.some((x) => id.startsWith(x));
  const movie = q.kind === 'movie'; const animeEp = q.animeEpisode ?? q.episode;
  const type = movie ? 'movie' : 'series'; let id: string | null = null;
  if (q.kitsuId && prefixes.includes('kitsu') && (movie || animeEp)) id = `kitsu:${q.kitsuId}${movie ? '' : `:${animeEp}`}`;
  else if (q.imdbId && /^tt\d+$/.test(q.imdbId) && takes(q.imdbId) && (movie || q.episode)) id = movie ? q.imdbId : `${q.imdbId}:${q.season ?? 1}:${q.episode}`;
  if (!id || (p.subtitles?.types?.length && !p.subtitles.types.includes(type))) return null;
  const extra = [q.fileName ? `filename=${encodeURIComponent(q.fileName)}` : '', q.videoSize ? `videoSize=${Math.round(q.videoSize)}` : '', q.videoHash ? `videoHash=${q.videoHash}` : ''].filter(Boolean).join('&');
  let base: URL; try { base = new URL(p.code); } catch { return null; }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return null;
  const u = `${p.code.replace(/\/+$/, '')}/subtitles/${type}/${id}${extra ? `/${extra}` : ''}.json${p.query ?? ''}`;
  return new URL(u).origin === base.origin ? u : null;
}

type Item = { id?: unknown; url?: unknown; lang?: unknown };
/** One add-on asked; its items as results (an HTTP error is thrown — the page says it beside the add-on's name). */
export async function searchManifest(p: ProviderEntry, q: SubQuery): Promise<SubResult[]> {
  const u = subtitlesUrl(p, q); if (!u) return [];
  let r: Awaited<ReturnType<typeof request>>;
  try { r = await request(u, { timeoutMs: 20000, headers: { Accept: 'application/json' } }); if (r.status !== 200 || /^\s*</.test(r.body)) { const e = await siteFault(r, u, r.status === 200 ? '' : r.status === 429 ? 'too many requests; try again later' : `HTTP ${r.status}`); if (e.message) throw e; } }
  catch (e) { noteHealth(p.id, e); throw e; }
  noteHealth(p.id);
  let j: unknown; try { j = JSON.parse(r.body); } catch { return []; }
  const items = (j as { subtitles?: unknown } | null)?.subtitles; if (!Array.isArray(items)) return [];
  const ep = q.kind === 'movie' ? undefined : q.episode; const pad = (n: number) => String(n).padStart(2, '0');
  const label = q.fileName?.replace(/\.[a-z0-9]{2,4}$/i, '') || `${q.title}${ep ? ` S${pad(q.season ?? 1)}E${pad(ep)}` : ''}`;
  const out: SubResult[] = [];
  for (const it of items.slice(0, 300) as Item[]) {
    if (!it || typeof it !== 'object' || typeof it.url !== 'string' || !/^https?:\/\//i.test(it.url)) continue;
    const file = /\/([^/?#]+\.(srt|ass|ssa|vtt|sub|zip|gz))(?:[?#]|$)/i.exec(it.url)?.[1];
    let name = file; try { name = file ? decodeURIComponent(file) : undefined; } catch { /* as it is */ }
    const tag = typeof it.id === 'string' || typeof it.id === 'number' ? String(it.id) : '';
    out.push({ title: name ?? `${label}${tag ? ` · ${tag}` : ''}`, note: name && tag ? tag : undefined, language: langCode(it.lang), site: p.name, url: it.url, season: ep ? q.season : undefined, episode: ep, archive: /\.zip(?:[?#]|$)/i.test(it.url) ? 'zip' : undefined, addon: `${MANIFEST}${p.id}` });
  }
  return out;
}
