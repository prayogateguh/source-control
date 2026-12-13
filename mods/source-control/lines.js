const MOST_EDITS = 1000;

export const splitLines = (text) => (text === null ? [] : text.split("\n"));

export function eolOf(text) {
  if (text === null) return "lf";
  const all = text.split("\n").length - 1, crlf = text.split("\r\n").length - 1;
  return !crlf ? "lf" : crlf === all ? "crlf" : "mixed";
}

export const toLf = (text, eol) => (eol === "crlf" ? text.replaceAll("\r\n", "\n") : text);
export const fromLf = (text, eol) => (eol === "crlf" ? text.replaceAll("\n", "\r\n") : text);

function script(a, b) {
  const n = a.length, m = b.length, cap = Math.min(n + m, MOST_EDITS), mid = cap + 1;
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

export function diffLines(a, b) {
  let lo = 0, ea = a.length, eb = b.length;
  while (lo < ea && lo < eb && a[lo] === b[lo]) lo++;
  while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const an = ea - lo, bn = eb - lo;
  if (!an && !bn) return [];
  const whole = [{ a: lo, an, b: lo, bn }];
  if (!an || !bn) return whole;
  const ids = new Map();
  const id = (line) => { if (!ids.has(line)) ids.set(line, ids.size); return ids.get(line); };
  const s = script(a.slice(lo, ea).map(id), b.slice(lo, eb).map(id));
  if (!s) return whole;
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

export function splitPoints(hunks, count) {
  return hunks.filter((h) => h.an > h.bn && h.b + h.bn > 0 && h.b + h.bn < count).map((h) => h.b + h.bn);
}

export function segmentsOf(lines, hunks) {
  if (!lines.length) return [];
  const cuts = [0, ...splitPoints(hunks, lines.length), lines.length];
  return cuts.slice(1).map((end, i) => lines.slice(cuts[i], end).join("\n"));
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
