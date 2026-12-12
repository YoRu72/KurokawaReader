#!/usr/bin/env node
// Waits, inside a running workflow run, for an artifact another job of the SAME run uploads, so that a job can start at once,
// do its own set-up beside the build, and go on the moment the build's program exists, instead of `needs:` making it wait for
// the whole build job (and, across a reusable workflow, for every job of it). Used by tauri-check.yml («Windows installer
// and setup program») and preflight.yml («Windows drive»): the Windows build uploads its program as soon as it is built.
//
//   node scripts/wait-artifact.mjs --name <artifact> --job <job name> [--timeout-min 50] [--require] [--github-output <file>]
//
// It looks every 15 s: the artifact there -> found. The job that makes it (its name, alone or as «<caller> / <name>» in a
// called workflow) completed and still no artifact -> not found, at once (a failed or cancelled build, never a long wait).
// The time limit passed -> not found. An API error is retried until the limit. --require: exit 1 when not found (otherwise
// exit 0, and the outcome is in found=true|false and reason=… of --github-output).
// Uses GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GITHUB_API_URL.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const jobMatches = (jobName, want) => jobName === want || String(jobName || '').endsWith(` / ${want}`);

// api(path) -> parsed JSON (throws on HTTP errors); sleep(ms); now() -> ms
export async function waitArtifact({ api, run, attempt, name, job, timeoutMs = 50 * 60000, intervalMs = 15000, sleep, now = Date.now, log = () => {} }) {
  const has = async () => ((await api(`/actions/runs/${run}/artifacts?name=${encodeURIComponent(name)}&per_page=100`))?.artifacts || []).some((a) => a.name === name && !a.expired);
  const end = now() + timeoutMs; let lastErr = '';
  for (let i = 0; ; i++) {
    try {
      if (await has()) return { found: true, reason: `artifact ${name} is there` };
      const jobs = (await api(`/actions/runs/${run}/attempts/${attempt}/jobs?per_page=100`))?.jobs || [];
      const mine = jobs.filter((j) => jobMatches(j.name, job));
      if (mine.length && mine.every((j) => j.status === 'completed')) {
        if (await has()) return { found: true, reason: `artifact ${name} is there` };
        return { found: false, reason: `«${mine[0].name}» ended (${mine.map((j) => j.conclusion).join(', ')}) without uploading ${name}` };
      }
      if (i % 8 === 0) log(`waiting for ${name}: «${job}» is ${mine.length ? mine.map((j) => j.status).join(', ') : 'not listed yet'}`);
    } catch (e) { lastErr = String((e && e.message) || e); log(`(the API answered: ${lastErr}; trying again)`); }
    if (now() >= end) return { found: false, reason: `no ${name} after ${Math.round(timeoutMs / 60000)} minutes${lastErr ? ` (last API error: ${lastErr})` : ''}` };
    await sleep(intervalMs);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const argv = process.argv.slice(2); const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const name = opt('--name'), job = opt('--job');
  if (!name || !job) { console.error('usage: node scripts/wait-artifact.mjs --name <artifact> --job <job name> [--timeout-min 50] [--require] [--github-output <file>]'); process.exit(2); }
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, base = process.env.GITHUB_API_URL || 'https://api.github.com';
  const api = async (p) => { const r = await fetch(`${base}/repos/${repo}${p}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'kurokawa-ci' } }); if (!r.ok) throw new Error(`${p.split('?')[0]}: HTTP ${r.status}`); return r.json(); };
  let res;
  if (!repo || !token || !process.env.GITHUB_RUN_ID) res = { found: false, reason: 'no GITHUB_REPOSITORY / GITHUB_TOKEN / GITHUB_RUN_ID' };
  else {
    const t0 = Date.now();
    res = await waitArtifact({ api, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT || '1', name, job, timeoutMs: Number(opt('--timeout-min') || 50) * 60000, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), log: (l) => console.log(l) });
    res.reason += ` (waited ${Math.round((Date.now() - t0) / 1000)} s)`;
  }
  console.log(res.found ? res.reason : `::${argv.includes('--require') ? 'error' : 'warning'}::${res.reason}`);
  const out = opt('--github-output');
  if (out) fs.appendFileSync(out, `found=${res.found}\nreason=${String(res.reason).replace(/[\r\n]+/g, ' ')}\n`);
  process.exit(!res.found && argv.includes('--require') ? 1 : 0);
}
