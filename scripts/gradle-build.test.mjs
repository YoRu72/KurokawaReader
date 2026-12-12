#!/usr/bin/env node
// node scripts/gradle-build.test.mjs — scripts/gradle-build.sh with a made-up ./gradlew: a download failure is tried once
// more after the pause, any other failure is not, and a second download failure still fails. No network, no Gradle.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'gradle-build.sh');
let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' ' + JSON.stringify(extra ?? ''))); if (!cond) fails++; };
// a ./gradlew that answers with the lines given for its 1st, 2nd … call (exit 1 when the line says FAILED)
const fake = (answers) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-gradle-'));
  fs.writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(answers));
  fs.writeFileSync(path.join(dir, 'gradlew'), `#!/usr/bin/env bash\nn=$(cat calls 2>/dev/null || echo 0); n=$((n+1)); echo $n > calls\nline=$(node -e "console.log(require('./answers.json')[$n-1] || 'BUILD SUCCESSFUL')")\necho "args: $*"; echo "$line"\ncase "$line" in *FAILED*) exit 1;; esac\n`);
  fs.chmodSync(path.join(dir, 'gradlew'), 0o755);
  const r = spawnSync('bash', [SCRIPT, path.join(dir, 'build.log'), 'assembleRelease', '--no-daemon'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GRADLE_RETRY_PAUSE: '0' } });
  const calls = +(fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim());
  const log = fs.readFileSync(path.join(dir, 'build.log'), 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: r.status, calls, log, out: r.stdout };
};

let r = fake(['BUILD SUCCESSFUL']);
ok('a build that passes runs once, exit 0, its output in the log and on stdout', r.code === 0 && r.calls === 1 && /args: assembleRelease --no-daemon/.test(r.log) && /BUILD SUCCESSFUL/.test(r.out), r);
r = fake(['> Could not GET https://repo.maven.apache.org/x.pom. Received status code 429 from server: Too Many Requests BUILD FAILED', 'BUILD SUCCESSFUL']);
ok('Maven Central\'s 429: tried once more after the pause, then passes', r.code === 0 && r.calls === 2 && /trying once more/.test(r.out) && /429/.test(r.log), r);
r = fake(['Read timed out BUILD FAILED', 'Read timed out BUILD FAILED']);
ok('a download that fails twice fails, tried only once more', r.code === 1 && r.calls === 2, r);
r = fake(['error: cannot find symbol KtMpv BUILD FAILED', 'BUILD SUCCESSFUL']);
ok('a compile error is never retried', r.code === 1 && r.calls === 1, r);
r = fake(['R8: Missing class com.example.X BUILD FAILED']);
ok('an R8 failure is never retried', r.code === 1 && r.calls === 1, r);
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
