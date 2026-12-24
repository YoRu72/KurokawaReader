// The two hands between the check of the library and the phone that looks by itself (phonePlan.ts): what it needs is
// gathered when the app is left, and what it found is taken over when the app is back — a few milliseconds at a time, while
// nothing moves and no chapter is open. For neither is the engine started: what is to be known of the sources is kept from
// the last time it ran.
import { activeId } from '../library/profiles';
import { idOf } from '../notify/rules';
import { onEngineAnswer, type EngineSource } from './engine';
import { mayKeep } from './gate';
import { inBites, moving, whenStill } from './hands';
import { keep } from './keep';
import type { Ids, Sig } from './latest';
import { categories, libraryPort } from './library';
import { lineOf, phonePlan, roundsOf, slim, type KeptSource, type PhoneLine, type PhonePlan, type Told } from './phonePlan';
import { adultOn, coverOf, mayShow, sourcesAllowed } from './policy';
import { mangaPrefs, readingLangs } from './prefs';
import { pace, resting, siteOfSource } from './sourceHealth';
import { shownTitle } from './titles';
import type { Work } from './types';
import { liveCats } from './upcoming';
import { engineReady, MANY, mangaUpdates, phoneLooks, sourcesHere } from './updateRun';
import { updatePrefs } from './updates';

/** What it may do, and when: `any` network, one that is not counted, or Wi-Fi. */
type Given = PhonePlan & { profile: string; net: 'any' | 'free' | 'wifi'; charging: boolean; battery: boolean };
export interface PhoneSide {
  lookChapters?(o: { plan?: Given }): Promise<void>;
  lookRound?(o: { from?: number; drop?: number }): Promise<{ /** One goes on now. */ runs?: boolean; size?: number; next?: number; text?: string }>;
}
const sleep = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/* ---------- the sources, without their engine ---------- */
const KEY = 'srcs'; let fresh: readonly EngineSource[] | null = null;
onEngineAnswer((a) => { if (a.ask === 'sources' && Array.isArray(a.answer)) fresh = a.answer as EngineSource[]; });
const full = (s: KeptSource): EngineSource => ({ repo: '', filters: false, prefs: false, ...s });
/** Those that may be shown now: of one that may not be any more nothing is asked, and what it said meanwhile is left where it is. */
const sources = async (): Promise<EngineSource[]> => sourcesAllowed((await keptSources()).map(full), 'library');
async function keptSources(): Promise<KeptSource[]> {
  const mine = new Set(libraryPort.all().flatMap((e) => e.work.sourceRefs.map((r) => r.sourceId))), had = await keep().get<KeptSource[]>(KEY); if (!fresh && had) return had;
  const l = (fresh ?? await sourcesHere()).filter((s) => mine.has(s.id)).map(slim); if (JSON.stringify(had) !== JSON.stringify(l)) await keep().set(KEY, l); return l;
}

/* ---------- given ---------- */
/** A round he began himself and left to the phone. */
let begun = 0, was = '';
const toldOf = async (me: string): Promise<(w: Work, key: string) => Told | null> => {
  const { titleHow } = await import('../views/manga/libraryUi'); return (w, key) => {
    if (!mayKeep(w, 'notify')) return null; const pic = coverOf({ ...w, mine: true }, 'notify') === 'show' && /^https:\/\//.test(w.cover ?? '') ? w.cover : undefined;
    return { id: idOf('chapters', me, key), title: shownTitle(w, titleHow()), open: `/manga/work/${encodeURIComponent(key)}`, ...(pic ? { pic } : {}) };
  };
};
/** What the phone is to look after, or nothing: only by hand, or nothing in the library. A round that runs here is left to it. */
async function plan(): Promise<Given | undefined> {
  const p = updatePrefs.get(), u = mangaUpdates(); if (!libraryPort.all().length) return undefined; if (u.running && !u.few) { u.stop('closed'); await u.idle(); }
  const s = await u.last(), go = s && s.left.length && !s.ended && s.stopped && s.stopped !== 'user' && s.stopped !== 'store' ? { at: s.at, by: s.by, left: s.left } : undefined; if (!p.every && go?.by !== 'user') return undefined; if (go?.by === 'user') begun = go.at;
  const k = keep(), me = activeId(), now = Date.now(), all = await u.candidates(), by = new Map((await sources()).map((x) => [x.id, x])), told = await toldOf(me), rests: Record<string, number> = { ...s?.rests }; for (const x of by.values()) { const r = resting(x, now, 'work'); if (r) rests[x.id] = Math.max(rests[x.id] ?? 0, r.until); }
  return { profile: me, net: p.wifi ? 'wifi' : p.unmetered ? 'free' : 'any', charging: p.charging, battery: p.battery, ...phonePlan({
    all, prefs: { ...p, cats: liveCats(p.cats, categories({ all: true }).map((c) => c.id)) }, langs: (c) => (c.entry?.lang ? [c.entry.lang, ...readingLangs().filter((l) => l !== c.entry!.lang)] : readingLangs()), show: (c) => mayShow({ ...c.work, mine: true }, 'library'),
    sigs: await k.many<Sig | Ids>('sig:'), adult: adultOn(), told: (c) => (c.entry ? told(c.work, c.key) : null), many: MANY, ...(s ? { last: s.at } : {}), ...(go ? { go } : {}),
  }, { sources: by, off: mangaPrefs().off, order: mangaPrefs().sources, rests, now, site: (id) => { const x = by.get(id); return x ? siteOfSource(x) : id; }, pace }) };
}
/** The app is left: what is to be looked after from now on. (Back before it was gathered: not now, then.) `may`: he allows it. */
export async function handOver(p: PhoneSide, may: boolean): Promise<void> {
  if (!p.lookChapters) return; const x = may ? await plan() : undefined; if (may && !document.hidden) return goOn(); const now = JSON.stringify(x ?? null); if (now === was) return; await p.lookChapters(x ? { plan: x } : {}); was = now;
}
/** What may be seen has changed: nothing is looked after any more until he leaves the app again. */
export async function takeBack(p: PhoneSide): Promise<void> { if (was === 'null' || !p.lookChapters) return; was = 'null'; await p.lookChapters({}); }

/** Begun by hand, and not done when he came back: gone on with here. */
async function goOn(): Promise<void> { if (!begun || document.hidden) return; const u = mangaUpdates(), s = await u.last(), on = s?.at === begun && s.stopped === 'closed'; begun = 0; if (on && u.canResume()) { await engineReady(); void u.resume().catch((e) => console.warn('manga', e)); } }

/* ---------- taken over ---------- */
const reading = (): boolean => !document.hidden && !!document.querySelector('.mr-root');
let at = 0; const rest = async (): Promise<void> => { if (moving()) await new Promise<void>((ok) => { whenStill(ok); }); else if (performance.now() - at > 6) await sleep(0); at = performance.now(); };
async function lines(p: PhoneSide): Promise<{ list: PhoneLine[]; size: number } | null> {
  const list: PhoneLine[] = []; for (let from = 0, tries = 0; ;) {
    // (One that still goes on ends by itself: the app is open, or it says so when it is done.)
    const r = await p.lookRound!({ from }); if (r.runs) { if (document.hidden || ++tries > 40) return null; await sleep(250); continue; }
    list.push(...(await inBites((r.text ?? '').split('\n'), lineOf)).filter((x) => x !== null)); const size = r.size ?? 0, next = r.next ?? size; if (next >= size || next <= from) return { list, size }; from = next; await rest();
  }
}
let taking: Promise<void> | null = null, again = false;
/** What the phone heard since. `first`: what it told of is known by then, so that it is not told twice. */
export function takeOver(p: PhoneSide, looks: boolean, first: () => Promise<void>): Promise<void> {
  phoneLooks(looks && !!p.lookChapters); if (!p.lookRound) return Promise.resolve(); if (taking) { again = true; return taking; }
  return (taking = (async () => {
    do {
      again = false; while (reading()) await sleep(2000); const l = await lines(p); if (!l) break; const u = mangaUpdates();
      if (l.size) { await first(); const me = activeId(), rounds = roundsOf(l.list).filter((r) => r.profile === me); if (rounds.length) await u.take(rounds, await sources(), rest); await p.lookRound!({ drop: l.size }); }
      await goOn();
    } while (again);
  })().finally(() => { taking = null; }));
}
