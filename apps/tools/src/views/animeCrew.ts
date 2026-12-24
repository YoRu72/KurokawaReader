// «Staff and studios» on a show's page: who made it, a role a line, every name a way to that person's works and every
// studio to its own; and where the show stands, for its statistics.
import { h, icon } from '../ui/dom';
import { t, getLang, localDigits } from '../i18n';
import { roleOf, type Crew, type Rank, type StaffRole, type Person } from '../anime/staff';

const LABEL: Record<StaffRole, Parameters<typeof t>[0]> = { creator: 'alRoleCreator', charOrig: 'alRoleCharOrig', director: 'tvDirector', writer: 'tmWriters', charDesign: 'alRoleCharDesign', art: 'alRoleArt', sound: 'alRoleSound', music: 'alRoleMusic' };
export const roleLabel = (r: StaffRole): string => t(LABEL[r]);
/** What a person is known for, in the app's language where the job has a name there. */
export const jobLabel = (job: string): string => { const r = roleOf(job); return r ? roleLabel(r) : getLang() === 'en' ? job : /^voice act/i.test(job) ? t('alVoiceWorks') : /^storyboard/i.test(job) ? t('alRoleStoryboard') : /^episode director$/i.test(job) ? t('alRoleEpDirector') : job; };
export const personHref = (p: { id: number; name: string }, voice = false): string => `#/anime/staff/${p.id}?name=${encodeURIComponent(p.name)}${voice ? '&v=1' : ''}`;

export function crewCard(c: Crew): HTMLElement | null {
  if (!c.staff.length && !c.studios.length && !c.producers.length) return null;
  // (Four names a line of work, the others behind their number: a series of twenty years has thirty writers.)
  const row = (k: string, xs: HTMLElement[]) => {
    if (!xs.length) return []; const rest = xs.length > 5 ? xs.splice(4) : []; const dd = h('dd', null, ...xs);
    if (rest.length) dd.append(h('button', { type: 'button', class: 'al-crew-more', 'aria-label': `${t('more')} (${localDigits(rest.length)})`, onclick: (e: Event) => { (e.currentTarget as HTMLElement).replaceWith(...rest); rest[0].focus({ preventScroll: true }); } }, h('bdi', { dir: 'ltr' }, `+${localDigits(rest.length)}`)));
    return [h('dt', null, k), dd];
  };
  const person = (p: Person) => h('a', { href: personHref(p), dir: 'auto', title: p.native || undefined }, p.name);
  const studio = (s: { id: number; name: string }) => h('a', { href: `#/anime/studio/${s.id}?name=${encodeURIComponent(s.name)}`, dir: 'auto' }, s.name);
  return h('section', { class: 'card anime-crew' }, h('h3', null, t('alStaff')), h('dl', { class: 'al-crew' }, ...row(t('alStudio'), c.studios.map(studio)), ...c.staff.flatMap((r) => row(roleLabel(r.role), r.people.map(person))), ...row(t('alProducers'), c.producers.map(studio))));
}
export function rankLine(rs: Rank[]): HTMLElement | null {
  if (!rs.length) return null;
  return h('div', { class: 'al-ranks' }, ...rs.map((r) => h('span', { class: 'al-rank' }, icon(r.type === 'RATED' ? 'star' : 'heart'), t(r.type === 'RATED' ? (r.year ? 'alRankRatedYear' : 'alRankRated') : r.year ? 'alRankPopularYear' : 'alRankPopular', { n: localDigits(r.rank), ...(r.year ? { y: localDigits(r.year) } : {}) }))));
}
