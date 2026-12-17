// AnimeTosho's subtitle attachments — no longer offered. AnimeTosho froze on 9 May 2026 (no new releases), switched
// off its feed and API, and shut down its storage server in October 2026, which held every attachment: its release
// pages still list the files but no subtitle can be fetched any more. The source says so in words, without asking the
// site, rather than answering an empty list that would look like «nothing found» — but only for an anime: a film's or
// a series' search was never AnimeTosho's, and a failure line on each of them would read as a broken source.
export default {
  async search(q = {}) {
    if (q.kind && q.kind !== 'anime') return [];
    throw new Error('AnimeTosho no longer offers subtitles: the site is a frozen archive since May 2026 and its attachment store was shut down in October 2026');
  },
};
