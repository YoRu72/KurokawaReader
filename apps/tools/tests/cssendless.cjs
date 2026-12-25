// node tests/cssendless.cjs — what the styles move for as long as something waits (animation … infinite): by transform and
// opacity only. Those two cost the page nothing while they run; anything else has it styled and drawn anew at every
// picture of the screen, also on a page nobody touches. And no glass that does not ask the reader's choice.
const fs = require('node:fs'), path = require('node:path'); const SRC = path.join(__dirname, '..', 'src'); let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const read = (dir, as) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.css')).map((f) => [as + f.replace(/\\/g, '/'), fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]);
const files = [...read(SRC, ''), ...read(path.join(SRC, '..', '..', '..', 'shared', 'comic-ts'), 'comic-ts/')]; // (the manga reader brings the comic viewer's along)
const FREE = new Set(['transform', 'opacity', 'translate', 'rotate', 'scale']);
/** (Still to be done, each seldom seen: taken out here when it is.) */
const LATER = ['styles/aisearch.css ai-sheen', 'styles/manga-personhead.css kr-shimmer', 'styles/picture-viewer.css kr-shimmer', 'styles/quotecard.css qc-busy', 'styles/tools.css files-reading'];
const moves = new Map(), ends = new Map(); for (const [, s] of files) for (const m of s.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)) { ends.set(m[1], new Set([...m[2].matchAll(/([^{}]*)\{/g)].flatMap((b) => b[1].split(',').map((x) => x.trim().replace(/^from$/, '0%').replace(/^to$/, '100%'))))); moves.set(m[1], new Set([...m[2].matchAll(/\{([^{}]*)\}/g)].flatMap((b) => b[1].split(';').map((d) => d.split(':')[0].trim()).filter(Boolean)))); }
const endless = files.flatMap(([f, s]) => [...s.matchAll(/animation:\s*([^;}]*\binfinite\b[^;}]*)/g)].map((m) => [f, m[1].split(/[\s,]+/).find((w) => moves.has(w)) ?? m[1].trim()]));
ok('they are found', endless.length > 20 && moves.size > 60, [endless.length, moves.size]);
// (An end left out is looked up in the styles at every picture, where a ::before moves inside of something that moves too.)
ok('the spinner, the light and the lines name both ends of their way', ['spinner-turn', 'spinner-shape', 'kr-sheen', 'kr-along'].every((n) => ends.get(n)?.has('0%') && ends.get(n).has('100%')));
const dear = [...new Set(endless.filter(([, n]) => [...(moves.get(n) ?? ['?'])].some((p) => !FREE.has(p))).map((x) => x.join(' ')))].sort(); ok('moved, turned and faded, nothing else', dear.every((x) => LATER.includes(x)), dear.filter((x) => !LATER.includes(x))); ok('and none on the list that is done', LATER.every((x) => dear.includes(x)), LATER.filter((x) => !dear.includes(x)));
for (const f of ['styles/manga-library.css', 'styles/manga-days.css']) { const s = files.find((x) => x[0] === f)[1], own = [...s.matchAll(/backdrop-filter:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((v) => v !== 'none' && !v.startsWith('var(--g-filter')); ok(`${f}: glass as the reader chose it`, !own.length && /data-glass='off'/.test(s), own); }
console.log(fails ? `cssendless: ${fails} FAILED` : 'cssendless: passed'); process.exit(fails ? 1 : 0);
