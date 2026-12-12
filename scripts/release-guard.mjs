#!/usr/bin/env node
// The first job of each release workflow: is this push a release of THIS app? A merge to main that touches shared/** or
// repo/** starts both release workflows; the merge message says which app is meant, and the other one stops here, green,
// with nothing built or published:
//   · the head commit's message contains «[tools only]» → the Reader's workflow skips; «[reader only]» → Tools' skips;
//   · a commit of the push (not the head) carries the other app's marker, and this app's version in package.json already has
//     a published release (Tools tools-v<version>, the Reader v<version>): nothing new to publish, it skips too.
// Everything else builds as before: no marker, both markers, a manual run («Run workflow»), and any doubt (no token, the
// lookup failed) — a guard can only stop a release that was not meant, never make one weaker.
//
//   node scripts/release-guard.mjs <tools|reader> [--github-output <file>]
//   env: EVENT (github.event_name), HEAD_MSG (the head commit's message), PUSH_MSGS (JSON list of the push's commit messages),
//        GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL (the release lookup, only when a non-head commit has the marker)
// Writes «go=true|false» and «why=…» to --github-output and one line to $GITHUB_STEP_SUMMARY.
// Tests: scripts/release-guard.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MARK = { tools: '[tools only]', reader: '[reader only]' };
export const NAME = { tools: 'Tools', reader: 'the Reader' };
export const tagOf = (app, v) => (app === 'tools' ? `tools-v${v}` : `v${v}`);
const has = (mark, text) => String(text || '').toLowerCase().includes(mark);

// {go, why} — or {lookup: true} when the answer depends on whether this version is already published.
export function decide({ app, event, headMsg = '', pushMsgs = [], version = '', published }) {
  const other = app === 'tools' ? 'reader' : 'tools';
  if (event !== 'push') return { go: true, why: `started by ${event || 'hand'}: always built` };
  const mineHead = has(MARK[app], headMsg), theirsHead = has(MARK[other], headMsg);
  if (theirsHead && mineHead) return { go: true, why: `the head commit carries both ${MARK.tools} and ${MARK.reader}: built as without a marker` };
  if (theirsHead) return { go: false, why: `the merge says «${MARK[other]}»: this push is a release of ${NAME[other]}, not of ${NAME[app]}; nothing is built or published here` };
  if (mineHead) return { go: true, why: `the merge says «${MARK[app]}»` };
  if (pushMsgs.some((m) => has(MARK[other], m)) && !pushMsgs.some((m) => has(MARK[app], m))) {
    if (published === undefined) return { lookup: true };
    if (published) return { go: false, why: `a commit of this push says «${MARK[other]}» and ${NAME[app]} ${version} is already published (${tagOf(app, version)}): nothing new to release here` };
    return { go: true, why: `a commit of this push says «${MARK[other]}», but ${tagOf(app, version)} is not published yet: built as without a marker` };
  }
  return { go: true, why: 'no release marker: built as always' };
}

// ---------- command line ----------
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const argv = process.argv.slice(2); const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const app = argv.find((a) => a === 'tools' || a === 'reader');
  if (!app) { console.error('usage: node scripts/release-guard.mjs <tools|reader> [--github-output <file>]'); process.exit(2); }
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let version = ''; try { version = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps', app, 'package.json'), 'utf8')).version || ''; } catch {}
  let pushMsgs = []; try { pushMsgs = JSON.parse(process.env.PUSH_MSGS || '[]') || []; } catch {}
  const input = { app, event: process.env.EVENT, headMsg: process.env.HEAD_MSG, pushMsgs, version };
  let res = decide(input);
  if (res.lookup) {
    let published = false; // (any doubt: not published, so the release is built)
    try {
      const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, api = process.env.GITHUB_API_URL || 'https://api.github.com';
      if (repo && token && version) { const r = await fetch(`${api}/repos/${repo}/releases/tags/${tagOf(app, version)}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'kurokawa-release' } }); published = r.status === 200; }
    } catch {}
    res = decide({ ...input, published });
  }
  const line = `### Release guard (${NAME[app]}): ${res.go ? 'build' : 'SKIPPED'} — ${res.why}`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n');
  const out = opt('--github-output');
  if (out) fs.appendFileSync(out, `go=${res.go}\nwhy=${String(res.why).replace(/[\r\n]+/g, ' ')}\n`);
  process.exit(0);
}
