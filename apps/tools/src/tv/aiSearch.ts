// AI search for TV & Movies, with the reader's own key: what they describe in words («a show like X but funnier»,
// «the one where they rob a casino») sent to a chat model — Groq's (a free tier; the same key the voice subtitles
// use) or one on OpenRouter (free models too) —, the titles it names looked up in the catalogue; and on a series'
// page, «which episode was it» asked of the model with the season list as its ground truth. Off until a key is
// entered in Settings → TV & Movies; no key is ever in the code.
import { request } from '../http';
import * as cm from './cinemeta';
import type { TvMeta, TvKind, TvEpisode } from './cinemeta';

export type AiProvider = 'groq' | 'openrouter';
export interface AiConfig { provider: AiProvider; keys: Record<AiProvider, string>; models: Record<AiProvider, string>; /** Live web results put in the prompt first (Jina Reader over DuckDuckGo; works without a key at low volume). */ web: boolean; jinaKey: string }
export interface AiModel { id: string; label: string; free?: boolean; best?: boolean }

const KEY = 'kt.ai.search';
export const AI_URLS: Record<AiProvider, { chat: string; models: string; keyUrl: string; label: string }> = {
  groq: { chat: 'https://api.groq.com/openai/v1/chat/completions', models: 'https://api.groq.com/openai/v1/models', keyUrl: 'https://console.groq.com/keys', label: 'Groq' },
  openrouter: { chat: 'https://openrouter.ai/api/v1/chat/completions', models: 'https://openrouter.ai/api/v1/models', keyUrl: 'https://openrouter.ai/keys', label: 'OpenRouter' },
};
export const AI_MODELS: Record<AiProvider, AiModel[]> = {
  groq: [
    { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile', free: true, best: true },
    { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', free: true, best: true },
    { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', free: true },
    { id: 'meta-llama/llama-4-maverick-17b-128e-instruct', label: 'Llama 4 Maverick 17B', free: true },
    { id: 'meta-llama/llama-4-scout-17b-16e-instruct', label: 'Llama 4 Scout 17B', free: true },
    { id: 'moonshotai/kimi-k2-instruct', label: 'Kimi K2 Instruct', free: true },
    { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B', free: true },
    { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant', free: true },
  ],
  openrouter: [
    { id: 'google/gemma-4-26b-a4b-it:free', label: 'Gemma 4 26B', free: true, best: true },
    { id: 'openai/gpt-oss-20b:free', label: 'GPT-OSS 20B', free: true },
    { id: 'nvidia/nemotron-3-super-120b-a12b:free', label: 'Nemotron 3 Super 120B', free: true },
    { id: 'nvidia/nemotron-3-nano-30b-a3b:free', label: 'Nemotron 3 Nano 30B', free: true },
    { id: 'google/gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', best: true },
    { id: 'google/gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
    { id: 'anthropic/claude-haiku-4.5', label: 'Claude Haiku 4.5', best: true },
    { id: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5' },
    { id: 'openai/gpt-4o-mini', label: 'GPT-4o mini' },
    { id: 'openai/gpt-5.6-sol', label: 'GPT-5.6 Sol' },
    { id: 'deepseek/deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
    { id: 'qwen/qwen3.6-flash', label: 'Qwen 3.6 Flash' },
    { id: 'x-ai/grok-4.5', label: 'Grok 4.5' },
    { id: 'mistralai/mistral-medium-3-5', label: 'Mistral Medium 3.5' },
    { id: 'meta-llama/llama-4-maverick', label: 'Llama 4 Maverick' },
    { id: 'moonshotai/kimi-k2.5', label: 'Kimi K2.5' },
  ],
};
// (Ids a provider has retired, moved to what replaced them, so a saved choice keeps working.)
const MIGRATE: Record<string, string> = {
  'google/gemini-flash-1.5': 'google/gemini-3.1-flash-lite', 'google/gemini-flash-1.5-8b': 'google/gemini-3.1-flash-lite', 'google/gemini-pro-1.5': 'google/gemini-3.5-flash', 'google/gemini-2.0-flash-001': 'google/gemini-3.5-flash',
  'google/gemma-3-27b-it:free': 'google/gemma-4-26b-a4b-it:free', 'deepseek/deepseek-chat-v3-0324:free': 'google/gemma-4-26b-a4b-it:free', 'meta-llama/llama-3.3-70b-instruct:free': 'google/gemma-4-26b-a4b-it:free', 'qwen/qwen-2.5-72b-instruct:free': 'google/gemma-4-26b-a4b-it:free',
  'anthropic/claude-3.5-sonnet': 'anthropic/claude-sonnet-5', 'anthropic/claude-3.7-sonnet': 'anthropic/claude-sonnet-5', 'anthropic/claude-3.5-haiku': 'anthropic/claude-haiku-4.5', 'x-ai/grok-2-1212': 'x-ai/grok-4.5',
};
// (Newer Claude models refuse a temperature; free models and older ones do not all take a JSON schema.)
const NO_SAMPLING = /^anthropic\/claude-(?:opus|sonnet)-(?:4[.-][678]|5)/;
const SCHEMA_READY = ['openai/gpt-4o', 'openai/gpt-5', 'anthropic/claude-', 'google/gemini-3', 'google/gemini-2', 'deepseek/deepseek-v4'];
export const supportsSampling = (id: string): boolean => !NO_SAMPLING.test(id);
export const supportsSchema = (id: string): boolean => !id.endsWith(':free') && SCHEMA_READY.some((p) => id.startsWith(p));
export const migrateModel = (id: string): string => MIGRATE[id] ?? id;

const DEFAULT: AiConfig = { provider: 'groq', keys: { groq: '', openrouter: '' }, models: { groq: AI_MODELS.groq[0].id, openrouter: AI_MODELS.openrouter[0].id }, web: false, jinaKey: '' };
export function loadAi(): AiConfig {
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AiConfig>; return { provider: s.provider === 'openrouter' ? 'openrouter' : 'groq', keys: { ...DEFAULT.keys, ...s.keys }, models: { ...DEFAULT.models, ...s.models }, web: s.web === true, jinaKey: typeof s.jinaKey === 'string' ? s.jinaKey : '' }; } catch { return { ...DEFAULT, keys: { ...DEFAULT.keys }, models: { ...DEFAULT.models } }; }
}
export function saveAi(c: AiConfig): void { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* storage full or blocked */ } }
/** A key the reader already gave the app for the same service: Groq's from the voice subtitles, OpenRouter's from
 *  the screen translator — used when none is entered here. */
export function borrowedKey(p: AiProvider): string {
  try {
    if (p === 'groq') { const v = (JSON.parse(localStorage.getItem('kt.player') ?? '{}') as { voice?: { provider?: string; key?: string } }).voice; return v?.provider === 'groq' ? (v.key ?? '').trim() : ''; }
    const a = (JSON.parse(localStorage.getItem('kt.screen') ?? '{}') as { ai?: { preset?: string; key?: string } }).ai; return a?.preset === 'openrouter' ? (a.key ?? '').trim() : '';
  } catch { return ''; }
}
/** The key, model and service a request goes out with; null when there is no key (the feature then stays off). */
export function activeAi(c = loadAi()): { provider: AiProvider; key: string; model: string; borrowed: boolean } | null {
  const own = c.keys[c.provider].trim(); const key = own || borrowedKey(c.provider); if (!key) return null;
  return { provider: c.provider, key, model: migrateModel(c.models[c.provider].trim()) || DEFAULT.models[c.provider], borrowed: !own };
}
export const aiReady = (): boolean => !!activeAi();
export const modelLabel = (p: AiProvider, id: string): string => AI_MODELS[p].find((m) => m.id === id)?.label ?? id;

export type AiErrorKey = 'aiErrKey' | 'aiErrCredits' | 'aiErrModel' | 'aiErrTooBig' | 'aiErrRate' | 'aiErrEmpty' | 'aiErrStatus' | 'aiErrFailed' | 'aiErrNoKey';
export class AiError extends Error { constructor(readonly key: AiErrorKey, readonly status = 0, readonly detail = '') { super(`${key}${status ? ` ${status}` : ''}${detail ? `: ${detail}` : ''}`); this.name = 'AiError'; } }
/** What a refusal from the service means to the reader. */
export function friendlyError(status: number, detail = ''): AiError {
  const d = detail.slice(0, 140).trim();
  const k: AiErrorKey = status === 401 || status === 403 ? 'aiErrKey' : status === 402 ? 'aiErrCredits' : status === 404 ? 'aiErrModel' : status === 413 ? 'aiErrTooBig' : status === 429 ? 'aiErrRate' : status ? 'aiErrStatus' : 'aiErrFailed';
  return new AiError(k, status, d);
}

/** The first JSON array of objects in a reply (code fences and prose around it left out; brackets in strings skipped). */
export function extractJsonArray(raw: string): string | null {
  const s = raw.replace(/```(?:json)?/gi, ''); const m = /\[\s*\{/.exec(s); if (!m) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = m.index; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '[') depth++; else if (ch === ']' && --depth === 0) return s.slice(m.index, i + 1);
  }
  return null;
}
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : undefined);

async function chat(ai: NonNullable<ReturnType<typeof activeAi>>, body: Record<string, unknown>): Promise<string> {
  const headers: Record<string, string> = { Authorization: `Bearer ${ai.key}`, 'Content-Type': 'application/json' };
  if (ai.provider === 'openrouter') { headers['HTTP-Referer'] = 'https://github.com/yoru72/KurokawaReader'; headers['X-Title'] = 'Kurokawa Tools'; }
  const { temperature, ...rest } = body;
  const r = await request(AI_URLS[ai.provider].chat, { method: 'POST', headers, body: JSON.stringify({ model: ai.model, ...rest, ...(supportsSampling(ai.model) ? { temperature } : {}) }), timeoutMs: 60000 });
  if (r.status < 200 || r.status >= 300) throw friendlyError(r.status, r.body);
  let j: { choices?: { message?: { content?: string } }[]; error?: { message?: string; code?: number } };
  try { j = JSON.parse(r.body); } catch { throw new AiError('aiErrEmpty'); }
  if (j.error) throw friendlyError(typeof j.error.code === 'number' ? j.error.code : 0, j.error.message ?? '');
  const c = j.choices?.[0]?.message?.content; if (typeof c !== 'string' || !c.trim()) throw new AiError('aiErrEmpty');
  return c;
}

// ---- titles from a description ----
export interface AiSuggestion { title: string; year?: number; type?: TvKind; season?: number; episode?: number; episodeTitle?: string }
export interface AiResult { meta: TvMeta; season?: number; episode?: number; episodeTitle?: string }
const SUGGEST_PROMPT = 'You are a film and TV discovery engine for a media app. The user describes what they want to watch in natural language, in any language. Reply with ONLY a JSON array (no prose, no markdown code fences) of up to 12 specific, real movies or TV shows that best match, most relevant first. Each element is an object: {"title": string, "year": number, "type": "movie" or "series"}. If the user is clearly asking about a SPECIFIC EPISODE (by plot, scene, character, quote, or meme, for example \'the one about the puffy shirt\'), return that show as the first result and add its "season" and "episode" numbers plus "episodeTitle". Use your own knowledge of the show to pick the exact episode. Use the original or most internationally recognized English title.';
const WEB_NOTE = 'When live web context is provided below, treat it as authoritative ground truth for fact-grounded queries (people\'s filmographies, box office, recency, regional titles, memes, current seasons/episodes): use it as your primary source and cite the exact title/year it mentions rather than guessing from training data.';
const SCHEMA_NOTE = 'Return the array under a top-level "results" key, as {"results": [ ... ]}.';
const SUGGEST_SCHEMA = { type: 'json_schema', json_schema: { name: 'kt_suggestions', strict: true, schema: { type: 'object', additionalProperties: false, required: ['results'], properties: { results: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['title', 'year', 'type', 'season', 'episode', 'episodeTitle'], properties: { title: { type: 'string' }, year: { type: ['number', 'null'] }, type: { type: ['string', 'null'], enum: ['movie', 'series', null] }, season: { type: ['number', 'null'] }, episode: { type: ['number', 'null'] }, episodeTitle: { type: ['string', 'null'] } } } } } } } };

/** The model's reply as titles: a {"results": [...]} object or the first array in it; repeats and empty titles out, 12 at most. */
export function parseSuggestions(content: string): AiSuggestion[] {
  let arr: unknown = null; const tr = content.trim();
  if (tr.startsWith('{')) { try { const o = JSON.parse(tr) as { results?: unknown }; if (Array.isArray(o.results)) arr = o.results; } catch { /* not the wrapped form */ } }
  if (arr === null) { const span = extractJsonArray(content); if (!span) return []; try { arr = JSON.parse(span); } catch { return []; } }
  if (!Array.isArray(arr)) return [];
  const out: AiSuggestion[] = []; const seen = new Set<string>();
  for (const it of arr) {
    if (!it || typeof it !== 'object') continue; const o = it as Record<string, unknown>;
    const title = typeof o.title === 'string' ? o.title.trim() : ''; if (!title || seen.has(title.toLowerCase())) continue; seen.add(title.toLowerCase());
    const episodeTitle = typeof o.episodeTitle === 'string' && o.episodeTitle.trim() ? o.episodeTitle.trim() : undefined;
    out.push({ title, year: num(o.year), type: o.type === 'series' || o.type === 'movie' ? o.type : undefined, season: num(o.season), episode: num(o.episode), episodeTitle });
    if (out.length >= 12) break;
  }
  return out;
}
export async function aiSuggest(query: string): Promise<AiSuggestion[]> {
  const q = query.trim(); const c = loadAi(); const ai = activeAi(c); if (!ai) throw new AiError('aiErrNoKey'); if (!q) return [];
  // (With «Live web» on, the top web results read first; a failure there only leaves them out.)
  const web = c.web ? await webContext(q, c.jinaKey).catch(() => '') : '';
  const sys = web ? `${SUGGEST_PROMPT} ${WEB_NOTE}\n\nLive web context for this query (use it when relevant, fall back to your own knowledge otherwise):\n${web}` : SUGGEST_PROMPT;
  const schema = supportsSchema(ai.model);
  return parseSuggestions(await chat(ai, { temperature: 0.4, max_tokens: 2000, ...(schema ? { response_format: SUGGEST_SCHEMA } : {}), messages: [{ role: 'system', content: schema ? `${sys}\n\n${SCHEMA_NOTE}` : sys }, { role: 'user', content: q }] }));
}

// ---- live web context: DuckDuckGo's results read through Jina Reader (r.jina.ai), the best few pages fetched too ----
export interface WebHit { title: string; url: string; snippet: string }
const READER = 'https://r.jina.ai/';
const isDdg = (host: string): boolean => /duckduckgo\.com/i.test(host);
const hostOf = (u: string): string => { try { return new URL(u).hostname; } catch { return ''; } };
const realUrl = (raw: string): string => { try { const u = new URL(raw); if (u.hostname === 'duckduckgo.com' && u.pathname === '/l/') { const r = u.searchParams.get('uddg'); if (r) return decodeURIComponent(r); } return raw; } catch { return raw; } };
const clean = (s: string): string => s.replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
/** The results in Jina's markdown of a DuckDuckGo page: «## [title](link)» headings, the real link and a fuller title
 *  from the lines under them; DuckDuckGo's own links, repeats and too-short titles out, 8 at most. */
export function parseHits(md: string): WebHit[] {
  const hits: WebHit[] = []; const seen = new Set<string>(); const lines = md.split(/\r?\n/);
  const nextLink = (i: number, ok: (url: string, text: string) => boolean): [string, string] | null => {
    for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) { if (/^\s*!\[/.test(lines[j])) continue; const pm = /^\s*\[([^\]]+)\]\(([^)]+)\)/.exec(lines[j]); if (pm && ok(realUrl(pm[2].trim()), clean(pm[1]))) return [realUrl(pm[2].trim()), clean(pm[1])]; }
    return null;
  };
  for (let i = 0; i < lines.length && hits.length < 8; i++) {
    const m = /^\s*##\s*\[([^\]]+)\]\(([^)]+)\)/.exec(lines[i]); if (!m) continue;
    let url = realUrl(m[2].trim());
    if (!hostOf(url) || isDdg(hostOf(url))) url = nextLink(i, (u) => !!hostOf(u) && !isDdg(hostOf(u)))?.[0] ?? url;
    if (!hostOf(url) || isDdg(hostOf(url)) || !/^https?:\/\//.test(url) || seen.has(url)) continue;
    let title = clean(m[1]); const better = nextLink(i, (_u, txt) => txt.length > 18 && txt !== title && !txt.startsWith('![Image')); if (better) title = better[1];
    if (title.length < 6) continue;
    seen.add(url); hits.push({ title, url, snippet: title.slice(0, 800) });
  }
  return hits;
}
async function reader(url: string, key: string): Promise<string> {
  const headers: Record<string, string> = { Accept: 'text/plain' }; if (key.trim()) headers.Authorization = `Bearer ${key.trim()}`;
  const r = await request(READER + url, { headers, timeoutMs: 20000 }); if (r.status < 200 || r.status >= 300) throw new Error(`jina ${r.status}`); return r.body;
}
/** The web's answer to the query as prompt text: the hits, the first three (and one more from Wikipedia, TMDB, Rotten
 *  Tomatoes, Letterboxd or Metacritic) with the start of their pages. */
export async function webContext(query: string, key = ''): Promise<string> {
  const q = query.trim(); if (!q) return '';
  const hits = parseHits(await reader(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, key)); if (!hits.length) return '';
  const pri = (u: string) => (/wikipedia\.org|themoviedb\.org|rottentomatoes\.com|letterboxd\.com|metacritic\.com/i.test(u) ? 1 : 0);
  const promoted = [...hits].sort((a, b) => pri(b.url) - pri(a.url));
  const fetchList = promoted.slice(0, 3).concat(promoted.slice(3).filter((x) => pri(x.url) > 0).slice(0, 1)).slice(0, 4);
  const got = await Promise.all(fetchList.map(async (x) => { try { const md = await reader(x.url, key); return { ...x, snippet: md.split(/\r?\n/).slice(0, 60).join('\n').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^#{1,6}\s+/gm, '').slice(0, 1200).trim() }; } catch { return x; } }));
  const byUrl = new Map(got.map((x) => [x.url, x]));
  return hits.map((x) => byUrl.get(x.url) ?? x).slice(0, 8).map((x, i) => `[${i + 1}] ${x.title} — ${x.url}\n${x.snippet}`).join('\n\n');
}

const norm = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
/** Of the catalogue's answers for a suggested title, the one it means: the same name (or one holding it), then the
 *  same kind and year. */
export function pickBest(pool: TvMeta[], s: AiSuggestion): TvMeta | null {
  const target = norm(s.title); if (!target) return null; let best: TvMeta | null = null; let bestScore = 0;
  for (const m of pool) {
    const name = norm(m.name ?? ''); if (!name) continue;
    let score = name === target ? 5 : target.length >= 4 && name.includes(target) ? 3 : 0; if (!score) continue;
    if (s.type && m.type === s.type) score++;
    if (s.year && (m.releaseInfo ?? m.year ?? '').includes(String(s.year))) score++;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}
/** The suggestions as the catalogue's titles (an episode's real name from the series' page when it has one); the ones
 *  it does not know left out, repeats too. */
export async function resolveSuggestions(list: AiSuggestion[], find: (q: string) => Promise<TvMeta[]> = cm.search, meta: (t: TvKind, id: string) => Promise<TvMeta> = cm.meta): Promise<AiResult[]> {
  const got = await Promise.all(list.map(async (s): Promise<AiResult | null> => {
    try {
      const m = pickBest(await find(s.title), s); if (!m) return null;
      const isEp = m.type === 'series' && s.season != null && s.episode != null; let episodeTitle = isEp ? s.episodeTitle : undefined;
      if (isEp) { try { const v = (await meta('series', m.id)).videos?.find((x) => x.season === s.season && x.episode === s.episode); if (v?.name?.trim()) episodeTitle = v.name.trim(); } catch { /* the model's own name kept */ } }
      return { meta: m, season: isEp ? s.season : undefined, episode: isEp ? s.episode : undefined, episodeTitle };
    } catch { return null; }
  }));
  const out: AiResult[] = []; const seen = new Set<string>();
  for (const r of got) { if (!r) continue; const k = r.season != null ? `${r.meta.id}:${r.season}:${r.episode}` : r.meta.id; if (seen.has(k)) continue; seen.add(k); out.push(r); }
  return out;
}

// ---- the episode a viewer half remembers ----
export interface EpisodeRef { season: number; episode: number }
const EPISODE_PROMPT = 'You are an expert on television and anime. A viewer describes an episode from vague memory: a plot point, a scene, a quote, a character moment, or a meme, in any language. Identify which episode they mean. Lean on your own knowledge of the show first, then ground the answer in the provided list, which holds the exact seasons, episode numbers, and titles that are available (a short synopsis may follow the title, but it is often brief and omits subplots, so trust your own knowledge of the show when the synopsis does not mention the detail). Reply with ONLY a JSON array (no prose, no markdown) of up to 5 episodes, most likely first, each {"season": number, "episode": number}. Only return season/episode pairs that appear in the list. If nothing plausibly matches, reply with [].';
/** The season list as the model reads it: with the summaries while it is short enough, else titles only. */
export function episodeCatalog(eps: Pick<TvEpisode, 'season' | 'episode' | 'name' | 'overview'>[]): string {
  const list = eps.filter((e) => e.season >= 1);
  const full = list.map((e) => `s${e.season}e${e.episode}: ${e.name ?? ''}${e.overview ? ` - ${e.overview.replace(/\s+/g, ' ')}` : ''}`).join('\n');
  return full.length <= 24000 ? full : list.map((e) => `s${e.season}e${e.episode}: ${e.name ?? ''}`).join('\n').slice(0, 48000);
}
export function parseRefs(content: string): EpisodeRef[] {
  const span = extractJsonArray(content); if (!span) return []; let arr: unknown; try { arr = JSON.parse(span); } catch { return []; }
  if (!Array.isArray(arr)) return []; const out: EpisodeRef[] = []; const seen = new Set<string>();
  for (const it of arr) { if (!it || typeof it !== 'object') continue; const o = it as Record<string, unknown>; const season = num(o.season), episode = num(o.episode); if (season === undefined || episode === undefined || seen.has(`${season}-${episode}`)) continue; seen.add(`${season}-${episode}`); out.push({ season, episode }); if (out.length >= 8) break; }
  return out;
}
/** The episodes of `show` the description may mean, most likely first — only ones in its list. */
export async function aiFindEpisodes(show: string, eps: TvEpisode[], query: string): Promise<TvEpisode[]> {
  const q = query.trim(); const ai = activeAi(); if (!ai) throw new AiError('aiErrNoKey'); const list = eps.filter((e) => e.season >= 1); if (!q || !list.length) return [];
  const refs = parseRefs(await chat(ai, { temperature: 0.3, max_tokens: 400, messages: [{ role: 'system', content: EPISODE_PROMPT }, { role: 'user', content: `Show: ${show}\nAvailable episodes (use these exact season and episode numbers):\n${episodeCatalog(list)}\n\nWhich episode does this describe: ${q}` }] }));
  return refs.map((r) => list.find((v) => v.season === r.season && v.episode === r.episode)).filter((v): v is TvEpisode => !!v);
}

// ---- the service's own model list (so retired ids are not offered), kept six hours ----
const CAT_MS = 6 * 3600000;
export async function liveModels(p: AiProvider, key: string): Promise<Set<string> | null> {
  const ck = `kt.ai.catalog.${p}`;
  try { const c = JSON.parse(localStorage.getItem(ck) ?? 'null') as { at: number; ids: string[] } | null; if (c && Array.isArray(c.ids) && Date.now() - c.at < CAT_MS) return new Set(c.ids); } catch { /* none kept */ }
  if (p === 'groq' && !key) return null;
  try {
    const r = await request(AI_URLS[p].models, { headers: p === 'groq' ? { Authorization: `Bearer ${key}` } : {}, timeoutMs: 15000 }); if (r.status !== 200) return null;
    const ids = ((JSON.parse(r.body) as { data?: { id?: string }[] }).data ?? []).map((m) => String(m.id ?? '')).filter(Boolean); if (!ids.length) return null;
    try { localStorage.setItem(ck, JSON.stringify({ at: Date.now(), ids })); } catch { /* full */ }
    return new Set(ids);
  } catch { return null; }
}
/** The offered models the service still has (all of them when its list could not be read or none would be left). */
export const pruneModels = (models: AiModel[], live: Set<string> | null): AiModel[] => { if (!live) return models; const k = models.filter((m) => live.has(m.id)); return k.length ? k : models; };
