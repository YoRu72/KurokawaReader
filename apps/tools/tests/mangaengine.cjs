// The engine that runs the manga sources (core/kt-manga): that its answers are still the shapes the page expects, and then
// its own Kotlin tests, when Gradle and a Java 21 are here. Those use a made-up site and an extension of our own.
// usage: node tests/mangaengine.cjs [--shapes]   (--shapes: only the first part)
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'core/kt-manga');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' — ' + detail}`); if (!ok) failed++; };

const ts = read('src/manga/engine.ts');
const MAIN = 'core/kt-manga/engine-core/src/main/kotlin/app/kurokawa/manga/';
const wire = read(MAIN + 'Wire.kt');

const pageKinds = [...(/type EngineErrorKind = ([^;]+);/.exec(ts) || [])[1].matchAll(/'([\w-]+)'/g)].map((m) => m[1]).sort();
const kinds = [...read(MAIN + 'Fault.kt').matchAll(/^ {4}[A-Z_]+\("([\w-]+)", \d+\)/gm)].map((m) => m[1]).sort();
check('the same kinds of error', pageKinds.join() === kinds.join(), `page ${pageKinds} / engine ${kinds}`);

// Every field the page knows is written under that name and is left out only where the page allows it.
const interfaceBody = (name) => {
  const text = ts.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); const at = text.indexOf(`export interface ${name} {`); if (at < 0) return '';
  let i = text.indexOf('{', at), depth = 0; const from = i + 1; for (; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && !--depth) break; }
  return text.slice(from, i);
};
const fields = (text) => new Map(text.replace(/\{[^{}]*\}/g, 'x').split(/[;\n]/).map((f) => /^\s*(\w+)(\?)?:/.exec(f)).filter(Boolean).map((m) => [m[1], !!m[2]]));
for (const [page, engine] of [['EngineSource', 'WireSource'], ['EngineManga', 'WireManga'], ['EngineChapter', 'WireChapter'], ['EnginePage', 'WirePage'], ['EnginePref', 'WirePref'], ['EngineList', 'WireList'],
  ['EngineRepo', 'WireRepo'], ['EngineRepoLook', 'WireLook'], ['EngineWaiting', 'WireWaiting'], ['EngineCheck', 'WireCheck'], ['EngineStopped', 'WireStopped']]) {
  const want = fields(interfaceBody(page));
  const body = (new RegExp(`^class ${engine}\\(([\\s\\S]*?)\\)(?: \\{)?$`, 'm').exec(wire) || [])[1] || '';
  const have = new Map([...body.matchAll(/val (\w+): ([^,=\n]+(?:<[^>]*>)?\??)/g)].map((m) => [m[1], m[2].trim().endsWith('?')]));
  const wrong = [...want].filter(([k, optional]) => !have.has(k) || (have.get(k) && !optional)).map(([k]) => k);
  check(`${page} is what the engine writes`, want.size > 1 && !wrong.length, `missing or not always there: ${wrong} (of ${[...want.keys()]})`);
}
const repoFaults = [...(/type RepoFault = ([^;]+);/.exec(ts) || [])[1].matchAll(/'([\w-]+)'/g)].map((m) => m[1]).sort();
const engineFaults = [...(/enum class RepoFault[\s\S]*?\n\}/.exec(read(MAIN + 'Fault.kt')) || [''])[0].matchAll(/\("([\w-]+)"\)/g)].map((m) => m[1]).sort();
check('the same faults of a repository', repoFaults.join() === engineFaults.join(), `page ${repoFaults} / engine ${engineFaults}`);
const server = read(MAIN + 'http/EngineServer.kt');
for (const m of ['sources', 'popular', 'latest', 'search', 'filters', 'details', 'chapters', 'pages', 'prefs', 'setPref', 'repos', 'lookRepo', 'addRepo', 'removeRepo', 'setRepo', 'waiting', 'stopped', 'forgetSite']) check(`/${m} is answered`, new RegExp(`^  ${m}\\??\\(`, 'm').test(ts) && server.includes(`/${m}"`), 'not on both sides');

function kotlin() {
  const env = { ...process.env };
  if (env.JAVA_HOME_21_X64) env.JAVA_HOME = env.JAVA_HOME_21_X64;
  const run = (args, opt = {}) => spawnSync('gradle', args, { env, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64e6, ...opt });
  const v = run(['--version']);
  if (v.error || v.status !== 0) return console.log('SKIP the Kotlin tests: no Gradle here');
  const java = +(/(?:Launcher )?JVM:\s+(\d+)/.exec(v.stdout) || [])[1];
  if (!(java >= 21)) return console.log(`SKIP the Kotlin tests: they need Java 21, Gradle runs on ${java || 'something else'}`);
  const r = run(['-p', DIR, ':engine-core:test', ':engine-desktop:test', '--console=plain', '--no-daemon'], { timeout: 15 * 60e3 });
  const sum = { tests: 0, failures: 0, errors: 0 };
  if (r.status === 0) for (const out of ['engine-core', 'engine-desktop'].map((m) => path.join(DIR, m, 'build/test-results/test'))) for (const f of fs.readdirSync(out).filter((x) => x.endsWith('.xml'))) { const t = fs.readFileSync(path.join(out, f), 'utf8'); for (const k in sum) sum[k] += +(new RegExp(` ${k}="(\\d+)"`).exec(t) || [])[1] || 0; }
  check(`the Kotlin tests (${sum.tests})`, r.status === 0 && sum.tests > 0 && !sum.failures && !sum.errors, `\n${((r.stdout || '') + (r.stderr || '')).split('\n').filter((l) => l.trim() && !/^> Task|^Picked up/.test(l)).slice(-60).join('\n')}`);
}
if (!process.argv.includes('--shapes')) kotlin();

console.log(failed ? `mangaengine: ${failed} FAILED` : 'mangaengine: passed');
process.exit(failed ? 1 : 0);
