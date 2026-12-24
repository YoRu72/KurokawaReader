// What a site's answer is when it is not what was asked for: a check to be passed («are you a person?», a proof of work,
// a picture to pick), a refusal, a country shut out, «too many requests». One table for the app and for the engine that
// runs the manga sources (site-checks.json, read here and by app.kurokawa.manga.net.Checks), and the same made-up
// answers for both (tests/data/site-answers.json). It only names what is there: nothing here opens, solves or times a
// check. Loaded with what asks sites, never at the start.
import table from '../core/kt-manga/source-api/src/main/resources/site-checks.json';

export type Family = 'check' | 'refused' | 'country' | 'limited' | 'locked' | 'gone' | 'down' | 'none';
/** Who passes it: the page by itself while it is shown, the person, or the site decides. */
export type CheckWho = 'self' | 'person' | 'either';
/** What it asks for; what the app says about it (manga/checkWords.ts). */
export type CheckAsks = 'browser' | 'work' | 'tap' | 'tick' | 'pictures' | 'slide' | 'code' | 'hold' | 'other';
export interface Verdict { family: Family; /** Whose check it is, for the details: never shown as a name. */ kind: string; who?: CheckWho; asks?: CheckAsks }
export interface Answer {
  status: number; headers?: Record<string, string> | null;
  /** The text, as far as it is there; only its first 64 KB count. */ body?: string | null;
  /** What was wanted. A web page instead of data or a picture is looked at more closely. */ asked?: 'page' | 'data' | 'picture';
}

interface Rule { kind: string; marks: string[][]; /** Of a widget: those that say it stands there, and not only that its script is loaded. */ shown?: string[][]; wall?: boolean; ok?: boolean }
interface HeadRule { name: string; kind: string; is?: string[]; starts?: string[]; status?: number[]; cookie?: string[]; family?: string }
const T = table as unknown as {
  wall: { text: number; links: number; okText: number; okScripts: number; okLength: number }; kinds: Record<string, { who: CheckWho; asks: CheckAsks; pass?: string[] }>;
  headers: HeadRule[]; pages: Rule[]; data: Rule[]; widgets: Rule[]; refusals: Rule[]; words: Record<'checking' | 'script' | 'work' | 'country', string[]>; patterns: Record<string, string>;
};
const made = new Map<string, RegExp>();
const rx = (name: string): RegExp => { let r = made.get(name); if (!r) made.set(name, r = new RegExp(T.patterns[name], 'g')); r.lastIndex = 0; return r; };
const count = (text: string, name: string): number => (text.match(rx(name)) ?? []).length;

const PEEK = 65536;
const said = (marks: string[][], text: string): boolean => marks.some((all) => all.every((w) => text.includes(w)));
const any = (words: string[], text: string): boolean => words.some((w) => text.includes(w));
/** Answers that say no: there a widget's script alone tells the check. An ordinary page, or one that is missing, may be
 *  an empty shell its own script draws, which loads the widget for its login. */
const NO = [401, 403, 405, 418, 429, 503];

/** A page that holds next to nothing: only there does a widget or a word tell a check from a login or a comment form. */
class Page {
  readonly html: boolean; private visible = -1; private hrefs = -1;
  constructor(readonly text: string) { this.html = rx('html').test(text); }
  get length(): number { if (this.visible < 0) this.visible = this.text.replace(rx('hidden'), ' ').replace(/\s+/g, ' ').trim().length; return this.visible; }
  get wall(): boolean { if (!this.html) return false; if (this.hrefs < 0) this.hrefs = count(this.text, 'link'); return this.hrefs <= T.wall.links && this.length < T.wall.text; }
}

const check = (kind: string, inside?: Rule): Verdict => {
  // (A check may leave the asking to another one: then it is that one's pictures or slider the person will see.)
  const k = T.kinds[inside && T.kinds[kind].who !== 'either' ? inside.kind : kind]; return { family: 'check', kind, who: k.who, asks: k.asks };
};
const is = (family: Family, kind = ''): Verdict => ({ family, kind });

/** What this answer is. Headers first; the text only of a web page (or one that does not say what it is). */
export function judge(a: Answer): Verdict {
  const { status } = a; const h = new Map<string, string>(); for (const k of Object.keys(a.headers ?? {})) h.set(k.toLowerCase(), String((a.headers as Record<string, string>)[k]).trim().toLowerCase());
  const cookies = h.get('set-cookie') ?? '';
  for (const r of T.headers) {
    const v = h.get(r.name); if (v === undefined || (r.status && !r.status.includes(status)) || (r.cookie && !any(r.cookie, cookies))) continue;
    if (r.is ? r.is.length && !r.is.includes(v) : !r.starts?.some((s) => v.startsWith(s))) continue;
    return r.family ? is(r.family as Family, r.kind) : check(r.kind);
  }
  const type = h.get('content-type') ?? ''; const bad = status >= 400;
  if (a.body && readable(status, type)) {
    let text = a.body.slice(0, PEEK).toLowerCase(); if (text.includes(';base64,')) text = text.replace(rx('data'), 'data:');
    const v = type.includes('json') ? T.data.filter((r) => said(r.marks, text)).map((r) => check(r.kind))[0] : read(text, status, bad, a.asked ?? 'page'); if (v) return v;
  }
  if (status === 451) return is('country', '451');
  if (status === 429) return is('limited', '429');
  if (status === 401 || status === 402) return is('locked', String(status));
  if (status === 404 || status === 410) return is('gone', String(status));
  if (status === 403) return is('refused', '403');
  return is(status >= 500 ? 'down' : 'none', bad ? String(status) : '');
}

/** Whether the text of such an answer says anything: a page's always, data and plain words only when it is a refusal. */
export const readable = (status: number, type: string): boolean => status >= 200 && status !== 204 && (status < 300 || status >= 400) && (!type || /html/.test(type) || (status >= 400 && /json|text\/plain/.test(type)));

function read(text: string, status: number, bad: boolean, asked: string): Verdict | null {
  const p = new Page(text); const widget = (): Rule | undefined => T.widgets.find((r) => said(r.marks, text));
  for (const r of T.pages) if (said(r.marks, text) && (!r.wall || p.wall)) return check(r.kind, widget());
  for (const r of T.refusals) {
    if (!(bad || r.ok) || !said(r.marks, text) || (r.wall && !p.wall)) continue;
    if (r.kind !== 'cloudflare') return is('refused', r.kind);
    const code = rx('errorCode').exec(text)?.[1]; if (status >= 520 && status <= 530) return is('down', String(status));
    return is(code === '1009' ? 'country' : code === '1015' ? 'limited' : 'refused', code ? `cloudflare-${code}` : 'cloudflare');
  }
  if (bad && any(T.words.country, text) && p.length < T.wall.text) return is('country', 'words');
  if (!p.wall) return null;
  const words = any(T.words.checking, text);
  const there = (): Rule | undefined => (words || NO.includes(status) ? widget() : T.widgets.find((r) => said(r.shown ?? r.marks, text)));
  if (bad || asked !== 'page') {
    const w = there(); if (w) return check(w.kind);
    const work = any(T.words.work, text); const script = rx('checkScript').test(text);
    if (work && (script || words)) return check('own-pow');
    if (script && (words || (any(T.words.script, text) && !widget()))) return check('unknown');
    return rx('cookieScript').test(text) ? check('cookie-script') : null;
  }
  if (count(text, 'password') || count(text, 'scripts') > T.wall.okScripts || p.length >= T.wall.okText) return null;
  const w = there(); if (w) return check(w.kind);
  if (words && any(T.words.work, text)) return check('own-pow');
  return text.length < T.wall.okLength && rx('cookieScript').test(text) ? check('cookie-script') : null;
}

export const isCheck = (a: Answer): boolean => judge(a).family === 'check';
/** The kinds of check there are, for the tests and for a table of words that has to know them all. */
export const checkKinds = (): Record<string, { who: CheckWho; asks: CheckAsks; pass?: string[] }> => T.kinds;
