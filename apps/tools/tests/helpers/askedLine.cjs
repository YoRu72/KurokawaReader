// A line for the tests in which «-tag:harem», «-manhwa», «-by:"Aki Mori"» stand for what the filter panel leaves out: the
// search field reads no minus (src/manga/query.ts parseTyped), so what is left out is read as if it were wanted and turned.
const PIECE = /(^|\s)-(?:([\p{L}]+:))?("[^"]*"|\S+)/gu;
exports.askedLine = (M) => (line) => {
  const out = [], q = M.parseTyped(line.replace(PIECE, (_, gap, op, v) => { out.push(`${op ?? 'tag:'}${v}`); return gap; })).query;
  for (const x of out) {
    const n = M.parseTyped(x).query; for (const k of ['tags', 'types', 'audience', 'origin', 'magazines', 'groups']) for (const id of Object.keys(n[k])) q[k] = { ...q[k], [id]: -1 };
    q.people = [...q.people, ...n.people.map((p) => ({ ...p, want: -1 }))];
  }
  return q;
};
