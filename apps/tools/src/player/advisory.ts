// The content advisory at the start of a title (another player's, off unless turned on in Settings → Player →
// Appearance): once the video plays, a card at the top start of the picture — the title's age rating and what it holds
// (sex and nudity, violence, language, drugs, frightening scenes) with how much —, gone by itself after 9 s or at once
// with ×; «Not for this title» keeps it away for that title (the list cleared in Settings). Asked of the public title
// database by the title's id (no key, no account), kept a week on the device; nothing is asked while it is off, for a
// title with no id, or one hidden. Nothing shown when the title holds nothing worth saying.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';
import { request } from '../http';
import { getPrefs } from './prefs';
import type { PlayerSource } from './source';
import type { Strings } from '../i18n/en';

export interface Advisory { rating: string | null; items: { cat: Cat; sev: Sev }[] }
export type Cat = 'sex' | 'violence' | 'profanity' | 'drugs' | 'fright';
export type Sev = 'mild' | 'moderate' | 'severe';
const ENDPOINT = 'https://caching.graphql.imdb.com/';
const QUERY = 'query($id: ID!) { title(id: $id) { certificate { rating } parentsGuide { categories { category { text } severity { text } } } } }';
const IGNORED = 'kt.advisory.ignored'; const CACHE = 'kt.advisory.cache'; const WEEK = 7 * 864e5; export const SHOW_MS = 9000;

const catOf = (s: string): Cat | null => { const x = s.toLowerCase(); return /sex|nud/.test(x) ? 'sex' : /violen|gore/.test(x) ? 'violence' : /profan|language/.test(x) ? 'profanity' : /alcohol|drug|smok/.test(x) ? 'drugs' : /fright|intense|scar/.test(x) ? 'fright' : null; };
const sevOf = (s: string): Sev | null => { const x = s.toLowerCase(); return /severe/.test(x) ? 'severe' : /moderate/.test(x) ? 'moderate' : /mild/.test(x) ? 'mild' : null; };
/** The database's answer read: the rating, and each category with a severity above «none», the strongest first. */
export function parseAdvisory(json: unknown): Advisory | null {
  const tl = (json as { data?: { title?: { certificate?: { rating?: string } | null; parentsGuide?: { categories?: { category?: { text?: string }; severity?: { text?: string } | null }[] } | null } | null } } | null)?.data?.title;
  if (!tl) return null;
  const rank: Record<Sev, number> = { severe: 0, moderate: 1, mild: 2 }; const seen = new Set<Cat>();
  const items = (tl.parentsGuide?.categories ?? []).map((c) => ({ cat: catOf(c.category?.text ?? ''), sev: sevOf(c.severity?.text ?? '') }))
    .filter((x): x is { cat: Cat; sev: Sev } => !!x.cat && !!x.sev && !seen.has(x.cat) && !!seen.add(x.cat)).sort((a, b) => rank[a.sev] - rank[b.sev]);
  const rating = (tl.certificate?.rating ?? '').trim() || null;
  return { rating, items };
}
const readJson = <T>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null') as T | null; return v ?? d; } catch { return d; } };
export const ignoredTitles = (): string[] => readJson<string[]>(IGNORED, []).filter((x) => typeof x === 'string');
export const isIgnored = (id: string): boolean => ignoredTitles().includes(id);
export function ignoreTitle(id: string): void { const l = ignoredTitles(); if (!l.includes(id)) try { localStorage.setItem(IGNORED, JSON.stringify([...l, id].slice(-500))); } catch { /* full */ } }
export function clearIgnored(): void { try { localStorage.removeItem(IGNORED); } catch { /* private */ } }

export async function fetchAdvisory(id: string, now = Date.now()): Promise<Advisory | null> {
  const cache = readJson<Record<string, { at: number; v: Advisory | null }>>(CACHE, {});
  const hit = cache[id]; if (hit && now - hit.at < WEEK) return hit.v;
  const r = await request(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', 'x-imdb-client-name': 'imdb-web-next-localized' }, body: JSON.stringify({ query: QUERY, variables: { id } }), timeoutMs: 8000, isolated: true });
  if (r.status < 200 || r.status >= 300) return null;
  let v: Advisory | null = null; try { v = parseAdvisory(JSON.parse(r.body)); } catch { v = null; }
  // (A week kept, the oldest let go past 200 titles.)
  const next = Object.fromEntries([...Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 199), [id, { at: now, v }]]);
  try { localStorage.setItem(CACHE, JSON.stringify(next)); } catch { /* full */ }
  return v;
}

/** The card, drawn: the rating and the categories, × and «Not for this title». */
export function advisoryCard(a: Advisory, o: { close(): void; ignore(): void }): HTMLElement {
  const sev: Record<Sev, keyof Strings> = { mild: 'advSev_mild', moderate: 'advSev_moderate', severe: 'advSev_severe' };
  const cat: Record<Cat, keyof Strings> = { sex: 'advCat_sex', violence: 'advCat_violence', profanity: 'advCat_profanity', drugs: 'advCat_drugs', fright: 'advCat_fright' };
  return h('div', { class: 'kt-advisory', role: 'status', dir: 'auto', 'data-n': String(a.items.length) },
    h('div', { class: 'kt-adv-head' }, h('b', { class: 'kt-adv-title', dir: 'auto' }, t('advisoryTitle')), a.rating ? h('span', { class: 'kt-adv-rating', dir: 'auto' }, t('advisoryRated', { r: `⁨${a.rating}⁩` })) : null,
      h('button', { type: 'button', class: 'icon-btn kt-adv-x', 'aria-label': t('close'), onclick: () => o.close() }, icon('close'))),
    a.items.length ? h('ul', { class: 'kt-adv-list' }, ...a.items.map((x) => h('li', { 'data-sev': x.sev, 'data-cat': x.cat }, h('span', { dir: 'auto' }, t(cat[x.cat])), h('i', { class: 'kt-adv-sev', dir: 'auto' }, t(sev[x.sev]))))) : null,
    h('button', { type: 'button', class: 'btn text small kt-adv-ignore', onclick: () => o.ignore() }, t('advisoryIgnore')));
}

/** Shown once the title first plays, when switched on and the title has an id not hidden. */
export function attachAdvisory(o: { root: HTMLElement; video: HTMLVideoElement; src: PlayerSource; gone(): boolean; fetch?: typeof fetchAdvisory }): () => void {
  const m = o.src.task?.meta ?? o.src.meta; const id = m?.imdbId;
  if (!getPrefs().advisoryToast || !id || !/^tt\d+$/.test(id) || isIgnored(id)) return () => undefined;
  let card: HTMLElement | null = null; let timer = 0; let done = false;
  const close = () => { window.clearTimeout(timer); card?.classList.add('out'); const c = card; card = null; window.setTimeout(() => c?.remove(), 250); };
  const go = async () => {
    if (done) return; done = true;
    const a = await (o.fetch ?? fetchAdvisory)(id).catch(() => null);
    if (!a || o.gone() || (!a.rating && !a.items.length)) return;
    card = advisoryCard(a, { close, ignore: () => { ignoreTitle(id); close(); } }); o.root.append(card); timer = window.setTimeout(close, SHOW_MS);
  };
  o.video.addEventListener('playing', go, { once: true });
  return () => { window.clearTimeout(timer); o.video.removeEventListener('playing', go); card?.remove(); };
}
