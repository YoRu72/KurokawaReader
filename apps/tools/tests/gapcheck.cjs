// The pair-gap check of tests/sizewalk.cjs (rule 2 touch, and 1 size on request: stacked / side-by-side controls 8 px apart, corner
// pairs 4 px, overlap, stagger, .kt-join / segmented groups exempt), shared with the walks that open surfaces the
// sizewalk does not reach (the player's sheets and strips, the stream picker, the phone's Files bar). There is ONE
// implementation: this helper takes the audit function's own text out of sizewalk.cjs (from its start to «// 3 text»),
// so a rule changed there changes here.
//   const G = require('./gapcheck.cjs');
//   const found = await G.check(page, { pc: false, rtl: false, scope: '.kt-fstrip' });   // scope: only the controls inside it   // [] when clean; each «rule | control | info»
//   ok('name: no touching controls', !found.length, found);
const fs = require('node:fs'); const path = require('node:path');
const SRC = fs.readFileSync(path.join(__dirname, 'sizewalk.cjs'), 'utf8');
const a = SRC.indexOf('function audit(cfg) {\n') + 'function audit(cfg) {\n'.length; const b = SRC.indexOf('  // 3 text\n');
if (a < 30 || b < a) throw new Error('gapcheck: sizewalk.cjs no longer has the audit function shape (function audit(cfg) {… // 3 text)');
const BODY = SRC.slice(a, b) + '  return out;\n';
/** Findings of rules «touch», «overlap» and «stagger» (and «size» with o.size) for what is on the page now (an open sheet takes every touch, as in the walk). */
async function check(p, o = {}) {
  const cfg = { min: o.pc ? 40 : 48, rtl: !!o.rtl, dom: false, scope: o.scope || '' };
  const res = await p.evaluate(`(function (cfg) {\n${BODY}})(${JSON.stringify(cfg)})`);
  return res.filter((f) => o.size || f.rule !== 'size').map((f) => `${f.rule} | ${f.ctl} | ${f.info}`);
}
module.exports = { check };
