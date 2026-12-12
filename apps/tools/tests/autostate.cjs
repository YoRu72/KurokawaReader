// New episodes fetched by themselves — the shared rules (src/downloads/autoState.ts), pure: the stop rule (until
// stopped, until the season ends — the season kept at the first check —, for N more counted from the first check),
// what is left and when the limit is reached; the episodes due (sorted, the season rule's season only, no more than
// a count leaves, those fetched or had skipped, each once); the next air date; a grab recorded once; the limiter
// never above two; the run's budget ending it.
const path = require('node:path'); const esb = require('esbuild'); const SRC = path.join(__dirname, '..', 'src');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
(async () => {
  const out = await esb.build({ stdin: { contents: `export * from './downloads/autoState';`, resolveDir: SRC, loader: 'ts' }, bundle: true, format: 'esm', platform: 'neutral', target: ['es2022'], write: false, logLevel: 'error' });
  const A = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const E = (s, e) => ({ season: s, episode: e });
  ok('keys and labels: «id:S1E2», anime «id:E12»', A.grabKey('tt1', 1, 2) === 'tt1:S1E2' && A.grabKey(5, null, 12) === '5:E12' && A.epLabel(E(1, 2)) === 'S1E2' && A.epLabel({ season: null, episode: 12 }) === 'E12');
  ok('a bad or missing stop rule is «until stopped»', A.normalStop(undefined).kind === 'off' && A.normalStop({ kind: 'count', value: 0 }).kind === 'off' && A.normalStop({ kind: 'x' }).kind === 'off' && A.normalStop({ kind: 'seasonEnd' }).kind === 'seasonEnd');
  ok('anchored at the first check: a count from what was fetched, a season rule to the season', JSON.stringify(A.anchorStop({ stop: { kind: 'count', value: 3 }, grabbed: 5 }, 2)) === '{"kind":"count","value":3,"from":5}' && A.anchorStop({ stop: { kind: 'seasonEnd' } }, 2).value === 2 && A.anchorStop({ stop: { kind: 'count', value: 3, from: 1 }, grabbed: 5 }, 2).from === 1);
  const cnt = { stop: { kind: 'count', value: 3, from: 5 }, grabbed: 6 };
  ok('a count: what is left, the limit', A.remaining(cnt) === 2 && !A.limitReached(cnt) && A.limitReached({ ...cnt, grabbed: 8 }) && A.remaining({}) === Infinity);
  ok('a season rule: the limit once the cursor is in a later season', !A.limitReached({ stop: { kind: 'seasonEnd', value: 2 } }, 2) && A.limitReached({ stop: { kind: 'seasonEnd', value: 2 } }, 3) && !A.limitReached({ stop: { kind: 'off' } }, 9));
  const aired = [E(2, 1), E(1, 9), E(1, 10), E(2, 2), E(2, 3), E(2, 2)];
  ok('due: sorted, each once', A.eligible('tt', aired, {}, () => false).map(A.epLabel).join() === 'S1E9,S1E10,S2E1,S2E2,S2E3');
  ok('due: fetched (by key) and had (by the caller) skipped', A.eligible('tt', aired, { grabbedKeys: ['tt:S1E10'] }, (e) => e.season === 2 && e.episode === 1).map(A.epLabel).join() === 'S1E9,S2E2,S2E3');
  ok('due: a season rule only its season', A.eligible('tt', aired, { stop: { kind: 'seasonEnd', value: 2 } }, () => false).map(A.epLabel).join() === 'S2E1,S2E2,S2E3');
  ok('due: a count no more than it leaves', A.eligible('tt', aired, cnt, () => false).map(A.epLabel).join() === 'S1E9,S1E10' && A.eligible('tt', aired, { ...cnt, grabbed: 8 }, () => false).length === 0);
  const now = Date.parse('2026-01-10T00:00:00Z');
  ok('the next air date: the soonest ahead; none known → null', A.nextUnaired(['2026-01-01', '2026-01-17', '2026-01-12', undefined, 'x'], now) === Date.parse('2026-01-12') && A.nextUnaired(['2026-01-01'], now) === null);
  let st = { grabbed: 1, grabbedKeys: ['a'], lastError: 'none' };
  st = A.recordGrab(st, 'b', 'S1E2'); const again = A.recordGrab(st, 'b', 'S1E2');
  ok('a grab recorded once: the count, the key, the last one, the error cleared', st.grabbed === 2 && st.lastGrabbed === 'S1E2' && st.lastError === null && again === st);
  const lim = A.createLimiter(2); let active = 0, most = 0;
  await Promise.all(Array.from({ length: 7 }, (_, i) => lim(async () => { active++; most = Math.max(most, active); await new Promise((r) => setTimeout(r, 5 + (i % 3) * 5)); active--; })));
  ok('the limiter: never more than two at once, every job run', most === 2 && active === 0);
  let aborted = false; const t0 = Date.now();
  await A.budgeted(async (signal) => { await new Promise((r) => setTimeout(r, 400)); aborted = signal.aborted; }, 60);
  ok('the budget: the run let go of when spent, its signal aborted', Date.now() - t0 < 300);
  await new Promise((r) => setTimeout(r, 400)); ok('… the work sees the abort', aborted);
  let seen = 0; const off = A.onAutoState(() => seen++);
  A.setChecking('tv:tt1', true); A.setNextRun('tv', now + 1000); A.setNextRun('anime', now + 500);
  ok('the runners\' state: checking, the next run (the soonest of both)', A.isChecking('tv:tt1') && A.nextRunAt() === now + 500 && seen === 3);
  A.setChecking('tv:tt1', false); A.setNextRun('anime', null); off();
  ok('… cleared', !A.isChecking('tv:tt1') && A.nextRunAt() === now + 1000);
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
