import test from "node:test";
import assert from "node:assert/strict";
import { columnsOf, diffLines, segmentsOf, layoutRows, partsOf, revertEdit, eolOf, toLf, fromLf, lineOf, spansOf, windowOf, wordMarks } from "../lines.js";
import { filesIn, parseStatus, parseTrashed, treeRows } from "../status.js";

let seed = 7;
const rand = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
const random = () => Array.from({ length: 1 + rand(14) }, () => "abcde"[rand(5)]);

test("a diff rebuilds the new text from the old one", () => {
  for (let i = 0; i < 3000; i++) {
    const a = random(), b = random(), out = [];
    let at = 0;
    for (const h of diffLines(a, b)) {
      out.push(...a.slice(at, h.a));
      assert.equal(out.length, h.b);
      out.push(...b.slice(h.b, h.b + h.bn));
      at = h.a + h.an;
    }
    out.push(...a.slice(at));
    assert.deepEqual(out, b);
  }
});

test("unchanged lines line up and every row has its place", () => {
  for (let i = 0; i < 3000; i++) {
    const a = random(), b = random(), hunks = diffLines(a, b), parts = segmentsOf(b, hunks);
    assert.deepEqual(parts.flat(), b);
    const counts = parts.map((s) => s.length), out = layoutRows(a.length, counts, hunks);
    const leftRow = [], rightRow = [];
    for (const run of out.runs) for (let n = 0; n < run.count; n++) leftRow[run.line + n] = run.row + n;
    counts.forEach((n, s) => { for (let k = 0; k < n; k++) rightRow.push(out.segments[s] + k); });
    assert.equal(leftRow.filter((r) => r !== undefined).length, a.length);
    assert.equal(new Set(leftRow).size, a.length);
    assert.equal(new Set(rightRow).size, b.length);
    let l = 0, r = 0;
    for (const h of [...hunks, { a: a.length, an: 0, b: b.length, bn: 0 }]) {
      while (l < h.a) assert.equal(leftRow[l++], rightRow[r++]);
      l += h.an; r += h.bn;
    }
    assert.ok(Math.max(...leftRow, ...rightRow) < out.rows);
  }
});

test("reverting each change of a text leaves the old text", () => {
  for (let i = 0; i < 3000; i++) {
    const a = random();
    let b = random();
    for (let guard = 0; guard < 40; guard++) {
      const hunks = diffLines(a, b);
      if (!hunks.length) break;
      const h = hunks[rand(hunks.length)], text = b.join("\n");
      const edit = revertEdit(text, b.length, h.b, h.bn, a.slice(h.a, h.a + h.an));
      const next = text.slice(0, edit.start) + edit.insert + text.slice(edit.end);
      b = h.bn === b.length && !h.an ? [] : next.split("\n");
    }
    assert.deepEqual(b, a);
  }
});

test("line endings survive a round trip", () => {
  assert.equal(eolOf("a\r\nb\r\n"), "crlf");
  assert.equal(eolOf("a\r\nb\n"), "mixed");
  assert.equal(eolOf("a"), "lf");
  assert.equal(fromLf(toLf("a\r\nb\r\n", "crlf"), "crlf"), "a\r\nb\r\n");
  assert.equal(lineOf("a\nb\nc", 2), 1);
});

test("status groups and the tree", () => {
  const s = parseStatus([" M x/y/a.cls", "MM x/y/b.cls", "?? n w.txt", "UU c", "D  gone", " D late"].join("\0") + "\0");
  assert.deepEqual(s.staged.map((f) => [f.path, f.status]), [["x/y/b.cls", "M"], ["gone", "D"]]);
  assert.deepEqual(s.changes.map((f) => [f.path, f.status]), [["x/y/a.cls", "M"], ["x/y/b.cls", "M"], ["n w.txt", "U"], ["late", "D"]]);
  assert.equal(s.conflicts.length, 1);
  assert.deepEqual(treeRows(s.changes, new Set()).map((r) => [r.name, r.depth]), [["x/y", 0], ["a.cls", 1], ["b.cls", 1], ["late", 0], ["n w.txt", 0]]);
  assert.equal(treeRows(s.changes, new Set([":x/y"])).length, 3);
});

test("a folder holds its own files and not those of a folder with a longer name", () => {
  const files = ["a/b/1", "a/b/c/2", "a/bc/3", "a/b", "x/a/b/4"].map((path) => ({ path }));
  assert.deepEqual(filesIn(files, "a/b").map((f) => f.path), ["a/b/1", "a/b/c/2"]);
  const status = parseStatus([" M p/q/r/1", "?? p/q/r/2", " D p/q/3"].join("\0"));
  for (const row of treeRows(status.changes, new Set()).filter((r) => r.dir)) assert.ok(filesIn(status.changes, row.path).length > 0, row.path);
});

test("files moved to the trash are matched to where they went", () => {
  const places = ["a b", "gone", 'q" to "x'].map((path) => ({ path, full: `/r/${path}` }));
  const text = '# Moved "/r/a b" to "/t/a b 2"\n# Moved "/r/q" to "x" to "/t/q" to "x"\ntrash: # Error';
  assert.deepEqual(parseTrashed(text, places), [{ path: "a b", from: "/t/a b 2" }, { path: 'q" to "x', from: '/t/q" to "x' }]);
});

test("only the changed words of a changed line are marked", () => {
  const at = (lines, marks) => marks.map((m) => lines[m.line].slice(m.start, m.end));
  const a = ["for (A s : C.getRecords(params)) {"], b = ["for (A s : C.queryRecords(params)) {"], out = wordMarks(a, b);
  assert.deepEqual(at(a, out.left), ["getRecords"]);
  assert.deepEqual(at(b, out.right), ["queryRecords"]);
  const more = ["x = 1;", "added line;"];
  assert.deepEqual(at(more, wordMarks(["x = 1;"], more).right), ["added line;"]);
  assert.deepEqual(wordMarks(["foo bar"], ["zip zap"]), { left: [], right: [] });
  assert.deepEqual(wordMarks([], ["new"]), { left: [], right: [] });
});

test("taking the marked words out of both sides leaves the same text", () => {
  const word = () => ["foo", "bar", " ", "(", ")", "é1"][rand(6)], line = () => Array.from({ length: rand(8) }, word).join("");
  const strip = (lines, marks) => lines.map((text, i) => marks.filter((m) => m.line === i).reduceRight((s, m) => s.slice(0, m.start) + s.slice(m.end), text)).join("").replace(/\s/g, "");
  for (let i = 0; i < 3000; i++) {
    const a = Array.from({ length: 1 + rand(4) }, line), b = Array.from({ length: 1 + rand(4) }, line), out = wordMarks(a, b);
    if (!out.left.length && !out.right.length) continue;
    assert.equal(strip(a, out.left), strip(b, out.right));
  }
});

test("a line's width counts tabs and wide characters", () => {
  assert.equal(columnsOf("ab"), 2);
  assert.equal(columnsOf("\ta", 2), 3);
  assert.equal(columnsOf("漢a"), 3);
});

const rebuilt = (a, b, hunks) => {
  const out = [];
  let at = 0;
  for (const h of hunks) { out.push(...a.slice(at, h.a), ...b.slice(h.b, h.b + h.bn)); at = h.a + h.an; }
  return [...out, ...a.slice(at)];
};

test("thousands of edits in a long file stay separate changes", () => {
  const a = Array.from({ length: 24000 }, (_, i) => (i % 3 ? `  <tag>${i}</tag>` : "<row>")), b = [];
  a.forEach((line, i) => {
    if (i % 12 === 5) b.push(`  <new>${i}</new>`);
    if (i % 60 !== 7) b.push(line);
  });
  const hunks = diffLines(a, b);
  assert.deepEqual(rebuilt(a, b, hunks), b);
  assert.ok(hunks.length >= 2000);
  assert.ok(hunks.every((h) => h.an <= 1 && h.bn <= 1));
});

test("a long file with nothing in common is one change", () => {
  const a = Array.from({ length: 3000 }, (_, i) => `a${i}`), b = Array.from({ length: 2000 }, (_, i) => `b${i}`);
  assert.deepEqual(diffLines(a, b), [{ a: 0, an: 3000, b: 0, bn: 2000 }]);
});

test("cutting unchanged text into more pieces leaves every row in place", () => {
  for (let i = 0; i < 2000; i++) {
    const a = random(), b = random(), hunks = diffLines(a, b), counts = segmentsOf(b, hunks).map((s) => s.length), whole = layoutRows(a.length, counts, hunks);
    const rowsOf = (sizes, out) => sizes.flatMap((n, s) => Array.from({ length: n }, (_, k) => out.segments[s] + k));
    const more = counts.flatMap((n) => { const cut = rand(n); return cut ? [cut, n - cut] : [n]; }), out = layoutRows(a.length, more, hunks);
    assert.deepEqual(rowsOf(more, out), rowsOf(counts, whole));
    assert.deepEqual(out.runs, whole.runs);
    assert.equal(out.rows, whole.rows);
  }
});

test("the drawn window holds what is on screen and leaves no scraps", () => {
  assert.deepEqual(windowOf(500, 100, 200, 800), { start: 0, end: 500 });
  for (let i = 0; i < 2000; i++) {
    const total = 801 + rand(30000), from = rand(total), to = Math.min(total, from + 1 + rand(300)), { start, end } = windowOf(total, from, to, 800);
    assert.ok(start <= from && end >= to);
    assert.ok(end - start >= 800 && end - start <= 1200);
    assert.ok(start === 0 || start >= 200);
    assert.ok(end === total || total - end >= 200);
  }
});

test("rows wanted twice are drawn once", () => {
  assert.deepEqual(spansOf([{ from: 0, to: 50 }, { from: 40, to: 90 }], 10, 100), [{ start: 10, end: 90 }]);
  assert.deepEqual(spansOf([{ from: 0, to: 50 }, { from: 400, to: 450 }], 10, 1000), [{ start: 10, end: 50 }, { start: 400, end: 450 }]);
  assert.deepEqual(spansOf([{ from: 0, to: 50 }], 60, 10), []);
});

test("a long text is passed on in parts that don't break a character", () => {
  const text = "ab\u{1F600}c".repeat(50), parts = partsOf(text, 7);
  assert.equal(parts.join(""), text);
  assert.ok(parts.every((p) => p.length <= 7 && p.isWellFormed()));
  assert.deepEqual(partsOf("", 7), []);
});
