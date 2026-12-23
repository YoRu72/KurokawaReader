// node tests/downloader.cjs: the Android downloader (native/android/KrDownloader.java), compiled and run on its own
// (tests/native/downloader): several connections, answers cut short, ranges ignored, no size, an empty file, and a
// phone's network — none for a moment, connections that drop, one that goes silent. Needs a Java (javac).
const { execFileSync, spawn } = require('node:child_process'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const here = path.join(__dirname, 'native', 'downloader'); const root = path.join(__dirname, '..');
try { execFileSync('javac', ['-version'], { stdio: 'ignore' }); } catch { console.log('downloader: javac is not here'); process.exit(process.env.GITHUB_ACTIONS ? 1 : 0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-dl-'));
const SIZE = 4 * 1024 * 1024; const srv = spawn(process.execPath, [path.join(here, 'server.cjs')], { env: { ...process.env, SIZE: String(SIZE), RATE: String(1024 * 1024) }, stdio: ['ignore', 'pipe', 'inherit'] });
const end = (code) => { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(code); };
srv.stdout.once('data', (b) => {
  const [sha, port] = String(b).trim().split(' ');
  try {
    execFileSync('javac', ['-nowarn', '-encoding', 'UTF-8', '-d', dir, path.join(root, 'native', 'android', 'KrDownloader.java'), path.join(here, 'Run.java')], { stdio: 'inherit' });
    execFileSync('java', ['-Djava.net.useSystemProxies=false', '-cp', dir, 'app.kurokawa.reader.Run', `http://127.0.0.1:${port}`, sha, dir, String(SIZE)], { stdio: 'inherit' });
  } catch (e) { console.log('downloader: FAILED', e.status ?? e); end(1); }
  end(0);
});
