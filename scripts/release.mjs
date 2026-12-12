#!/usr/bin/env node
// One command to release an app, from its work branch up to the merge — and no further: the push to main is the owner's
// (or an agent's on the owner's word). Plain Node, no dependencies. Dry run unless --write.
//
//   node scripts/release.mjs <tools|reader> <version> [--notes-ok] [--write] [--branch <name>] [--repo <owner/name>] [--wait-min <m>]
//
// In order (docs/RELEASING.md «The order»):
//   1. scripts/release-prep.mjs <app> <version> (--write): both version fields bumped, the notes file made from the template
//      when it is not there yet.
//   2. Without --notes-ok it stops here: write (or read) apps/<app>/docs/notes/v<version>.md, then run it again with --notes-ok.
//   3. scripts/release-check.mjs <app> (the release's own gate) and the static preflight (scripts/preflight.mjs <app> --no-tests).
//   4. Commits «chore(<app>): release <version> [full]» (the bump and the notes; nothing when they are committed already)
//      and pushes the work branch (git push origin HEAD:<branch>; a rejected push stops it: never forced).
//   5. Finds — or waits for (--wait-min, default 60) — the green full Preflight of these files: scripts/find-green-preflight.mjs,
//      the lookup the release itself makes, in which a version-only bump keeps an earlier green run (it is reused at once).
//      A failed Preflight of this commit stops the wait.
//   6. Prints the exact merge command, its message carrying «[<app> only]» (scripts/release-guard.mjs: the other app's release
//      workflow then skips), and stops.
// The dry run runs release-prep's own dry run and one look for a green run, and prints every other step without doing it.
// GitHub: the gh command line when there is one, else GH_TOKEN / GITHUB_TOKEN with the REST API; the repository from --repo, GITHUB_REPOSITORY or
// the origin remote. Tests: scripts/release.test.mjs (the pure parts).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findGreen, fullAppsOf } from './find-green-preflight.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OTHER = { tools: 'reader', reader: 'tools' };

export function parseArgs(argv) {
  const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const app = argv.find((a) => a === 'tools' || a === 'reader');
  const version = argv.find((a) => /^\d+\.\d+\.\d+$/.test(a));
  const errors = [];
  if (!app) errors.push('the app: tools or reader');
  if (!version) errors.push('the version: x.y.z');
  return { app, version, write: argv.includes('--write'), notesOk: argv.includes('--notes-ok'), branch: opt('--branch'), repo: opt('--repo'), waitMin: Number(opt('--wait-min') || 60), errors };
}

export const commitMessage = (app, version) => `chore(${app}): release ${version} [full]`;

// The merge, as the owner runs it. The marker stops the other app's release workflow (a merge that touches shared/** or
// repo/** starts both) — left out when the branch releases the other app too (its version differs from main's).
export function mergeCommand({ app, version, branch, otherReleases }) {
  const msg = `release(${app}): ${version}${otherReleases ? '' : ` [${app} only]`}`;
  return [`git fetch origin main ${branch}`, 'git checkout -B main origin/main', `git merge --no-ff -m "${msg}" origin/${branch}`, 'git push origin main'].join(' && ');
}

// owner/name from a remote URL (https://github.com/o/r(.git), git@github.com:o/r.git, a proxy URL ending in /o/r)
export const repoOf = (url) => { const m = String(url || '').trim().match(/[/:]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/); return m ? `${m[1]}/${m[2]}` : null; };

// What the wait does after one look: {done, ok, say}.
export function afterLook({ green, headRuns, waitedMin, waitMin }) {
  if (green && green.found) return { done: true, ok: true, say: `green full Preflight: ${green.reason}${green.run_url ? ` — ${green.run_url}` : ''}` };
  const failed = (headRuns || []).find((r) => r.status === 'completed' && r.verdict && r.verdict.conclusion !== 'success' && r.verdict.conclusion !== 'skipped');
  if (failed) return { done: true, ok: false, say: `the Preflight of this commit failed (${failed.verdict.name}: ${failed.verdict.conclusion}) — ${failed.html_url || failed.id}` };
  if (waitedMin >= waitMin) return { done: true, ok: false, say: `no green full Preflight of these files after ${waitMin} min (${green ? green.reason : 'no answer'})` };
  const running = (headRuns || []).filter((r) => r.status !== 'completed').length;
  return { done: false, say: running ? `the Preflight of this commit is running (${running} run${running > 1 ? 's' : ''}); looking again in a minute` : `no Preflight run of this commit yet${waitedMin >= 5 ? ' (does the push touch apps/**? «[full]» is in the message)' : ''}; looking again in a minute` };
}

// ---------- command line ----------
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const a = parseArgs(process.argv.slice(2));
  if (a.errors.length) { console.error(`usage: node scripts/release.mjs <tools|reader> <version> [--notes-ok] [--write] [--branch <name>] [--repo <owner/name>] [--wait-min <m>]\nmissing: ${a.errors.join(', ')}`); process.exit(2); }
  const { app, version } = a;
  const sh = (cmd, args, { show = true } = {}) => { if (show) console.log(`$ ${cmd} ${args.join(' ')}`); const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: show ? ['ignore', 'inherit', 'inherit'] : 'pipe', maxBuffer: 64 << 20 }); return r; };
  const git = (...args) => { const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
  const stop = (msg, code = 1) => { console.error(`\nrelease: ${msg}`); process.exit(code); };
  const step = (n, text) => console.log(`\n== ${n}. ${text}${a.write ? '' : '  (dry run)'}`);

  const branch = a.branch || git('symbolic-ref', '--short', '-q', 'HEAD');
  if (!branch) stop('HEAD is detached: name the work branch with --branch <name>');
  if (branch === 'main') stop('this is main: a release is prepared on its work branch, and merged to main by the owner');
  const dirty = (git('status', '--porcelain') || '').split('\n').filter(Boolean);
  if (dirty.length && !a.write) console.log(`(the working tree has changes: ${dirty.slice(0, 5).join(', ')} — --write refuses to start until they are committed or removed)`);
  if (dirty.length && a.write) stop(`the working tree has changes (${dirty.slice(0, 5).join(', ')}): commit or remove them first, so the release commit holds only the release`);

  step(1, `release-prep: ${app} ${version}`);
  if (sh('node', ['scripts/release-prep.mjs', app, version, ...(a.write ? ['--write'] : [])]).status !== 0) stop('release-prep refused (above)');
  if (!a.notesOk) {
    console.log(`\nNext: write or read apps/${app}/docs/notes/v${version}.md, then: node scripts/release.mjs ${app} ${version} --notes-ok${a.write ? ' --write' : ''}`);
    if (a.write) process.exit(3);
    console.log('(with --write it stops here until --notes-ok; the rest of the dry run follows)');
  }

  step(2, 'the release check and the static preflight');
  if (a.write) {
    if (sh('node', ['scripts/release-check.mjs', app]).status !== 0) stop('the release check failed (above)');
    if (sh('node', ['scripts/preflight.mjs', app, '--no-tests']).status !== 0) stop('the static preflight failed (above)');
  } else console.log(`$ node scripts/release-check.mjs ${app}\n$ node scripts/preflight.mjs ${app} --no-tests`);

  step(3, `commit «${commitMessage(app, version)}» and push ${branch}`);
  if (a.write) {
    const changed = (git('status', '--porcelain', '--', `apps/${app}`) || '').split('\n').filter(Boolean);
    if (changed.length) {
      if (sh('git', ['add', '--', `apps/${app}/package.json`, `apps/${app}/desktop/package.json`, `apps/${app}/docs/notes/v${version}.md`]).status !== 0) stop('git add failed');
      const left = (git('status', '--porcelain', '--', `apps/${app}`) || '').split('\n').filter((l) => l && !/^[AM] /.test(l));
      if (left.length) stop(`other files of the app changed besides the release's: ${left.join(', ')}`);
      if (sh('git', ['commit', '-q', '-m', commitMessage(app, version)]).status !== 0) stop('git commit failed');
    } else console.log('(nothing to commit: the bump and the notes are committed already)');
    if (sh('git', ['push', 'origin', `HEAD:${branch}`]).status !== 0) stop(`the push was rejected: git fetch origin ${branch}, git merge --no-edit origin/${branch}, then run this again (never force)`);
  } else console.log(`$ git add apps/${app}/package.json apps/${app}/desktop/package.json apps/${app}/docs/notes/v${version}.md\n$ git commit -m "${commitMessage(app, version)}"\n$ git push origin HEAD:${branch}`);

  step(4, 'the green full Preflight of these files');
  const repo = a.repo || process.env.GITHUB_REPOSITORY || repoOf(git('remote', 'get-url', 'origin'));
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const hasGh = spawnSync('gh', ['--version'], { stdio: 'ignore' }).status === 0;
  const api = async (p) => {
    if (token && !hasGh) { const r = await fetch(`${process.env.GITHUB_API_URL || 'https://api.github.com'}/repos/${repo}${p}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'kurokawa-release' } }); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); }
    const r = spawnSync('gh', ['api', `repos/${repo}${p}`], { encoding: 'utf8', maxBuffer: 64 << 20 }); if (r.status !== 0) throw new Error(`gh api ${p}: ${(r.stderr || '').trim().split('\n')[0]}`); return JSON.parse(r.stdout);
  };
  const fetchCommit = (c) => spawnSync('git', ['fetch', '--no-tags', '--depth=1', 'origin', c], { cwd: ROOT, stdio: 'ignore' }).status === 0;
  const head = git('rev-parse', 'HEAD');
  const t0 = Date.now(); let res;
  for (;;) {
    let green = null; let headRuns = [];
    try {
      green = await findGreen({ app, sha: head, cwd: ROOT, api, fetchCommit });
      headRuns = (await api(`/actions/workflows/preflight.yml/runs?head_sha=${head}&per_page=20`))?.workflow_runs || [];
      for (const r of headRuns) if (r.status === 'completed') r.verdict = ((await api(`/actions/runs/${r.id}/jobs?filter=latest&per_page=100`))?.jobs || []).find((j) => fullAppsOf(j.name));
    } catch (e) { green = { found: false, reason: `the lookup failed: ${(e && e.message) || e}` }; }
    res = afterLook({ green, headRuns, waitedMin: (Date.now() - t0) / 60000, waitMin: a.write ? a.waitMin : 0 });
    console.log(res.say);
    if (res.done) break;
    await new Promise((r) => setTimeout(r, 60000));
  }
  if (!res.ok && a.write) stop('no merge without a green full Preflight');

  step(5, 'the merge (yours to run: this script never pushes to main)');
  const otherVersion = (ref) => { const t = git('show', `${ref}:apps/${OTHER[app]}/package.json`); try { return JSON.parse(t).version; } catch { return null; } };
  const mainV = otherVersion('origin/main'); const branchV = otherVersion('HEAD');
  const otherReleases = !!(mainV && branchV && mainV !== branchV);
  if (otherReleases) console.log(`(${OTHER[app]} is released by this branch too — ${mainV} -> ${branchV} —: no «[${app} only]» marker, both release workflows run)`);
  console.log(`\n${mergeCommand({ app, version, branch, otherReleases })}\n`);
}
