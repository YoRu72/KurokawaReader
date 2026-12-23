// A child's daily limit (Parental controls) counts manga that is read, second by second, together with what was watched:
// not while the app is away, nor while the reader lies open and nobody turns a page. In plain node; no page.
// Run: node tests/mangadaylimit.cjs
const F = require('./helpers/mangaShelfFake.cjs'); const { ok } = F;
async function main() {
  const { history: H, parental: Pa } = await F.load(['history', 'library/parental']);
  let now = new Date(2026, 5, 1, 17).getTime(), tick = null, stopped = 0; const real = { Date, setInterval, clearInterval, setTimeout, clearTimeout }; const D = real.Date;
  globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }; globalThis.setInterval = (f) => { tick = f; return 7; }; globalThis.clearInterval = () => { tick = null; stopped++; }; const soon = []; globalThis.setTimeout = (f) => { soon.push(f); return soon.length; }; globalThis.clearTimeout = (i) => { soon[i - 1] = () => undefined; };
  const id = 'kid'; const rule = (x) => localStorage.setItem('kt.parental', JSON.stringify({ [id]: { pin: { salt: 'a', hash: 'b', iter: 1 }, ...x } })); let closed = 0; const c = new H.ReadClock(() => now);
  const pass = (s, turnEvery = 0) => { for (let i = 1; i <= s; i++) { now += 1000; if (turnEvery && i % turnEvery === 0) c.turn(); tick?.(); } }; const spent = () => Pa.curfewOf(id).seconds; const start = () => Pa.countTime(id, () => c.running, () => { closed++; });
  let end = start(); ok('no parental controls, or no limit: nothing runs', tick === null && !soon.length); rule({ tabs: ['music'] }); end = start(); ok('… with controls but no limit neither', tick === null); end();
  rule({ limit: 30 }); end = start(); pass(60); ok('before the first page is there nothing counts', spent() === 0 && !!tick, spent()); c.turn(); pass(600, 20); ok('ten minutes of turning pages are ten minutes', spent() === 600 && Pa.minutesLeft(id) === 20, spent());
  c.pause(); pass(3600); ok('the app away for an hour: nothing', spent() === 600, spent()); c.turn(); pass(3600); ok('left open on the table: two minutes at most', spent() >= 718 && spent() <= 721, spent());
  end(); ok('the reader closed: it stops', tick === null && stopped === 1); const was = spent(); c.turn(); end = start(); Pa.addPlay(id, 1080); pass(60, 10); ok('what was watched counts with it', spent() >= was + 1080 && spent() <= 1801, [was, spent()]);
  ok('used up: it closes once, and counts no further', closed === 1 && Pa.timeUp(id) && tick === null); const full = spent(); pass(60, 10); ok('… nothing more is written', spent() === full);
  end = start(); ok('opened again the same day: it closes at once', tick === null && soon.length === 1); soon.pop()(); ok('… and tells so', closed === 2); Pa.unlockToday(id); end = start(); pass(600, 10); ok('the parent’s PIN: the rest of the day is free', closed === 2 && !soon.length); end();
  now += 864e5; c.turn(); localStorage.setItem(`kt.curfew.${id}`, JSON.stringify({ date: 'x', seconds: 1800, unlocked: false })); end = start(); pass(30, 10); ok('a new day starts from nothing', spent() === 30 && closed === 2, spent()); end(); Object.assign(globalThis, real);
}
main().then(F.done).catch((e) => { console.error(e); process.exit(1); });
