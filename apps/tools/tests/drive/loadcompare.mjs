// Two runs of the manga drive's «load» part side by side, phase by phase: what the phone bore in the first and in the second.
//   node tests/drive/loadcompare.mjs <first load.json> <second load.json>
// Prints Markdown. An emulator on a borrowed machine is not twice the same: a difference below a tenth is none.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { KINDS as ASKED } from './mangasite.mjs';
import { restWords } from './phoneload.mjs';

const KINDS = [
  ['whole phone, % of all processors', (p) => p.machine.part], ['the app, % of one', (p) => p.cpu.app.part], ['its page', (p) => p.cpu.page.part], ['the engine', (p) => p.cpu.engine.part], ['system_server', (p) => p.cpu.system.part], ['surfaceflinger', (p) => p.cpu.screen.part],
  ['engine, most threads', (p) => p.threads.engine?.most], ['app + page, most threads', (p) => (p.threads.app?.most ?? 0) + (p.threads.page?.most ?? 0)], ['memory at the end, MB (app + page + engine)', (p) => ['app', 'page', 'engine'].reduce((n, r) => n + (p.pss[r]?.[1] ?? 0), 0)], ['least free memory, MB', (p) => p.free.least, true],
  ['late frames, %', (p) => (p.frames?.n ? Math.round((100 * p.frames.late) / p.frames.n) : null)], ['9 of 10 frames in, ms', (p) => (p.frames?.n ? p.frames.p90 : null)], ['frames a second, untouched', (p) => p.idle?.fps], ['slow collections, ms', (p) => Math.round((p.gc.app?.ms ?? 0) + (p.gc.engine?.ms ?? 0))], ['classes looked at', (p) => p.classes.n], ['ended for want of memory', (p) => p.killed.length], ['questions to the site', (p) => p.asked?.site], ['longest silence, ms', (p) => p.silence?.longest], ['the middle answer to a press, ms', (p) => p.silence?.middle],
  ...Object.entries(ASKED).map(([k, name]) => [name, (p) => p.asked?.[k]]), ['APKs, in languages', (p) => p.asked?.langs?.apk], ['questions to sites, in languages', (p) => p.asked?.langs?.site],
];
const cell = (s) => String(s).replace(/\|/g, '/'), num = (v) => (v === null || v === undefined ? '–' : String(v));
/** «12 → 4 (−67%)»; in bold where it got worse by more than a tenth. (`up`: more of it is better.) */
export function change(a, b, up = false) {
  if (typeof a !== 'number' || typeof b !== 'number') return `${num(a)} → ${num(b)}`; if (a === b) return `${a}`; const part = a ? Math.round((100 * (b - a)) / Math.abs(a)) : null, worse = (up ? b < a : b > a) && Math.abs(b - a) >= 1 && (part === null || Math.abs(part) > 10); const says = `${a} → ${b}${!part ? '' : ` (${part > 0 ? '+' : '−'}${Math.abs(part)}%)`}`; return worse ? `**${says}**` : says;
}
export function compare(a, b) {
  const odd = [['test sources', 'sources'], ['works in the library', 'works'], ['extensions listed', 'listed'], ['processors', 'cores'], ['network', 'net']].filter(([, k]) => a[k] !== b[k]).map(([w, k]) => `${w}: ${a[k]} and ${b[k]}`); const names = [...new Map([...a.phases, ...b.phases].map((p) => [p.key, p.name]))];
  const of = (r, k) => r.phases.find((p) => p.key === k), about = (r) => `${r.app}${r.released ? ', the released build' : ''}, ${r.at}`; const out = ['#### What the phone bears, first → second', '', `First: ${about(a)}. Second: ${about(b)}.`, ''];
  if (odd.length) out.push(`**Not the same test:** ${odd.join('; ')}.`, ''); out.push(`| | ${names.map(([, n]) => cell(n)).join(' | ')} |`, `|---|${names.map(() => '---').join('|')}|`);
  for (const [name, f, up] of KINDS) { const l = names.map(([k]) => { const x = of(a, k), y = of(b, k); return !x || !y ? 'not in both' : cell(change(f(x), f(y), up)); }); /* (What neither run counted is no line.) */ if (l.some((v) => !['– → –', 'not in both'].includes(v))) out.push(`| ${name} | ${l.join(' | ')} |`); }
  for (const [r, w] of [[a, 'first'], [b, 'second']]) if (r.rest) out.push(...(out.at(-1).startsWith('|') ? [''] : []), `When nothing should happen (${w}): ${r.rest.ok ? 'at rest' : '**not at rest**'}; ${restWords(r.rest)}.`);
  const off = [[a, 'first'], [b, 'second']].flatMap(([r, w]) => r.phases.filter((p) => p.wrong).map((p) => `${p.name} (${w}): ${p.wrong}`)); if (off.length) out.push('', `Broke off: ${off.map(cell).join('; ')}.`); return out.join('\n') + '\n';
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a, b] = process.argv.slice(2); if (!a || !b) { console.error('node tests/drive/loadcompare.mjs <first load.json> <second load.json>'); process.exit(2); }
  process.stdout.write(compare(...[a, b].map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))));
}
