// The top of a person's page (an author, an artist, a circle): their picture, or the first letters of their name; the
// name and its other spellings; what they do and since when; a few lines about them; and their own places on the web,
// each opened in the browser. What the catalogues know arrives while the page is already there: every part has its place
// from the start, a part nobody knows folds away, and what is being read or pointed at never changes by itself.
import css from '../../styles/manga-personhead.css' with { type: 'text' };
import { h, icon, clampable, pickSheet, fadeEdges } from '../../ui/dom';
import { t, getLang, localDigits } from '../../i18n';
import { openExternal } from '../../native';
import { personAbout, spellings, textIn, type About, type AboutOptions, type AboutText, type AskedPerson } from '../../manga/personAbout';
import { pickLang, UNKNOWN } from '../../manga/lang';
import { readingLangs } from '../../manga/prefs';
import { sameAuthors } from '../../manga/titles';
import type { Lang } from '../../manga/types';

export interface PersonHeadParts {
  /** The name as the page writes it (else the person's first). */ name?: string;
  /** Their spellings, as far as the page knows them. */ names?: readonly string[];
  /** What they do, already in words: «Story and art». */ role?: string;
  /** The years of their works, when the page knows them better than the catalogues. */ years?: [number, number | null];
  /** A wide picture behind the name (a cover or banner of a work of theirs); null: none. */ banner?: string | null;
}
export interface PersonHead {
  el: HTMLElement;
  /** Where the page puts its buttons («Follow» first). */ actions: HTMLElement;
  set(parts: PersonHeadParts): void;
  /** Their works, known by now: the proof of who is meant, at any time. */ works(w: NonNullable<AboutOptions['works']>): void;
  /** What is known so far. */ readonly about: About | null;
  /** The page is left. */ stop(): void;
}

const langLabel = (code: Lang): string => { try { const n = new Intl.DisplayNames([getLang()], { type: 'language' }).of(code) ?? code; return n.charAt(0).toLocaleUpperCase(getLang()) + n.slice(1); } catch { return code; } };
/** «TF» of Tatsuki Fujimoto, «藤» of 藤本タツキ, «C» of CLAMP. */
export function initials(name: string): string {
  const words = name.trim().split(/[\s·・=＝-]+/).map((w) => [...w.replace(/^[^\p{L}\p{N}]+/u, '')][0]).filter(Boolean); if (!words.length) return '?';
  return (words.length > 1 && /\p{Script=Latin}|\p{Script=Cyrillic}|\p{Script=Greek}/u.test(words[0]) ? words[0] + words[words.length - 1] : words[0]).toLocaleUpperCase();
}
const kindOf = (s: string): string => (/[\u3040-\u30ff\u3400-\u9fff]/.test(s) ? 'han' : /[\uac00-\ud7af]/.test(s) ? 'hangul' : /\p{Script=Latin}/u.test(s) ? 'latin' : /\p{Script=Arabic}/u.test(s) ? 'arab' : 'other');
/** The name in other writings, one of each: 藤本タツキ · 후지모토 타츠키. */
export function otherNames(main: string, all: readonly string[]): string[] {
  const out = new Map<string, string>(); const own = kindOf(main);
  for (const n of all.flatMap(spellings)) { const k = kindOf(n); if (n !== main && (k !== own || (k !== 'latin' && sameAuthors([n], [main]) !== 'same')) && !out.has(k)) out.set(k, n); }
  // (The reader's own letters first, then Japanese: most of them sign with it.)
  const mine = { ar: 'arab', ko: 'hangul', en: 'latin' }[getLang() as string] ?? 'han', rank = (k: string): number => (k === mine ? 0 : k === 'han' ? 1 : 2);
  return [...out.entries()].sort((a, b) => rank(a[0]) - rank(b[0])).map((x) => x[1]).slice(0, 3);
}
const rtl = (s: string): boolean => /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(s);

export function personHead(p: AskedPerson, o: PersonHeadParts & { works?: AboutOptions['works']; /** Nobody to be told about: only the name (a character, a parody). */ still?: boolean; /** How long the first words wait for better ones, ms. */ wait?: number } = {}): PersonHead {
  if (!document.getElementById('mph-css')) document.head.append(h('style', { id: 'mph-css' }, css as string));
  let parts: PersonHeadParts = o, about: About | null = null, works = o.works, run = new AbortController(), shown: AboutText | null = null, chosen: Lang | null = null, touched = false, add: ((w: NonNullable<AboutOptions['works']>) => void) | null = null; const names = (): string[] => [...(p.names ?? []), ...(p.name ? [p.name] : []), ...(parts.names ?? [])];
  const banner = h('div', { class: 'mph-banner', 'aria-hidden': 'true' }), letters = h('span', { 'aria-hidden': 'true' }), pic = h('div', { class: 'mph-pic' }, letters), name = h('h1', { class: 'mph-name' }), other = h('span', { class: 'mph-other' }), facts = h('span', { class: 'mph-facts' }), actions = h('div', { class: 'mph-acts' });
  const words = h('div', { class: 'mph-words' }), links = h('div', { class: 'mph-links', role: 'group', 'aria-label': t('animeLinks') }), rest = h('div', { class: 'mph-about' }, h('div', { class: 'mph-fold' }, words, links));
  const el = h('section', { class: 'mph' }, banner, h('div', { class: 'mph-in' }, pic, h('div', { class: 'mph-id' }, name, h('p', { class: 'mph-line' }, other, facts)), actions, rest));

  /* ---- the picture: the first that loads, over the letters ---- */
  const tried = new Set<string>(); let pictured = false, trying = false;
  const picture = (): void => {
    // (It was somebody else's of that name, as is known now.)
    const old = pictured ? pic.querySelector('img') : null; if (old && !about?.pictures.some((x) => x.src === old.getAttribute('src'))) { pictured = false; pic.classList.remove('in'); old.remove(); tried.clear(); }
    const next = pictured || trying ? undefined : about?.pictures.find((x) => !tried.has(x.src)); if (!next) return; tried.add(next.src); trying = true;
    const img = h('img', { alt: '', referrerpolicy: 'no-referrer', decoding: 'async' }) as HTMLImageElement;
    img.onload = () => { trying = false; pictured = true; img.classList.toggle('whole', img.naturalWidth > img.naturalHeight * 1.3); requestAnimationFrame(() => pic.classList.add('in')); };
    img.onerror = () => { trying = false; img.remove(); picture(); }; pic.append(img); img.src = next.src;
  };

  /* ---- the names ---- */
  const main = (): string => parts.name || names()[0] || about?.names[0] || ''; let behind: string | null | undefined;
  const head = (): void => {
    const n = main(); name.replaceChildren(h('bdi', null, n)); letters.textContent = initials(n); const others = otherNames(n, [...names(), ...(about?.names ?? [])]); const y = parts.years ?? about?.years;
    other.replaceChildren(...others.flatMap((x, i) => [i ? ' · ' : '', h('bdi', null, x)])); const when = y ? (y[1] === null ? t('mphSince', { year: localDigits(y[0]) }) : y[0] === y[1] ? localDigits(y[0]) : `${localDigits(y[0])}–${localDigits(y[1])}`) : '';
    facts.replaceChildren(...[parts.role ?? '', parts.role ? when : when.charAt(0).toLocaleUpperCase(getLang()) + when.slice(1)].filter(Boolean).flatMap((x, i) => [i ? ' · ' : '', h('bdi', null, x)])); other.hidden = !others.length; facts.hidden = !facts.childNodes.length;
    if (behind !== (parts.banner ?? null)) { behind = parts.banner ?? null; const img = behind ? h('img', { alt: '', src: behind, referrerpolicy: 'no-referrer', decoding: 'async', onload: () => banner.classList.add('in'), onerror: () => banner.classList.remove('in') }) : null; if (!img) banner.classList.remove('in'); banner.replaceChildren(...(img ? [img] : [])); }
    el.classList.toggle('with-banner', !!behind);
  };

  /* ---- the words ---- */
  const langs = (): Lang[] => [...new Set((about?.texts ?? []).map((x) => x.lang))];
  /** The text to show now: the language chosen, else the first of the reader's that there is, else the best there is. */
  const best = (): AboutText | null => { const xs = about?.texts ?? []; if (!xs.length) return null; const l = chosen ?? pickLang(langs(), readingLangs()); return (l && (xs.find((x) => x.lang === l) ?? textIn(xs, l))) || xs[0]; };
  const bar = (w: string): HTMLElement => h('i', { class: 'mph-bar', style: { width: w } });
  let ripe = false, wait = 0;
  const say = (asked = false): void => {
    const next = best(); if (!next) { shown = null; words.replaceChildren(...(about?.done ? [] : [h('div', { class: 'mph-skel', 'aria-hidden': 'true' }, bar('100%'), bar('94%'), bar('62%'))])); return; }
    // (The first words wait a moment for better ones: once there, they stay.)
    if (!shown && !asked && !ripe && !about?.done) { wait ||= window.setTimeout(() => { ripe = true; if (!run.signal.aborted) { say(); go(); } }, o.wait ?? 600); return; }
    // (Something is being read: only the reader's own choice, or their language in place of another one, changes it.)
    const fits = (x: AboutText): number => { const i = readingLangs().findIndex((l) => textIn([x], l)); return i < 0 ? 99 : i; };
    if (shown && !asked && (touched || fits(next) >= fits(shown)) && about!.texts.some((x) => x.text === shown!.text)) { foot(); return; } if (shown?.text === next.text) { foot(); return; }
    shown = next; const right = rtl(next.text); const text = h('div', { class: 'mph-text', dir: right ? 'rtl' : 'ltr', ...(next.lang === UNKNOWN ? {} : { lang: next.lang }) }, ...next.text.split(/\n+/).flatMap((x) => [h('p', x.startsWith('•') ? { class: 'li' } : null, x), ' ']));
    const [box, more] = clampable(text, t('more'), t('mphLess')); more.addEventListener('click', () => { touched = true; });
    text.addEventListener('click', () => { if (!more.hidden && !text.classList.contains('open') && !String(getSelection() ?? '')) more.click(); }); under = h('div', { class: 'mph-foot' }, more); words.replaceChildren(box, under); foot();
  };
  let under: HTMLElement | null = null;
  const foot = (): void => {
    if (!under || !shown) return; const all = langs(); const more = under.firstElementChild!; const key = JSON.stringify([shown.lang, shown.url, all]); if (under.dataset.key === key) return; under.dataset.key = key; const at = shown;
    const lang = all.length > 1 ? h('button', { type: 'button', class: 'mph-lang', 'aria-haspopup': 'dialog', 'aria-label': `${t('mphLang')}: ${langLabel(at.lang)}`, onclick: (e: Event) => { const mine = readingLangs(); const rank = (l: Lang): number => { const i = mine.findIndex((m) => m === l || m.split('-')[0] === l.split('-')[0]); return i < 0 ? 99 : i; }; pickSheet(t('mphLang'), [...all].sort((a, b) => rank(a) - rank(b)).map((l) => [l, langLabel(l)] as [Lang, string]), at.lang, (l) => { chosen = l; touched = false; say(true); go(); }, t('close'), e); } }, icon('globe'), h('span', null, langLabel(at.lang)), icon('chevronDown')) : null;
    // (Where the words come from, when their writers ask for it.)
    const from = at.from === 'wp' && at.url ? h('button', { type: 'button', class: 'mph-src', title: at.url, onclick: () => void openExternal(at.url!) }, h('bdi', null, 'Wikipedia'), icon('external')) : null; under.replaceChildren(more, ...[lang, from].filter((x): x is HTMLButtonElement => !!x));
  };

  /* ---- the places ---- */
  const chips = new Map<string, HTMLElement>();
  const go = (): void => {
    const xs = (about?.links ?? []).filter((l) => !(l.kind === 'wikipedia' && (shown ? shown.from === 'wp' : !about!.done))); if (!xs.length) { chips.clear(); links.replaceChildren(...(about?.done ? [] : [h('i', { class: 'mph-bar chip-like' }), h('i', { class: 'mph-bar chip-like' }), h('i', { class: 'mph-bar chip-like' })])); return; }
    const keep = new Set(xs.map((l) => l.url)); for (const [u, c] of chips) if (!keep.has(u)) { c.remove(); chips.delete(u); } if (!chips.size) links.replaceChildren();
    // (New ones go to the end: a finger may already be on its way to one.)
    for (const l of xs) { const c = chips.get(l.url); if (c) { const b = c.querySelector('bdi')!; if (b.textContent !== l.label) b.textContent = l.label; continue; } const n = h('button', { type: 'button', class: 'mph-link', title: l.url, dataset: { kind: l.kind }, onclick: () => void openExternal(l.url) }, h('bdi', null, l.label), icon('external')); chips.set(l.url, n); links.append(n); }
    if (!document.documentElement.classList.contains('pc')) fadeEdges(links);
  };

  const draw = (): void => { head(); picture(); say(); go(); const none = !!about?.done && !shown && !chips.size; el.classList.toggle('bare', none); rest.toggleAttribute('inert', none); el.setAttribute('aria-busy', String(!about?.done)); };
  if (o.still) about = { pictures: [], texts: [], links: [], names: names(), ids: {}, done: true };
  /** `quiet`: what is there stays until the new answer is whole, and when that one knows nobody. */
  const ask = (quiet = false): void => { if (o.still) return; run.abort(); const mine = (run = new AbortController()); add = null; void personAbout(p, { signal: mine.signal, works, later: (f) => { add = f; }, on: (a) => { if (mine !== run || mine.signal.aborted || (quiet && !(a.done && (a.pictures.length || a.texts.length || a.links.length)))) return; about = a; draw(); } }); };
  draw(); ask();
  return {
    el, actions, get about() { return about; }, set(x) { parts = { ...parts, ...x }; head(); },
    works(w) { const had = works?.length ?? 0; works = w; if (w.length <= had || run.signal.aborted) return; if (about?.done) ask(true); else add?.(w); },
    stop() { clearTimeout(wait); run.abort(); },
  };
}
