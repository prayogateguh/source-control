import test from "node:test";
import assert from "node:assert/strict";
import { diffLines, segmentsOf, layoutRows, revertEdit, splitLines, eolOf, toLf, fromLf, lineOf } from "../lines.js";
import { parseStatus, treeRows } from "../status.js";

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
    const a = random(), b = random(), hunks = diffLines(a, b), texts = segmentsOf(b, hunks);
    assert.equal(texts.join("\n"), b.join("\n"));
    const counts = texts.map((s) => splitLines(s).length), out = layoutRows(a.length, counts, hunks);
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
