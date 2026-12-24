// «Add a repository»: a link is pasted, typed or handed over by another app; what is behind it is looked at first (its
// name, how many extensions, which languages, what is new, who signed them) and added only when the reader says so. A
// repository whose signature has changed is looked at again here, and its new signature accepted or not.
import { h, icon, openSheet, toast } from '../../ui/dom';
import { navigate } from '../../router';
import { getLang, t } from '../../i18n';
import type { EngineError, EngineRepo, EngineRepoLook } from '../../manga/engine';
import { adultOn } from '../../manga/policy';
import { findRepo, keyText, linkIn, lookCounts, repoAddresses, repoFault, repoPlace } from '../../manga/repos';
import { cap, countExt, face, fact, iso, langsText, num, readyEngine, styles, switchRow, tellRepos, waitBlock } from './extUi';

/** The repositories whose extensions were not to be used in place of others': asked again when one is brought back. */
const KEEP = 'kt.manga.repoKeep'; const keeps = (): string[] => { try { const l: unknown = JSON.parse(localStorage.getItem(KEEP) ?? '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch { return []; } };
export const mayReplace = (url: string): boolean => !keeps().includes(url);
const noteReplace = (url: string, on: boolean): void => { if (on === mayReplace(url)) return; const l = keeps().filter((x) => x !== url); try { localStorage.setItem(KEEP, JSON.stringify(on ? l : [...l, url])); } catch { /* full: as it is by default */ } };

export function addRepoSheet(link = ''): void {
  styles(); let stop: AbortController | null = null; let timer = 0; let looked = ''; let gone = false;
  const sh = openSheet(t('mangaAddRepo'), t('close'), { onClose: () => { gone = true; stop?.abort(); clearTimeout(timer); } }); sh.el.classList.add('mx-sheet', 'mx-add');
  const field = h('input', { type: 'url', class: 'mx-link', dir: 'ltr', placeholder: 'https://', value: link, 'aria-label': t('mangaRepoLink'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go' }) as HTMLInputElement;
  const paste = h('button', { type: 'button', class: 'btn text small mx-paste', onclick: () => void (async () => { try { const x = (await navigator.clipboard.readText()).trim(); if (x) { field.value = linkIn(x)?.href ?? x; look(true); } else field.focus(); } catch { field.focus(); } })() }, t('paste')) as HTMLButtonElement;
  const out = h('div', { class: 'mx-look', 'aria-live': 'polite' });
  const cancel = h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel'));
  const add = h('button', { type: 'button', class: 'btn primary mx-go', disabled: true }, t('animeRepoAdd')) as HTMLButtonElement;
  sh.body.append(h('label', { class: 'mx-field' }, icon('link'), field, paste), out); sh.actions.classList.add('equal'); sh.actions.append(cancel, add);
  const ready = (label: string | null, run?: () => Promise<void>): void => { add.disabled = !label; add.textContent = label ?? t('animeRepoAdd'); add.onclick = run ? () => void run() : null; };
  const say = (text: string, hint: string | null, again: boolean): void => {
    out.replaceChildren(h('div', { class: 'mx-note bad', role: 'alert' }, icon('alert'), h('span', { class: 'mx-t' }, h('span', { dir: 'auto' }, text), hint ? h('small', { dir: 'auto' }, hint) : null, again ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => look(true) }, icon('refresh'), t('tryAgain')) : null)));
  };
  const fault = (e: unknown, text: string): void => {
    const kind = (e as Partial<EngineError>)?.kind; if (kind === 'no-engine' || kind === 'crashed') { say(t('mangaExtFailed'), null, true); return; }
    const f = repoFault(e); const host = linkIn(text)?.hostname ?? '';
    if (f === 'no-answer') say(t('mangaLookNoAnswer', { host: iso(host) }), null, true); else if (f === 'unsigned') say(t('mangaLookUnsigned'), null, false); else if (f === 'key-changed') say(t('mangaLookKey'), null, true); else say(t('mangaLookNot'), t('mangaLookNotHint'), false);
  };
  const join = (l: EngineRepoLook, replace: () => boolean): (() => Promise<void>) => async () => {
    add.disabled = true; add.replaceChildren(h('span', { class: 'spinner tiny' }));
    try { const r = await (await readyEngine()).addRepo(l.url, l.key, replace()); noteReplace(l.url, replace()); tellRepos(); toast(t('mangaRepoAdded', { name: iso(r.name) })); if (gone) return; sh.close(); if (!document.querySelector('.mx')) navigate('/manga/extensions/repos'); }
    catch (e) { if (!gone) { ready(null); fault(e, l.url); } }
  };
  const show = (l: EngineRepoLook, had: EngineRepo | undefined): void => {
    const adult = adultOn(), c = lookCounts(l, adult); const changed = !!had && (had.error?.kind === 'key-changed' || had.key !== l.key);
    const news = !c.fresh ? t('mangaLookNoneNew') : !c.had ? t('mangaLookAllNew') : t('mangaLookNew', { n: num(c.fresh), m: num(c.had) });
    // (The app itself knows what a built-in one is signed with: another signature comes with an update of the app, not from here.)
    const fixed = changed && !!had?.builtIn; let replace = mayReplace(l.url); const over = fixed || (had && !changed) ? 0 : Math.max(0, (l.replaces ?? 0) - (adult ? 0 : l.replacesAdult ?? 0)); const names = l.replaced ?? [];
    out.replaceChildren(
      changed ? h('div', { class: 'mx-note bad' }, icon('alert'), h('span', { class: 'mx-t', dir: 'auto' }, t(fixed ? 'mangaRepoKeyBuilt' : 'mangaRepoKey'))) : had ? h('div', { class: 'mx-note' }, icon('check'), h('span', { class: 'mx-t', dir: 'auto' }, t('mangaRepoHave'))) : '',
      h('div', { class: 'mx-card mx-found' }, h('div', { class: 'mx-who' }, face(l.name), h('span', { class: 'mx-main' }, h('b', { dir: 'auto' }, l.name), h('small', { dir: 'ltr' }, repoPlace(l.url)))),
        c.all ? fact('puzzle', h('span', null, countExt(c.all), adult && l.adult ? h('span', { class: 'mx-badge' }, `18+ · ${num(l.adult)}`) : null), had ? null : news) : null,
        l.langs.length ? fact('globe', cap(langsText(l.langs, { own: true, most: 4 }))) : null,
        fact('key', h('span', null, t('mangaSigned', { key: iso(keyText(l.key)) })), changed ? t('mangaLookWas', { key: iso(keyText(had!.key)) }) : t('mangaSignedNote'))),
      over ? switchRow(t('mangaLookReplace', { n: num(over) }), names.slice(0, 3).map(iso).join(getLang() === 'ar' ? '، ' : ', ') + (over > Math.min(3, names.length) ? ' …' : ''), replace, (on) => { replace = on; }, 'mx-over') : '',
      (had && !changed) || fixed ? '' : h('p', { class: 'mx-hint', dir: 'auto' }, t('mangaRepoTrust')));
    // (One that is here and switched off is switched on again; a changed signature is taken only by this button.)
    if (fixed) ready(null); else if (changed) ready(t('mangaRepoAccept'), join(l, () => replace)); else if (!had) ready(t('animeRepoAdd'), join(l, () => replace)); else if (!had.on) ready(t('animeRepoAdd'), async () => { try { await (await readyEngine()).setRepo(had.id, { on: true }); tellRepos(); toast(t('mangaRepoAdded', { name: iso(had.name) })); sh.close(); } catch { toast(t('mangaExtNotKept'), 'error', 4000); } }); else ready(null);
  };
  function look(now = false): void {
    clearTimeout(timer); const text = field.value.trim(); if (!now && text === looked) return; stop?.abort(); ready(null); looked = text; paste.hidden = !!text;
    if (!text) { out.replaceChildren(); return; }
    if (!repoAddresses(text).length) { if (now) say(t('mangaLookNot'), t('mangaLookNotHint'), false); else out.replaceChildren(); return; }
    const mine = (stop = new AbortController()); out.replaceChildren(waitBlock(t('mangaRepoLooking')));
    void (async () => {
      try { const engine = await readyEngine(); const l = await findRepo(engine, text, mine.signal); const had = l.has ? (await engine.repos()).find((r) => r.id === l.has) : undefined; if (!mine.signal.aborted) show(l, had); }
      catch (e) { if (!mine.signal.aborted) fault(e, text); }
    })();
  }
  field.addEventListener('input', (e) => { clearTimeout(timer); const whole = /paste|drop/i.test((e as InputEvent).inputType ?? ''); if (whole) look(); else timer = window.setTimeout(() => look(), 700); });
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); field.blur(); look(true); } });
  if (link) { const u = linkIn(link); if (u) field.value = u.href; look(true); } else if (document.documentElement.classList.contains('pc')) field.focus();
}
