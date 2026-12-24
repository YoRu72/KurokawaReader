// A card's artwork, asked for well:
//   · its size: a catalogue's picture link names a size (TMDB «w500», metahub «medium»); the one asked for is the
//     smallest that still fills the card at the screen's pixel density, so a row of posters does not decode full-size art;
//   · its next choice: a card can name several pictures (the wide picture, then the poster, then the episode's still…);
//     one that fails gives way to the next before the card falls back to its plate;
//   · a picture server that is down: three failures in a row and its pictures are not asked for for ten minutes (a
//     loaded one clears its count), so a page of cards does not wait on a dead host forty times over.
// Loaded with the Discover pages (ui/discover.ts, ui/homeHero.ts), never at start.

const FAIL_LIMIT = 3;
const COOLDOWN_MS = 10 * 60 * 1000;
type HostState = { fails: number; downUntil: number };
const hosts = new Map<string, HostState>();

function hostOf(url: string | undefined | null): string | null {
  if (!url || !/^https?:/i.test(url)) return null;
  try { return new URL(url).host; } catch { return null; }
}
export function noteArtFailure(url: string | undefined | null, now = Date.now()): void {
  const host = hostOf(url); if (!host) return;
  const s = hosts.get(host) ?? { fails: 0, downUntil: 0 }; hosts.set(host, s);
  s.fails += 1; if (s.fails >= FAIL_LIMIT) s.downUntil = now + COOLDOWN_MS;
}
export function noteArtSuccess(url: string | undefined | null): void {
  const host = hostOf(url); if (!host) return;
  const s = hosts.get(host); if (s) { s.fails = 0; s.downUntil = 0; }
}
export function isArtHostDown(url: string | undefined | null, now = Date.now()): boolean {
  const host = hostOf(url); if (!host) return false;
  const s = hosts.get(host); return !!s && s.downUntil > now;
}
/** (For tests and a diagnostics view.) */
export function artHostReport(now = Date.now()): Record<string, { fails: number; down: boolean }> {
  const out: Record<string, { fails: number; down: boolean }> = {};
  for (const [host, s] of hosts) out[host] = { fails: s.fails, down: s.downUntil > now };
  return out;
}
export const resetArtHosts = (): void => hosts.clear();

const TMDB = /^(https?:\/\/image\.tmdb\.org\/t\/p\/)(w\d+|original)(\/.+)$/i;
const METAHUB = /^(https?:\/\/images\.metahub\.space\/[^/]+\/)(small|medium|large)(\/.+)$/i;
const TMDB_LADDER = [92, 154, 185, 300, 342, 500, 780, 1280] as const;
// (metahub serves its full-size art under «medium» as well as «large»: «small» is the only size that decodes smaller.)
const METAHUB_SMALL_WIDTH = 480;

/** `url` at the size that fills `cssWidth` CSS pixels at density `dpr`; a link of any other site as it is. */
export function artAtWidth(url: string, cssWidth: number, dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1): string {
  if (!(cssWidth > 0)) return url;
  const want = Math.ceil(cssWidth * dpr);
  const tmdb = TMDB.exec(url);
  if (tmdb) { const rung = TMDB_LADDER.find((w) => w >= want) ?? TMDB_LADDER[TMDB_LADDER.length - 1]; return `${tmdb[1]}w${rung}${tmdb[3]}`; }
  const mh = METAHUB.exec(url);
  if (mh) return `${mh[1]}${want <= METAHUB_SMALL_WIDTH ? 'small' : mh[2]}${mh[3]}`;
  return url;
}

/** The pictures to try, in order: each sized, the same one once, none of a server that is down. */
export function artCandidates(list: readonly (string | undefined | null)[], cssWidth: number, dpr?: number): string[] {
  const out: string[] = [];
  for (const u of list) { if (!u) continue; const s = artAtWidth(u, cssWidth, dpr); if (!out.includes(s) && !isArtHostDown(s)) out.push(s); }
  return out;
}

export type CardKind = 'poster' | 'square' | 'landscape' | 'wide' | 'hero';
const MULT: Record<Exclude<CardKind, 'hero'>, number> = { poster: 1, square: 1, landscape: 1.9, wide: 2.2 };
let base = 0;
/** A card's width in CSS pixels, from the cards' own --card-base (styles/cards.css), measured once until a resize;
 *  a fifth over it, as a grid page stretches its cards. The hero: the window's width. */
export function cardWidth(kind: CardKind): number {
  if (kind === 'hero') return window.innerWidth;
  if (!base) measureBase();
  return Math.ceil((base || 150) * MULT[kind] * 1.2);
}
function measureBase(): void {
  const probe = document.createElement('div'); probe.style.cssText = 'position:absolute;visibility:hidden;inset-inline-start:-9999px;width:var(--card-base)';
  document.body.append(probe); base = probe.getBoundingClientRect().width; probe.remove();
  if (base) window.addEventListener('resize', () => { base = 0; }, { once: true });
}
// (Asked as this file comes, while the page is still quiet: asked by the first card, the half-built page was laid out for it.)
if (typeof document !== 'undefined' && document.body?.childElementCount) try { measureBase(); } catch { /* measured by the first card */ }

/** An <img> that walks `list` (see artCandidates): a failure counts against its server and the next is tried; when
 *  none is left the picture leaves the page and `failed` is called (also, a moment later, when every one was skipped,
 *  so a card can put its plate). `defer`: the first link waits in data-src (the hero's slides load on demand). */
export function chainImg(list: readonly (string | undefined | null)[], kind: CardKind, attrs: { class?: string; defer?: boolean; onload?: (e: Event) => void } = {}, failed?: () => void): HTMLImageElement | null {
  if (!list.some(Boolean)) return null;
  const urls = artCandidates(list, cardWidth(kind));
  if (!urls.length) { if (failed) queueMicrotask(failed); return null; }
  const img = document.createElement('img'); if (attrs.class) img.className = attrs.class;
  img.alt = ''; img.decoding = 'async'; if (!attrs.defer) img.loading = 'lazy';
  let at = 0;
  // (data-pick: which of `list` loaded, so a card can frame a fallback differently — counted in `list`, not in the
  //  candidates, as a skipped server's first picture would otherwise make the poster look like the first choice.)
  const sized = list.map((u) => (u ? artAtWidth(u, cardWidth(kind)) : ''));
  img.onload = (e) => { noteArtSuccess(urls[at]); img.dataset.pick = String(sized.indexOf(urls[at])); attrs.onload?.(e); };
  img.onerror = () => {
    noteArtFailure(urls[at]);
    do at++; while (at < urls.length && isArtHostDown(urls[at]));
    // (ui/imgRetry.ts asks a failed picture once more through the app; the next link may be asked that way too.)
    if (at < urls.length) { delete img.dataset.ktRetried; img.src = urls[at]; return; }
    img.remove(); failed?.();
  };
  if (attrs.defer) img.dataset.src = urls[0]; else img.src = urls[0];
  return img;
}
