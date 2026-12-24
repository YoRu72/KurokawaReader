// Searching inside the library: plain words, or a small language — `one piece`, `-manhwa`, `author:"oda"`, `unread>5`,
// `added>=2024-01-01`, `year:2015-2020`, `(tag:action || tag:drama) -completed`. Words side by side must all fit; what
// is not understood is searched for as it was typed, and nothing typed is ever an error.
// The grammar is ported from Mihon's LibrarySearchLexer.kt, LibrarySearchParser.kt and LibrarySearchAst.kt
// (commit e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015 Javier Tomás, © 2024 Mihon Open Source Project,
// Apache License 2.0 (NOTICE.md). Added: words folded (accents, Arabic forms and digits), more fields, ranges, a limit
// to how deep brackets go.
import { fold } from '../util/arNorm';
import { hanForms } from './han';
import type { ShelfRow } from './shelf';
import { kindsNamed } from './shelf';
import { heard } from './sound';

type Test = (r: ShelfRow) => boolean;
const FIELDS: Record<string, string> = { title: 'title', author: 'author', artist: 'author', description: 'desc', desc: 'desc', synopsis: 'desc', genre: 'tag', tag: 'tag', source: 'source', src: 'source', notes: 'note', note: 'note', language: 'lang', lang: 'lang', source_id: 'sourceId', sourceid: 'sourceId', src_id: 'sourceId', srcid: 'sourceId', type: 'kind', status: 'status', category: 'cat', cat: 'cat' };
const COUNTS: Record<string, string> = { id: 'id', added: 'added', fetchinterval: 'every', fi: 'every', interval: 'every', nextupdate: 'next', nu: 'next', next: 'next', unread: 'unread', read: 'read', total: 'total', chapters: 'total', year: 'year', score: 'score', downloaded: 'downloaded', checked: 'checked', opened: 'opened' };
const DATES = new Set(['added', 'next', 'checked', 'opened']);

type Token = { t: '(' | ')' | '-' | '||' | '&&' } | { t: 'word'; v: string; /** Between quotes. */ q?: true } | { t: 'field'; f: string; op: string; v: string };
const LEX = /(\()|(\))|(-(?![\s,،]))|(\|\|)|(&&)|([A-Za-z_][A-Za-z0-9_]*)(>=|<=|>|<|=|:)(?:"([^"]*)"|'([^']*)'|([^\s,،()]+))|"([^"]*)"|'([^']*)'|([^\s,،()]+)|[\s,،]+/gu;
export const QUERY_MAX = 500; const DEPTH = 20;
function lex(q: string): Token[] {
  const out: Token[] = [];
  for (const m of q.slice(0, QUERY_MAX).matchAll(LEX)) {
    if (m[1]) out.push({ t: '(' }); else if (m[2]) out.push({ t: ')' }); else if (m[3]) out.push({ t: '-' }); else if (m[4]) out.push({ t: '||' }); else if (m[5]) out.push({ t: '&&' });
    else if (m[6]) out.push({ t: 'field', f: m[6], op: m[7], v: m[8] ?? m[9] ?? m[10] ?? '' });
    else { const v = m[11] ?? m[12] ?? m[13]; if (v) out.push({ t: 'word', v, ...(m[13] ? {} : { q: true as const }) }); }
  }
  return out;
}

/** What to look for in the library; null when nothing was typed. */
export function shelfQuery(q: string): Test | null {
  const ts = lex(q); let i = 0; let depth = 0;
  const any = (): Test | null => { const l: Test[] = []; for (;;) { const a = all(); if (a) l.push(a); if (ts[i]?.t !== '||') break; i++; } return l.length < 2 ? l[0] ?? null : (r) => l.some((f) => f(r)); };
  const all = (): Test | null => { const l: Test[] = []; while (i < ts.length && ts[i].t !== '||' && ts[i].t !== ')') { if (ts[i].t === '&&') { i++; continue; } const a = one(); if (a) l.push(a); } return l.length < 2 ? l[0] ?? null : (r) => l.every((f) => f(r)); };
  const one = (): Test | null => {
    let not = false; while (ts[i]?.t === '-') { i++; not = !not; } const t = ts[i];
    if (!t || t.t === '||' || t.t === ')' || t.t === '&&') return null; i++;
    let f: Test | null;
    if (t.t === '(') { if (++depth > DEPTH) { i = ts.length; depth--; return null; } f = any(); if (ts[i]?.t === ')') i++; depth--; }
    else f = t.t === 'word' ? word(t.v) : t.t === 'field' ? field(t.f, t.op, t.v) : null;
    const g = f; return g && not ? (r) => !g(r) : g;
  };
  // (A bracket closed that was never opened ends nothing: what follows it still counts.)
  const parts: Test[] = []; while (i < ts.length) { const at = i; const f = any(); if (f) parts.push(f); if (ts[i]?.t === ')') i++; else if (i === at) i++; }
  return parts.length ? (r) => parts.every((f) => f(r)) : null;
}

/** The same words by their sound (sound.ts), for works that `shelfQuery` did not find: only when nothing but plain words
 *  was typed. What stands between quotes is wanted letter for letter. */
export function shelfSound(q: string): Test | null {
  const ts = lex(q); if (!ts.every((t) => t.t === 'word' && !t.q)) return null; const f = heard(ts.map((t) => (t.t === 'word' ? t.v : '')).join(' ')); return f && ((r) => f(r.sounds()));
}

/** A plain word: in a name, an author, a tag, the kind, a source's name, the note, the synopsis. */
function word(v: string): Test | null { const w = hanForms(fold(v)); return w[0] ? (r) => w.some((x) => r.words().includes(x) || r.synopsis().includes(x)) : null; }
function field(name: string, op: string, v: string): Test | null {
  const key = name.toLowerCase(); const cmp = op !== ':';
  if (!cmp && FIELDS[key]) return text(FIELDS[key], v);
  if (COUNTS[key]) { const f = count(COUNTS[key], op, v); if (f) return f; }
  return word(`${name}${op}${v}`);
}
function text(f: string, v: string): Test | null {
  const w = fold(v); if (!w) return null; const forms = hanForms(w), has = (xs: readonly string[]): boolean => xs.some((x) => { const l = hanForms(fold(x)); return forms.some((f) => l.some((y) => y.includes(f))); });
  switch (f) {
    case 'title': return (r) => has(r.entry.work.titles.map((t) => t.text));
    case 'author': return (r) => has(r.entry.work.authors);
    case 'desc': return (r) => forms.some((f) => r.synopsis().includes(f));
    // (A tag is named whole, as in the filters: «art» is not «martial arts».)
    case 'tag': return (r) => (r.entry.work.genres ?? []).some((g) => fold(g) === w);
    case 'source': return (r) => has(r.sourceNames);
    case 'sourceId': return (r) => r.sources.includes(v);
    case 'note': return (r) => has([r.info.note ?? '']);
    case 'lang': return (r) => !!r.lang && (fold(r.lang) === w || fold(r.lang).startsWith(`${w}-`));
    case 'kind': { const l = kindsNamed(w); return (r) => l.some((k) => (r.kinds as string[]).includes(k)); }
    case 'status': return (r) => (r.status ?? '') === (w === 'completed' ? 'finished' : w === 'publishing' ? 'ongoing' : w === 'canceled' ? 'cancelled' : w);
    default: return (r) => has(r.catNames);
  }
}
function count(f: string, op: string, raw: string): Test | null {
  const v = fold(raw); const get = (r: ShelfRow): number | undefined => {
    switch (f) { case 'added': return r.entry.addedAt; case 'every': return r.info.own ?? r.info.every; case 'next': return r.info.next; case 'unread': return r.unread; case 'read': return r.read; case 'total': return r.total; case 'year': return r.entry.work.year; case 'score': return r.score; case 'downloaded': return r.downloaded; case 'checked': return r.info.checkedAt; case 'opened': return r.entry.last?.at; default: return r.entry.work.ids.al; }
  };
  const span = DATES.has(f) ? day : (s: string): [number, number] | null => (/^\d+(\.\d+)?$/.test(s) ? [Number(s), Number(s)] : null);
  const m = /^(>=|<=|>|<|=)?(.*)$/.exec(v)!; const how = op === ':' ? m[1] ?? '=' : op; const body = op === ':' ? m[2] : v; const x = span(body);
  if (!x) { // A range: 2015-2020, 2015-, -2020, 2024-01-01..2024-06-30.
    const g = DATES.has(f) ? /^(.*)\.\.(.*)$/.exec(body) : /^(\d*(?:\.\d+)?)(?:-|\.\.)(\d*(?:\.\d+)?)$/.exec(body); if (!g || (!g[1] && !g[2]) || how !== '=') return null;
    const a = g[1] ? span(g[1]) : [-Infinity, 0], b = g[2] ? span(g[2]) : [0, Infinity]; if (!a || !b) return null; return (r) => { const n = get(r); return n !== undefined && n >= a[0] && n <= b[1]; };
  }
  return (r) => { const n = get(r); if (n === undefined) return false; switch (how) { case '>': return n > x[1]; case '>=': return n >= x[0]; case '<': return n < x[0]; case '<=': return n <= x[1]; default: return n >= x[0] && n <= x[1]; } };
}
/** A year, a month or a day as its first and last moment here. */
function day(s: string): [number, number] | null {
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(s); if (!m) return null; const y = Number(m[1]), mo = m[2] ? Number(m[2]) - 1 : 0, d = m[3] ? Number(m[3]) : 1; if (mo > 11 || d < 1 || d > 31) return null;
  const end = m[3] ? new Date(y, mo, d + 1) : m[2] ? new Date(y, mo + 1, 1) : new Date(y + 1, 0, 1); return [new Date(y, mo, d).getTime(), end.getTime() - 1];
}
