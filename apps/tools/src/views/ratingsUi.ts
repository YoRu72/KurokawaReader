// The profile's own ratings: the stars on a title's page (a sheet to rate, write a few words, or take the rating away),
// the list of everything rated (the average, films and series apart, newest or highest first), and the import from an
// IMDb or Letterboxd file, the Trakt or Simkl account signed into, or MDBList by the user's own key.
import { h, icon, iconButton, openSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { navigate } from '../router';
import * as R from '../ratings/store';
import type { ImportSource } from '../ratings/importers';
import { signedIn } from '../sync/store';

export interface RateTarget { id: string; type: R.RatedKind; title: string; poster?: string; year?: string }

/** Ten stars as one slider: a tap or a drag along it sets 1–10 (the reading direction's start is 1); ←/→ step it. */
export function starSlider(value: number, onChange: (n: number) => void, label = t('rateYours')): HTMLElement & { set(n: number): void } {
  const el = h('div', { class: 'rate-stars', role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': '1', 'aria-valuemax': '10' }) as unknown as HTMLElement & { set(n: number): void };
  const stars = Array.from({ length: 10 }, () => h('span', { class: 'rate-star' }, icon('star')));
  el.append(...stars);
  let v = value;
  el.set = (n: number) => { v = n; stars.forEach((s, i) => s.classList.toggle('on', i < n)); el.setAttribute('aria-valuenow', String(n)); el.setAttribute('aria-valuetext', n ? t('rateOutOf', { n: localDigits(n) }) : t('rateNone')); };
  const at = (x: number) => { const r = el.getBoundingClientRect(); const rtl = getComputedStyle(el).direction === 'rtl'; const f = (rtl ? r.right - x : x - r.left) / r.width; return Math.max(1, Math.min(10, Math.ceil(f * 10))); };
  let drag = false;
  el.addEventListener('pointerdown', (e) => { drag = true; el.setPointerCapture?.(e.pointerId); el.set(at(e.clientX)); });
  el.addEventListener('pointermove', (e) => { if (drag) el.set(at(e.clientX)); });
  el.addEventListener('pointerup', () => { if (!drag) return; drag = false; onChange(v); });
  el.addEventListener('pointercancel', () => { drag = false; });
  el.addEventListener('keydown', (e) => {
    const rtl = getComputedStyle(el).direction === 'rtl'; const step = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); el.set(e.key === 'Home' ? 1 : 10); onChange(v); return; }
    if (!step) return; e.preventDefault(); el.set(Math.max(1, Math.min(10, (v || 0) + step))); onChange(v);
  });
  el.set(v); return el;
}

/** The rate sheet: the stars, a few words (optional), Save; «Remove» when it was rated. */
export function rateSheet(x: RateTarget, done?: () => void, stack = false): void {
  const had = R.ratingOf(x.id); let score = had?.score ?? 0;
  const sh = openSheet(t('rateTitle', { name: `⁨${x.title}⁩` }), t('close'), { stack }); sh.el.classList.add('rate-sheet', 'p12-solid');
  const num = h('b', { class: 'rate-num' }); const paint = () => { num.textContent = score ? t('rateOutOf', { n: localDigits(score) }) : t('rateNone'); save.disabled = !score; };
  const stars = starSlider(score, (n) => { score = n; paint(); });
  const words = h('textarea', { class: 'rate-review', dir: 'auto', rows: '3', maxlength: '4000', placeholder: t('rateReviewHint'), 'aria-label': t('rateReview') }) as HTMLTextAreaElement; words.value = had?.review ?? '';
  const save = h('button', { type: 'button', class: 'btn primary rate-save', onclick: () => {
    if (!R.setRating({ id: x.id, type: x.type, score, title: x.title, poster: x.poster, year: x.year, review: words.value.trim() || undefined })) { toast(t('rateFull'), 'error'); return; }
    toast(t('rateSaved', { n: localDigits(score) })); sh.close(); done?.();
  } }, icon('check'), t('save')) as HTMLButtonElement;
  sh.body.append(h('div', { class: 'rate-pick' }, stars, num), h('label', { class: 'field' }, h('span', { class: 'label' }, t('rateReview')), words));
  sh.actions.append(...(had ? [h('button', { type: 'button', class: 'btn text rate-remove', onclick: () => { R.removeRating(x.id); toast(t('rateRemoved')); sh.close(); done?.(); } }, icon('trash'), t('rateRemove'))] : []),
    h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), save);
  paint(); requestAnimationFrame(() => stars.focus());
}

/** Everything rated: the average and the count, films / series, newest or highest first; a row opens the title. */
export function ratingsSheet(): void {
  const sh = openSheet(t('ratingsMine'), t('close')); sh.el.classList.add('ratings-sheet', 'p12-solid');
  let kind: 'all' | R.RatedKind = 'all'; let sort: 'new' | 'high' = 'new';
  const head = h('div', { class: 'ratings-head' }); const list = h('div', { class: 'ratings-list' });
  const chip = (on: boolean, label: string, fn: () => void) => h('button', { type: 'button', class: 'chip small' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { fn(); draw(); } }, label);
  const draw = () => {
    const all = R.allRatings(); const s = R.summary(all);
    const shown = all.filter((r) => kind === 'all' || r.type === kind).sort((a, b) => (sort === 'high' ? b.score - a.score || b.at - a.at : b.at - a.at));
    head.replaceChildren(h('div', { class: 'stats' }, h('div', { class: 'stat' }, h('b', null, localDigits(s.count)), h('small', null, t('ratingsCount'))), h('div', { class: 'stat' }, h('b', null, s.count ? localDigits(s.avg.toFixed(1)) : '–'), h('small', null, t('ratingsAvg'))), h('div', { class: 'stat' }, h('b', null, localDigits(s.movies)), h('small', null, t('tvFilmsPl'))), h('div', { class: 'stat' }, h('b', null, localDigits(s.series)), h('small', null, t('tvSeriesPl')))),
      h('div', { class: 'chip-row wrap' }, chip(kind === 'all', t('tvAll'), () => { kind = 'all'; }), chip(kind === 'movie', t('tvFilmsPl'), () => { kind = 'movie'; }), chip(kind === 'series', t('tvSeriesPl'), () => { kind = 'series'; }), h('span', { class: 'chip-sep' }), chip(sort === 'new', t('sortNewest'), () => { sort = 'new'; }), chip(sort === 'high', t('ratingsHighest'), () => { sort = 'high'; })));
    list.replaceChildren(...(shown.length ? shown.map((r) => h('div', { class: 'rating-row', dataset: { id: r.id } },
      h('button', { type: 'button', class: 'rating-open', onclick: () => { sh.close(); navigate(`/tv/${r.type}/${encodeURIComponent(r.id)}`); } },
        h('span', { class: 'rating-pic' }, r.poster ? h('img', { src: r.poster, alt: '', loading: 'lazy' }) : icon(r.type === 'movie' ? 'film' : 'tv')),
        h('span', { class: 'grow' }, h('span', { class: 'rating-title', dir: 'auto' }, r.title), h('small', { class: 'src' }, [r.type === 'movie' ? t('tvFilm') : t('tvSeries'), r.year ? localDigits(r.year) : ''].filter(Boolean).join(' · ')), r.review ? h('small', { class: 'rating-words', dir: 'auto' }, r.review) : null)),
      h('span', { class: 'rating-score', 'aria-label': t('rateOutOf', { n: localDigits(r.score) }) }, icon('star'), localDigits(r.score)),
      iconButton('pen', t('rateEdit'), () => rateSheet({ id: r.id, type: r.type, title: r.title, poster: r.poster, year: r.year }, draw, true))))
      : [h('div', { class: 'empty small' }, h('div', { class: 'glyph' }, icon('star')), h('p', null, t('ratingsEmpty')))]));
  };
  sh.body.append(head, list);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal ratings-import-btn', onclick: () => importSheet(draw) }, icon('download'), t('ratingsImport')));
  draw();
}

/** The import: one row per source; a file chosen, an account used, or a key typed; then how many came, how many were new. */
export function importSheet(done?: () => void): void {
  const sh = openSheet(t('ratingsImport'), t('close'), { stack: true }); sh.el.classList.add('ratings-import', 'p12-solid');
  const status = h('p', { class: 'hint ratings-status', role: 'status' });
  const run = async (src: ImportSource, input?: File | string) => {
    const I = await import('../ratings/importers'); const cm = await import('../tv/cinemeta');
    sh.body.classList.add('busy'); status.textContent = t('ratingsReading');
    try {
      const got = src === 'imdb' ? I.fromImdbCsv(await (input as File).text()) : src === 'letterboxd' ? await I.fromLetterboxdFile(input as File) : src === 'mdblist' ? await I.fromMdblistKey(String(input ?? ''), (n) => { status.textContent = t('ratingsFetched', { n: localDigits(n) }); }) : await I.fromService(src, (n) => { status.textContent = t('ratingsFetched', { n: localDigits(n) }); });
      const res = await I.resolveAll(got, (q) => cm.search(q), (n) => { status.textContent = t('ratingsMatching', { n: localDigits(n), of: localDigits(got.length) }); });
      const m = R.mergeRatings(res.ratings);
      status.textContent = t('ratingsDone', { added: localDigits(m.added), changed: localDigits(m.changed), missed: localDigits(res.missed) });
      toast(t('ratingsDoneShort', { n: localDigits(m.added + m.changed) })); done?.();
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'net';
      status.textContent = t(({ empty: 'ratingsErrEmpty', format: 'ratingsErrFormat', zip: 'ratingsErrZip', auth: 'ratingsErrAuth', key: 'ratingsErrKey', limit: 'ratingsErrLimit', net: 'ratingsErrNet', signin: 'ratingsErrSignin' } as const)[code as 'net'] ?? 'ratingsErrNet');
    } finally { sh.body.classList.remove('busy'); }
  };
  const file = (accept: string, src: ImportSource) => { const i = h('input', { type: 'file', accept, hidden: true, onchange: () => { const f = i.files?.[0]; i.value = ''; if (f) void run(src, f); } }) as HTMLInputElement; return i; };
  const row = (ic: string, name: string, hint: string, act: HTMLElement, cls: string) => h('div', { class: `row ratings-src ${cls}` }, h('span', { class: 'ratings-src-ic' }, icon(ic)), h('span', { class: 'grow' }, h('span', null, name), h('small', { class: 'src' }, hint)), act);
  const imdbIn = file('.csv,text/csv', 'imdb'); const lbIn = file('.zip,.csv,application/zip,text/csv', 'letterboxd');
  const key = h('input', { type: 'password', class: 'ratings-key', autocomplete: 'off', placeholder: t('ratingsMdbKey'), 'aria-label': t('ratingsMdbKey') }) as HTMLInputElement;
  sh.body.append(
    row('file', 'IMDb', t('ratingsImdbHint'), h('button', { type: 'button', class: 'btn tonal small', onclick: () => imdbIn.click() }, t('ratingsChooseFile')), 'src-imdb'), imdbIn,
    row('file', 'Letterboxd', t('ratingsLbHint'), h('button', { type: 'button', class: 'btn tonal small', onclick: () => lbIn.click() }, t('ratingsChooseFile')), 'src-lb'), lbIn,
    ...(['trakt', 'simkl'] as const).map((svc) => row('refresh', svc === 'trakt' ? 'Trakt' : 'Simkl', signedIn(svc) ? t('ratingsSvcHint') : t('ratingsSvcSignIn'), signedIn(svc) ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => void run(svc) }, t('ratingsBring')) : h('button', { type: 'button', class: 'btn text small', onclick: () => { sh.close(); navigate('/settings/sync'); } }, t('ratingsOpenSync')), `src-${svc}`)),
    row('key', 'MDBList', t('ratingsMdbHint'), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void run('mdblist', key.value) }, t('ratingsBring')), 'src-mdb'), key,
    status);
}
