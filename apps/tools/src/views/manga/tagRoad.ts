// What a tap or a hold on a word of a manga does (views/tagTap.ts asks): the search over every catalogue and extension
// opened on it, it added to the search the reader came from, or left out for good. And a work's own words, for its card's
// menu. A word for adults does nothing while 18+ is off; one that may only be left out is never searched for.
import { getLang } from '../../i18n';
import { lastPlace } from '../../router';
import { adultOn, alwaysOut, setAlwaysOut, wordsShown } from '../../manga/policy';
import { emptyQuery, fromLink, isEmpty, lastingOf, setTri, toLink, triOf, type MangaQuery } from '../../manga/query';
import { wordOf } from '../../manga/tagFind';
import { mayName, tagById, tagName, type Tag } from '../../manga/tags';
import { typeOfLang } from '../../manga/kinds';
import type { Work } from '../../manga/types';
import { tagGo, type Road, type TagWord } from '../tagTap';
import { chosenOf } from './chosen';

const PATH = '/manga/search';
/** Nothing of it is to be seen while 18+ is off: not even that it could be left out. */
const shut = (tag: Tag | undefined): boolean => !!tag && !mayName(tag, adultOn());
const place = (q: MangaQuery): string => `${PATH}?${toLink(q)}`;
export function mangaRoad(w: TagWord): Road {
  const id = w.id ?? wordOf(w.name), tag = id ? tagById(id) : undefined, label = id ? tagName(id, getLang()) : w.name; const no: Road = { label, open: null, add: null, out: null };
  if (id ? shut(tag) : !wordsShown([w.name]).length) return no;
  if (!id) return { ...no, open: () => tagGo(place({ ...emptyQuery(), text: w.name })) };
  const asks = tag?.young !== 'never'; const last = lastPlace(PATH), now = last ? fromLink(last.slice(PATH.length)) : null; const kept = lastingOf(id);
  const both = now && asks && !isEmpty(now) && triOf(now, id) !== 1 ? setTri(now, id, 1) : null;
  return {
    label, open: asks ? () => tagGo(place(setTri(emptyQuery(), id, 1))) : null,
    add: now && both ? { what: [...(now.text ? [`⁨${now.text}⁩`] : []), ...chosenOf(now).map((c) => (c.state === 1 ? c.label : `−${c.label}`))], go: () => tagGo(place(both)) } : null,
    out: kept ? {
      on: (alwaysOut()[kept[0]] as string[]).includes(kept[1]),
      set: (on) => { const [list, name] = kept; const put = (v: boolean): void => { const had = (alwaysOut()[list] as string[]).filter((x) => x !== name); setAlwaysOut({ [list]: v ? [...had, name] : had }); }; put(on); return () => put(!on); },
    } : null,
  };
}
/** Where a work comes from, its form, then its genres and tags: each once, none that gives the story away. */
export function mangaWords(w: Pick<Work, 'origin' | 'format' | 'longStrip' | 'doujinshi' | 'genres' | 'tags'>): TagWord[] {
  const lang = getLang(), type = w.origin ? typeOfLang(w.origin) : null, out = new Map<string, TagWord>();
  const add = (name: string, id?: string): void => { const n = id ? tagName(id, lang) : name; if (!out.has(n)) out.set(n, { s: 'manga', name: n, ...(id ? { id } : {}) }); };
  if (type && type !== 'rest') add('', `type:${type}`);
  if (w.doujinshi) add('', 'doujinshi'); if (w.format !== 'manga') add('', w.format); if (w.longStrip) add('', 'long-strip');
  for (const g of wordsShown([...(w.genres ?? []), ...(w.tags ?? [])])) {
    const id = tagById(g) ? g : wordOf(g), tag = id ? tagById(id) : undefined;
    if (tag?.spoiler || tag?.young === 'never' || shut(tag) || (id?.startsWith('type:') && type)) continue; add(g, id ?? undefined);
  }
  return [...out.values()];
}
