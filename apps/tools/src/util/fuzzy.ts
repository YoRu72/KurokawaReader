// Typo-tolerant, ranked matching for the settings search: a query scored against a row's words, the best first.
// Tiers, highest first: the same words, the start, a whole word, a word's start, a piece anywhere, every word of a
// several-word query, an abbreviation spelled through the words («hwdec» — hardware decoding), then a near miss of one
// to three letters («subtile» — subtitles). -1 when nothing matches. Both sides are expected folded (util/arNorm.ts).
const ALNUM = /[\p{L}\p{N}]/u;
const isAlnum = (c: string | undefined): boolean => !!c && ALNUM.test(c);

/** `s` with every run of other characters made one space. */
function phrase(s: string): string {
  let out = ''; let space = false;
  for (const c of s) {
    if (!isAlnum(c)) { if (!space && out) { out += ' '; space = true; } } else { out += c; space = false; }
  }
  return out.trimEnd();
}

/** Edit distance up to `max`, or -1 when it is more (stops a row early once every cell is past it). */
function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return -1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i); let cur = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i; let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, cur[j]);
    }
    if (low > max) return -1;
    [prev, cur] = [cur, prev];
  }
  return prev[b.length] <= max ? prev[b.length] : -1;
}

/** A near miss: 1 letter off for short words, 2 up to eight letters, 3 beyond; -1 when the same or farther. */
function typo(q: string, w: string): number {
  if (q.length < 3) return -1;
  const max = q.length <= 4 ? 1 : q.length <= 8 ? 2 : 3;
  const d = levenshtein(q, w, max);
  return d >= 1 && d <= max ? d : -1;
}
const typoScore = (q: string, w: string): number => { const d = typo(q, w); return d > 0 ? 320 - d * 70 : -1; };

function wordScore(token: string, word: string): number {
  if (word === token) return 100;
  if (word.startsWith(token)) return 80;
  if (token.length >= 2 && word.includes(token)) return 60;
  const d = typo(token, word);
  return d > 0 ? Math.max(10, 55 - d * 15) : -1;
}

/** The query's letters found in order through the target, counted only when most fall on word starts or run on. */
function subsequence(q: string, t: string): number {
  if (q.length < 2 || t.length < q.length) return -1;
  const need = Math.max(2, Math.floor((q.length + 1) / 2));
  // (Memoised: a long row and a long query would otherwise branch too often.)
  const memo = new Map<string, number>();
  const go = (qi: number, ti: number, run: number, meaningful: number, bonus: number): number => {
    if (qi === q.length) return meaningful >= need ? 260 + Math.min(140, bonus) : -1;
    if (ti >= t.length || t.length - ti < q.length - qi) return -1;
    const key = `${qi},${ti},${run},${meaningful},${bonus}`; const got = memo.get(key); if (got !== undefined) return got;
    const boundary = ti === 0 || !isAlnum(t[ti - 1]);
    let best: number;
    if (q[qi] === t[ti] && (qi > 0 || boundary)) {
      const r = run + 1;
      const take = go(qi + 1, ti + 1, r, meaningful + (r > 1 ? 1 : 0) + (boundary ? 1 : 0), bonus + (boundary ? 25 : 0) + 10 + r * 5);
      best = boundary ? take : Math.max(take, go(qi, ti + 1, 0, meaningful, bonus));
    } else best = go(qi, ti + 1, 0, meaningful, bonus);
    memo.set(key, best); return best;
  };
  return go(0, 0, 0, 0, 0);
}

/** How well `query` matches `target`: higher is better, -1 for no match. */
export function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase(); const t = target.trim().toLowerCase();
  if (!q || !t) return -1;
  if (q === t) return 1000;
  const qn = phrase(q); const tn = phrase(t); if (!qn || !tn) return -1;
  if (qn === tn) return 980;
  if (t.startsWith(q) || tn.startsWith(qn)) return 850 + (100 - Math.min(100, Math.min(t.length, tn.length)));
  const words = tn.split(' ');
  if (words.some((w) => w === qn || w === q)) return 750;
  const pw = words.find((w) => w.startsWith(qn) || w.startsWith(q));
  if (pw) return 650 + (50 - Math.min(50, pw.length));
  const at = tn.includes(qn) ? tn.indexOf(qn) : t.indexOf(q);
  if (at >= 0) return 600 - Math.min(50, at);
  const tokens = qn.split(' ');
  if (tokens.length > 1) {
    const left = [...words]; let sum = 0; let all = true;
    for (const tok of tokens) {
      let best = -1, bi = -1;
      left.forEach((w, i) => { const s = wordScore(tok, w); if (s > best) { best = s; bi = i; } });
      if (best <= 0 || bi < 0) { all = false; break; }
      sum += best; left.splice(bi, 1);
    }
    if (all) return 400 + Math.floor(sum / tokens.length);
  }
  const sub = subsequence(qn, t); if (sub > 0) return sub;
  const typoBest = Math.max(-1, ...words.map((w) => typoScore(qn, w))); if (typoBest > 0) return typoBest;
  if (Math.abs(qn.length - tn.length) <= 3) { const whole = typoScore(qn, tn); if (whole > 0) return whole; }
  return -1;
}
