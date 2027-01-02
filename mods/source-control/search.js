const MOST_LONG = 20000, STEP = 200;
export const MOST_HITS = 20000;

const plain = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function patternOf(query, { cased, word, regex } = {}) {
  if (!query) return { find: null, error: null };
  const body = regex ? query : plain(query), whole = word ? `(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])` : body;
  const simple = word ? `(?<!\\w)(?:${body})(?!\\w)` : body, flags = cased ? "g" : "gi";
  try { return { find: new RegExp(whole, `${flags}u`), error: null }; } catch {}
  try { return { find: new RegExp(simple, flags), error: null }; }
  catch (e) { return { find: null, error: String(e?.message ?? e).replace(/^Invalid regular expression: /, "") }; }
}

export function hitsIn(text, find, most = MOST_HITS) {
  const out = [];
  if (!find || !text) return out;
  find.lastIndex = 0;
  for (let m; out.length < most && (m = find.exec(text));) {
    if (m[0]) out.push({ start: m.index, end: m.index + m[0].length });
    else find.lastIndex += text.codePointAt(find.lastIndex) > 0xffff ? 2 : 1;
  }
  return out;
}

export function* finding(left, right, hunks, find, both) {
  const hits = [];
  let at = 0, looked = 0;
  const look = (side, line, text) => { for (const hit of hitsIn(text, find, MOST_HITS - hits.length)) hits.push({ side, line, ...hit }); };
  for (const { a, an, b, bn } of [...hunks, { a: left.length, an: 0, b: right.length, bn: 0 }]) {
    for (; at < b; at++) {
      look("right", at, right[at]);
      if (++looked % STEP === 0) yield;
    }
    for (let i = 0; i < Math.max(an, bn); i++) {
      if (both && i < an) look("left", a + i, left[a + i]);
      if (i < bn) look("right", b + i, right[b + i]);
      if (++looked % STEP === 0) yield;
    }
    at = b + bn;
    if (hits.length >= MOST_HITS) break;
  }
  return hits;
}

export function firstFrom(hits, row, rowOf) {
  let low = 0, high = hits.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (rowOf(hits[mid]) < row) low = mid + 1;
    else high = mid;
  }
  return low;
}

export const sameHit = (a, b) => Boolean(a && b) && a.side === b.side && a.line === b.line && a.start === b.start;

export function piecesOf(text, marks) {
  const out = [];
  if (text.length > MOST_LONG) return out;
  let at = 0;
  for (const mark of marks) {
    if (mark.start > at) out.push({ text: text.slice(at, mark.start), mark: null });
    out.push({ text: text.slice(mark.start, mark.end), mark });
    at = mark.end;
  }
  return out;
}
