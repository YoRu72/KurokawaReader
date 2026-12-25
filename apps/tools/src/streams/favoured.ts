// What a stream of a favourite group must be to go ahead of the others (score.ts favouredFirst), told from what is asked for.
// An anime's sources put in all they find, the neighbours of the episode too: there it must be this very episode — not a
// batch —, of a show called as this one is, with subtitles he can read, and nothing the show's own rule keeps out: what
// «Watch now» asks of a release (anime/auto.ts fitsFor). A film's and a series' sources are asked by its number.
import { fitsFor, numbersOf, ruleOf, seasonOfShow } from '../anime/auto';
import { isPack, parseFilename, readFit, subFit } from '../anime/anitomy';
import { showNamed } from '../releases/ofTitle';
import { tvPrefs } from '../tv/torrentio';
import type { Target } from './gather';
import type { StreamItem } from './parse';
import type { ScoreOpts } from './score';

export function rightFor(t: Target): Pick<ScoreOpts, 'want' | 'right'> {
  if (t.kind === 'title') return { want: Number(tvPrefs().quality) || 0 };
  const q = t.query, rule = ruleOf(q.anilistId), langs = q.subLangs ?? [], named = showNamed(q.titles), need = readFit(langs), known = new WeakMap<object, boolean>();
  const choices = { resolution: '', group: '', dub: rule?.dub ?? ('any' as const), require: rule?.require ?? '', avoid: rule?.avoid ?? '', season: seasonOfShow(q.media), subLangs: langs, stars: false, ...numbersOf(q.media) };
  const right = (r: StreamItem['release']): boolean => (r.accuracy === 'high' || (r.accuracy !== 'low' && named(r.title))) && !(q.episode && (r.type === 'batch' || isPack(parseFilename(r.title)))) && subFit(r.title, langs) >= need && fitsFor([r], q.episode, choices).length > 0;
  return { want: Number(q.resolution) || 0, right: (s) => { let v = known.get(s); if (v === undefined) known.set(s, v = right((s as StreamItem).release)); return v; } };
}
