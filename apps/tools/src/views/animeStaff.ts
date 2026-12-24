// A person's page: their name (no picture: real people are named only), what they do, and the shows they made or gave a
// voice to — the most popular first, or the best rated, the newest, the oldest — each with what they did in it.
import { h, iconButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { back } from '../router';
import { getSettings } from '../settings';
import { animeCard, tickCountdowns } from './anime';
import { netLoad, scope, moreWaits } from './animeNet';
import { whenNearEnd } from '../ui/vgrid';
import { hoverWarm } from '../anime/hoverWarm';
import { openExternal } from '../native';
import { staffWorks, roleOf, type Credit, type PersonWorks } from '../anime/staff';
import { jobLabel } from './animeCrew';
import { infoCss } from './animeInfo';

const SORTS: [string, string][] = [['POPULARITY_DESC', 'sortPopular'], ['SCORE_DESC', 'sortScore'], ['START_DATE_DESC', 'sortNewest'], ['START_DATE', 'dcOldest']];
/** `voice`: opened from a voice actor's name. */
export function animeStaffView(id: number, name?: string, voice = false): HTMLElement & { dispose?: () => void } {
  infoCss(); const body = h('div', { class: 'body anime-body studio-body staff-body' }); const title = h('span', { dir: 'auto' }, name ?? '');
  const root = h('div', { class: 'view anime-view studio-view staff-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/anime')), h('div', { class: 'title' }, title), h('div', { class: 'topbar-actions' }, iconButton('external', 'AniList', () => void openExternal(`https://anilist.co/staff/${id}`)))), body) as HTMLElement & { dispose?: () => void };
  const adult = !!getSettings().animeAdult; const sc = scope(); let sort = 'POPULARITY_DESC'; let page = 1; let all: Credit[] = []; let runs = 0; let alive = true; let both = false;
  const head = h('section', { class: 'studio-head', hidden: true }); const chips = h('div', { class: 'chip-row wrap' }); const grid = h('div', { class: 'anime-grid kc-grid' });
  const more = h('button', { type: 'button', class: 'btn tonal small anime-more', hidden: true, onclick: () => load(true) }, t('loadMore')) as HTMLButtonElement; const mw = moreWaits(more);
  const nearEnd = whenNearEnd(more, () => load(true));
  const drawChips = () => chips.replaceChildren(
    ...(both ? [...([[false, 'alStaffWorks'], [true, 'alVoiceWorks']] as const).map(([v, l]) => h('button', { type: 'button', class: 'chip small' + (voice === v ? ' on' : ''), 'aria-pressed': String(voice === v), onclick: () => { if (voice === v) return; voice = v; drawChips(); load(); } }, t(l))), h('span', { class: 'chip-sep' })] : []),
    ...SORTS.map(([k, l]) => h('button', { type: 'button', class: 'chip small' + (sort === k ? ' on' : ''), 'aria-pressed': String(sort === k), onclick: () => { sort = k; drawChips(); load(); } }, t(l as 'sortPopular'))));
  const box = h('div');
  // (What they did there, two roles at most: the ones with a name in the app's language first.)
  const did = (c: Credit) => { const xs = voice ? c.did : [...c.did].sort((x, y) => Number(!!roleOf(y)) - Number(!!roleOf(x))).map(jobLabel); const s = [...new Set(xs)].slice(0, 2).join(' · '); return s ? h('span', { class: 'staff-did', dir: 'auto' }, s) : null; };
  // (Each part in its own direction: a Latin job beside an Arabic one swept the number after it along.)
  const line = (p: PersonWorks['person']): (HTMLElement | string)[] => { const jobs = [...new Set(p.jobs.map(jobLabel))].slice(0, 3).flatMap((x, i) => [...(i ? [t('listSep')] : []), h('bdi', null, x)]); return [...jobs, ...(p.favourites ? [...(jobs.length ? [' · '] : []), h('bdi', null, `♥ ${localDigits(p.favourites)}`)] : [])]; };
  const paint = (r: PersonWorks, first: boolean) => {
    if (first) {
      title.textContent = r.person.name; head.hidden = false;
      head.replaceChildren(...(r.art ? [h('img', { class: 'studio-art', src: r.art, alt: '' })] : []), h('div', { class: 'studio-shade' }),
        h('div', { class: 'studio-text' }, h('h2', { dir: 'auto' }, r.person.name), r.person.native && r.person.native !== r.person.name ? h('p', { dir: 'auto' }, r.person.native) : null, h('p', null, ...line(r.person))));
      if (both !== (r.makes && r.voices)) { both = r.makes && r.voices; drawChips(); }
    }
    // (The same show over two pages of roles: what they did in it put together.)
    if (first) all = []; for (const c of r.works) { const had = all.find((x) => x.a.id === c.a.id); if (had) { for (const d of c.did) if (!had.did.includes(d)) had.did.push(d); } else all.push(c); }
    grid.replaceChildren(...all.flatMap((c) => { try { return [animeCard(c.a, did(c))]; } catch { return []; } }));
    if (!all.length && !r.hasNext) grid.replaceChildren(h('p', { class: 'empty small' }, t('noResults')));
    more.hidden = !r.hasNext; more.disabled = false; nearEnd.again();
  };
  const load = (next = false, tries = 0) => {
    const mine = ++runs; const sig = sc.next();
    if (next) {
      page++; mw.on();
      void staffWorks(id, { page, sort, voice, adult, net: { signal: sig } }).then((r) => { if (alive && mine === runs) { mw.off(); paint(r, false); } }).catch((e) => { if (alive && mine === runs) { page--; mw.failed(e, tries, () => { if (alive && mine === runs) load(true, tries + 1); }); } });
      return;
    }
    page = 1; more.hidden = true; mw.off();
    netLoad<PersonWorks>({ host: box, signal: sig, live: () => alive && mine === runs, key: `staff:${id}:${sort}:${voice ? 'v' : 'm'}${adult ? '' : ':g'}`,
      // (Asked for by a name whose work is all of the other kind: that kind shown instead of an empty page.)
      ask: async (net) => { const r = await staffWorks(id, { page: 1, sort, voice, adult, net }); if (both || r.works.length || r.hasNext || !(voice ? r.makes : r.voices)) return r; voice = !voice; return staffWorks(id, { page: 1, sort, voice, adult, net }); },
      empty: (r) => !r.works.length && !r.hasNext, show: (r, b) => { b.replaceChildren(grid); paint(r, true); } });
  };
  body.append(head, chips, box, more); drawChips(); load();
  const timer = tickCountdowns(grid); const offHover = hoverWarm(root);
  root.dispose = () => { alive = false; sc.stop(); window.clearInterval(timer); offHover(); };
  return root;
}
