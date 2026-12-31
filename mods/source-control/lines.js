const MOST_EDITS = 1000, MOST_WORD_EDITS = 300, MOST_WORD_CHARS = 20000, LEAST_KEPT = 0.3;

export const splitLines = (text) => (text === null ? [] : text.split("\n"));

export function eolOf(text) {
  if (text === null) return "lf";
  const all = text.split("\n").length - 1, crlf = text.split("\r\n").length - 1;
  return !crlf ? "lf" : crlf === all ? "crlf" : "mixed";
}

export const toLf = (text, eol) => (eol === "crlf" ? text.replaceAll("\r\n", "\n") : text);
export const fromLf = (text, eol) => (eol === "crlf" ? text.replaceAll("\n", "\r\n") : text);

function script(a, b, most = MOST_EDITS) {
  const n = a.length, m = b.length, cap = Math.min(n + m, most), mid = cap + 1;
  const far = new Int32Array(2 * cap + 3), trace = [];
  let steps = -1;
  outer: for (let d = 0; d <= cap; d++) {
    trace.push(far.slice(mid - d - 1, mid + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && far[mid + k - 1] < far[mid + k + 1]);
      let x = down ? far[mid + k + 1] : far[mid + k - 1] + 1, y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      far[mid + k] = x;
      if (x >= n && y >= m) { steps = d; break outer; }
    }
  }
  if (steps < 0) return null;
  const gone = new Uint8Array(n), fresh = new Uint8Array(m);
  let x = n, y = m;
  for (let d = steps; d > 0; d--) {
    const was = trace[d], k = x - y, at = k + d + 1;
    const down = k === -d || (k !== d && was[at - 1] < was[at + 1]);
    const from = down ? k + 1 : k - 1, px = was[from + d + 1], py = px - from;
    while (x > px && y > py) { x--; y--; }
    if (down) fresh[--y] = 1; else gone[--x] = 1;
  }
  return { gone, fresh };
}

function anchorsOf(a, b) {
  const seen = new Map();
  a.forEach((line, i) => { const e = seen.get(line); if (e) e.a = -1; else seen.set(line, { a: i, b: -2 }); });
  b.forEach((line, i) => { const e = seen.get(line); if (e) e.b = e.b === -2 ? i : -1; });
  const pairs = [], tails = [];
  for (const e of seen.values()) if (e.a >= 0 && e.b >= 0) pairs.push(e);
  for (const pair of pairs) {
    let low = 0, high = tails.length;
    while (low < high) { const mid = (low + high) >> 1; if (tails[mid].b < pair.b) low = mid + 1; else high = mid; }
    pair.before = low ? tails[low - 1] : null;
    tails[low] = pair;
  }
  const out = [];
  for (let pair = tails.at(-1); pair; pair = pair.before) out.push(pair);
  return out.reverse();
}

function mark(a, b, gone, fresh, fromA = 0, fromB = 0) {
  let lo = 0, ea = a.length, eb = b.length;
  while (lo < ea && lo < eb && a[lo] === b[lo]) lo++;
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  a = a.slice(lo, ea); b = b.slice(lo, eb); fromA += lo; fromB += lo;
  const s = a.length && b.length ? script(a, b) : null;
  if (s) { gone.set(s.gone, fromA); fresh.set(s.fresh, fromB); return; }
  const anchors = a.length && b.length ? anchorsOf(a, b) : [];
  if (!anchors.length) { gone.fill(1, fromA, fromA + a.length); fresh.fill(1, fromB, fromB + b.length); return; }
  let x = 0, y = 0;
  for (const at of [...anchors, { a: a.length, b: b.length }]) {
    if (at.a > x || at.b > y) mark(a.slice(x, at.a), b.slice(y, at.b), gone, fresh, fromA + x, fromB + y);
    x = at.a + 1; y = at.b + 1;
  }
}

export function diffLines(a, b) {
  let lo = 0, ea = a.length, eb = b.length;
  while (lo < ea && lo < eb && a[lo] === b[lo]) lo++;
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const an = ea - lo, bn = eb - lo;
  if (!an && !bn) return [];
  const whole = [{ a: lo, an, b: lo, bn }];
  if (!an || !bn) return whole;
  const s = { gone: new Uint8Array(an), fresh: new Uint8Array(bn) };
  mark(a.slice(lo, ea), b.slice(lo, eb), s.gone, s.fresh);
  const hunks = [];
  let x = 0, y = 0;
  while (x < an || y < bn) {
    if (!(x < an && s.gone[x]) && !(y < bn && s.fresh[y])) { x++; y++; continue; }
    const hunk = { a: lo + x, an: 0, b: lo + y, bn: 0 };
    while ((x < an && s.gone[x]) || (y < bn && s.fresh[y])) {
      if (x < an && s.gone[x]) { x++; hunk.an++; } else { y++; hunk.bn++; }
    }
    hunks.push(hunk);
  }
  return hunks;
}

const wordsOf = (lines) => lines.join("\n").match(/\n|[^\S\n]+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];

function wordRanges(words, changed) {
  const out = [];
  let line = 0, column = 0, last = null, between = "";
  words.forEach((word, i) => {
    if (word === "\n") { line++; column = 0; last = null; return; }
    const end = column + word.length;
    if (!changed[i]) between += word;
    else if (last && !between.trim()) { last.end = end; between = ""; }
    else { out.push(last = { line, start: column, end }); between = ""; }
    column = end;
  });
  return out;
}

export function wordMarks(before, after) {
  const none = { left: [], right: [] }, size = (list) => list.reduce((n, s) => n + s.length + 1, 0);
  if (!before.length || !after.length || size(before) + size(after) > MOST_WORD_CHARS) return none;
  const a = wordsOf(before), b = wordsOf(after), s = script(a, b, MOST_WORD_EDITS);
  if (!s) return none;
  const solid = (words) => words.reduce((n, w) => n + w.trim().length, 0), kept = solid(a.filter((_w, i) => !s.gone[i]));
  if (kept < LEAST_KEPT * Math.min(solid(a), solid(b))) return none;
  return { left: wordRanges(a, s.gone), right: wordRanges(b, s.fresh) };
}

export function columnsOf(text, tab = 4) {
  let n = text.length;
  if (text.includes("\t")) n += (text.split("\t").length - 1) * (tab - 1);
  return n + (text.match(/[\u1100-\uffff]/g)?.length ?? 0);
}

export function mostColumns(lines, tab = 4) {
  let most = 0;
  for (const line of lines) if (line.length > most) most = line.length;
  if (!/[\t\u1100-\uffff]/.test(lines.join("\n"))) return most;
  for (const line of lines) if (line.length * Math.max(2, tab) > most) most = Math.max(most, columnsOf(line, tab));
  return most;
}

export function splitPoints(hunks, count) {
  return hunks.filter((h) => h.an > h.bn && h.b + h.bn > 0 && h.b + h.bn < count).map((h) => h.b + h.bn);
}

export function segmentsOf(lines, hunks) {
  if (!lines.length) return [];
  const cuts = [0, ...splitPoints(hunks, lines.length), lines.length];
  return cuts.slice(1).map((end, i) => lines.slice(cuts[i], end).join("\n"));
}

export function windowOf(total, from, to, size) {
  if (total <= size) return { start: 0, end: total };
  const room = Math.max(size, to - from), least = size / 4;
  let start = Math.min(Math.max(0, Math.floor((from + to - room) / 2)), Math.max(0, total - room)), end = Math.min(total, start + room);
  if (start < least) start = 0;
  if (total - end < least) end = total;
  return { start, end };
}

export function spansOf(ranges, row, count) {
  const out = [];
  for (const { from, to } of ranges) {
    const start = Math.max(row, from), end = Math.min(row + count, to), last = out.at(-1);
    if (end <= start) continue;
    if (last && start <= last.end && end >= last.start) { last.start = Math.min(last.start, start); last.end = Math.max(last.end, end); }
    else out.push({ start, end });
  }
  return out;
}

export function layoutRows(leftCount, counts, hunks) {
  const starts = [];
  let total = 0;
  for (const n of counts) { starts.push(total); total += n; }
  const segments = counts.map(() => 0), runs = [], blocks = [];
  let left = 0, right = 0, at = 0;

  const enter = (line, sync) => {
    while (at < counts.length && starts[at] === line) {
      if (sync) right = Math.max(right, left);
      segments[at] = right;
      if (counts[at++]) return;
      right++;
    }
  };
  const place = (line, count, row) => {
    const last = runs.at(-1);
    if (last && last.line + last.count === line && last.row + last.count === row) last.count += count;
    else runs.push({ line, count, row });
  };
  const same = (l, r, count) => {
    while (count > 0) {
      enter(r, true);
      const size = Math.min(count, (at < starts.length ? starts[at] : Infinity) - r);
      left = Math.max(left, right);
      place(l, size, left);
      left += size; right += size; l += size; r += size; count -= size;
    }
  };

  let l = 0, r = 0;
  for (const hunk of hunks) {
    same(l, r, hunk.a - l);
    if (hunk.bn) enter(hunk.b, true);
    left = Math.max(left, right);
    const block = { hunk, leftRow: left, rightRow: right };
    if (hunk.an) place(hunk.a, hunk.an, left);
    left += hunk.an;
    for (let line = hunk.b; line < hunk.b + hunk.bn;) {
      if (line > hunk.b) enter(line, false);
      const next = Math.min(hunk.b + hunk.bn, at < starts.length ? starts[at] : Infinity);
      right += next - line;
      line = next;
    }
    const end = hunk.b + hunk.bn;
    block.leftGap = Math.max(0, hunk.bn - hunk.an);
    block.rightGap = hunk.an > hunk.bn && (end === 0 || end === total || starts.includes(end)) ? hunk.an - hunk.bn : 0;
    blocks.push(block);
    l = hunk.a + hunk.an; r = end;
  }
  same(l, r, leftCount - l);
  enter(total, false);
  return { runs, blocks, segments, rows: Math.max(left, right, 1) };
}

export function lineStart(text, line) {
  let at = 0;
  for (let i = 0; i < line; i++) {
    const next = text.indexOf("\n", at);
    if (next < 0) return text.length;
    at = next + 1;
  }
  return at;
}

export function lineOf(text, offset) {
  let line = 0;
  for (let at = text.indexOf("\n"); at >= 0 && at < offset; at = text.indexOf("\n", at + 1)) line++;
  return line;
}

export function revertEdit(text, count, line, fresh, old) {
  if (fresh && !old.length) {
    const last = line + fresh;
    if (last < count) return { start: lineStart(text, line), end: lineStart(text, last), insert: "" };
    return { start: line ? lineStart(text, line) - 1 : 0, end: text.length, insert: "" };
  }
  if (fresh) {
    const end = line + fresh < count ? lineStart(text, line + fresh) - 1 : text.length;
    return { start: lineStart(text, line), end, insert: old.join("\n") };
  }
  if (!count) return { start: 0, end: 0, insert: old.join("\n") };
  if (line >= count) return { start: text.length, end: text.length, insert: `\n${old.join("\n")}` };
  const at = lineStart(text, line);
  return { start: at, end: at, insert: `${old.join("\n")}\n` };
}

export const replaceHunk = (lines, at, count, next) => [...lines.slice(0, at), ...next, ...lines.slice(at + count)];

export function partsOf(text, size) {
  const out = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + size);
    if (end < text.length && /[\ud800-\udbff]/.test(text[end - 1])) end--;
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}
