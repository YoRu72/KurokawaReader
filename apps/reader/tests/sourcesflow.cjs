// The sources end to end (tests/sources/flow.cjs: archive.org and Shamela against their stand-in, a web folder),
// from the top level so the preflight and the release workflow run it. The books it serves are gathered into a
// temp folder from the samples and the PDF test's file. Fails on any FAIL line or a non-zero exit.
// node tests/sourcesflow.cjs
const { spawn } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-sources-books-'));
for (const [from, name] of [['../public/samples/alice-in-wonderland.epub'], ['../public/samples/maqamat-al-hariri.epub'], ['pdfsearch/sample.pdf']]) fs.copyFileSync(path.join(__dirname, from), path.join(dir, name ?? path.basename(from)));
const child = spawn(process.execPath, [path.join(__dirname, 'sources', 'flow.cjs'), dir], { stdio: ['ignore', 'pipe', 'inherit'] });
let fails = 0; let buf = '';
child.stdout.on('data', (d) => { process.stdout.write(d); buf += d; const lines = buf.split('\n'); buf = lines.pop(); fails += lines.filter((l) => l.startsWith('FAIL')).length; });
child.on('close', (code) => {
  if (buf.startsWith('FAIL')) fails++;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails || code ? `sourcesflow: ${fails} failed check(s), exit ${code}` : 'sourcesflow: all checks passed');
  process.exit(fails || code ? 1 : 0);
});
