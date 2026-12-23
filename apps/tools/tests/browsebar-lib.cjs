// (A helper of tauribrowsertools.cjs, browsewalk.cjs and browseguard.cjs, not a test.) The computer's browser's page
// scripts read as browser.rs puts them in a page, and a stand-in for its side of the bar: what the bar's commands are
// answered with. It decides as little as it can — the rules themselves are popguard.rs's, run on their own table
// (browseguard.cjs) —: the same site goes, the user's own link goes, the rest is asked about.
const fs = require('node:fs'); const path = require('node:path');
const SRC = path.join(__dirname, '..', 'desktop-tauri', 'src-tauri', 'src'); const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const FILES = { SENDER_JS: 'browsesend.js', INIT_JS: 'browsebar.js', HOME_JS: 'browsehome.js' };
exports.raw = (name) => read(FILES[name]).trim();
exports.initScript = (K, N, CH, CMD, C) => exports.raw('INIT_JS').replace('__HOME__', () => exports.raw('HOME_JS')).replace('__S__', () => `${exports.raw('SENDER_JS')}(${JSON.stringify(K)},${JSON.stringify(N)},${CH})`).replace('__CMD__', () => JSON.stringify(CMD)).replace('__C__', () => JSON.stringify(C));
const site = (u) => { try { const h = new URL(u).hostname; return /^[\d.]+$/.test(h) ? h : h.split('.').slice(-2).join('.'); } catch { return ''; } };
exports.site = site;
/** `run(o)`: evaluate the bar's `run` in the page, as no gesture. Returns the reader of the bar's commands. */
exports.shell = (run, page, on = {}) => {
  const st = { ask: null, more: 0, tabs: [], dropped: [], answers: [], rules: {}, asks: 0, going: 0 };
  const show = () => run({ op: 'ask', ask: st.ask && { kind: st.ask.kind, to: st.ask.to, host: /^https?:/i.test(st.ask.to) ? new URL(st.ask.to).hostname : '', site: site(st.ask.to), app: st.ask.to.split(':')[0] + ':', back: false, page: site(page()), more: st.more } });
  const state = () => run({ op: 'state', back: true, fwd: true, tabs: [{ id: 't0', name: 'Page', under: site(page()), url: page(), private: false, active: true }, ...st.tabs.map((u, i) => ({ id: 't' + (i + 1), name: site(u) || u, under: '', url: u, private: false, active: false }))], site: site(page()), rule: st.rules[site(page())] || 'ask', marked: false, adblock: true, dropped: st.dropped.length, drops: st.dropped.map((u) => ['open', u]), private: false, ...(on.state || {}) });
  const cmd = (m) => {
    if (m.act === 'nav') {
      const same = site(m.to) === site(page()), allow = st.rules[site(page())] === 'allow';
      if (st.rules[site(m.to)] === 'block' || (m.kind === 'open' && !m.tap)) { st.dropped.push(m.to); return state(); }
      if (same || allow || (m.kind === 'leave' && m.link)) { if (m.kind === 'open') { st.tabs.push(m.to); return state(); } return run({ op: 'go', url: m.to }); }
      if (st.ask) { st.more++; st.dropped.push(m.to); return show(); }
      st.ask = m; st.more = 0; st.asks++; return show();
    }
    if (m.act === 'answer') {
      const a = st.ask; if (!a) return undefined; st.ask = null; let how = m.how; st.answers.push([how, a.to]);
      if (how === 'allow') { st.rules[site(page())] = 'allow'; how = a.kind === 'open' ? 'tab' : 'here'; } if (how === 'block') st.rules[site(a.to)] = 'block';
      if (how === 'here') run({ op: 'go', url: a.to }); else if (how === 'tab') st.tabs.push(a.to); else st.dropped.push(a.to); return state();
    }
    if (m.act === 'drop') { st.dropped.push(m.to); return state(); }
    if (m.act === 'go') return run({ op: 'go', url: m.url });
    // (Pressed again before the page came: on from where it was going, as browser.rs `under_way`.)
    if (m.act === 'back' || m.act === 'forward') { const g = st.going, from = page(), by = (m.act === 'back' ? -1 : 1) + (g && g.from === from && Date.now() - g.at < 1500 ? g.by : 0); st.going = { from, by, at: Date.now() }; return run({ op: 'step', by }); }
    if (m.act === 'tab' || m.act === 'new') { st.tabs.push(m.url || 'new'); return state(); }
    if (m.act === 'rule') { st.rules[m.site] = m.rule; return state(); }
    return undefined;
  };
  return { st, cmd, state };
};
