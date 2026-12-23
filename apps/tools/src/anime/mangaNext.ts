// After the last episode of an anime made from a manga (or a novel): a card in the player, «The story goes on in the
// manga», which leads to it in the Manga section when that is added, else to its page on AniList. Not while a next season
// is already out, nor before the last episode (player/nextHost.ts asks once no next episode is found).
import { t } from '../i18n';
import { getSettings } from '../settings';
import { navigate } from '../router';
import { openExternal } from '../native';
import { endCard, pillBtn, type EndCard } from '../player/endCard';
import type { Related } from './alDetail';
import { h } from '../ui/dom';
import css from '../styles/mangaNext.css' with { type: 'text' };

export interface Story { kind: 'manga' | 'novel'; /** Still coming out, or resting: it surely goes further than the anime. */ goes: boolean; id: number; title: string; cover?: string; url: string }
/** What to read after episode `ep` of `all`; null: nothing to say. Pure (tests/newideas.cjs). */
export function storyAfter(o: { ep?: number; all?: number; related: Pick<Related, 'relation' | 'upcoming' | 'format'>[]; adaptations: Related[] }): Story | null {
  if (!o.ep || !o.all || o.ep < o.all) return null;
  if (o.related.some((r) => r.relation === 'SEQUEL' && !r.upcoming && r.format !== 'MUSIC')) return null;
  const from = o.adaptations.filter((r) => r.relation === 'SOURCE' && !r.upcoming); const r = from.find((x) => x.format === 'MANGA') ?? from.find((x) => x.format === 'NOVEL');
  return r ? { kind: r.format === 'NOVEL' ? 'novel' : 'manga', goes: !r.finished, id: r.id, title: r.title, cover: r.cover, url: r.url } : null;
}
export const hasManga = (): boolean => (getSettings().addons as string[]).includes('manga');
/** Its page in the Manga section, by its AniList number. */
export const mangaPath = (s: Pick<Story, 'id'>): string => `/manga/work/${encodeURIComponent(`al:${s.id}`)}`;

export async function storyCard(host: HTMLElement, m: { anilistId?: number; episode?: number }, o: { gone: () => boolean; leave: () => void }): Promise<EndCard | null> {
  if (!m.anilistId || !m.episode) return null;
  const [al, { titleOf }] = await Promise.all([import('../anilist'), import('../views/anime')]); const a = await al.media(m.anilistId); if (!a.episodes || m.episode < a.episodes) return null;
  const d = await (await import('./alDetail')).detailOf(a.id, titleOf(a), !!getSettings().animeAdult); const s = storyAfter({ ep: m.episode, all: a.episodes, related: d.related, adaptations: d.adaptations }); if (!s || o.gone()) return null;
  const inApp = s.kind === 'manga' && hasManga(); const say = s.kind === 'novel' ? t(s.goes ? 'mgNovelOn' : 'mgNovelFrom') : t(s.goes ? 'mgOn' : 'mgFrom');
  if (!document.getElementById('mgn-css')) document.head.append(h('style', { id: 'mgn-css' }, css as string));
  const c = endCard(host, { cls: 'kt-story' + (s.cover ? '' : ' nothumb'), label: `${say}: ${s.title}`, thumb: s.cover ?? '', thumbText: '' });
  c.eyebrow.textContent = say; c.title.textContent = s.title; c.sub.hidden = true;
  // (Its page on AniList opens over the player, which stays where it is; the Manga section is a page of the app's own.)
  c.acts.append(pillBtn('kt-story-go', true, t(inApp ? 'mgOpen' : 'mgPage'), () => { c.remove(true); if (inApp) { o.leave(); navigate(mangaPath(s)); } else void openExternal(s.url); }, inApp ? 'books' : 'external'));
  return c;
}
