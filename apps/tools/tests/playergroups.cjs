// Settings → Player is in sub-groups (src/views/settingsGroups.ts): a computer shows each as a page, a phone goes
// into one at a time. The walks that read a group's rows show it first with this. Not a test by itself (listed in
// tests/not-in-ci.json): required by the walks.
const ID = { buffer: 'playback', engine: 'playback', next: 'skipping', skip: 'skipping', dec: 'decoding', extra: 'while', sound: 'sound', subs: 'subtitles' };
/** The sub-group `id` (playback, skipping, decoding, sound, subtitles, while — or a rows' short name above) shown open. */
async function showGroup(p, id) {
  const sub = ID[id] ?? id;
  await p.waitForSelector(`.set-sub-head[data-sub="${sub}"]`, { state: 'attached', timeout: 15000 }).catch(() => undefined);
  await p.evaluate((sub) => {
    const subs = document.querySelector('.set-subs'); if (!subs) return;
    const head = (x) => subs.querySelector(`.set-sub-head[data-sub="${x}"]`);
    const sec = subs.querySelector(`.set-sub[data-sub="${sub}"]`); if (!sec || sec.classList.contains('open')) return;
    // (A computer: each group is a page of the side rail — its entry pressed, as the reader does; its hidden head is not.)
    const rail = subs.classList.contains('pc') ? document.querySelector(`.kset-rail [data-sec="player/${sub}"]`) : null; if (rail) { rail.click(); return; }
    if (subs.classList.contains('phone') && subs.dataset.drill) head(subs.dataset.drill)?.click();
    head(sub)?.click();
  }, sub);
  await p.waitForSelector(`.set-sub.open[data-sub="${sub}"]`, { timeout: 5000 }).catch(() => undefined);
  await p.waitForTimeout(150);
}
module.exports = { showGroup };
